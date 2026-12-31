// @vitest-environment jsdom
import { act, createEvent, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { validateQuestionPack } from "@/features/content";
import {
  button,
  click,
  editor,
  field,
  press,
  saveMock,
  saveStatus,
  type,
} from "@/test/pack-editor";
import { olderPack, writtenPack } from "@/test/packs";
import { packDraftKey, readStoredDraft } from "./pack-autosave";
import { blankPack } from "./pack-draft";

/** What is in the way of saving, above the board. It can be out of view, so the page goes there. */
const trouble = () => document.getElementById("ed-trouble");
const dialog = () => screen.queryByRole("dialog");
const openClue = () => click(/^Topic 1 for 200/);
/** Whether the browser would ask before it closes the tab. */
const isTabGuarded = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));

describe("saving", () => {
  it("saves an unfinished pack, and keeps it open to go on with", async () => {
    const onSave = saveMock();
    render(editor({ initial: blankPack(), storedId: null, onSave }));
    expect(saveStatus()).toBeEmptyDOMElement();
    expect(button("Save")).toBeDisabled();
    type("Pack title", "Some day");
    expect(saveStatus()).toHaveTextContent("Unsaved changes");
    await click("Save");
    expect(onSave).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        title: "Some day",
        dimensions: [{ categories: 6, cluesPerCategory: 5 }],
      }),
      undefined, // no new title: it isn't a copy
    );
    expect(button("Save")).toBeDisabled();
    expect(field("Pack title")).toHaveValue("Some day");
  });

  it("saves with Ctrl+S or Cmd+S, wherever the cursor is", async () => {
    const onSave = saveMock();
    render(editor({ onSave }));
    type("Pack title", "First");
    const event = createEvent.keyDown(document.body, { key: "s", ctrlKey: true });
    await act(async () => fireEvent(document.body, event));
    expect(event.defaultPrevented).toBe(true);
    type("Pack title", "Second");
    await openClue();
    await act(async () => fireEvent.keyDown(field("Clue"), { key: "s", metaKey: true }));
    expect(onSave.mock.calls.map(([{ title }]) => title)).toEqual(["First", "Second"]);
    // A plain s is a letter, and with nothing to save the shortcut does nothing.
    await act(async () => fireEvent.keyDown(field("Clue"), { key: "s" }));
    await act(async () => fireEvent.keyDown(field("Clue"), { key: "s", ctrlKey: true }));
    expect(onSave).toHaveBeenCalledTimes(2);
  });

  it("lets the author go on while it saves, and doesn't call that saved", async () => {
    const { promise, resolve } = Promise.withResolvers<string>();
    const onSave = saveMock().mockReturnValueOnce(promise);
    render(editor({ onSave }));
    type("Pack title", "Sent");
    await click("Save");
    expect(saveStatus()).toHaveTextContent("Saving…");
    expect(button("Saving…")).toBeDisabled();
    type("Pack title", "Typed since");
    await act(async () => resolve("p1"));
    expect(field("Pack title")).toHaveValue("Typed since");
    expect(saveStatus()).toHaveTextContent("Unsaved changes");
    await click("Save");
    expect(onSave.mock.calls[1][0].title).toBe("Typed since");
    expect(saveStatus()).toHaveTextContent(/^Saved$/);
    expect(button("Saved")).toBeDisabled();
  });

  it("says why a save failed, and offers it again", async () => {
    const onSave = saveMock().mockRejectedValueOnce(new Error("The server is on a break."));
    render(editor({ onSave }));
    type("Pack title", "Renamed");
    await click("Save");
    expect(screen.getByText("The server is on a break.")).toBeVisible();
    expect(saveStatus()).toHaveTextContent("Unsaved changes");
    expect(button("Save")).toBeEnabled();
  });

  it("says it in the clue that is open, which covers everything else", async () => {
    const onSave = saveMock().mockRejectedValueOnce(new Error("The server is on a break."));
    render(editor({ onSave }));
    await openClue();
    type("Clue", "Rewritten");
    await act(async () => press("s", { ctrlKey: true }));
    expect(dialog()).toContainElement(screen.getByText("The server is on a break."));
    await act(async () => press("s", { ctrlKey: true }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(saveStatus()).toHaveTextContent(/^Saved$/);
    expect(field("Clue")).toHaveFocus();
  });

  it("lists what the server refuses, with a way to each place", async () => {
    const message = "This picture isn't in your account any more. Add it again.";
    const onSave = saveMock().mockRejectedValueOnce(
      Object.assign(new Error("Fix the pack."), {
        validationErrors: [
          { path: "categories[0].clues[2].picture", message },
          { path: "categories[0].finalClue.answer", message: "Expected a non-empty string." },
          { path: "title", message: "Title is already used by another pack." },
        ],
      }),
    );
    render(editor({ onSave }));
    type("Pack title", "Renamed");
    await click("Save");
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("3 problems to fix");
    expect(alert).toHaveTextContent("Topic 1, final clue: Can’t be empty.");
    expect(alert).toHaveTextContent("Pack: Title is already used by another pack.");
    expect(trouble()).toContainElement(alert);
    expect(trouble()).toHaveFocus();

    fireEvent.click(within(alert).getByRole("button", { name: "Topic 1 for 600" }));
    expect(dialog()).toHaveAccessibleName("Topic 1 for 600");
    expect(field("Clue")).toHaveFocus();
    const saysSo = expect.stringContaining(message);
    expect(field("Clue")).toHaveAccessibleDescription(saysSo);
    await click("Next clue"); // Nothing is wrong with that one.
    expect(field("Clue")).not.toHaveAccessibleDescription(saysSo);
    await click("Done");
    fireEvent.click(within(alert).getByRole("button", { name: "Topic 1, final clue" }));
    expect(screen.getByRole("tab", { name: "Final" })).toHaveAttribute("aria-selected", "true");
    expect(dialog()).toHaveAccessibleName("Topic 1, final clue");
    await click("Done");
    fireEvent.click(within(alert).getByRole("button", { name: "Pack" }));
    expect(field("Pack title")).toHaveFocus();
  });
});

