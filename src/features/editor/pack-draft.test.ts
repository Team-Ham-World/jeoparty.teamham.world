import { describe, expect, it } from "vitest";
import {
  validatePackDraft,
  validateQuestionPack,
  type Category,
  type DifficultyTier,
  type QuestionPack,
} from "@/features/content";
import { writtenPack } from "@/test/packs";
import {
  FINAL_ROW,
  addSecondBoard,
  blankPack,
  categoryName,
  contentOf,
  findClue,
  gapsIn,
  isBlankCategory,
  isBlankClue,
  isSecondBoardWritten,
  moveCategory,
  nextClueId,
  openPack,
  packForSave,
  removeCategory,
  roundScoring,
  spotAt,
  swapClues,
  updateCategory,
  updateClue,
  updateRoundScoring,
} from "./pack-draft";

const newSheet = () => openPack(blankPack());

/** Writes the clue at a column and row, both counted from 0. */
function write(sheet: QuestionPack, column: number, row: number): QuestionPack {
  const { clues, finalClue } = sheet.categories[column];
  const { id } = row === FINAL_ROW ? finalClue! : clues[row];
  return updateClue(sheet, id, () => ({ prompt: "A prompt", answer: "An answer" }));
}

const rename = (sheet: QuestionPack, column: number, title: string) =>
  updateCategory(sheet, sheet.categories[column].id, (category) => ({ ...category, title }));

/** The same pack with other tiers, one list per category. */
function withTiers(...tiers: DifficultyTier[][]): QuestionPack {
  const pack = writtenPack(tiers.length);
  return {
    ...pack,
    dimensions: { categories: tiers.length, cluesPerCategory: tiers[0].length },
    categories: pack.categories.map((category, c) => ({
      ...category,
      clues: tiers[c].map((tier, k) => ({ ...category.clues[k], tier })),
    })),
  };
}

