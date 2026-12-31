// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PictureId, QuestionPack } from "@/features/content";
import {
  ApiError,
  createPack,
  createRoom,
  deletePack,
  duplicatePack,
  getPack,
  getSession,
  listPacks,
  updatePack,
} from "@/features/network/client/api";
import type { PackDocument, PackSummary } from "@/features/network/protocol";
import { SESSION_SIGNED_IN, SESSION_SIGNED_OUT } from "@/features/preview/fixtures";
import { button, click, field, saveStatus, type } from "@/test/pack-editor";
import { writtenPack } from "@/test/packs";
import { noteSave, packDraftKey, readStoredDraft } from "./pack-autosave";
import { PackEditorRoute, PacksRoute } from "./packs-route";

const { push, address } = vi.hoisted(() => ({ push: vi.fn(), address: { path: "" } }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  usePathname: () => address.path,
}));

vi.mock("@/features/network/client/api", async (original) => ({
  ...(await original<typeof import("@/features/network/client/api")>()),
  getSession: vi.fn(),
  getPack: vi.fn(),
  createPack: vi.fn(),
  updatePack: vi.fn(),
  listPacks: vi.fn(),
  deletePack: vi.fn(),
  duplicatePack: vi.fn(),
  createRoom: vi.fn(),
}));

if (!SESSION_SIGNED_IN.signedIn) throw new Error("These tests need somebody signed in.");
const { csrfToken, user } = SESSION_SIGNED_IN;

function document(id: string, updatedAt: string, title = "Stored pack"): PackDocument {
  return { id, pack: { ...writtenPack(), id, title }, updatedAt };
}

beforeEach(() => {
  vi.mocked(getSession).mockResolvedValue(SESSION_SIGNED_IN);
});

afterEach(() => {
  sessionStorage.clear();
  window.history.replaceState(null, "", "/");
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

async function saveTitle(title: string) {
  type("Pack title", title);
  await click("Save");
}

/** The browser can keep a page that was left, and Back wakes it up just as it was. */
const wakeUp = (persisted = true) =>
  act(async () => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted })));

/** Where this tab has unsaved edits. */
const storedDrafts = () => Object.keys(sessionStorage).filter((key) => readStoredDraft(key));

/** Fills the tab's storage up, except for this many characters. */
function leaveRoomFor(characters: number) {
  let filler = "";
  for (let size = 2 ** 23; size >= 1; size /= 2) {
    const more = filler + "x".repeat(size);
    try {
      sessionStorage.setItem("filler", more);
      filler = more;
    } catch {
      // That was too much.
    }
  }
  sessionStorage.setItem("filler", filler.slice(characters));
}

/** The pages a tab had one after the other share its storage. */
function draftOfAnotherPage(key: string, title: string, baseUpdatedAt: string | null) {
  const pack = { ...writtenPack(), title };
  const page = performance.timeOrigin - 60_000;
  sessionStorage.setItem(key, JSON.stringify({ pack, baseUpdatedAt, page }));
}