describe("hosting from the editor", () => {
  const hostMock = () => vi.fn<(id: string) => Promise<void>>(async () => {});

  it("starts a game with a finished pack", async () => {
    const onHost = hostMock();
    render(editor({ onHost }));
    await click("Host a game");
    expect(onHost).toHaveBeenCalledExactlyOnceWith("p1");
    // The lobby is about to open, so a second click can't make a second game.
    expect(button("Host a game")).toBeDisabled();
  });

  it("saves first when there are changes", async () => {
    const onHost = hostMock();
    const onSave = saveMock().mockResolvedValue("new-id");
    render(editor({ storedId: null, onHost, onSave }));
    expect(button("Host a game")).toBeDisabled();
    type("Pack title", "Renamed");
    await click("Host a game");
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onHost).toHaveBeenCalledExactlyOnceWith("new-id");
  });

  it("starts nothing when the save fails", async () => {
    const onHost = hostMock();
    render(editor({ onHost, onSave: saveMock().mockRejectedValue(new Error("Nope.")) }));
    type("Pack title", "Renamed");
    await click("Host a game");
    expect(screen.getByText("Nope.")).toBeVisible();
    expect(onHost).not.toHaveBeenCalled();
  });

  it("says why a game couldn't start, and offers it again", async () => {
    const onHost = hostMock().mockRejectedValue(new Error("You already have 3 open rooms."));
    render(editor({ onHost }));
    await click("Host a game");
    expect(screen.getByText("You already have 3 open rooms.")).toBeVisible();
    expect(button("Host a game")).toBeEnabled();
  });

  it("isn't offered while something is missing", async () => {
    render(editor());
    await openClue();
    type("Answer", "");
    expect(screen.queryByRole("button", { name: "Host a game" })).toBeNull();
  });

  it("goes back to the lobby it was opened from instead, with everything saved", async () => {
    let isAsking: boolean | null = null;
    const onHost = hostMock().mockImplementation(async () => {
      isAsking = isTabGuarded();
    });
    const onSave = saveMock();
    render(editor({ isForLobby: true, onHost, onSave }));
    expect(screen.queryByRole("button", { name: "Host a game" })).toBeNull();
    expect(screen.queryByRole("link")).toBeNull(); // The packs aren't where this came from.
    type("Pack title", "Renamed");
    await act(async () => {
      fireEvent.click(button("Back to the lobby"));
      // Until this is over nothing is drawn by itself. A browser may not get to it in time either.
      await new Promise((resolve) => setTimeout(resolve));
    });
    expect(onSave.mock.calls[0][0].title).toBe("Renamed");
    expect(onHost).toHaveBeenCalledExactlyOnceWith("p1");
    expect(isAsking).toBe(false); // That closes the tab.
  });

  it("goes back to the lobby from an unfinished pack too, which waits until it's complete", async () => {
    const onHost = hostMock();
    const onSave = saveMock();
    render(editor({ isForLobby: true, onHost, onSave }));
    await openClue();
    type("Answer", "");
    expect(button(/^1 to go/)).toBeInTheDocument();
    await click("Back to the lobby");
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onHost).toHaveBeenCalledExactlyOnceWith("p1");
  });

  it("doesn't bring back what was removed while it is on the way out", async () => {
    const { promise, reject } = Promise.withResolvers<string>();
    render(editor({ initial: writtenPack(2), onSave: saveMock().mockReturnValueOnce(promise) }));
    const names = () => screen.getAllByRole("textbox", { name: /^Category/, hidden: true });
    await click("Remove Topic 2");
    button("Host a game").focus();
    await click("Host a game");
    expect(saveStatus()).toHaveTextContent("Saving…");
    press("z", { ctrlKey: true });
    expect(names()).toHaveLength(1);
    await act(async () => reject(new Error("Nope.")));
    press("z", { ctrlKey: true });
    expect(names()).toHaveLength(2);
  });

  it("doesn't open the next gap on the way out", async () => {
    const { promise, reject } = Promise.withResolvers<string>();
    const initial = writtenPack();
    initial.categories[0].clues[0].answer = "";
    render(editor({ initial, isForLobby: true, onSave: saveMock().mockReturnValueOnce(promise) }));
    type("Pack title", "Renamed");
    await click("Back to the lobby");
    expect(button(/^1 to go/)).toBeDisabled();
    await act(async () => reject(new Error("Nope.")));
    await click(/^1 to go/);
    expect(dialog()).toHaveAccessibleName("Topic 1 for 200");
  });

  it("takes no more edits on the way out, because they would go with the page", async () => {
    const { promise, reject } = Promise.withResolvers<string>();
    const onHost = hostMock();
    const onSave = saveMock().mockReturnValueOnce(promise);
    render(editor({ initial: writtenPack(2), onHost, onSave }));
    const isLocked = () => field("Pack title").closest("[inert]") !== null;
    type("Pack title", "Renamed");
    await click("Remove Topic 2");
    expect(isLocked()).toBe(false);
    await click("Host a game");
    expect(isLocked()).toBe(true);
    // The Undo of Safari itself still writes in a locked field.
    type("Pack title", "Test pack");
    type("Category 1 title", "");
    type("Points in row 1", "100");
    expect(field("Pack title")).toHaveValue("Renamed");
    expect(field("Category 1 title")).toHaveValue("Topic 1");
    expect(field("Points in row 1")).toHaveValue("200");
    await act(async () => reject(new Error("Nope.")));
    expect(isLocked()).toBe(false);
    expect(button("Remove the row for 200").closest("[inert]")).toBeNull(); // As if nobody typed.
    expect(button("Undo")).toBeInTheDocument();
    await click("Host a game");
    expect(onHost).toHaveBeenCalledExactlyOnceWith("p1");
    expect(isLocked()).toBe(true);
  });
});

