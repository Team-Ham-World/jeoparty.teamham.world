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
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type { PictureId, QuestionPack } from "@/features/content";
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

/** The open clue. */
const dialog = () => screen.queryByRole("dialog");
const tab = (name: string | RegExp) => screen.getByRole("tab", { name });
const openTab = (name: string | RegExp) => act(async () => fireEvent.click(tab(name)));
const isThere = (name: string | RegExp) =>
  screen.queryByRole("button", { name, hidden: true }) !== null;
/** The names on the board, from the left. */
const names = () =>
  screen
    .getAllByRole<HTMLTextAreaElement>("textbox", { name: /^Category \d+ title$/, hidden: true })
    .map(({ value }) => value);
/** What the rows are worth, from the top. */
const values = () =>
  screen
    .getAllByRole<HTMLInputElement>("textbox", { name: /^Points in row/, hidden: true })
    .map(({ value }) => value);
/** What was removed last, for as long as it can come back. */
const removed = () => document.querySelector(".ed-undo > span");
/** A key that belongs to a character of more than one key, as in Japanese. False: it was handled. */
const compose = (key: string, by: object = { isComposing: true }) => press(key, by);

describe("writing a pack", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("takes the author from field to field with Enter", async () => {
    render(editor({ initial: blankPack(), storedId: null }));
    const write = (text: string) => {
      fireEvent.change(document.activeElement!, { target: { value: text } });
      press("Enter");
    };
    field("Pack title").focus();
    write("Kitchen Lab");
    for (const column of [1, 2, 3, 4, 5, 6]) {
      expect(field(`Category ${column} title`)).toHaveFocus();
      write(`Kitchen ${column}`);
    }
    const first = button("Kitchen 1 for 200, empty");
    expect(first).toHaveFocus();
    await click("Kitchen 1 for 200, empty");
    expect(field("Clue")).toHaveFocus();
    write("Water boils at this many degrees Celsius.");
    expect(field("Answer")).toHaveFocus();
    write("What is 100?");

    expect(dialog()).toHaveAccessibleName("Kitchen 1 for 400");
    expect(field("Clue")).toHaveFocus();
    expect(field("Clue")).toHaveValue("");
    expect(button("Kitchen 1 for 200, What is 100?")).toBe(first);
  });

  it("starts a new line in a clue with Shift+Enter, and never in a title", async () => {
    render(editor());
    await click(/^Topic 1 for 200/);
    press("Enter", { shiftKey: true });
    expect(field("Clue")).toHaveFocus();
    type("Pack title", "Two\nlines");
    expect(field("Pack title")).toHaveValue("Two lines");
  });

  it("has new fields for every clue, so the browser's Undo stays within it", async () => {
    const initial = writtenPack();
    const picture = { id: `pic_${"a".repeat(43)}` as PictureId, alt: "Alike" };
    for (const clue of initial.categories[0].clues)
      Object.assign(clue, { answer: "Alike", picture });
    render(editor({ initial }));
    await click(/^Topic 1 for 200/);
    const fields = ["Clue", "Answer", "Picture description"];
    const before = fields.map(field);
    await click("Next clue");
    for (const [index, name] of fields.entries()) expect(field(name)).not.toBe(before[index]);
  });

  it("goes down a category, on to the next one, and ends at the last clue of the round", async () => {
    render(editor({ initial: writtenPack(2, 1) }));
    await click(/^Topic 1 for 1,000/);
    await click("Next clue");
    expect(dialog()).toHaveAccessibleName("Topic 2 for 200");
    await click("Done");
    await click(/^Topic 2 for 1,000/);
    expect(isThere("Next clue")).toBe(false);
    field("Answer").focus();
    press("Enter");
    expect(dialog()).toBeNull();
    expect(button(/^Topic 2 for 1,000/)).toHaveFocus();
  });

  it("goes back from a clue to its box", async () => {
    render(editor());
    await click(/^Topic 1 for 200/);
    await click("Next clue");
    fireEvent(dialog()!, new Event("cancel", { cancelable: true })); // Escape
    expect(dialog()).toBeNull();
    expect(button(/^Topic 1 for 400/)).toHaveFocus();

    await click(/^Topic 1 for 600/);
    fireEvent.mouseDown(field("Answer")); // Starts to select text, say.
    expect(dialog()).not.toBeNull();
    // Beside it. The browser would move the cursor there after that, so it is told not to.
    expect(fireEvent.mouseDown(dialog()!)).toBe(false);
    expect(dialog()).toBeNull();
    expect(button(/^Topic 1 for 600/)).toHaveFocus();
  });

  it("takes a double click for what its first half hit", async () => {
    const pressAt = (x: number, target: Element, detail = 1) => {
      const press = { clientX: x, detail };
      const isAllowed = fireEvent.mouseDown(target, press);
      fireEvent.click(target, press);
      return isAllowed;
    };
    render(editor({ initial: writtenPack(2) }));
    // The clue is over its box by the second click, which is on one of its buttons, or beside it.
    pressAt(100, button(/^Topic 1 for 200/));
    for (const there of [button("Next clue"), button("Done"), dialog()!])
      expect(pressAt(100, there, 2)).toBe(false); // The cursor stays where it is.
    expect(dialog()).toHaveAccessibleName("Topic 1 for 200");
    expect(field("Clue")).toHaveFocus();
    pressAt(200, button("Done"));
    expect(dialog()).toBeNull();

    // An iPhone doesn't count taps. The page has moved up here, to show the buttons.
    const now = vi.spyOn(Date, "now").mockReturnValue(Date.now()); // Quick, on any machine.
    onTestFinished(() => now.mockRestore());
    pressAt(300, field("Category 1 title"));
    pressAt(300, button("Remove Topic 1"));
    expect(names()).toEqual(["Topic 1", "Topic 2"]);
    pressAt(400, button("Move Topic 1 right"));
    pressAt(400, button(/^Topic 2 for 200/));
    expect(dialog()).toBeNull();
    pressAt(500, button("Remove Topic 1"));
    expect(names()).toEqual(["Topic 2"]);
  });

  it("lets nobody wait for a clue that is on its way back into its box", async () => {
    // jsdom can't move anything. These movements only end when the test says so.
    const moves: Partial<Animation>[] = [];
    const animate = () => moves[moves.push({}) - 1];
    Object.defineProperty(Element.prototype, "animate", { value: animate, configurable: true });
    onTestFinished(() => void Reflect.deleteProperty(Element.prototype, "animate"));
    const shape = () => document.querySelector(".ed-leaving");

    render(editor());
    await click(/^Topic 1 for 200/);
    await click("Done");
    expect(dialog()).toBeNull();
    expect(button(/^Topic 1 for 200/)).toHaveFocus();
    expect(shape()).toBeInTheDocument();
    await click(/^Topic 1 for 600/);
    expect(dialog()).toHaveAccessibleName("Topic 1 for 600");
    for (const move of moves) move.onfinish?.call(move as Animation, {} as AnimationPlaybackEvent);
    expect(shape()).toBeNull();
  });

  it("says on the board what a half-written clue still needs", async () => {
    render(editor());
    await click(/^Topic 1 for 200/);
    type("Answer", "");
    const noAnswer = button("Topic 1 for 200, Prompt 1.1, No answer");
    expect(noAnswer).toHaveTextContent("Prompt 1.1No answer");
    type("Clue", "");
    expect(button("Topic 1 for 200, empty")).toHaveTextContent(/^$/);
    type("Answer", "What is 100?");
    const noClue = button("Topic 1 for 200, What is 100?, No clue");
    expect(noClue).toHaveTextContent("What is 100?No clue");
  });

  it("reads the clue out to whoever comes to write its answer", async () => {
    render(editor());
    await click(/^Topic 1 for 200/);
    // Browsers read out what is written in it. Testing Library would say its label, "Clue".
    expect(field("Answer")).toHaveAttribute("aria-describedby", field("Clue").id);
  });

  it.each([
    ["Chrome and Firefox say", { isComposing: true }],
    ["Safari says", { keyCode: 229 }],
  ])("leaves the keys to a character that is still being composed, as %s", async (_who, by) => {
    render(editor());
    field("Category 1 title").focus();
    compose("Escape", by);
    compose("Enter", by);
    expect(field("Category 1 title")).toHaveFocus();
    field("Points in row 1").focus();
    compose("Enter", by);
    expect(field("Points in row 1")).toHaveFocus();

    await openTab("Round 1");
    type("Round 1 name", "Warm-up");
    compose("Escape", by);
    expect(field("Round 1 name")).toHaveValue("Warm-up");
    expect(field("Round 1 name")).toHaveFocus();

    await click(/^Topic 1 for 200/);
    expect(compose("Escape", by)).toBe(false); // Or the browser closes the clue.
    expect(press("Escape")).toBe(true);
    compose("Enter", by);
    expect(field("Clue")).toHaveFocus();
  });

  it("counts what is still missing, and goes there", async () => {
    const initial = writtenPack(1, 1);
    initial.title = "";
    initial.categories[0].finalClue = undefined;
    initial.categories[1].title = "";
    initial.categories[1].clues[2].answer = "";
    render(editor({ initial }));
    expect(tab("Round 1")).toBeInTheDocument();
    expect(tab("Round 2, 2 to go")).toHaveAttribute("aria-selected", "true");
    expect(tab("Final, 1 to go")).toBeInTheDocument();

    expect(button("4 to go, show the next one")).toHaveTextContent(/^4 to go$/);
    await click(/^4 to go/);
    expect(field("Pack title")).toHaveFocus();
    await openTab("Round 1");
    await click(/^4 to go/);
    expect(tab(/^Round 2/)).toHaveAttribute("aria-selected", "true");
    expect(field("Category 2 title")).toHaveFocus();
    await click(/^4 to go/);
    expect(dialog()).toHaveAccessibleName("Category 2 for 1,200");
    expect(field("Answer")).toHaveFocus();
    type("Answer", "An answer");
    await click("Done");
    await click(/^3 to go/);
    expect(field("Pack title")).toHaveFocus();
    await click(/^3 to go/);
    await click(/^3 to go/);
    expect(tab(/^Final/)).toHaveAttribute("aria-selected", "true");
    expect(dialog()).toHaveAccessibleName("Topic 1, final clue");
  });

  it("goes on from a gap to the next one, whatever the ids are", async () => {
    const initial = writtenPack();
    initial.title = "";
    const [category] = initial.categories;
    Object.assign(category, { id: "title", title: "" });
    category.clues[2].answer = "";
    render(editor({ initial }));
    for (const where of ["Pack title", "Category 1 title"]) {
      await click(/^3 to go/);
      expect(field(where)).toHaveFocus();
    }
    await click(/^3 to go/);
    expect(dialog()).toHaveAccessibleName("Category 1 for 600");
  });

  it("opens with the cursor in the first thing that is missing", () => {
    const { unmount } = render(editor({ initial: blankPack(), storedId: null }));
    expect(field("Pack title")).toHaveFocus();
    unmount();

    const initial = writtenPack(1, 1);
    initial.categories[1].clues[3].answer = "";
    render(editor({ initial }));
    expect(tab(/^Round 2/)).toHaveAttribute("aria-selected", "true");
    expect(button("Topic 2 for 1,600, Prompt 2.4, No answer")).toHaveFocus();
    expect(dialog()).toBeNull();
  });

  describe("on a touch screen", () => {
    beforeEach(() =>
      vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(pointer: coarse)" })),
    );

    it("doesn't bring up the keyboard by itself", () => {
      render(editor({ initial: blankPack(), storedId: null }));
      expect(document.body).toHaveFocus();
    });

    it("opens a written clue without the keyboard, and stays on its button there", async () => {
      const initial = writtenPack();
      initial.categories[0].clues[2].answer = "";
      render(editor({ initial }));
      await click(/^Topic 1 for 200/);
      expect(dialog()).toHaveFocus();
      button("Next clue").focus();
      await click("Next clue");
      expect(dialog()).toHaveAccessibleName("Topic 1 for 400");
      expect(button("Next clue")).toHaveFocus();
      await click("Next clue");
      expect(field("Answer")).toHaveFocus(); // Something to write.
    });
  });

  it("moves over the board with the arrow keys, as one tab stop", () => {
    render(editor({ initial: writtenPack(3) }));
    const first = button(/^Topic 1 for 200/);
    expect(first).toHaveAttribute("tabindex", "0");
    first.focus();
    press("ArrowDown");
    expect(button(/^Topic 1 for 400/)).toHaveFocus();
    press("ArrowRight");
    const now = button(/^Topic 2 for 400/);
    expect(now).toHaveFocus();
    expect(now).toHaveAttribute("tabindex", "0");
    expect(first).toHaveAttribute("tabindex", "-1");
    press("End");
    expect(button(/^Topic 3 for 1,000/)).toHaveFocus();
    expect(dialog()).toBeNull();
  });
});