describe("opening and saving a pack", () => {
  it("opens as whole boards, with a cell for every clue and final clue", () => {
    for (const [pack, categories] of [
      [blankPack(), 6],
      [writtenPack(2), 6],
      [writtenPack(7), 12],
    ] as const) {
      const sheet = openPack(pack);
      expect(sheet.categories).toHaveLength(categories);
      for (const { clues, finalClue } of sheet.categories) {
        expect(clues.map(({ tier }) => tier)).toEqual([1, 2, 3, 4, 5]);
        expect(finalClue).toBeDefined();
      }
    }
  });

  it("saves a pack nobody touched exactly as it was", () => {
    expect(packForSave(openPack(writtenPack(1)))).toEqual(writtenPack(1));
    expect(packForSave(openPack(writtenPack(8)))).toEqual(writtenPack(8));
  });

  it("leaves out the categories and rows that stayed blank", () => {
    let sheet = rename(rename(newSheet(), 1, "Second"), 4, "Fifth");
    sheet = write(write(write(sheet, 1, 0), 1, 3), 4, 0);
    const saved = packForSave(sheet);
    expect(saved.categories.map(({ title }) => title)).toEqual(["Second", "Fifth"]);
    expect(saved.dimensions).toEqual({ categories: 2, cluesPerCategory: 2 });
    // The 800 row is used in one of them, so the other keeps an empty clue there.
    expect(saved.categories.map(({ clues }) => clues.map(({ tier }) => tier))).toEqual([
      [1, 4],
      [1, 4],
    ]);
    expect(isBlankClue(saved.categories[1].clues[1])).toBe(true);
    expect(saved.categories.every((category) => !("finalClue" in category))).toBe(true);
  });

  it.each([
    ["a clue", (category: Category) => Object.assign(category.clues[4], { tags: ["bees"] })],
    ["a category", (category: Category) => Object.assign(category, { notes: "Ask Ham." })],
  ])("keeps what only a file can say about %s, and never calls that blank", (_what, note) => {
    const pack = writtenPack(2);
    const [, second] = pack.categories;
    second.title = "";
    second.clues = second.clues.map((clue) => ({ ...clue, prompt: "", answer: "" }));
    note(second);
    expect(validatePackDraft(pack)).toEqual({ ok: true, data: pack });
    const sheet = openPack(pack);
    expect(sheet.categories.map(isBlankCategory)).toEqual([false, false, true, true, true, true]);
    expect(packForSave(sheet)).toEqual(pack);
  });

  it("forgets the notes on a clue once its author empties it", () => {
    const pack = writtenPack();
    pack.categories[0].clues[4].notes = "Say it slowly.";
    pack.categories[0].finalClue!.notes = "Drum roll.";
    let sheet = openPack(pack);
    const [{ clues, finalClue }] = sheet.categories;
    sheet = updateClue(sheet, clues[4].id, () => ({ prompt: "", answer: "" }));
    sheet = updateClue(sheet, finalClue!.id, () => ({ prompt: "" }));
    const [category] = sheet.categories;
    expect(isBlankClue(category.clues[4])).toBe(true);
    expect(category.finalClue).toMatchObject({ answer: "Final answer", notes: "Drum roll." });
    expect(packForSave(sheet).dimensions.cluesPerCategory).toBe(4);
  });

  it("can save a clue that was emptied and written again, however little a file said about it", () => {
    const pack = writtenPack();
    delete pack.categories[0].clues[0].type;
    let sheet = openPack(pack);
    const { id } = sheet.categories[0].clues[0];
    sheet = updateClue(sheet, id, () => ({ prompt: "", answer: "", picture: undefined }));
    expect(validatePackDraft(packForSave(sheet)).ok).toBe(true);
    sheet = updateClue(sheet, id, () => ({ prompt: "Again", answer: "And again" }));
    expect(validateQuestionPack(packForSave(sheet)).ok).toBe(true);
  });

  it("can save a pack that only has a title", () => {
    const saved = packForSave({ ...newSheet(), title: "Some day" });
    expect(saved.dimensions).toEqual({ categories: 1, cluesPerCategory: 1 });
    expect(validatePackDraft(saved).ok).toBe(true);
    expect(validateQuestionPack(saved).ok).toBe(false);
  });

  it("leaves the row free that a pack with fewer clues skips", () => {
    const pack = withTiers([1, 2, 4], [1, 2, 4]);
    const sheet = openPack(pack);
    expect(sheet.categories[0].clues.map(({ tier }) => tier)).toEqual([1, 2, 3, 4, 5]);
    expect(sheet.categories[0].clues.map(isBlankClue)).toEqual([false, false, true, false, true]);
    expect(packForSave(sheet)).toEqual(pack);
  });

  it("keeps the values of a pack whose categories don't share them", () => {
    const pack = withTiers([2, 2, 5], [1, 4, 4]);
    const sheet = openPack(pack);
    expect(sheet.categories[1].clues.slice(0, 3).map(({ id }) => id)).toEqual(
      pack.categories[1].clues.map(({ id }) => id),
    );
    expect(packForSave(sheet)).toEqual(pack);
  });

  it("gives a round without a name its number, and drops an empty description", () => {
    const sheet = updateRoundScoring(openPack({ ...writtenPack(), description: " " }), 0, {
      title: "  ",
    });
    const saved = packForSave(sheet);
    expect(saved.scoring.rounds[0].title).toBe("Round 1");
    expect(saved).not.toHaveProperty("description");
  });

  it("sees a change in the words, not in the id that the server gives", () => {
    const sheet = openPack(writtenPack());
    expect(contentOf({ ...sheet, id: "other" })).toBe(contentOf(sheet));
    expect(contentOf({ ...sheet, title: "Other" })).not.toBe(contentOf(sheet));
  });
});

