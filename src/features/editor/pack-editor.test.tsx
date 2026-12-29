// @vitest-environment jsdom
import {
  createEvent,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
  act,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Category, PictureId, QuestionPack } from "@/features/content";
import { fakeBrowserImages } from "@/test/fake-images";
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
import { writtenPack } from "@/test/packs";
import { packDraftKey, writeStoredDraft } from "./pack-autosave";
import { blankPack } from "./pack-draft";

describe("writing a pack", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("takes the author from field to field with Enter", () => {
    render(editor({ initial: blankPack(), storedId: null }));
    const write = (text: string) => {
      fireEvent.change(document.activeElement!, { target: { value: text } });
      press("Enter");
    };
    field("Pack title").focus();
    write("Kitchen Lab");
    expect(field("Category 1 title")).toHaveFocus();
    write("Kitchen Science");
    expect(field("Clue")).toHaveFocus();
    write("Water boils at this many degrees Celsius.");
    expect(field("Answer")).toHaveFocus();
    write("What is 100?");

    expect(field("Clue")).toHaveFocus();
    expect(field("Clue")).toHaveValue("");
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("Kitchen Science for 400");
    expect(button("Kitchen Science for 200, What is 100?")).toBeInTheDocument();
    expect(button("Kitchen Science for 400, empty")).toHaveAttribute("aria-current", "true");
  });

  it("starts a new line in a clue with Shift+Enter, and never in a title", () => {
    render(editor());
    field("Clue").focus();
    press("Enter", { shiftKey: true });
    expect(field("Clue")).toHaveFocus();
    type("Pack title", "Two\nlines");
    expect(field("Pack title")).toHaveValue("Two lines");
  });

  it("has new fields for every clue, so the browser's Undo stays within it", () => {
    const initial = writtenPack();
    const picture = { id: `pic_${"a".repeat(43)}` as PictureId, alt: "Alike" };
    for (const clue of initial.categories[0].clues)
      Object.assign(clue, { answer: "Alike", picture });
    render(editor({ initial }));
    const names = ["Clue", "Answer", "Picture description"];
    const before = names.map(field);
    fireEvent.click(button(/^Topic 1 for 400/));
    for (const [index, name] of names.entries()) expect(field(name)).not.toBe(before[index]);
  });

  it("goes from the last clue of a category to the next category's title", async () => {
    render(editor());
    fireEvent.click(button(/^Topic 1 for 1,000/));
    await click("Next");
    expect(field("Category 2 title")).toHaveFocus();
    expect(button("Category 2 for 200, empty")).toHaveAttribute("aria-current", "true");
  });

  it("ends at the last final clue", () => {
    render(editor());
    fireEvent.click(button("Category 6, final clue, empty"));
    expect(button("Next")).toBeDisabled();
  });

  it("says on the board what a half-written clue still needs", () => {
    render(editor());
    type("Answer", "");
    expect(button("Topic 1 for 200, No answer")).toBeInTheDocument();
    type("Clue", "");
    expect(button("Topic 1 for 200, empty")).toBeInTheDocument();
    type("Answer", "What is 100?");
    expect(button("Topic 1 for 200, No clue")).toBeInTheDocument();
  });

  it("counts what is still missing, and goes there", async () => {
    render(editor({ initial: blankPack(), storedId: null }));
    expect(button("4 to go, show the next one")).toHaveTextContent(/^4 to go$/);
    await click(/to go/);
    expect(field("Pack title")).toHaveFocus();
    await click(/to go/);
    expect(field("Category 1 title")).toHaveFocus();
    await click(/to go/);
    expect(field("Clue")).toHaveFocus();
    type("Clue", "A prompt");
    type("Answer", "An answer");
    expect(button(/^3 to go/)).toBeInTheDocument();
    await click(/to go/);
    expect(field("Pack title")).toHaveFocus();
  });

  it("opens with the cursor in the first thing that is missing", () => {
    const { unmount } = render(editor({ initial: blankPack(), storedId: null }));
    expect(field("Pack title")).toHaveFocus();
    unmount();

    const initial = writtenPack();
    initial.categories[0].clues[3].answer = "";
    render(editor({ initial }));
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("Topic 1 for 800");
    expect(field("Answer")).toHaveFocus();
    expect(button(/^1 to go/)).toBeInTheDocument();
  });

  describe("on a touch screen", () => {
    beforeEach(() =>
      vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(pointer: coarse)" })),
    );

    it("doesn't bring up the keyboard by itself", () => {
      render(editor({ initial: blankPack(), storedId: null }));
      expect(document.body).toHaveFocus();
    });

    it("goes to a written clue without the keyboard, and stays on Next there", async () => {
      render(editor());
      const name = screen.getByRole("heading", { level: 2 });
      const panel = name.closest("section")!;
      panel.scrollIntoView = () => {}; // jsdom can't.
      fireEvent.click(button(/^Topic 1 for 400/));
      expect(name).toHaveTextContent("Topic 1 for 400");
      expect(panel).toHaveFocus();
      button("Next").focus();
      await click("Next");
      expect(name).toHaveTextContent("Topic 1 for 600");
      expect(button("Next")).toHaveFocus();
    });
  });

  it("moves over the board with the arrow keys, as one tab stop", () => {
    render(editor());
    const first = button(/^Topic 1 for 200/);
    first.focus();
    press("ArrowDown");
    expect(button(/^Topic 1 for 400/)).toHaveFocus();
    press("ArrowRight");
    const now = button("Category 2 for 400, empty");
    expect(now).toHaveFocus();
    expect(now).toHaveAttribute("tabindex", "0");
    expect(first).toHaveAttribute("tabindex", "-1");
    expect(field("Clue")).toHaveValue("");
    press("End");
    expect(button("Category 6, final clue, empty")).toHaveFocus();
  });

  it("goes back from the clue to its cell with Escape", () => {
    render(editor());
    field("Answer").focus();
    press("Escape");
    expect(button(/^Topic 1 for 200/)).toHaveFocus();
  });
});