describe("pack editor route", () => {
  const draftKey = packDraftKey(user.id, "p1");

  async function openEditor(path = "/packs/p1") {
    address.path = path;
    if (window.location.pathname !== path) window.history.replaceState(null, "", path);
    return act(async () => render(<PackEditorRoute />));
  }

  beforeEach(() => {
    vi.mocked(getPack).mockResolvedValue(document("p1", "version-1"));
    vi.mocked(updatePack).mockResolvedValue(document("p1", "version-2"));
  });

  it("sends the loaded version, then the version from each successful save", async () => {
    await openEditor();
    expect(getPack).toHaveBeenCalledExactlyOnceWith("p1");
    await saveTitle("First edit");
    await saveTitle("Second edit");
    expect(vi.mocked(updatePack).mock.calls).toEqual([
      [csrfToken, "p1", expect.objectContaining({ title: "First edit" }), "version-1"],
      [csrfToken, "p1", expect.objectContaining({ title: "Second edit" }), "version-2"],
    ]);
  });

  it("autosaves under the signed-in account and this pack", async () => {
    await openEditor();
    type("Pack title", "Unsaved");
    expect(readStoredDraft(draftKey)).toMatchObject({
      pack: { title: "Unsaved" },
      baseUpdatedAt: "version-1",
    });
  });

  it("stores edits made during a successful save against the revision it returns", async () => {
    const { promise, resolve } = Promise.withResolvers<PackDocument>();
    vi.mocked(updatePack).mockReturnValueOnce(promise);
    await openEditor();
    await saveTitle("Sent edit");
    type("Pack title", "Later edit");
    await act(async () => resolve(document("p1", "version-2")));
    expect(readStoredDraft(draftKey)).toMatchObject({
      pack: { title: "Later edit" },
      baseUpdatedAt: "version-2",
    });
  });

  describe("a new pack", () => {
    const newDraftKey = packDraftKey(user.id, null);

    it("is created by its first save, and the author just goes on", async () => {
      vi.mocked(createPack).mockResolvedValue(document("new-1", "version-1"));
      await openEditor("/packs/new");
      expect(getPack).not.toHaveBeenCalled();
      type("Pack title", "Kitchen Lab");
      expect(sessionStorage.getItem(newDraftKey)).toContain("Kitchen Lab");
      await click("Save");
      expect(createPack).toHaveBeenCalledExactlyOnceWith(
        csrfToken,
        expect.objectContaining({ title: "Kitchen Lab" }),
      );
      expect(window.location.pathname).toBe("/packs/new-1");
      expect(push).not.toHaveBeenCalled();
      expect(field("Pack title")).toHaveValue("Kitchen Lab");
      expect(saveStatus()).toHaveTextContent(/^Saved$/);
      // The next new pack starts empty, not with a draft of this one.
      expect(sessionStorage.getItem(newDraftKey)).toBeNull();

      type("Pack title", "Kitchen Lab 2");
      expect(sessionStorage.getItem(newDraftKey)).toBeNull();
      expect(readStoredDraft(packDraftKey(user.id, "new-1"))).toMatchObject({
        baseUpdatedAt: "version-1",
      });
      await click("Save");
      expect(createPack).toHaveBeenCalledTimes(1);
      expect(vi.mocked(updatePack).mock.calls[0].slice(1)).toEqual([
        "new-1",
        expect.objectContaining({ title: "Kitchen Lab 2" }),
        "version-1",
      ]);
    });

    it("keeps its draft when that save fails", async () => {
      vi.mocked(createPack).mockRejectedValue(new Error("Nope."));
      await openEditor("/packs/new");
      await saveTitle("Kitchen Lab");
      expect(screen.getByText("Nope.")).toBeVisible();
      expect(sessionStorage.getItem(newDraftKey)).toContain("Kitchen Lab");
    });
  });

  describe("left with Back while a save is under way", () => {
    const newDraftKey = packDraftKey(user.id, null);

    /** Lets the next save wait for its answer. */
    function hold(save: { mockReturnValueOnce: (answer: Promise<PackDocument>) => unknown }) {
      const { promise, resolve, reject } = Promise.withResolvers<PackDocument>();
      save.mockReturnValueOnce(promise);
      return {
        answer: (saved: PackDocument) => act(async () => resolve(saved)),
        refuse: (error: Error) => act(async () => reject(error)),
      };
    }

    it.each([
      ["a new pack", "/packs/new", vi.mocked(createPack), "new-1"],
      ["a saved one", "/packs/p1", vi.mocked(updatePack), "p1"],
    ])("opens again once that is answered, with what was typed since: %s", async (...args) => {
      const [, path, save, id] = args;
      const { answer } = hold(save);
      const { unmount } = await openEditor(path);
      await saveTitle("Sent");
      type("Pack title", "Typed since");
      unmount();

      vi.mocked(getPack)
        .mockClear()
        .mockResolvedValue(document(id, "version-2", "Sent"));
      await openEditor(`/packs/${id}`);
      expect(screen.getByText("Opening pack")).toBeVisible();
      expect(getPack).not.toHaveBeenCalled(); // It could still get the version from before.
      await answer(document(id, "version-2"));
      await click("Restore");
      expect(field("Pack title")).toHaveValue("Typed since");
      expect(screen.queryByRole("alert")).toBeNull(); // Nobody else has changed it.
      await click("Save");
      expect(updatePack).toHaveBeenLastCalledWith(
        csrfToken,
        id,
        expect.objectContaining({ title: "Typed since" }),
        "version-2",
      );
    });

    it.each([true, false])("leaves the address alone (page gone: %s)", async (isGone) => {
      const { answer } = hold(vi.mocked(createPack));
      const { unmount } = await openEditor("/packs/new");
      await saveTitle("Kitchen Lab");
      type("Pack title", "Kitchen Lab 2");
      // The address changes first, the page a moment later.
      window.history.replaceState(null, "", "/packs");
      if (isGone) unmount();
      await answer(document("new-1", "version-1"));
      expect(window.location.pathname).toBe("/packs");
      expect(sessionStorage.getItem(newDraftKey)).toBeNull();
      expect(readStoredDraft(packDraftKey(user.id, "new-1"))).toMatchObject({
        pack: { title: "Kitchen Lab 2" },
        baseUpdatedAt: "version-1",
      });
    });

    it("leaves no draft when everything was saved", async () => {
      const { answer } = hold(vi.mocked(createPack));
      const { unmount } = await openEditor("/packs/new");
      await saveTitle("Kitchen Lab");
      unmount();
      expect(sessionStorage.getItem(newDraftKey)).toContain("Kitchen Lab");
      await answer(document("new-1", "version-1"));
      expect(storedDrafts()).toEqual([]);
    });

    it("knows its own draft in Safari, where the time a page was loaded varies", async () => {
      let time = performance.timeOrigin;
      vi.spyOn(performance, "timeOrigin", "get").mockImplementation(() => ++time);
      const { answer } = hold(vi.mocked(createPack));
      const { unmount } = await openEditor("/packs/new");
      await saveTitle("Kitchen Lab");
      unmount();
      await answer(document("new-1", "version-1"));
      expect(storedDrafts()).toEqual([]);
    });

    it("doesn't mix up two new packs", async () => {
      const { answer } = hold(vi.mocked(createPack));
      const { unmount } = await openEditor("/packs/new");
      await saveTitle("Kitchen Lab");
      type("Pack title", "Kitchen Lab 2");
      unmount();
      await openEditor("/packs/new");
      expect(screen.getByText("Opening pack")).toBeVisible();
      await answer(document("new-1", "version-1"));
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(field("Pack title")).toHaveValue("");
      type("Pack title", "Garden Lab");
      expect(readStoredDraft(newDraftKey)).toMatchObject({ pack: { title: "Garden Lab" } });
      expect(readStoredDraft(packDraftKey(user.id, "new-1"))).toMatchObject({
        pack: { title: "Kitchen Lab 2" },
      });
    });

    it.each([
      ["a new pack", "/packs/new", null, vi.mocked(createPack)],
      ["a saved one", "/packs/p1", "p1", vi.mocked(updatePack)],
    ])("doesn't touch what another page has stored since: %s", async (...args) => {
      const [, path, id, save] = args;
      const key = packDraftKey(user.id, id);
      const { answer } = hold(save);
      const { unmount } = await openEditor(path);
      await saveTitle("Sent");
      type("Pack title", "Typed since");
      unmount();
      draftOfAnotherPage(key, "Typed there", "version-1");
      const before = sessionStorage.getItem(key);
      await answer(document(id ?? "new-1", "version-2"));
      expect(sessionStorage.getItem(key)).toBe(before);
      expect(storedDrafts()).toEqual([key]);
    });

    it("keeps the draft where it is when there is no room to move it", async () => {
      const { answer } = hold(vi.mocked(createPack));
      const { unmount } = await openEditor("/packs/new");
      await saveTitle("Kitchen Lab");
      type("Pack title", "Typed since");
      unmount();
      const before = sessionStorage.getItem(newDraftKey);
      leaveRoomFor(5); // The pack's own key and its version take a few more.
      await answer(document("new-1", "version-1"));
      expect(storedDrafts()).toEqual([newDraftKey]);
      expect(sessionStorage.getItem(newDraftKey)).toBe(before);
    });

    it("goes on keeping the edits when there is no room for two copies", async () => {
      const { answer } = hold(vi.mocked(createPack));
      const { unmount } = await openEditor("/packs/new");
      await saveTitle("Kitchen Lab");
      type("Pack title", "Typed since");
      leaveRoomFor(200);
      await answer(document("new-1", "version-1"));
      type("Pack title", "Typed later");
      unmount();
      const key = packDraftKey(user.id, "new-1");
      expect(storedDrafts()).toEqual([key]);
      expect(readStoredDraft(key)).toMatchObject({ pack: { title: "Typed later" } });
    });

    it("doesn't replace what another page has begun on the pack just made", async () => {
      const { answer } = hold(vi.mocked(createPack));
      const { unmount } = await openEditor("/packs/new");
      await saveTitle("Kitchen Lab");
      type("Pack title", "Typed since");
      unmount();
      const key = packDraftKey(user.id, "new-1");
      draftOfAnotherPage(key, "Typed there", "version-1");
      await answer(document("new-1", "version-1"));
      expect(readStoredDraft(key)).toMatchObject({ pack: { title: "Typed there" } });
      expect(readStoredDraft(newDraftKey)).toMatchObject({ pack: { title: "Typed since" } });
    });

    it("offers all of it when the server refused the save", async () => {
      const { refuse } = hold(vi.mocked(createPack));
      const { unmount } = await openEditor("/packs/new");
      await saveTitle("Kitchen Lab");
      unmount();
      await openEditor("/packs/new");
      await refuse(new ApiError(409, "conflict", "An account can save at most 50 packs."));
      await click("Restore");
      expect(field("Pack title")).toHaveValue("Kitchen Lab");
    });

    it("keeps an edit that was undone meanwhile: the server has it now", async () => {
      const { answer } = hold(vi.mocked(updatePack));
      const { unmount } = await openEditor();
      await saveTitle("Second thoughts");
      type("Pack title", "Stored pack"); // as it was
      unmount();
      await answer(document("p1", "version-2"));
      vi.mocked(getPack).mockResolvedValue(document("p1", "version-2", "Second thoughts"));
      await openEditor();
      await click("Restore");
      expect(field("Pack title")).toHaveValue("Stored pack");
      expect(saveStatus()).toHaveTextContent("Unsaved changes");
      expect(screen.queryByRole("alert")).toBeNull();
    });

    describe("of a copy", () => {
      const copyDraftKey = packDraftKey(user.id, "copy");

      /** Somebody changed the pack elsewhere, so the author's version goes into a second one. */
      async function saveAsNewPack() {
        vi.mocked(updatePack).mockRejectedValueOnce(new ApiError(409, "conflict", "Changed."));
        const copy = hold(vi.mocked(createPack));
        const { unmount } = await openEditor();
        await saveTitle("My version");
        await click("Save as a new pack");
        return { ...copy, unmount };
      }

      it("leaves no draft when everything was saved", async () => {
        const { answer, unmount } = await saveAsNewPack();
        unmount();
        await answer(document("copy", "version-1"));
        expect(storedDrafts()).toEqual([]);
      });

      it("takes what was typed since to the copy, and not to the pack it came from", async () => {
        const { answer, unmount } = await saveAsNewPack();
        await click(/^Topic 1 for 200/);
        type("Clue", "Typed since");
        unmount();
        await openEditor();
        expect(screen.getByText("Opening pack")).toBeVisible();
        await answer(document("copy", "version-1"));
        expect(screen.queryByRole("dialog")).toBeNull();
        await click(/^Topic 1 for 200/);
        expect(field("Clue")).toHaveValue("Prompt 1.1");
        type("Clue", "For the first pack");
        expect(readStoredDraft(draftKey)?.pack.categories[0].clues[0].prompt).toBe(
          "For the first pack",
        );
        const copy = readStoredDraft(copyDraftKey);
        expect(copy).toMatchObject({
          pack: { title: "My version (copy)" },
          baseUpdatedAt: "version-1",
        });
        expect(copy?.pack.categories[0].clues[0].prompt).toBe("Typed since");
      });

      it("doesn't touch what another page has stored for the first pack since", async () => {
        const { answer, unmount } = await saveAsNewPack();
        unmount();
        draftOfAnotherPage(draftKey, "For the first pack", "version-2");
        await answer(document("copy", "version-1"));
        expect(readStoredDraft(draftKey)).toMatchObject({ pack: { title: "For the first pack" } });
        expect(readStoredDraft(copyDraftKey)).toBeNull();
      });

      it("doesn't replace what another page has begun on the copy", async () => {
        const { answer, unmount } = await saveAsNewPack();
        type("Pack title", "Typed since");
        unmount();
        draftOfAnotherPage(copyDraftKey, "Typed there", "version-1");
        await answer(document("copy", "version-1"));
        expect(readStoredDraft(copyDraftKey)).toMatchObject({ pack: { title: "Typed there" } });
        expect(readStoredDraft(draftKey)).toMatchObject({ pack: { title: "Typed since" } });
      });

      it("leaves the pack its title when the server refused the copy", async () => {
        const { refuse, unmount } = await saveAsNewPack();
        unmount();
        await refuse(new ApiError(409, "conflict", "An account can save at most 50 packs."));
        expect(readStoredDraft(draftKey)).toMatchObject({ pack: { title: "My version" } });
        expect(readStoredDraft(copyDraftKey)).toBeNull();
      });
    });
  });

  describe("woken up by the browser's Back", () => {
    it("starts over with what is there by now", async () => {
      await openEditor();
      type("Pack title", "Typed here");
      draftOfAnotherPage(draftKey, "Typed there", "version-2");
      vi.mocked(getPack).mockResolvedValue(document("p1", "version-2", "Saved there"));
      await wakeUp();
      await click("Restore");
      expect(field("Pack title")).toHaveValue("Typed there");
      expect(screen.queryByRole("alert")).toBeNull();
      expect(getSession).toHaveBeenCalledTimes(2); // Somebody else can be signed in by now.
    });

    it("leaves the draft of another page alone when a save from before is answered", async () => {
      const { promise, resolve } = Promise.withResolvers<PackDocument>();
      vi.mocked(updatePack).mockReturnValueOnce(promise);
      await openEditor();
      await saveTitle("Sent");
      draftOfAnotherPage(draftKey, "Typed there", "version-1");
      const before = sessionStorage.getItem(draftKey);
      await wakeUp();
      expect(screen.getByText("Opening pack")).toBeVisible();
      vi.mocked(getPack).mockResolvedValue(document("p1", "version-2", "Sent"));
      await act(async () => resolve(document("p1", "version-2")));
      expect(sessionStorage.getItem(draftKey)).toBe(before);
      await click("Restore");
      expect(field("Pack title")).toHaveValue("Typed there");
      expect(screen.getByRole("alert")).toHaveTextContent("This pack changed elsewhere");
    });

    it("goes on as it is when it was never left", async () => {
      await openEditor();
      type("Pack title", "Typed here");
      await wakeUp(false);
      expect(field("Pack title")).toHaveValue("Typed here");
      expect(getSession).toHaveBeenCalledTimes(1);
    });
  });

  describe("after a save that nobody here got an answer to", () => {
    /** Another page of the tab sent it, and is gone. The pack may get it yet. */
    const saveElsewhere = () => noteSave(draftKey, "version-1");
    const isUnsaved = () => {
      expect(saveStatus()).toHaveTextContent("Unsaved changes");
      expect(button("Save")).toBeEnabled();
    };

    it("is unsaved until the next save, even if nothing looks different", async () => {
      saveElsewhere();
      const { unmount } = await openEditor();
      expect(screen.queryByRole("dialog")).toBeNull();
      isUnsaved();
      await click("Save");
      expect(updatePack).toHaveBeenCalledTimes(1);
      expect(saveStatus()).toHaveTextContent(/^Saved$/);
      unmount();
      vi.mocked(getPack).mockResolvedValue(document("p1", "version-2"));
      await openEditor();
      expect(saveStatus()).toHaveTextContent(/^Saved$/);
    });

    it("keeps an edit that was taken back by hand", async () => {
      saveElsewhere();
      draftOfAnotherPage(draftKey, "Second thoughts", "version-1");
      const { unmount } = await openEditor();
      await click("Restore");
      type("Pack title", "Stored pack"); // as it was
      isUnsaved();
      unmount();
      // That save has got there by now.
      vi.mocked(getPack).mockResolvedValue(document("p1", "version-2", "Second thoughts"));
      await openEditor();
      await click("Restore");
      expect(field("Pack title")).toHaveValue("Stored pack");
    });

    it("is unsaved after the draft was discarded", async () => {
      saveElsewhere();
      draftOfAnotherPage(draftKey, "Second thoughts", "version-1");
      await openEditor();
      await click("Discard");
      expect(field("Pack title")).toHaveValue("Stored pack");
      isUnsaved();
    });

    it("is unsaved after an older draft was restored and then discarded", async () => {
      saveElsewhere();
      draftOfAnotherPage(draftKey, "Second thoughts", "version-0");
      await openEditor();
      await click("Restore");
      await discardRestored();
      expect(field("Pack title")).toHaveValue("Stored pack");
      isUnsaved();
    });

    it("is unsaved on the next visit when that save failed", async () => {
      vi.mocked(updatePack).mockRejectedValueOnce(new TypeError("Failed to fetch"));
      const { unmount } = await openEditor();
      await saveTitle("Second thoughts");
      type("Pack title", "Stored pack"); // as it was
      unmount();
      await openEditor();
      expect(screen.queryByRole("dialog")).toBeNull();
      isUnsaved();
    });

    it("is saved once the pack has another version", async () => {
      saveElsewhere();
      vi.mocked(getPack).mockResolvedValue(document("p1", "version-2"));
      await openEditor();
      expect(saveStatus()).toHaveTextContent(/^Saved$/);
    });
  });

  it("is saved when a restored edit is taken back, and none was ever sent", async () => {
    const { unmount } = await openEditor();
    type("Pack title", "Second thoughts");
    unmount();
    await openEditor();
    await click("Restore");
    type("Pack title", "Stored pack"); // as it was
    expect(saveStatus()).toHaveTextContent(/^Saved$/);
    expect(storedDrafts()).toEqual([]);
  });

  describe("a pack that was deleted elsewhere", () => {
    const isGone = new ApiError(404, "notFound", "That pack does not exist.");

    it("can be saved as a new one, with every edit", async () => {
      vi.mocked(updatePack).mockRejectedValue(isGone);
      vi.mocked(createPack).mockResolvedValue(document("new-1", "version-1"));
      await openEditor();
      await saveTitle("My version");
      expect(screen.getByRole("alert")).toHaveTextContent("This pack has been deleted.");
      await click("Save as a new pack");
      expect(createPack).toHaveBeenCalledExactlyOnceWith(
        csrfToken,
        expect.objectContaining({ title: "My version" }), // not a copy: it's the only one
      );
      expect(window.location.pathname).toBe("/packs/new-1");
      expect(saveStatus()).toHaveTextContent(/^Saved$/);
      expect(storedDrafts()).toEqual([]);
    });

    it("still offers the edits left in this tab, for a new pack", async () => {
      const { unmount } = await openEditor();
      type("Pack title", "My draft");
      unmount();
      vi.mocked(getPack).mockRejectedValue(isGone);
      vi.mocked(createPack).mockResolvedValue(document("new-1", "version-1"));
      await openEditor();
      await click("Restore");
      expect(field("Pack title")).toHaveValue("My draft");
      expect(screen.queryByRole("alert")).toBeNull();
      await click("Save");
      expect(createPack).toHaveBeenCalledTimes(1);
      expect(updatePack).not.toHaveBeenCalled();
      expect(window.location.pathname).toBe("/packs/new-1");
      expect(storedDrafts()).toEqual([]);
    });

    it("says so when there are none", async () => {
      vi.mocked(getPack).mockRejectedValue(isGone);
      await openEditor();
      expect(screen.getByRole("heading", { name: "Can’t open this pack" })).toBeVisible();
      expect(screen.getByText("That pack does not exist.")).toBeVisible();
    });
  });

  it("starts a game with the pack", async () => {
    vi.mocked(createRoom).mockResolvedValue({ code: "BCDFG" });
    await openEditor();
    await click("Host a game");
    expect(createRoom).toHaveBeenCalledExactlyOnceWith(csrfToken, { packId: "p1" });
    expect(push).toHaveBeenCalledExactlyOnceWith("/host/BCDFG");
  });

  it("starts none when the author went Back during the save before it", async () => {
    const { promise, resolve } = Promise.withResolvers<PackDocument>();
    vi.mocked(updatePack).mockReturnValueOnce(promise);
    const { unmount } = await openEditor();
    type("Pack title", "Renamed");
    await click("Host a game");
    unmount();
    await act(async () => resolve(document("p1", "version-2")));
    expect(createRoom).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });

  it("doesn't open the lobby when the author went Back before that was made", async () => {
    const { promise, resolve } = Promise.withResolvers<{ code: string }>();
    vi.mocked(createRoom).mockReturnValueOnce(promise);
    const { unmount } = await openEditor();
    await click("Host a game");
    unmount();
    await act(async () => resolve({ code: "BCDFG" }));
    expect(createRoom).toHaveBeenCalledTimes(1);
    expect(push).not.toHaveBeenCalled();
  });

  describe("opened from a lobby", () => {
    async function goBack({ canClose }: { canClose: boolean }) {
      window.history.replaceState(null, "", "/packs/p1?room=BCDFG");
      const close = vi.spyOn(window, "close").mockImplementation(() => {});
      vi.stubGlobal("closed", canClose);
      await openEditor();
      await click("Back to the lobby");
      expect(close).toHaveBeenCalledTimes(1);
      expect(createRoom).not.toHaveBeenCalled();
    }

    it("closes its tab: the lobby is still open in the other one", async () => {
      await goBack({ canClose: true });
      expect(push).not.toHaveBeenCalled();
    });

    it("opens the lobby here when the browser won't close the tab", async () => {
      await goBack({ canClose: false });
      expect(push).toHaveBeenCalledExactlyOnceWith("/host/BCDFG");
    });

    it("still knows the lobby after the edits went into a new pack", async () => {
      vi.mocked(updatePack).mockRejectedValue(new ApiError(409, "conflict", "Changed."));
      vi.mocked(createPack).mockResolvedValue(document("copy", "version-1"));
      window.history.replaceState(null, "", "/packs/p1?room=BCDFG");
      await openEditor();
      await saveTitle("My version");
      await click("Save as a new pack");
      expect(window.location.pathname + window.location.search).toBe("/packs/copy?room=BCDFG");
    });

    it("needs a real room code for that", async () => {
      window.history.replaceState(null, "", "/packs/p1?room=../packs");
      await openEditor();
      expect(button("Host a game")).toBeEnabled();
    });

    it.each([
      ["/packs/p1?room=BCDFG", "/packs/p1?room=BCDFG"],
      ["/packs/p1?room=../packs", "/packs/p1"],
    ])("comes back to it after signing in: %s", async (path, returnTo) => {
      vi.mocked(getSession).mockResolvedValue(SESSION_SIGNED_OUT);
      window.history.replaceState(null, "", path);
      await openEditor();
      expect(screen.getByRole("link", { name: /Sign in/ })).toHaveAttribute(
        "href",
        `/api/auth/login?return_to=${encodeURIComponent(returnTo)}`,
      );
    });
  });

  async function discardRestored() {
    await click("Discard draft");
    const confirm = screen.getByRole("dialog", { name: "Discard your unsaved draft?" });
    fireEvent.click(within(confirm).getByRole("button", { name: "Discard draft" }));
  }

  /** Edits in one visit, then comes back after somebody saved the pack elsewhere. */
  async function returnToChangedPack() {
    const { unmount } = await openEditor();
    type("Pack title", "My draft");
    unmount();
    vi.mocked(getPack).mockResolvedValue(document("p1", "version-2", "Edited elsewhere"));
    await openEditor();
    await click("Restore");
  }

  it("doesn't save a recovered draft over a newer version", async () => {
    await returnToChangedPack();
    type("Pack title", "My recovered draft");
    expect(screen.getByRole("alert")).toHaveTextContent("This pack changed elsewhere");
    await click("Save");
    expect(updatePack).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(draftKey)).toContain("version-1");

    await discardRestored();
    expect(field("Pack title")).toHaveValue("Edited elsewhere");
    expect(sessionStorage.getItem(draftKey)).toBeNull();
    await saveTitle("Fresh edit");
    expect(updatePack).toHaveBeenCalledExactlyOnceWith(
      csrfToken,
      "p1",
      expect.objectContaining({ title: "Fresh edit" }),
      "version-2",
    );
  });

  it("can save a recovered draft beside the newer version", async () => {
    vi.mocked(createPack).mockResolvedValue(document("copy", "version-1"));
    await returnToChangedPack();
    await click("Save as a new pack");
    expect(createPack).toHaveBeenCalledExactlyOnceWith(
      csrfToken,
      expect.objectContaining({ title: "My draft (copy)" }),
    );
    expect(updatePack).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(draftKey)).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    await saveTitle("Going on");
    expect(vi.mocked(updatePack).mock.calls[0].slice(1)).toEqual([
      "copy",
      expect.objectContaining({ title: "Going on" }),
      "version-1",
    ]);
  });

  it("recovers a draft from before revisions were kept, without saving over the pack", async () => {
    sessionStorage.setItem(draftKey, JSON.stringify({ ...writtenPack(), title: "Legacy draft" }));
    await openEditor();
    await click("Restore");
    expect(field("Pack title")).toHaveValue("Legacy draft");
    expect(screen.getByRole("alert")).toHaveTextContent("saved version");
    await click("Save");
    expect(updatePack).not.toHaveBeenCalled();
    type("Pack title", "Edited legacy draft");
    expect(sessionStorage.getItem(draftKey)).toContain("Edited legacy draft");
  });

  it("saves a recovered draft when its revision still matches", async () => {
    const { unmount } = await openEditor();
    type("Pack title", "My draft");
    unmount();
    await openEditor();
    await click("Restore");
    await saveTitle("My recovered draft");
    expect(updatePack).toHaveBeenCalledExactlyOnceWith(
      csrfToken,
      "p1",
      expect.objectContaining({ title: "My recovered draft" }),
      "version-1",
    );
    expect(sessionStorage.getItem(draftKey)).toBeNull();
  });
});