describe("leaving with unsaved changes", () => {
  const leave = () => fireEvent.click(screen.getByRole("link", { name: "Back to my packs" }));
  const question = () => screen.queryByRole("dialog", { name: "Save before you leave?" });

  it("offers first what loses nothing, because a dialog focuses its first button", async () => {
    const choices = () =>
      within(question()!)
        .getAllByRole("button")
        .map((choice) => choice.textContent);
    const conflict = Object.assign(new Error("Changed elsewhere."), { code: "conflict" });
    render(editor({ onSave: saveMock().mockRejectedValue(conflict) }));
    type("Pack title", "Renamed");
    leave();
    expect(choices()).toEqual(["Save and leave", "Stay", "Leave without saving"]);
    // Saving turns out not to work. The author stays, and sees why.
    await click("Save and leave");
    expect(question()).toBeNull();
    expect(trouble()).toHaveFocus();
    leave();
    expect(choices()).toEqual(["Stay", "Leave without saving"]);
  });

  it("can save on the way out", async () => {
    const onNavigate = vi.fn();
    const onSave = saveMock();
    render(editor({ onNavigate, onSave }));
    type("Pack title", "Renamed");
    leave();
    expect(question()).toBeVisible();
    expect(onNavigate).not.toHaveBeenCalled();
    await click("Save and leave");
    expect(onSave.mock.calls[0][0].title).toBe("Renamed");
    expect(onNavigate).toHaveBeenCalledExactlyOnceWith("/packs");
  });

  it("stays when that save fails", async () => {
    const onNavigate = vi.fn();
    render(editor({ onNavigate, onSave: saveMock().mockRejectedValue(new Error("Nope.")) }));
    type("Pack title", "Renamed");
    leave();
    await click("Save and leave");
    expect(onNavigate).not.toHaveBeenCalled();
    expect(question()).toBeNull();
    expect(screen.getByText("Nope.")).toBeVisible();
    expect(field("Pack title")).toHaveValue("Renamed");
  });

  it("lets a link wait for the save it was pressed in", async () => {
    const { promise, resolve } = Promise.withResolvers<string>();
    const onNavigate = vi.fn();
    render(editor({ onNavigate, onSave: saveMock().mockReturnValueOnce(promise) }));
    type("Pack title", "Renamed");
    await click("Save");
    leave();
    expect(question()).toBeNull();
    expect(onNavigate).not.toHaveBeenCalled();
    await act(async () => resolve("p1"));
    expect(onNavigate).toHaveBeenCalledExactlyOnceWith("/packs");
  });

  it.each([
    ["more was typed", "Typed since"],
    ["the edit was undone", "Test pack"],
  ])("asks after that save when %s in the meantime", async (_what, title) => {
    const { promise, resolve } = Promise.withResolvers<string>();
    const onNavigate = vi.fn();
    render(editor({ onNavigate, onSave: saveMock().mockReturnValueOnce(promise) }));
    type("Pack title", "Sent");
    await click("Save");
    type("Pack title", title);
    leave();
    expect(question()).toBeNull();
    await act(async () => resolve("p1"));
    expect(question()).toBeVisible();
    expect(onNavigate).not.toHaveBeenCalled();
    await click("Save and leave");
    expect(onNavigate).toHaveBeenCalledExactlyOnceWith("/packs");
  });

  it("has the browser ask before the tab closes, until everything is saved", async () => {
    const { promise, resolve } = Promise.withResolvers<string>();
    const onSave = saveMock().mockReturnValueOnce(promise);
    render(editor({ initial: blankPack(), storedId: null, onSave }));
    expect(isTabGuarded()).toBe(false);
    type("Pack title", "Some day");
    expect(isTabGuarded()).toBe(true);
    await click("Save");
    type("Pack title", "Some day soon");
    expect(isTabGuarded()).toBe(true);
    await act(async () => resolve("p1"));
    expect(isTabGuarded()).toBe(true);
    await click("Save");
    expect(isTabGuarded()).toBe(false);
  });

  it("can leave without saving, and then forgets the changes", async () => {
    const onNavigate = vi.fn();
    const draftKey = packDraftKey("account-1", "p1");
    render(editor({ onNavigate, draftKey }));
    type("Pack title", "Renamed");
    leave();
    await click("Leave without saving");
    expect(onNavigate).toHaveBeenCalledExactlyOnceWith("/packs");
    expect(sessionStorage.getItem(draftKey)).toBeNull();
  });
});