describe("what a pack still needs", () => {
  it("asks a new pack for a title, a category, a clue and a final clue", () => {
    const sheet = newSheet();
    const [{ id, clues, finalClue }] = sheet.categories;
    expect(gapsIn(sheet)).toEqual([
      { categoryId: null, clueId: null },
      { categoryId: id, clueId: null },
      { categoryId: id, clueId: clues[0].id },
      { categoryId: id, clueId: finalClue!.id },
    ]);
  });

  it("asks for the rest of a row once one clue in it is written", () => {
    const sheet = write(openPack(writtenPack(2)), 2, 1);
    const { id, clues } = sheet.categories[2];
    expect(gapsIn(sheet)).toEqual([
      { categoryId: id, clueId: null },
      ...[0, 2, 3, 4].map((row) => ({ categoryId: id, clueId: clues[row].id })),
    ]);
  });

  it("is happy with a single final clue, in any category", () => {
    const pack = writtenPack(3);
    delete pack.categories[0].finalClue;
    const sheet = openPack(pack);
    expect(gapsIn(sheet)).toHaveLength(1);
    expect(gapsIn(write(sheet, 2, FINAL_ROW))).toEqual([]);
  });

  it("wants the whole of a round 2 that was started, last of all", () => {
    const sheet = addSecondBoard(openPack(writtenPack(6)));
    const blankFrom = (column: number) =>
      sheet.categories.slice(column).map(({ id }) => ({ categoryId: id, clueId: null }));
    expect(gapsIn(sheet)).toEqual(blankFrom(6));
    const started = gapsIn(write(rename(sheet, 6, "Seventh"), 6, 0));
    expect(started.slice(0, 4).every(({ clueId }) => clueId !== null)).toBe(true);
    expect(started.slice(4)).toEqual(blankFrom(7));
    expect(gapsIn(openPack(writtenPack(12)))).toEqual([]);
  });

  it("finds a place in the saved pack back on the board", () => {
    // Column 0 and row 0 stay blank, so nothing has the same number in both.
    let sheet = rename(newSheet(), 1, "Second");
    sheet = write(sheet, 1, 2);
    const saved = packForSave(sheet);
    const { id, clues, finalClue } = sheet.categories[1];
    const find = (path: string) => spotAt(path, saved, sheet);
    expect(find("title")).toEqual({ categoryId: null, clueId: null });
    expect(find("categories[0].title")).toEqual({ categoryId: id, clueId: null });
    expect(find("categories[0].clues[0].picture.alt")).toEqual({
      categoryId: id,
      clueId: clues[2].id,
    });
    expect(find("categories[0].finalClue.answer")).toEqual({
      categoryId: id,
      clueId: finalClue!.id,
    });
  });
});

describe("rearranging a pack", () => {
  it("trades two clues' values, and the values stay with their rows", () => {
    const sheet = swapClues(openPack(writtenPack()), "category-1", 0, 4);
    const [{ clues }] = sheet.categories;
    expect(clues.map(({ id, tier }) => [id, tier])).toEqual([
      ["clue-1-5", 1],
      ["clue-1-2", 2],
      ["clue-1-3", 3],
      ["clue-1-4", 4],
      ["clue-1-1", 5],
    ]);
  });

  it("moves a category to another column", () => {
    const sheet = moveCategory(openPack(writtenPack(3)), 0, 2);
    expect(sheet.categories.slice(0, 3).map(({ title }) => title)).toEqual([
      "Topic 2",
      "Topic 3",
      "Topic 1",
    ]);
  });

  it("closes the gap a removed category leaves, and keeps the board whole", () => {
    const sheet = removeCategory(openPack(writtenPack(3)), "category-2");
    expect(sheet.categories).toHaveLength(6);
    expect(sheet.categories.slice(0, 3).map(({ title }) => title)).toEqual([
      "Topic 1",
      "Topic 3",
      "",
    ]);
    expect(isBlankCategory(sheet.categories[5])).toBe(true);
  });

  it("adds no blank category while there are more than two rounds can hold", () => {
    let sheet = openPack(writtenPack(13));
    expect(sheet.categories).toHaveLength(13);
    sheet = removeCategory(sheet, "category-1");
    expect(sheet.categories.map(({ title }) => title)).toEqual(
      Array.from({ length: 12 }, (_, index) => `Topic ${index + 2}`),
    );
    sheet = removeCategory(sheet, "category-2");
    expect(sheet.categories).toHaveLength(12);
    expect(isBlankCategory(sheet.categories[11])).toBe(true);
  });

  it("goes down each category, then along the final clues", () => {
    const sheet = openPack(writtenPack(2));
    const [first, second] = sheet.categories;
    const last = sheet.categories[5];
    expect(nextClueId(sheet, first.clues[0].id)).toBe(first.clues[1].id);
    expect(nextClueId(sheet, first.clues[4].id)).toBe(second.clues[0].id);
    expect(nextClueId(sheet, last.clues[4].id)).toBe(first.finalClue!.id);
    expect(nextClueId(sheet, first.finalClue!.id)).toBe(second.finalClue!.id);
    expect(nextClueId(sheet, last.finalClue!.id)).toBeNull();
  });

  it("finds a clue by id, wherever it is", () => {
    const sheet = openPack(writtenPack(2));
    expect(findClue(sheet, "clue-2-3")).toMatchObject({ column: 1, row: 2 });
    expect(findClue(sheet, "final-1")).toMatchObject({ column: 0, row: FINAL_ROW });
    expect(findClue(sheet, "gone")).toBeNull();
  });

  it("numbers a category until it has a title", () => {
    const sheet = openPack(writtenPack(1));
    expect(categoryName(sheet, sheet.categories[0].id)).toBe("Topic 1");
    expect(categoryName(sheet, sheet.categories[2].id)).toBe("Category 3");
  });
});