describe("pack list route", () => {
  const mine: PackSummary = {
    id: "p1",
    title: "Owner's pack",
    source: "mine",
    rounds: [{ categories: 1, cluesPerCategory: 5 }],
    toGo: 0,
    updatedAt: "2026-11-18T00:00:00.000Z",
    description: null,
  };
  const unfinished: PackSummary = { ...mine, id: "p2", title: "", toGo: 12 };
  const builtIn: PackSummary = {
    ...mine,
    id: "built-in",
    title: "Built-in sample",
    source: "builtIn",
    updatedAt: null,
  };

  const openList = () => act(async () => render(<PacksRoute />));
  const card = (title: string) => {
    const item = screen.getByRole("heading", { name: title }).closest("li");
    if (!item) throw new Error(`No card for ${title}`);
    return within(item);
  };
  const press = (title: string, name: string) =>
    act(async () => fireEvent.click(card(title).getByRole("button", { name })));
  async function confirmDelete() {
    const dialog = within(screen.getByRole("dialog"));
    await act(async () => fireEvent.click(dialog.getByRole("button", { name: "Delete pack" })));
  }

  /** jsdom's files can't read themselves, so the text comes from here. */
  async function chooseFile(content: unknown, isRead = Promise.resolve()) {
    const input = window.document.querySelector('input[type="file"]');
    if (!input) throw new Error("No file input");
    const file = Object.assign(new File([], "friday.json"), {
      text: async () => {
        await isRead;
        return JSON.stringify(content);
      },
    });
    await act(async () => fireEvent.change(input, { target: { files: [file] } }));
  }

  beforeEach(() => {
    vi.mocked(listPacks).mockResolvedValue([builtIn, mine, unfinished]);
  });

  it("opens an own pack in the editor, and a copy of a built-in one", async () => {
    vi.mocked(duplicatePack).mockResolvedValue(document("copy", "version-1"));
    await openList();
    expect(screen.getByRole("link", { name: "New pack" })).toHaveAttribute("href", "/packs/new");
    expect(card(mine.title).getByRole("link", { name: "Edit" })).toHaveAttribute(
      "href",
      "/packs/p1",
    );
    const sample = card(builtIn.title);
    expect(sample.queryByRole("link", { name: "Edit" })).toBeNull();
    expect(sample.queryByRole("button", { name: "Delete" })).toBeNull();
    await act(async () =>
      fireEvent.click(sample.getByRole("button", { name: "Copy to my packs" })),
    );
    expect(duplicatePack).toHaveBeenCalledExactlyOnceWith(csrfToken, builtIn.id);
    expect(push).toHaveBeenCalledExactlyOnceWith("/packs/copy");
  });

  it("waits for a save that its author didn't wait for, so it has that pack", async () => {
    const { promise, resolve } = Promise.withResolvers<PackDocument>();
    vi.mocked(createPack).mockReturnValueOnce(promise);
    address.path = "/packs/new";
    const { unmount } = await act(async () => render(<PackEditorRoute />));
    await saveTitle("Kitchen Lab");
    unmount();
    await openList();
    expect(screen.getByText("Loading packs")).toBeVisible();
    expect(listPacks).not.toHaveBeenCalled();
    await act(async () => resolve(document("new-1", "version-1")));
    expect(listPacks).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("heading", { name: mine.title })).toBeVisible();
  });

  it.each([
    ["an import", vi.mocked(createPack), () => chooseFile(writtenPack())],
    ["a copy", vi.mocked(duplicatePack), () => press(mine.title, "Copy")],
    [
      "a deletion",
      vi.mocked(deletePack),
      async () => {
        await press(mine.title, "Delete");
        await confirmDelete();
      },
    ],
  ])("waits in the same way for %s", async (_what, change, start) => {
    const { promise, resolve } = Promise.withResolvers<never>();
    change.mockReturnValueOnce(promise);
    const { unmount } = await openList();
    await start();
    expect(change).toHaveBeenCalledTimes(1);
    unmount();
    await openList();
    expect(screen.getByText("Loading packs")).toBeVisible();
    expect(listPacks).toHaveBeenCalledTimes(1);
    await act(async () => resolve(document("new-1", "version-1") as never));
    expect(listPacks).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("heading", { name: builtIn.title })).toBeVisible();
    expect(push).not.toHaveBeenCalled();
  });

  it.each([
    ["the first", 0, 1],
    ["the second", 1, 0],
  ])("goes on waiting when %s of two is answered", async (_what, first, second) => {
    const answers = [
      Promise.withResolvers<PackDocument>(),
      Promise.withResolvers<PackDocument>(),
    ] as const;
    vi.mocked(duplicatePack).mockReturnValueOnce(answers[0].promise);
    vi.mocked(createPack).mockReturnValueOnce(answers[1].promise);
    address.path = "/packs/new";
    const list = await openList();
    const page = await act(async () => render(<PackEditorRoute />));
    await press(mine.title, "Copy");
    await saveTitle("Kitchen Lab");
    list.unmount();
    page.unmount();
    vi.mocked(listPacks).mockClear();
    await act(async () => answers[first].resolve(document("a", "version-1")));
    await openList();
    expect(screen.getByText("Loading packs")).toBeVisible();
    await act(async () => answers[second].resolve(document("b", "version-1")));
    expect(listPacks).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("heading", { name: mine.title })).toBeVisible();
  });

  it("imports nothing when its page was left before the file was read", async () => {
    const { promise, resolve } = Promise.withResolvers<void>();
    const { unmount } = await openList();
    await chooseFile(writtenPack(), promise);
    unmount();
    await act(async () => resolve());
    expect(createPack).not.toHaveBeenCalled();
  });

  it("loads again when the browser's Back wakes it up", async () => {
    await openList();
    vi.mocked(listPacks).mockResolvedValue([builtIn]);
    await wakeUp();
    expect(screen.queryByRole("heading", { name: mine.title })).toBeNull();
    expect(screen.getByRole("heading", { name: builtIn.title })).toBeVisible();
  });

  it("opens no lobby after its page is left", async () => {
    const { promise, resolve } = Promise.withResolvers<{ code: string }>();
    vi.mocked(createRoom).mockReturnValueOnce(promise);
    const { unmount } = await openList();
    fireEvent.click(card(mine.title).getByRole("button", { name: "Host a game" }));
    unmount();
    await act(async () => resolve({ code: "BCDFG" }));
    expect(push).not.toHaveBeenCalled();
  });

  it("starts a game with any finished pack", async () => {
    vi.mocked(createRoom).mockResolvedValue({ code: "BCDFG" });
    await openList();
    expect(card(mine.title).getByText("1 round · 5 clues")).toBeVisible();
    const waiting = card("Untitled pack");
    expect(waiting.getByText("12 to go")).toBeVisible();
    expect(waiting.queryByText(/clues/)).toBeNull(); // the size of half a pack says nothing
    expect(waiting.queryByRole("button", { name: "Host a game" })).toBeNull();

    expect(card(builtIn.title).getByRole("button", { name: "Host a game" })).toBeEnabled();
    const host = card(mine.title).getByRole("button", { name: "Host a game" });
    await act(async () => fireEvent.click(host));
    expect(createRoom).toHaveBeenCalledExactlyOnceWith(csrfToken, { packId: "p1" });
    expect(push).toHaveBeenCalledExactlyOnceWith("/host/BCDFG");
    // The lobby is about to open, so a second click can't make a second game.
    expect(host).toBeDisabled();
  });

  it("downloads an own pack as a file, finished or not", async () => {
    vi.mocked(getPack).mockResolvedValue(document("p1", "version-1", "Owner's pack"));
    const names: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      names.push(this.download);
    });
    // jsdom has no object URLs.
    vi.stubGlobal(
      "URL",
      Object.assign(URL, { createObjectURL: () => "blob:pack", revokeObjectURL: () => {} }),
    );
    await openList();
    expect(card("Untitled pack").getByRole("button", { name: "Export" })).toBeEnabled();
    expect(card(builtIn.title).queryByRole("button", { name: "Export" })).toBeNull();
    const exportIt = card(mine.title).getByRole("button", { name: "Export" });
    await act(async () => fireEvent.click(exportIt));
    expect(getPack).toHaveBeenCalledExactlyOnceWith("p1");
    expect(names).toEqual(["owner-s-pack.json"]);
    expect(exportIt).toBeEnabled();
  });

  it("says why a game couldn't start, and offers it again", async () => {
    const message = "You already have 3 open rooms.";
    vi.mocked(createRoom).mockRejectedValue(new ApiError(409, "conflict", message));
    await openList();
    const host = card(mine.title).getByRole("button", { name: "Host a game" });
    await act(async () => fireEvent.click(host));
    expect(screen.getByText(message)).toBeVisible();
    expect(push).not.toHaveBeenCalled();
    expect(host).toBeEnabled();
  });

  it("takes an owned pack off the list once the host confirms and the server has deleted it", async () => {
    vi.mocked(deletePack).mockResolvedValue(undefined);
    await openList();
    await press(mine.title, "Delete");
    expect(screen.getByRole("dialog", { name: "Delete “Owner's pack”?" })).toBeVisible();
    expect(deletePack).not.toHaveBeenCalled();
    await confirmDelete();
    expect(deletePack).toHaveBeenCalledExactlyOnceWith(csrfToken, mine.id);
    expect(screen.queryByRole("heading", { name: mine.title })).toBeNull();
    expect(card(builtIn.title).getByRole("button", { name: "Host a game" })).toBeEnabled();
    expect(screen.getByRole("heading", { name: "My packs" })).toHaveFocus();
  });

  describe("importing a file", () => {
    async function importFile(content: unknown) {
      await openList();
      await chooseFile(content);
    }

    it("makes a new pack of it, finished or not, and opens that", async () => {
      vi.mocked(createPack).mockResolvedValue(document("new-1", "version-1"));
      const pack = writtenPack(2);
      pack.categories[1].clues[3].answer = "";
      await importFile(pack);
      expect(createPack).toHaveBeenCalledExactlyOnceWith(csrfToken, pack);
      expect(push).toHaveBeenCalledExactlyOnceWith("/packs/new-1");
      // The editor is about to open, so a second click can't make a second pack.
      expect(screen.getByRole("button", { name: "Import JSON" })).toBeDisabled();
    });

    it("calls it a copy when the author has one of that name", async () => {
      vi.mocked(createPack).mockResolvedValue(document("new-1", "version-1"));
      await importFile({ ...writtenPack(), title: mine.title });
      expect(createPack).toHaveBeenCalledExactlyOnceWith(
        csrfToken,
        expect.objectContaining({ title: "Owner's pack (copy)" }),
      );
    });

    it("says what is wrong when the file isn't a pack", async () => {
      await importFile({ title: "Not a pack" });
      expect(
        screen.getByText("Couldn’t import friday.json. It isn’t a question pack."),
      ).toBeVisible();
      expect(createPack).not.toHaveBeenCalled();
      expect(screen.getByRole("button", { name: "Import JSON" })).toBeEnabled();
    });

    it("asks before it leaves out a picture that isn't stored any more", async () => {
      const refusal = new ApiError(400, "invalidPack", "The pack is invalid.", [
        { path: "categories[0].clues[0].picture", message: "Not stored any more." },
      ]);
      vi.mocked(createPack)
        .mockRejectedValueOnce(refusal)
        .mockRejectedValueOnce(refusal)
        .mockResolvedValueOnce(document("new-1", "version-1"));
      const pack: QuestionPack = writtenPack();
      pack.categories[0].clues[0].picture = {
        id: `pic_${"a".repeat(43)}` as PictureId,
        alt: "A barn",
      };
      await importFile(pack);
      const question = () => screen.getByRole("dialog", { name: "Import without 1 picture?" });
      expect(question()).toHaveTextContent("Not found: Topic 1 for 200");
      fireEvent.click(within(question()).getByRole("button", { name: "Cancel" }));
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(screen.getByRole("heading", { name: "My packs" })).toHaveFocus();

      await chooseFile(pack);
      expect(push).not.toHaveBeenCalled();
      await act(async () =>
        fireEvent.click(within(question()).getByRole("button", { name: "Import" })),
      );
      expect(createPack).toHaveBeenLastCalledWith(csrfToken, writtenPack());
      expect(push).toHaveBeenCalledExactlyOnceWith("/packs/new-1");
    });

    it("says why the server refused it", async () => {
      const message = "An account can save at most 50 packs. Delete a pack first.";
      vi.mocked(createPack).mockRejectedValue(new ApiError(409, "conflict", message));
      await importFile(writtenPack());
      expect(screen.getByText(message)).toBeVisible();
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(push).not.toHaveBeenCalled();
    });
  });
});