describe("the board of a round", () => {
  it("moves a clue to another value, and the clue there takes its place", async () => {
    render(editor());
    await click(/^Topic 1 for 200/);
    await click("Move clue to 400");
    expect(button("Topic 1 for 400, Answer 1.1")).toBeInTheDocument();
    expect(button("Topic 1 for 200, Answer 1.2")).toBeInTheDocument();
    expect(field("Clue")).toHaveValue("Prompt 1.1");
    expect(dialog()).toHaveAccessibleName("Topic 1 for 400");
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

  it("sets what a row is worth, for every category", () => {
    render(editor({ initial: writtenPack(2) }));
    const points = field("Points in row 1");
    expect(points).toHaveValue("200");
    fireEvent.change(points, { target: { value: "1500 points" } });
    expect(button("Topic 1 for 1,500, Answer 1.1")).toBeInTheDocument();
    expect(button("Topic 2 for 1,500, Answer 2.1")).toBeInTheDocument();
    // Empty on the way to another number: the row keeps the last one.
    fireEvent.change(points, { target: { value: "" } });
    expect(points).toHaveValue("");
    fireEvent.blur(points);
    expect(points).toHaveValue("1,500");
  });

  it("puts the tools of a name or number away while it is written", () => {
    render(editor({ initial: writtenPack(2) }));
    const isAway = (tool: string) => button(tool).closest("[inert]") !== null;
    for (const [name, tool] of [
      ["Category 1 title", /^Remove Topic 1/],
      ["Points in row 1", /^Remove the row for 2/],
    ] as const) {
      const isAwayNow = () => button(tool).closest("[inert]") !== null;
      field(name).focus();
      expect(isAwayNow()).toBe(false);
      type(name, name.startsWith("Category") ? "Topic 12" : "250");
      expect(isAwayNow()).toBe(true);
      expect(isAway("Remove Topic 2")).toBe(false);
      fireEvent.mouseDown(field(name));
      expect(isAwayNow()).toBe(false);
      type(name, name.startsWith("Category") ? "Topic 13" : "260");
      expect(isAwayNow()).toBe(true);
      act(() => field("Pack title").focus());
      expect(isAwayNow()).toBe(false); // Tab goes back to them from here.
    }
  });

  it("grows by a category or a row, up to six by five", async () => {
    const onSave = saveMock();
    render(editor({ initial: writtenPack([4, 3]), onSave }));
    await click("Add category");
    expect(field("Category 5 title")).toHaveFocus();
    await click("Add category");
    expect(field("Category 6 title")).toHaveFocus();
    expect(isThere("Add category")).toBe(false);
    await click("Add row");
    expect(button("Topic 1 for 800, empty")).toHaveFocus();
    await click("Add row");
    expect(isThere("Add row")).toBe(false);
    expect(values()).toEqual(["200", "400", "600", "800", "1,000"]);
    await click("Save");
    expect(onSave.mock.calls[0][0].dimensions).toEqual([{ categories: 6, cluesPerCategory: 5 }]);
  });

  it("moves a category to the left or right", async () => {
    render(editor({ initial: writtenPack(3) }));
    expect(button("Move Topic 1 left")).toHaveAttribute("aria-disabled", "true");
    expect(button("Move Topic 3 right")).toHaveAttribute("aria-disabled", "true");
    await click("Move Topic 1 right");
    expect(names()).toEqual(["Topic 2", "Topic 1", "Topic 3"]);
    await click("Move Topic 3 left");
    expect(names()).toEqual(["Topic 2", "Topic 3", "Topic 1"]);
    await click("Move Topic 2 left"); // It is the first one.
    expect(names()).toEqual(["Topic 2", "Topic 3", "Topic 1"]);
  });

  it("moves the clues of a row up or down, and the cursor with them", async () => {
    render(editor());
    expect(button("Move the clues for 200 up")).toHaveAttribute("aria-disabled", "true");
    field("Points in row 1").focus();
    await click("Move the clues for 200 down");
    expect(values()).toEqual(["200", "400", "600", "800", "1,000"]);
    expect(button("Topic 1 for 400, Answer 1.1")).toBeInTheDocument();
    expect(button("Topic 1 for 200, Answer 1.2")).toBeInTheDocument();
    expect(field("Points in row 2")).toHaveFocus();
    // With the keyboard the cursor is on the button, and stays on that.
    button("Move the clues for 400 down").focus();
    await click("Move the clues for 400 down");
    expect(button("Move the clues for 600 down")).toHaveFocus();
  });

  it("removes a category with everything in it, and brings it back", async () => {
    const initial = writtenPack(3);
    Object.assign(initial.categories[1], { notes: "Only the file says this." });
    const onSave = saveMock();
    render(editor({ initial, onSave }));
    await click("Remove Topic 2");
    expect(names()).toEqual(["Topic 1", "Topic 3"]);
    expect(button(/^Topic 3 for 200/)).toHaveFocus();
    expect(removed()).toHaveTextContent(/^Topic 2 removed$/);
    expect(saveStatus()).toHaveTextContent("Unsaved changes");
    await click("Undo");
    expect(names()).toEqual(["Topic 1", "Topic 2", "Topic 3"]);
    expect(isThere("Undo")).toBe(false);
    expect(tab("Round 1")).toHaveFocus();
    expect(saveStatus()).toHaveTextContent(/^Saved$/);

    await click("Remove Topic 1");
    type("Pack title", "Renamed");
    expect(isThere("Undo")).toBe(false); // It would take that back as well.
    await click("Save");
    expect(onSave.mock.calls[0][0].categories).toEqual(initial.categories.slice(1));
  });

  it("still brings it back after a look at the round's name, or at a clue", async () => {
    render(editor({ initial: writtenPack(3) }));
    await click("Remove Topic 2");
    await openTab("Round 1");
    press("Escape");
    expect(tab("Round 1")).toHaveFocus();
    await click(/^Topic 1 for 200/);
    await click("Done");
    await click("Undo");
    expect(names()).toEqual(["Topic 1", "Topic 2", "Topic 3"]);
  });

  it("removes a row from every category, and brings it back with Ctrl+Z", async () => {
    render(editor({ initial: writtenPack(2) }));
    await click("Remove the row for 400");
    expect(values()).toEqual(["200", "600", "800", "1,000"]);
    expect(button("Topic 1 for 600, Answer 1.3")).toHaveFocus();
    expect(removed()).toHaveTextContent(/^Row for 400 removed$/);
    // In a field that takes back what was typed there.
    field("Pack title").focus();
    press("z", { ctrlKey: true });
    expect(values()).toHaveLength(4);
    button(/^Topic 1 for 600/).focus();
    press("z", { ctrlKey: true });
    expect(values()).toHaveLength(5);
    expect(button("Topic 2 for 400, Answer 2.2")).toBeInTheDocument();
  });

  it("keeps the last category and the last row", async () => {
    render(editor({ initial: writtenPack([1, 1]) }));
    for (const name of ["Remove Topic 1", "Remove the row for 200"]) {
      expect(button(name)).toHaveAttribute("aria-disabled", "true");
      await click(name);
    }
    expect(button("Topic 1 for 200, Answer 1.1")).toBeInTheDocument();
    expect(saveStatus()).toHaveTextContent(/^Saved$/);
  });
});

describe("the rounds of a pack", () => {
  it("adds a blank round 2 like the first one, which pays double", async () => {
    const onSave = saveMock();
    render(editor({ initial: writtenPack([3, 2]), onSave }));
    expect(button("Host a game")).toBeEnabled();
    await click("Round 2");
    expect(isThere("Round 2")).toBe(false);
    expect(tab("Round 2, 9 to go")).toHaveAttribute("aria-selected", "true");
    expect(field("Category 4 title")).toHaveFocus();
    expect(names()).toEqual(["", "", ""]);
    expect(values()).toEqual(["400", "800"]);
    expect(isThere("Host a game")).toBe(false);

    // From here on it has a size of its own.
    await click("Remove Category 4");
    await click("Add row");
    await click("Save");
    expect(onSave.mock.calls[0][0].dimensions).toEqual([
      { categories: 3, cluesPerCategory: 2 },
      { categories: 2, cluesPerCategory: 3 },
    ]);
  });

  it("removes round 2, and brings it back", async () => {
    const onSave = saveMock();
    render(editor({ initial: writtenPack(2, 1), onSave }));
    expect(isThere(/^Remove round/)).toBe(false);
    await openTab("Round 2");
    await click(/^Remove round/);
    expect(removed()).toHaveTextContent(/^Round 2 removed$/);
    expect(screen.getAllByRole("tab").map((el) => el.textContent)).toEqual(["Round 1", "Final"]);
    expect(names()).toEqual(["Topic 1", "Topic 2"]);
    await click("Undo");
    expect(tab("Round 2")).toHaveAttribute("aria-selected", "true");
    expect(names()).toEqual(["Topic 3"]);
    expect(saveStatus()).toHaveTextContent(/^Saved$/);

    await click(/^Remove round/);
    await click("Save");
    expect(onSave.mock.calls[0][0]).toEqual({
      ...writtenPack(2),
      scoring: { ...writtenPack(2).scoring },
    });
  });

  it("writes a round's name on its tab", async () => {
    const onSave = saveMock();
    render(editor({ initial: writtenPack(1, 1), onSave }));
    await openTab("Round 2");
    expect(screen.queryByRole("textbox", { name: "Round 2 name" })).toBeNull();
    await openTab("Round 2");
    expect(field("Round 2 name")).toHaveFocus();
    type("Round 2 name", "The hard ones");
    expect(screen.getByRole("tabpanel")).toHaveAccessibleName("The hard ones");
    press("Enter");
    expect(tab("The hard ones")).toHaveFocus();

    await openTab("The hard ones");
    type("Round 2 name", "Oops");
    press("Escape");
    expect(tab("The hard ones")).toHaveFocus();
    await click("Save");
    expect(onSave.mock.calls[0][0].scoring.rounds[1].title).toBe("The hard ones");

    // Without one it goes by its number again.
    await openTab("The hard ones");
    type("Round 2 name", "  ");
    expect(screen.getByRole("tabpanel")).toHaveAccessibleName("Round 2");
    type("Round 2 name", "");
    fireEvent.blur(field("Round 2 name"));
    expect(tab("Round 2")).toBeInTheDocument();
    expect(saveStatus()).toHaveTextContent("Unsaved changes");
  });

  it("moves over the tabs with the arrow keys", () => {
    render(editor({ initial: writtenPack(1, 1) }));
    tab("Round 1").focus();
    press("ArrowLeft");
    expect(tab("Final")).toHaveFocus();
    expect(tab("Final")).toHaveAttribute("aria-selected", "true");
    press("ArrowRight");
    press("ArrowRight");
    expect(tab("Round 2")).toHaveFocus();
    expect(tab("Round 1")).toHaveAttribute("tabindex", "-1");
    expect(screen.getByRole("tabpanel")).toHaveAccessibleName("Round 2");
  });
});

describe("the final clues", () => {
  it("stand on a tab of their own, a line of them for every round", async () => {
    render(editor({ initial: writtenPack(3, 2) }));
    await openTab("Final");
    const line = (name: string) =>
      within(screen.getByRole("group", { name }))
        .getAllByRole("button")
        .map((el) => el.getAttribute("aria-label"));
    expect(line("Round 1")).toEqual([
      "Topic 1, final clue, Final answer",
      "Topic 2, final clue, empty",
      "Topic 3, final clue, empty",
    ]);
    expect(line("Round 2")).toEqual(["Topic 4, final clue, empty", "Topic 5, final clue, empty"]);
    expect(screen.queryByRole("textbox", { name: /^Points|^Category/ })).toBeNull();

    await click(/^Topic 1, final clue/);
    expect(field("Clue")).toHaveValue("Final prompt");
    expect(isThere(/^Move clue/)).toBe(false);
    await click("Next clue");
    expect(dialog()).toHaveAccessibleName("Topic 2, final clue");
  });

  it("are one tab stop, with the arrow keys in between", async () => {
    render(editor({ initial: writtenPack(3, 2) }));
    await openTab("Final");
    const first = button(/^Topic 1, final clue/);
    first.focus();
    press("ArrowDown");
    expect(button(/^Topic 4, final clue/)).toHaveFocus();
    press("ArrowRight");
    expect(button(/^Topic 5, final clue/)).toHaveFocus();
    expect(first).toHaveAttribute("tabindex", "-1");
    press("Home");
    expect(first).toHaveFocus();
  });

  it("say that one is enough, and that a game picks one once there are more", async () => {
    render(editor({ initial: writtenPack(2) }));
    await openTab("Final");
    expect(screen.getByText("One is enough")).toBeVisible();
    await click("Topic 2, final clue, empty");
    type("Clue", "Another one");
    expect(screen.getByText("One gets picked")).toBeVisible();
    type("Clue", "");
    expect(screen.getByText("One is enough")).toBeVisible();
  });
});

describe("a pack that says more than the board shows", () => {
  it("isn't what a game has while its clues pay something else there", async () => {
    const initial = writtenPack([2, 2]);
    initial.categories[1].clues[1].tier = 5; // 1,000 in a game, beside one for 400.
    const calls: string[] = [];
    const onSave = saveMock().mockImplementation(async () => (calls.push("save"), "p1"));
    const onHost = async () => void calls.push("host");
    render(editor({ initial, onSave, onHost }));
    expect(button("Topic 2 for 400, Answer 2.2")).toBeInTheDocument();
    expect(saveStatus()).toHaveTextContent("Unsaved changes");
    await click("Host a game");
    expect(calls).toEqual(["save", "host"]);
    expect(onSave.mock.calls[0][0].categories[1].clues.map(({ tier }) => tier)).toEqual([1, 2]);
  });

  it("shows a final clue with only notes as one that has to be written", async () => {
    const initial = writtenPack(2);
    initial.categories[1].finalClue = {
      id: "final-2",
      tier: "final",
      prompt: "",
      answer: "",
      notes: "Something about ducks.",
    };
    render(editor({ initial }));
    expect(tab("Final, 1 to go")).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("One gets picked")).toBeVisible();
    await click("Topic 2, final clue, Notes, No clue");
    type("Clue", "D");
    type("Clue", "");
    expect(button("Topic 2, final clue, empty")).toBeInTheDocument();
    expect(tab("Final")).toBeInTheDocument();
    expect(screen.getByText("One is enough")).toBeVisible();
  });
});

describe("a draft of an older editor", () => {
  const draftKey = packDraftKey("account-1", "p1");
  afterEach(() => sessionStorage.clear());

  it("has the name and points of a round 2 that had no categories yet", async () => {
    const draft = writtenPack();
    const pointsByTier = { 1: 725, 2: 800, 3: 1200, 4: 1600, 5: 2000 };
    draft.scoring.rounds.push({ id: "round-2", title: "Bonus stage", pointsByTier });
    writeStoredDraft(draftKey, {
      ...draft,
      dimensions: { categories: 1, cluesPerCategory: 5 },
    });
    const onSave = saveMock();
    render(editor({ draftKey, onSave }));
    await click("Restore");
    expect(saveStatus()).toHaveTextContent("Unsaved changes");
    await click("Save");
    expect(onSave.mock.calls[0][0].scoring).toEqual(draft.scoring);
    await click("Round 2");
    expect(tab(/^Bonus stage/)).toHaveAttribute("aria-selected", "true");
    expect(values()).toEqual(["725", "800", "1,200", "1,600", "2,000"]);
  });

  it("shows every category when there are more than two rounds can hold, to take some out", async () => {
    writeStoredDraft(draftKey, {
      ...writtenPack(13),
      dimensions: { categories: 13, cluesPerCategory: 5 },
    });
    const onSave = saveMock();
    render(editor({ draftKey, onSave }));
    await click("Restore");
    await openTab("Round 2"); // There is no third one.
    expect(names()).toEqual([7, 8, 9, 10, 11, 12, 13].map((n) => `Topic ${n}`));
    expect(isThere("Add category")).toBe(false);
    await click("Save");
    expect(screen.getByRole("alert")).toHaveTextContent("Must be at most 6 categories.");
    expect(onSave).not.toHaveBeenCalled();

    await click("Remove Topic 13");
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

  /** Picks a file for a clue, which is open from then on. */
  async function pick(clue: string | RegExp = /^Topic 1 for 200/) {
    if (!dialog()) await click(clue);
    const input = document.querySelector('.ed-picture input[type="file"]')!;
    fireEvent.change(input, { target: { files: [png()] } });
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

    await pick();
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
    await click(/^Topic 1 for 200/);

    const textPaste = createEvent.paste(field("Clue"), { clipboardData: { files: [] } });
    fireEvent(field("Clue"), textPaste);
    expect(textPaste.defaultPrevented).toBe(false);
    expect(upload).not.toHaveBeenCalled();

    const picturePaste = createEvent.paste(field("Clue"), { clipboardData: { files: [png()] } });
    fireEvent(field("Clue"), picturePaste);
    expect(picturePaste.defaultPrevented).toBe(true);
    await screen.findByRole("button", { name: "Replace picture" });
  });

  it("gives a picture to the box it is dropped on", async () => {
    fakeBrowserImages();
    render(editor({ onUploadPicture: async () => NEW }));
    fireEvent.drop(button("Topic 1 for 400, Answer 1.2"), { dataTransfer: { files: [png()] } });
    await screen.findByRole("button", { name: "Topic 1 for 400, Answer 1.2, with a picture" });
  });

  it("holds Save and Host while a picture uploads, also for another clue", async () => {
    fakeBrowserImages();
    const { upload, finish } = pendingUploads();
    render(editor({ onUploadPicture: upload }));
    await pick();
    expect(button("Uploading…")).toBeInTheDocument();
    await click("Next clue");
    expect(button("Add picture")).toBeInTheDocument();
    expect(saveStatus()).toHaveTextContent("Uploading picture…");
    // The saved pack is finished, but it doesn't have the picture.
    expect(button("Host a game")).toBeDisabled();
    type("Pack title", "Edited title");
    expect(button("Uploading picture…")).toBeDisabled();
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
    await pick();
    expect(screen.getByRole("img", { name: "Old barn" })).toBeInTheDocument();
    await waitFor(() => expect(upload).toHaveBeenCalledTimes(1));
    await click("Remove picture");
    expect(screen.queryByRole("img")).toBeNull();
    expect(button("Add picture")).toHaveFocus();

    await finish(0, NEW);
    expect(screen.queryByRole("img")).toBeNull();
    expect(button("Add picture")).toBeVisible();
    expect(button("Save")).toBeEnabled();
  });

  it("doesn't wait for the picture of a category that was removed", async () => {
    fakeBrowserImages();
    const { upload, finish } = pendingUploads();
    render(editor({ initial: writtenPack(2), onUploadPicture: upload }));
    await pick();
    await waitFor(() => expect(upload).toHaveBeenCalledTimes(1));
    await click("Done");
    expect(button("Uploading picture…")).toBeDisabled();
    await click("Remove Topic 1");
    expect(saveStatus()).toHaveTextContent("Unsaved changes");
    expect(button("Save")).toBeEnabled();
    // Back with the category: then its picture is still on the way.
    await click("Undo");
    expect(button("Uploading picture…")).toBeDisabled();
    await finish(0, NEW);
    expect(button("Topic 1 for 200, Answer 1.1, with a picture")).toBeInTheDocument();
  });

  it.each([
    ["its category", "Round 1", /^Topic 1 for 400/, "Remove Topic 1"],
    ["its row", "Round 1", /^Topic 1 for 400/, "Remove the row for 400"],
    ["its round", "Round 2", /^Topic 3 for 800/, /^Remove round/],
    ["another category", "Round 1", /^Topic 1 for 400/, "Remove Topic 2"],
  ])("brings a picture back that arrived after %s was removed", async (...args) => {
    const [, round, clue, tool] = args;
    fakeBrowserImages();
    const { upload, finish } = pendingUploads();
    const onSave = saveMock();
    render(editor({ initial: writtenPack(2, 1), onSave, onUploadPicture: upload }));
    await openTab(round);
    const before = names();
    await pick(clue);
    await waitFor(() => expect(upload).toHaveBeenCalledTimes(1));
    await click("Done");
    await click(tool);
    if (tool !== "Remove Topic 2") await click("Save"); // Otherwise it waits for the picture.
    await finish(0, NEW);
    expect(removed()).toBeInTheDocument();
    await click("Undo");
    expect(names()).toEqual(before);
    expect(button(clue)).toHaveAccessibleName(/, with a picture$/);
    expect(saveStatus()).toHaveTextContent("Unsaved changes");
    await click("Save");
    const { categories } = onSave.mock.lastCall![0];
    const pictures = categories.flatMap(({ clues }) =>
      clues.flatMap(({ picture }) => picture ?? []),
    );
    expect(pictures).toEqual([{ id: NEW, alt: "" }]);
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
    await pick();
    await waitFor(() => expect(upload).toHaveBeenCalledTimes(1));
    await click("Done");
    await click("Discard draft");
    fireEvent.click(within(dialog()!).getByRole("button", { name: "Discard draft" }));
    await pick();
    await waitFor(() => expect(upload).toHaveBeenCalledTimes(2));

    const picture = () => screen.getByRole("img", { name: "Old barn" });
    await finish(0, `pic_${"c".repeat(43)}` as PictureId);
    expect(picture()).toHaveAttribute("src", `/api/pictures/${OLD}`);
    expect(button("Uploading picture…")).toBeDisabled();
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
    await pick();
    await waitFor(() => expect(upload).toHaveBeenCalledTimes(1));
    await click("Done");
    fireEvent.click(screen.getByRole("link", { name: "Back to my packs" }));
    await click("Leave without saving");
    expect(onNavigate).toHaveBeenCalledExactlyOnceWith("/packs");
    await finish(0, NEW); // The next page is still on its way.
    expect(sessionStorage.getItem(draftKey)).toBeNull();
  });

  it("shows in the clue why an upload failed, and changes nothing", async () => {
    fakeBrowserImages();
    const upload = vi.fn(async (): Promise<PictureId> => {
      throw new Error("Your account can store at most 100 MiB of pictures.");
    });
    render(editor({ onUploadPicture: upload }));
    await pick();
    expect(await screen.findByRole("alert")).toHaveTextContent(/at most 100 MiB of pictures/);
    expect(dialog()).toContainElement(screen.getByRole("alert"));
    expect(button("Add picture")).toBeVisible();
    expect(saveStatus()).toHaveTextContent(/^Saved$/);
    await click("Next clue");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says above the page why an upload failed that was dropped on the board", async () => {
    fakeBrowserImages();
    const onUploadPicture = async () => {
      throw new Error("Nope.");
    };
    render(editor({ onUploadPicture }));
    fireEvent.drop(button(/^Topic 1 for 400/), { dataTransfer: { files: [png()] } });
    expect(await screen.findByText("Nope.")).toBeVisible();
    expect(dialog()).toBeNull();
  });
});