describe("round 2", () => {
  it("pays double until it gets values of its own", () => {
    const sheet = addSecondBoard(openPack(writtenPack(6)));
    expect(sheet.categories).toHaveLength(12);
    expect(roundScoring(sheet, 1)).toMatchObject({
      title: "Round 2",
      pointsByTier: { 1: 400, 5: 2000 },
    });
    expect(packForSave(sheet).scoring.rounds).toHaveLength(1);

    const pointsByTier = { ...roundScoring(sheet, 1).pointsByTier, 5: 5000 };
    const changed = updateRoundScoring(sheet, 1, { pointsByTier });
    expect(roundScoring(changed, 1).pointsByTier).toEqual({
      1: 400,
      2: 800,
      3: 1200,
      4: 1600,
      5: 5000,
    });
    expect(roundScoring(changed, 0).pointsByTier[5]).toBe(1000);
    const saved = packForSave(changed);
    expect(saved.scoring.rounds).toHaveLength(2);
    expect(validateQuestionPack(saved).ok).toBe(true);
  });

  it("can't be worth more than a pack can hold, however high round 1 is", () => {
    let sheet = addSecondBoard(openPack(writtenPack(6)));
    const high = { ...roundScoring(sheet, 0).pointsByTier, 5: 900_000 };
    sheet = updateRoundScoring(sheet, 0, { pointsByTier: high });
    expect(roundScoring(sheet, 1).pointsByTier[5]).toBe(1_800_000); // double, as a game plays it
    sheet = updateRoundScoring(sheet, 1, { title: "Hard mode" });
    expect(roundScoring(sheet, 1).pointsByTier).toMatchObject({ 1: 400, 5: 1_000_000 });
    expect(validatePackDraft(packForSave(sheet)).ok).toBe(true);
  });

  it("knows whether there is anything in it to lose", () => {
    const blank = addSecondBoard(openPack(writtenPack(6)));
    expect(isSecondBoardWritten(blank)).toBe(false);
    expect(isSecondBoardWritten(rename(blank, 6, "Seventh"))).toBe(true);
    expect(isSecondBoardWritten(write(blank, 11, FINAL_ROW))).toBe(true);
    expect(isSecondBoardWritten(updateRoundScoring(blank, 1, { title: "Hard mode" }))).toBe(true);
    const pointsByTier = { ...roundScoring(blank, 1).pointsByTier, 1: 700 };
    expect(isSecondBoardWritten(updateRoundScoring(blank, 1, { pointsByTier }))).toBe(true);
    // Round 1 stays, so what is in there doesn't count.
    expect(isSecondBoardWritten(updateRoundScoring(blank, 0, { title: "Warm-up" }))).toBe(false);
  });

  it("changes round 1 without touching a second round's own values", () => {
    const sheet = updateRoundScoring(openPack(writtenPack(12)), 1, { title: "Hard mode" });
    const changed = updateRoundScoring(sheet, 0, { title: "Warm-up" });
    expect([0, 1].map((round) => roundScoring(changed, round).title)).toEqual([
      "Warm-up",
      "Hard mode",
    ]);
    expect(changed.scoring.rounds).toHaveLength(2);
  });
});