describe("changing the board", () => {
  it("moves a clue to the next value, and the clue there takes its place", async () => {
    render(editor());
    await click("Move clue to 400");
    expect(button("Topic 1 for 400, Answer 1.1")).toHaveAttribute("aria-current", "true");
    expect(button("Topic 1 for 200, Answer 1.2")).toBeInTheDocument();
    expect(field("Clue")).toHaveValue("Prompt 1.1");
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("Topic 1 for 400");
    button("Move clue to 200").focus();
    await click("Move clue to 200");
    expect(button("Topic 1 for 200, Answer 1.1")).toBeInTheDocument();
    expect(saveStatus()).toHaveTextContent(/^Saved$/);

    // The end of the way. The button goes off, but whoever works with the keyboard is still on it.
    expect(button("Move clue")).toHaveAttribute("aria-disabled", "true");
    expect(button("Move clue")).toHaveFocus();
    await click("Move clue");
    expect(saveStatus()).toHaveTextContent(/^Saved$/);
  });

  it("has nowhere to move a final clue, and nothing to move in a blank category", () => {
    render(editor());
    fireEvent.click(button(/^Topic 1, final clue/));
    expect(screen.queryByRole("button", { name: /^Move clue/ })).toBeNull();
    expect(button("Move Topic 1 later")).not.toHaveAttribute("aria-disabled");
    fireEvent.click(button("Category 2 for 200, empty"));
    expect(screen.queryByRole("button", { name: /^Move/ })).toBeNull();
  });

  it("sets what a row is worth, for every category", () => {
    render(editor());
    const points = field("Points in row 1");
    expect(points).toHaveValue("200");
    fireEvent.change(points, { target: { value: "1500 points" } });
    expect(button("Topic 1 for 1,500, Answer 1.1")).toBeInTheDocument();
    expect(button("Category 2 for 1,500, empty")).toBeInTheDocument();
    // Empty on the way to another number: the row keeps the last one.
    fireEvent.change(points, { target: { value: "" } });
    expect(points).toHaveValue("");
    fireEvent.blur(points);
    expect(points).toHaveValue("1,500");
  });

  it("moves a category, and takes the open clue along", async () => {
    render(editor({ initial: writtenPack(2) }));
    expect(button("Move Topic 1 earlier")).toHaveAttribute("aria-disabled", "true");
    await click("Move Topic 1 later");
    expect(field("Category 1 title")).toHaveValue("Topic 2");
    expect(field("Category 2 title")).toHaveValue("Topic 1");
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("Topic 1 for 200");
  });

  it("asks before it removes written clues", async () => {
    render(editor({ initial: writtenPack(2) }));
    await click("Remove Topic 1");
    const dialog = screen.getByRole("dialog", { name: "Remove Topic 1?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Keep it" }));
    expect(field("Category 1 title")).toHaveValue("Topic 1");

    await click("Remove Topic 1");
    await click("Remove category");
    expect(field("Category 1 title")).toHaveValue("Topic 2");
    expect(button(/^Topic 2 for 200/)).toHaveFocus();
  });

  it.each([
    ["clue", (category: Category) => Object.assign(category.clues[0], { notes: "Bees." })],
    ["category", (category: Category) => Object.assign(category, { notes: "Bees." })],
  ])(
    "asks before it removes what only a file can say, like the notes on a %s",
    async (_on, note) => {
      const initial = writtenPack(2);
      const [, second] = initial.categories;
      for (const clue of second.clues) Object.assign(clue, { prompt: "", answer: "" });
      note(second);
      render(editor({ initial }));
      fireEvent.click(button("Topic 2 for 400, empty"));
      await click("Remove Topic 2");
      expect(screen.getByRole("dialog", { name: "Remove Topic 2?" })).toBeVisible();
    },
  );

  it("removes a category that only has a title without asking", async () => {
    render(editor());
    type("Category 2 title", "Second thoughts");
    fireEvent.click(button("Second thoughts for 200, empty"));
    await click("Remove Second thoughts");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(field("Category 2 title")).toHaveValue("");
  });

  it("offers round 2 once round 1 has its six categories", async () => {
    render(editor({ initial: writtenPack(5) }));
    expect(button("Add round 2")).toBeDisabled();
    expect(screen.getByText("1 more category first")).toBeVisible();
    type("Category 6 title", "Sixth");
    expect(screen.queryByText(/first$/)).toBeNull();
    await click("Add round 2");
    expect(field("Category 7 title")).toHaveFocus();
    expect(screen.getByRole("region", { name: "Round 2" })).toBeInTheDocument();
    expect(button("Category 7 for 400, empty")).toHaveAttribute("aria-current", "true");
    expect(screen.getByText("Round 2 needs 6 more categories")).toBeVisible();
    type("Category 7 title", "Seventh");
    expect(screen.getByText("Round 2 needs 5 more categories")).toBeVisible();
    // What is only on screen doesn't count as a change.
    type("Category 7 title", "");
    type("Category 6 title", "");
    expect(saveStatus()).toHaveTextContent(/^Saved$/);
  });

  it("isn't finished while round 2 is short of categories", async () => {
    render(editor({ initial: writtenPack(6) }));
    expect(button("Host a game")).toBeEnabled();
    await click("Add round 2");
    fireEvent.click(button(/^Topic 1 for 200/));
    await click(/^6 to go/);
    // The panel goes there too, not only the cursor.
    expect(field("Category 7 title")).toHaveFocus();
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("Category 7 for 400");
    expect(screen.queryByRole("button", { name: "Host a game", hidden: true })).toBeNull();
    await click("Remove round 2");
    expect(button("Host a game")).toBeEnabled();
  });

  it("says nothing about round 2 before anything is written", () => {
    render(editor({ initial: blankPack(), storedId: null }));
    expect(screen.queryByRole("button", { name: /round 2/ })).toBeNull();
  });

  it("takes an empty round 2 away again without asking", async () => {
    render(editor({ initial: writtenPack(6) }));
    await click("Add round 2");
    await click("Remove round 2");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("region", { name: "Round 2" })).toBeNull();
    expect(button("Add round 2")).toHaveFocus();
    // The open clue went with it, so another one is open now.
    expect(button(/^Topic 1 for 200/)).toHaveAttribute("aria-current", "true");
    expect(saveStatus()).toHaveTextContent(/^Saved$/);
  });

  it("asks before it removes a written round 2, with its name and values", async () => {
    const onSave = saveMock();
    render(editor({ initial: writtenPack(8), onSave }));
    fireEvent.click(button(/^Topic 2 for 400/));
    type("Round 2 name", "The hard ones");
    await click("Remove round 2");
    const dialog = screen.getByRole("dialog", { name: "Remove round 2?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Keep it" }));
    expect(field("Category 8 title")).toHaveValue("Topic 8");

    await click("Remove round 2");
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Remove round 2" }),
    );
    expect(button(/^Topic 2 for 400/)).toHaveAttribute("aria-current", "true");
    await click("Save");
    expect(onSave.mock.calls[0][0]).toEqual(writtenPack(6));
  });
});