describe("unsaved draft recovery", () => {
  const key = packDraftKey("account-1", "p1");

  afterEach(() => {
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  /** Edit, then leave the page without any guard running (browser Back, Sign out). */
  function leaveWithEdit() {
    const { unmount } = render(editor({ draftKey: key }));
    type("Pack title", "Edited title");
    unmount();
  }

  it("offers to restore edits after leaving without a save", async () => {
    leaveWithEdit();
    render(editor({ draftKey: key }));
    expect(screen.getByRole("dialog", { name: "Restore your unsaved edits?" })).toBeVisible();
    await click("Restore");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(field("Pack title")).toHaveValue("Edited title");
    expect(saveStatus()).toHaveTextContent("Unsaved changes");
  });

  it("goes on with the first gap of the restored pack", async () => {
    const { unmount } = render(editor({ draftKey: key }));
    await click(/^Topic 1 for 600/);
    type("Answer", "");
    unmount();
    render(editor({ draftKey: key }));
    await click("Restore");
    expect(button("Topic 1 for 600, Prompt 1.3, No answer")).toHaveFocus();
    expect(dialog()).toBeNull();
  });

  it("puts Restore first, because a dialog focuses its first button", () => {
    leaveWithEdit();
    render(editor({ draftKey: key }));
    const question = screen.getByRole("dialog", { name: "Restore your unsaved edits?" });
    expect(question.querySelector("button")).toHaveTextContent("Restore");
  });

  it("discard keeps the loaded pack and forgets the draft", async () => {
    leaveWithEdit();
    render(editor({ draftKey: key }));
    await click("Discard");
    expect(field("Pack title")).toHaveValue("Test pack");
    expect(sessionStorage.getItem(key)).toBeNull();
  });

  it("keeps the stored draft while the offer is unanswered", () => {
    leaveWithEdit();
    const before = sessionStorage.getItem(key);
    render(editor({ draftKey: key }));
    expect(sessionStorage.getItem(key)).toBe(before);
  });

  it("does not offer a draft that matches what was loaded, or another account's", () => {
    sessionStorage.setItem(key, JSON.stringify(writtenPack()));
    const { unmount } = render(editor({ draftKey: key }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(sessionStorage.getItem(key)).toBeNull();
    unmount();

    leaveWithEdit();
    render(editor({ draftKey: packDraftKey("account-2", "p1") }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("ignores a stored draft it can't render", () => {
    sessionStorage.setItem(key, JSON.stringify({ title: "Old format" }));
    render(editor({ draftKey: key }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("gives a row its usual points when an old draft has none, or more than can be saved", async () => {
    const draft = writtenPack(6, 1);
    const pointsByTier = { 1: 0, 2: 400, 3: 600, 4: 800, 5: 5_000_000 };
    draft.scoring.rounds = [
      { ...draft.scoring.rounds[0], pointsByTier },
      { id: "round-2", title: "Hard mode", pointsByTier: { ...pointsByTier, 2: 700 } },
    ];
    // The editor before this one left a point field empty as null.
    const text = JSON.stringify({ pack: draft, baseUpdatedAt: null }).replaceAll(
      '"1":0',
      '"1":null',
    );
    sessionStorage.setItem(key, text);
    const onSave = saveMock();
    render(editor({ draftKey: key, onSave }));
    await click("Restore");
    await click("Save");
    const [saved] = onSave.mock.calls[0];
    expect(saved.scoring.rounds.map((round) => Object.values(round.pointsByTier))).toEqual([
      [200, 400, 600, 800, 1_000_000],
      [400, 700, 600, 800, 1_000_000],
    ]);
    expect(validateQuestionPack(saved).ok).toBe(true);
  });

  it("clears the stored draft after a successful save, and keeps it when one fails", async () => {
    const onSave = saveMock().mockRejectedValueOnce(new Error("Nope."));
    render(editor({ draftKey: key, onSave }));
    type("Pack title", "Edited title");
    expect(sessionStorage.getItem(key)).toContain("Edited title");
    await click("Save");
    expect(sessionStorage.getItem(key)).toContain("Edited title");
    await click("Save");
    expect(sessionStorage.getItem(key)).toBeNull();
  });

  it.each([
    ["got no answer", {}],
    ["was refused", { code: "conflict" }],
  ])(
    "keeps an edit that was undone before a save %s: who knows what the server has",
    async (...args) => {
      const { promise, reject } = Promise.withResolvers<string>();
      const onSave = saveMock().mockReturnValueOnce(promise);
      render(editor({ draftKey: key, onSave }));
      type("Pack title", "Sent");
      await click("Save");
      type("Pack title", "Test pack"); // as it was
      await act(async () => reject(Object.assign(new Error("Nope."), args[1])));
      expect(saveStatus()).toHaveTextContent("Unsaved changes");
      expect(button("Save")).toBeEnabled();
      expect(readStoredDraft(key)).toMatchObject({ pack: { title: "Test pack" } });
    },
  );

  it("keeps working when storage throws", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("denied");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("full");
    });
    render(editor({ draftKey: key }));
    type("Pack title", "Edited title");
    expect(field("Pack title")).toHaveValue("Edited title");
    expect(saveStatus()).toHaveTextContent("Unsaved changes");
  });
});

describe("save conflicts", () => {
  const conflict = () =>
    Object.assign(new Error("This pack changed in another tab."), { code: "conflict" });

  it("keeps the author's work, and can save it as a pack of its own", async () => {
    const onSave = saveMock().mockRejectedValueOnce(conflict());
    render(editor({ onSave }));
    type("Pack title", "My version");
    await click("Save");
    expect(screen.getByRole("alert")).toHaveTextContent("This pack changed in another tab.");
    expect(trouble()).toHaveFocus();
    expect(field("Pack title")).toHaveValue("My version");
    // Saving again could only fail again, so that leads back to the way out.
    field("Description").focus();
    await click("Save");
    expect(trouble()).toHaveFocus();
    expect(onSave).toHaveBeenCalledTimes(1);

    onSave.mockRejectedValueOnce(new Error("You already have 50 packs."));
    await click("Save as a new pack");
    expect(field("Pack title")).toHaveValue("My version");
    await click("Save as a new pack");
    expect(onSave).toHaveBeenLastCalledWith(
      expect.objectContaining({ title: "My version" }),
      "My version (copy)",
    );
    expect(field("Pack title")).toHaveValue("My version (copy)");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(saveStatus()).toHaveTextContent(/^Saved$/);
  });

  it("can still bring back what was removed before the copy, and that keeps its title", async () => {
    render(
      editor({ initial: writtenPack(2), onSave: saveMock().mockRejectedValueOnce(conflict()) }),
    );
    await click("Remove Topic 1");
    await click("Save");
    await click("Save as a new pack");
    await click("Undo");
    expect(field("Category 1 title")).toHaveValue("Topic 1");
    expect(field("Pack title")).toHaveValue("Test pack (copy)");
  });

  it("leads there from the field it was saved in, and out of a clue", async () => {
    render(editor({ onSave: saveMock().mockRejectedValue(conflict()) }));
    type("Pack title", "My version");
    field("Pack title").focus();
    await act(async () => press("s", { ctrlKey: true }));
    expect(trouble()).toHaveFocus();
    await openClue();
    await act(async () => press("s", { ctrlKey: true }));
    expect(dialog()).toBeNull();
    expect(trouble()).toHaveFocus();
  });

  it.each([
    ["has gone on writing", () => type("Clue", "Typed since"), () => field("Clue")],
    ["is about to, in another field", () => field("Answer").focus(), () => field("Answer")],
    [
      "is about to, in the same field of another clue",
      () => click("Next clue"),
      () => field("Clue"),
    ],
    ["has gone back to the board", () => click("Done"), () => button(/^Topic 1 for 200/)],
  ])("doesn't take the cursor from an author who %s", async (_what, goOn, where) => {
    const { promise, reject } = Promise.withResolvers<string>();
    render(editor({ onSave: saveMock().mockReturnValueOnce(promise) }));
    await openClue();
    type("Clue", "Sent");
    await act(async () => press("s", { ctrlKey: true }));
    await goOn();
    expect(where()).toHaveFocus();
    await act(async () => reject(conflict()));
    expect(trouble()).toHaveTextContent("This pack changed in another tab.");
    expect(where()).toHaveFocus();
    await click("Save");
    expect(trouble()).toHaveFocus();
  });

  it("keeps a title typed while the copy is on its way", async () => {
    const { promise, resolve } = Promise.withResolvers<string>();
    const onSave = saveMock().mockRejectedValueOnce(conflict()).mockReturnValueOnce(promise);
    render(editor({ onSave }));
    type("Pack title", "My version");
    await click("Save");
    await click("Save as a new pack");
    expect(field("Pack title")).toHaveValue("My version"); // There is no copy yet.
    type("Pack title", "Better title");
    await act(async () => resolve("p2"));
    expect(field("Pack title")).toHaveValue("Better title");
    expect(saveStatus()).toHaveTextContent("Unsaved changes");
  });

  describe("with a restored draft", () => {
    afterEach(() => sessionStorage.clear());

    async function restoreOldDraft(onSave = saveMock(), initial = writtenPack()) {
      const key = packDraftKey("account-1", "p1");
      const draft = { pack: { ...initial, title: "My draft" }, baseUpdatedAt: "version-1" };
      sessionStorage.setItem(key, JSON.stringify(draft));
      render(editor({ initial, draftKey: key, savedUpdatedAt: "version-2", onSave }));
      await click("Restore");
    }

    it("says what is in its way", async () => {
      await restoreOldDraft();
      expect(trouble()).toHaveTextContent(
        "This pack changed elsewhere after you started this draft.",
      );
      expect(trouble()).toHaveFocus();
    });

    it("can't discard it while it is being saved as a new pack", async () => {
      const { promise, resolve } = Promise.withResolvers<string>();
      await restoreOldDraft(saveMock().mockReturnValueOnce(promise));
      expect(button("Discard draft")).toBeEnabled();
      await click("Save as a new pack");
      expect(button("Discard draft")).toBeDisabled();
      await act(async () => resolve("p2"));
      expect(screen.queryByRole("button", { name: "Discard draft" })).toBeNull();
      expect(field("Pack title")).toHaveValue("My draft (copy)");
    });

    it.each([
      ["of a row", [[1], [2], [2]], 1, "725"],
      // No row says what tier 2 is worth here. But its author has to know.
      [
        "that no row shows",
        [
          [2, 3, 3],
          [1, 3, 3],
        ],
        2,
        "200",
      ],
    ] as const)(
      "waits for its author, also if only the points %s are different in an older pack",
      async (_what, tiers, tier, shown) => {
        const initial = writtenPack([tiers.length, tiers[0].length]);
        for (const [c, { clues }] of initial.categories.entries())
          for (const [row, clue] of clues.entries()) clue.tier = tiers[c][row];
        const pack = structuredClone(initial);
        pack.scoring.rounds[0].pointsByTier[tier] = 725;
        const key = packDraftKey("account-1", "p1");
        const draft = JSON.stringify({ pack, baseUpdatedAt: "version-1" });
        sessionStorage.setItem(key, draft);
        render(editor({ initial, draftKey: key, savedUpdatedAt: "version-1" }));
        expect(sessionStorage.getItem(key)).toBe(draft);
        await click("Restore");
        expect(field("Points in row 1")).toHaveValue(shown);
        expect(saveStatus()).toHaveTextContent("Unsaved changes");
      },
    );

    it("has the saved pack again after discarding it, also if that has no points for round 2", async () => {
      await restoreOldDraft(saveMock(), olderPack(8));
      expect(saveStatus()).toHaveTextContent("Unsaved changes");
      await click("Discard draft");
      const question = screen.getByRole("dialog", { name: "Discard your unsaved draft?" });
      fireEvent.click(within(question).getByRole("button", { name: "Discard draft" }));
      expect(field("Pack title")).toHaveValue("Test pack");
      expect(saveStatus()).toHaveTextContent("Saved");
      expect(sessionStorage).toHaveLength(0);
    });
  });

  it("isn't what a full account is called", async () => {
    const onSave = saveMock().mockRejectedValue(
      Object.assign(new Error("You already have 50 packs."), { code: "conflict" }),
    );
    render(editor({ storedId: null, onSave }));
    type("Pack title", "One more");
    await click("Save");
    expect(screen.getByText("You already have 50 packs.")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Save as a new pack" })).toBeNull();
    expect(button("Save")).toBeEnabled();
  });
});