describe("a draft of the editor before this one", () => {
  const draftKey = packDraftKey("account-1", "p1");
  afterEach(() => sessionStorage.clear());

  it("shows every category when there are more than two rounds can hold, to take some out", async () => {
    writeStoredDraft(draftKey, writtenPack(13));
    const onSave = saveMock();
    render(editor({ draftKey, onSave }));
    await click("Restore");
    // They are all in round 2, because there is no third one.
    const round2 = within(screen.getByRole("region", { name: "Round 2" }));
    expect(round2.getByRole("textbox", { name: "Category 13 title" })).toHaveValue("Topic 13");
    expect(screen.queryByRole("region", { name: "Round 3" })).toBeNull();
    await click("Save");
    expect(screen.getByRole("alert")).toHaveTextContent("Must be at most 12 categories.");
    expect(onSave).not.toHaveBeenCalled();

    fireEvent.click(button(/^Topic 13 for 400/));
    await click("Remove Topic 13");
    await click("Remove category");
    expect(screen.queryByRole("textbox", { name: "Category 13 title", hidden: true })).toBeNull();
    await click("Save");
    expect(onSave.mock.calls[0][0].categories).toHaveLength(12);
  });
});

describe("clue pictures", () => {
  const OLD = `pic_${"a".repeat(43)}` as PictureId;
  const NEW = `pic_${"b".repeat(43)}` as PictureId;
  const png = () => new File(["png bytes"], "barn.png", { type: "image/png" });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    sessionStorage.clear();
  });

  /** Uploads that finish when the test says so, in any order. */
  function pendingUploads() {
    const finishers: ((id: PictureId) => void)[] = [];
    const upload = vi.fn<(jpeg: Blob) => Promise<PictureId>>(
      () => new Promise((resolve) => finishers.push(resolve)),
    );
    const finish = (index: number, id: PictureId) => act(async () => finishers[index](id));
    return { upload, finish };
  }

  /** Picks a file for the open clue. */
  function pick(file: File) {
    const input = document.querySelector('.ed-picture input[type="file"]');
    if (!input) throw new Error("No picture input");
    fireEvent.change(input, { target: { files: [file] } });
  }

  /** The test pack with a picture on its first clue. */
  function illustrated(alt: string): QuestionPack {
    const pack = writtenPack();
    pack.categories[0].clues[0].picture = { id: OLD, alt };
    return pack;
  }

  it("uploads a picked picture as a JPEG and saves it with its description", async () => {
    fakeBrowserImages();
    const upload = vi.fn<(jpeg: Blob) => Promise<PictureId>>(async () => NEW);
    const onSave = saveMock();
    render(editor({ onSave, onUploadPicture: upload }));

    pick(png());
    await screen.findByRole("button", { name: "Replace picture" });
    expect(upload.mock.calls[0][0].type).toBe("image/jpeg");
    expect(screen.getByRole("img", { name: "Picture for this clue" })).toHaveAttribute(
      "src",
      `/api/pictures/${NEW}`,
    );
    expect(button("Topic 1 for 200, Answer 1.1, with a picture")).toBeInTheDocument();

    type("Picture description", "A red barn");
    await click("Save");
    expect(onSave.mock.calls[0][0].categories[0].clues[0].picture).toEqual({
      id: NEW,
      alt: "A red barn",
    });
  });

  it("attaches a pasted picture, and leaves a text paste to the field", async () => {
    fakeBrowserImages();
    const upload = vi.fn(async () => NEW);
    render(editor({ onUploadPicture: upload }));

    const textPaste = createEvent.paste(field("Clue"), { clipboardData: { files: [] } });
    fireEvent(field("Clue"), textPaste);
    expect(textPaste.defaultPrevented).toBe(false);
    expect(upload).not.toHaveBeenCalled();

    const picturePaste = createEvent.paste(field("Clue"), { clipboardData: { files: [png()] } });
    fireEvent(field("Clue"), picturePaste);
    expect(picturePaste.defaultPrevented).toBe(true);
    await screen.findByRole("button", { name: "Replace picture" });
  });

  it("gives a picture to the cell it is dropped on, and opens that clue", async () => {
    fakeBrowserImages();
    render(editor({ onUploadPicture: async () => NEW }));
    fireEvent.drop(button("Topic 1, final clue, Final answer"), {
      dataTransfer: { files: [png()] },
    });
    await screen.findByRole("button", {
      name: "Topic 1, final clue, Final answer, with a picture",
    });
    expect(field("Clue")).toHaveValue("Final prompt");
  });

  it("holds Save and Host while a picture uploads, also for another clue", async () => {
    fakeBrowserImages();
    const { upload, finish } = pendingUploads();
    render(editor({ onUploadPicture: upload }));
    pick(png());
    expect(button("Uploading…")).toBeInTheDocument();
    fireEvent.click(button(/^Topic 1 for 400/));
    expect(button("Add picture")).toBeInTheDocument();
    expect(saveStatus()).toHaveTextContent("Uploading picture…");
    // The saved pack is finished, but it doesn't have the picture.
    expect(button("Host a game")).toBeDisabled();
    type("Pack title", "Edited title");
    expect(button("Save")).toBeDisabled();
    expect(button("Host a game")).toBeDisabled();

    await waitFor(() => expect(upload).toHaveBeenCalledTimes(1));
    await finish(0, NEW);
    expect(button("Topic 1 for 200, Answer 1.1, with a picture")).toBeInTheDocument();
    expect(button("Save")).toBeEnabled();
    expect(button("Host a game")).toBeEnabled();
  });

  it("drops an upload that finishes after its picture was removed", async () => {
    fakeBrowserImages();
    const { upload, finish } = pendingUploads();
    render(editor({ initial: illustrated("Old barn"), onUploadPicture: upload }));
    expect(screen.getByRole("img", { name: "Old barn" })).toBeInTheDocument();
    pick(png());
    await waitFor(() => expect(upload).toHaveBeenCalledTimes(1));
    await click("Remove picture");
    expect(screen.queryByRole("img")).toBeNull();

    await finish(0, NEW);
    expect(screen.queryByRole("img")).toBeNull();
    expect(button("Add picture")).toBeVisible();
    expect(button("Save")).toBeEnabled();
  });

  it("doesn't wait for the picture of a category that was removed", async () => {
    fakeBrowserImages();
    const { upload, finish } = pendingUploads();
    render(editor({ initial: writtenPack(2), onUploadPicture: upload }));
    pick(png());
    await waitFor(() => expect(upload).toHaveBeenCalledTimes(1));
    expect(button("Save")).toBeDisabled();
    await click("Remove Topic 1");
    await click("Remove category");
    expect(saveStatus()).toHaveTextContent("Unsaved changes");
    expect(button("Save")).toBeEnabled();
    await finish(0, NEW);
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("forgets the uploads of a discarded draft, also while a newer one runs", async () => {
    fakeBrowserImages();
    const { upload, finish } = pendingUploads();
    const draftKey = packDraftKey("account-1", "p1");
    writeStoredDraft(draftKey, { ...writtenPack(), title: "My draft" }, "version-1");
    render(
      editor({
        initial: illustrated("Old barn"),
        savedUpdatedAt: "version-2",
        draftKey,
        onUploadPicture: upload,
      }),
    );
    await click("Restore");
    pick(png());
    await waitFor(() => expect(upload).toHaveBeenCalledTimes(1));
    await click("Discard draft");
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Discard draft" }),
    );
    pick(png());
    await waitFor(() => expect(upload).toHaveBeenCalledTimes(2));

    const picture = () => screen.getByRole("img", { name: "Old barn" });
    await finish(0, `pic_${"c".repeat(43)}` as PictureId);
    expect(picture()).toHaveAttribute("src", `/api/pictures/${OLD}`);
    expect(button("Save")).toBeDisabled();
    await finish(1, NEW);
    expect(picture()).toHaveAttribute("src", `/api/pictures/${NEW}`);
    expect(button("Save")).toBeEnabled();
  });

  it("forgets an upload that finishes after its author left without saving", async () => {
    fakeBrowserImages();
    const { upload, finish } = pendingUploads();
    const draftKey = packDraftKey("account-1", "p1");
    const onNavigate = vi.fn();
    render(editor({ draftKey, onNavigate, onUploadPicture: upload }));
    pick(png());
    await waitFor(() => expect(upload).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("link", { name: "Back to my packs" }));
    await click("Leave without saving");
    expect(onNavigate).toHaveBeenCalledExactlyOnceWith("/packs");
    await finish(0, NEW); // The next page is still on its way.
    expect(sessionStorage.getItem(draftKey)).toBeNull();
  });

  it("shows why an upload failed and changes nothing", async () => {
    fakeBrowserImages();
    const upload = vi.fn(async (): Promise<PictureId> => {
      throw new Error("Your account can store at most 100 MiB of pictures.");
    });
    render(editor({ onUploadPicture: upload }));
    pick(png());
    expect(await screen.findByText(/at most 100 MiB of pictures/)).toBeVisible();
    expect(button("Add picture")).toBeVisible();
    expect(saveStatus()).toHaveTextContent(/^Saved$/);
  });
});
