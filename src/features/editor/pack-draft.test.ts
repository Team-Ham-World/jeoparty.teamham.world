import { describe, expect, it } from "vitest";
import {
  roundSizes,
  validatePackDraft,
  validateQuestionPack,
  type Category,
  type DifficultyTier,
  type QuestionPack,
  type ScoringRound,
} from "@/features/content";
import { olderPack, writtenPack } from "@/test/packs";
import {
  addCategory,
  addRound,
  addRow,
  blankPack,
  categoryName,
  clueOrder,
  contentOf,
  describeSpot,
  findClue,
  gapsIn,
  isBlankClue,
  isUnused,
  moveCategory,
  moveClue,
  moveRow,
  openPack,
  packForSave,
  paysAsShown,
  removeCategory,
  removeRound2,
  removeRow,
  renameCategory,
  renameRound,
  setPoints,
  spotAt,
  tabOf,
  updateClue,
  type Sheet,
} from "./pack-draft";

const newSheet = () => openPack(blankPack());

const write = (sheet: Sheet, clueId: string) =>
  updateClue(sheet, clueId, () => ({ prompt: "A prompt", answer: "An answer" }));

const titles = (sheet: Sheet, round = 0) => sheet.rounds[round].categories.map((c) => c.title);
const column = (sheet: Sheet, index: number, round = 0) =>
  sheet.rounds[round].categories[index].clues.map(({ id }) => id);

/** The same pack with other tiers, one list per category. */
function withTiers(...tiers: DifficultyTier[][]): QuestionPack {
  const pack = writtenPack([tiers.length, tiers[0].length]);
  for (const [c, category] of pack.categories.entries())
    for (const [k, clue] of category.clues.entries()) clue.tier = tiers[c][k];
  return pack;
}

/** The same pack with these scoring rounds, each worth 100 times its number on top. Not all have a board. */
function withScoring(pack: QuestionPack, numbers: number[], defaultNumber: number): QuestionPack {
  const rounds = numbers.map((n): ScoringRound => ({
    id: `r${n}`,
    title: `Stage ${n}`,
    pointsByTier: { 1: n * 100, 2: n * 200, 3: n * 300, 4: n * 400, 5: n * 500 },
    notes: `About stage ${n}`,
  }));
  return { ...pack, scoring: { defaultRoundId: `r${defaultNumber}`, rounds } };
}

describe("opening and saving a pack", () => {
  it("has the pack's rows and categories on the board, and nothing else", () => {
    const { rounds } = openPack(writtenPack([4, 3], [6, 5]));
    expect(rounds.map(({ categories }) => categories.length)).toEqual([4, 6]);
    expect(rounds.map(({ points }) => points)).toEqual([
      [200, 400, 600],
      [400, 800, 1200, 1600, 2000], // Round 2 pays double when the pack doesn't say.
    ]);
    // There is a final clue to write in everywhere.
    for (const { categories } of rounds)
      for (const { finalClue } of categories) expect(finalClue.tier).toBe("final");
  });

  it("saves a pack nobody touched as it was, blank clues too", () => {
    expect(packForSave(openPack(writtenPack(1)))).toEqual(writtenPack(1));
    expect(packForSave(openPack(writtenPack([2, 3])))).toEqual(writtenPack([2, 3]));
    const blank = blankPack();
    expect(packForSave(openPack(blank)).dimensions).toEqual([
      { categories: 6, cluesPerCategory: 5 },
    ]);
    expect(validatePackDraft(packForSave(openPack(blank))).ok).toBe(true);
  });

  it("gives round 2 the points it plays with, once the pack is saved", () => {
    const saved = packForSave(openPack(writtenPack(6, 2)));
    expect(saved.scoring.rounds[1]).toMatchObject({
      title: "Round 2",
      pointsByTier: { 1: 400, 2: 800, 3: 1200, 4: 1600, 5: 2000 },
    });
    expect(validateQuestionPack(saved).ok).toBe(true);
    expect(packForSave(openPack(saved))).toEqual(saved);
    // The same every time. Or a draft that is opened again would look as if it had changes.
    expect(packForSave(openPack(writtenPack(6, 2)))).toEqual(saved);
  });

  it("gives round 2 an id that nothing else in the pack has", () => {
    // A file can call its parts anything.
    const named = (pack: QuestionPack) => {
      pack.categories[0].id = "round-2";
      pack.categories[1].clues[0].id = "round-3";
      pack.scoring.rounds[0].id = "x".repeat(120);
      pack.scoring.defaultRoundId = pack.scoring.rounds[0].id;
      return openPack(pack);
    };
    expect(validateQuestionPack(packForSave(named(writtenPack(6, 2)))).ok).toBe(true);
    expect(validatePackDraft(packForSave(addRound(named(writtenPack(6))))).ok).toBe(true);
  });

  it("splits an older pack after its sixth category, and saves the size of each round", () => {
    const sheet = openPack(olderPack(8));
    expect(titles(sheet)).toEqual([1, 2, 3, 4, 5, 6].map((n) => `Topic ${n}`));
    expect(titles(sheet, 1)).toEqual(["Topic 7", "Topic 8"]);
    expect(packForSave(sheet).dimensions).toEqual([
      { categories: 6, cluesPerCategory: 5 },
      { categories: 2, cluesPerCategory: 5 },
    ]);
    expect(packForSave(openPack(olderPack(3))).dimensions).toHaveLength(1);
  });

  it("opens a draft with more than two rounds can hold, to take some out", () => {
    let sheet = openPack(olderPack(13));
    expect(titles(sheet, 1)).toHaveLength(7);
    expect(validatePackDraft(packForSave(sheet)).ok).toBe(false);
    sheet = removeCategory(sheet, 1, 0);
    expect(validatePackDraft(packForSave(sheet)).ok).toBe(true);
  });

  it("saves the final clues that somebody wrote, and only those", () => {
    let sheet = openPack(writtenPack(3));
    const [, second, third] = sheet.rounds[0].categories;
    sheet = updateClue(sheet, third.finalClue.id, () => ({ prompt: "Half of it" }));
    const saved = packForSave(sheet);
    expect(saved.categories.map(({ finalClue }) => finalClue?.prompt)).toEqual([
      "Final prompt",
      undefined,
      "Half of it",
    ]);
    expect(saved.categories[1]).not.toHaveProperty("finalClue");
    expect(findClue(openPack(saved), second.finalClue.id)).toBeNull();
  });

  it.each([
    ["a clue", (category: Category) => Object.assign(category.clues[4], { tags: ["bees"] })],
    ["a category", (category: Category) => Object.assign(category, { notes: "Ask Ham." })],
    ["a round", (_: Category, pack: QuestionPack) => (pack.scoring.rounds[0].notes = "Slowly.")],
    ["the pack", (_: Category, pack: QuestionPack) => (pack.metadata = { from: "the attic" })],
    [
      "a blank final clue",
      (category: Category) =>
        (category.finalClue = {
          id: "final-2",
          tier: "final",
          prompt: "",
          answer: "",
          notes: "Something about ducks.",
        }),
    ],
  ])("keeps what only a file can say about %s", (_what, note) => {
    const pack = writtenPack(2);
    note(pack.categories[1], pack);
    expect(validatePackDraft(pack)).toEqual({ ok: true, data: pack });
    expect(packForSave(openPack(pack))).toEqual(pack);
  });

  it("forgets the notes on a clue once its author empties it", () => {
    const pack = writtenPack();
    pack.categories[0].clues[4].notes = "Say it slowly.";
    pack.categories[0].finalClue!.notes = "Drum roll.";
    let sheet = openPack(pack);
    const [{ clues, finalClue }] = sheet.rounds[0].categories;
    sheet = updateClue(sheet, clues[4].id, () => ({ prompt: "", answer: "" }));
    sheet = updateClue(sheet, finalClue.id, () => ({ prompt: "" }));
    const [category] = sheet.rounds[0].categories;
    expect(isBlankClue(category.clues[4])).toBe(true);
    expect(category.clues[4]).not.toHaveProperty("notes");
    expect(category.finalClue).toMatchObject({ answer: "Final answer", notes: "Drum roll." });
    sheet = updateClue(sheet, finalClue.id, () => ({ answer: "" }));
    expect(packForSave(sheet).categories[0]).not.toHaveProperty("finalClue");
  });

  it("can save a clue that was emptied and written again, however little a file said about it", () => {
    const pack = writtenPack();
    delete pack.categories[0].clues[0].type;
    let sheet = openPack(pack);
    const [id] = column(sheet, 0);
    sheet = updateClue(sheet, id, () => ({ prompt: "", answer: "", picture: undefined }));
    expect(validatePackDraft(packForSave(sheet)).ok).toBe(true);
    expect(validateQuestionPack(packForSave(write(sheet, id))).ok).toBe(true);
  });

  it("gives a pack that skips a row the rows it has, with the same points", () => {
    const pack = withTiers([1, 2, 4], [1, 2, 4]);
    const sheet = openPack(pack);
    expect(sheet.rounds[0].points).toEqual([200, 400, 800]);
    const saved = packForSave(sheet);
    expect(saved.categories[1].clues.map(({ id, tier }) => [id, tier])).toEqual([
      ["clue-2-1", 1],
      ["clue-2-2", 2],
      ["clue-2-3", 3],
    ]);
    expect(saved.scoring.rounds[0].pointsByTier).toMatchObject({ 1: 200, 2: 400, 3: 800 });
  });

  it("keeps what a row is worth where its clues have different values in an older pack", () => {
    // The first category lost its easiest clue once, and got a hard one instead.
    const sheet = openPack(withTiers([2, 3, 4, 5, 5], [1, 2, 3, 4, 5], [1, 2, 3, 4, 5]));
    expect(sheet.rounds[0].points).toEqual([200, 400, 600, 800, 1000]);

    // Nothing in the last row is worth 600. Then it is what the first clue there is worth.
    const other = openPack(withTiers([5, 2, 2], [4, 1, 4]));
    expect(other.rounds[0].points).toEqual([200, 400, 1000]);
    // The easiest one is on top, as in a game.
    expect(column(other, 0)).toEqual(["clue-1-2", "clue-1-3", "clue-1-1"]);
    expect(column(other, 1)).toEqual(["clue-2-2", "clue-2-1", "clue-2-3"]);
    expect(validateQuestionPack(packForSave(other)).ok).toBe(true);

    // Doubled values that are too high for a row have no say in the others.
    const high = writtenPack([6, 1], [6, 1]);
    high.scoring.rounds[0].pointsByTier = {
      1: 200,
      2: 501_000,
      3: 590_000,
      4: 710_000,
      5: 930_000,
    };
    const tiers: DifficultyTier[] = [1, 1, 2, 3, 4, 5];
    for (const [i, { clues }] of high.categories.slice(6).entries()) clues[0].tier = tiers[i];
    expect(openPack(high).rounds.map(({ points }) => points)).toEqual([[200], [400]]);
  });

  it("knows where a game would pay something else than the board shows", () => {
    const pays = (pack: QuestionPack) => paysAsShown(openPack(pack));
    expect(pays(writtenPack())).toBe(true);
    expect(pays(olderPack(12))).toBe(true); // Round 2 pays double by itself.
    expect(pays(withTiers([1, 2, 4], [1, 2, 4]))).toBe(true);
    expect(pays(withTiers([1, 2], [1, 3]))).toBe(false);
    // A row can't be worth more than a million, but the double of one can be.
    const high = olderPack(12);
    high.scoring.rounds[0].pointsByTier[5] = 750_000;
    expect(pays(high)).toBe(false);
    high.scoring.rounds[0].pointsByTier[5] = 500_000;
    expect(pays(high)).toBe(true);
    high.scoring.rounds.push({ ...high.scoring.rounds[0], id: "round-2" });
    expect(pays(high)).toBe(true); // Values of its own aren't doubled.
    // Once it is saved, the board is what a game has.
    for (const pack of [withTiers([1, 2], [1, 3]), withTiers([5, 5], [5, 1])])
      expect(pays(packForSave(openPack(pack)))).toBe(true);
  });

  it.each([
    ["one round", writtenPack(5)],
    ["two rounds", writtenPack(6, 2)],
    ["one list for both rounds", olderPack(8)],
  ])("keeps the scoring rounds that a pack with %s has no board for", (_what, pack) => {
    const four = withScoring(pack, [1, 2, 3, 4], 3);
    expect(validateQuestionPack(four).ok).toBe(true);
    const saved = packForSave(openPack(four));
    expect(validateQuestionPack(saved).ok).toBe(true);
    // A game takes the default first, and then the first of the others.
    expect(saved.scoring.defaultRoundId).toBe("r3");
    expect(saved.scoring.rounds.map(({ id }) => id)).toEqual(["r3", "r1", "r2", "r4"]);
    expect(saved.scoring.rounds).toEqual(expect.arrayContaining(four.scoring.rounds));
    expect(packForSave(openPack(saved))).toEqual(saved);
  });

  it("sees a change to a scoring round without a board", () => {
    const two = withScoring(writtenPack(3), [1, 2], 1);
    const content = contentOf(openPack(two));
    expect(contentOf(openPack(withScoring(writtenPack(3), [1], 1)))).not.toBe(content);
    two.scoring.rounds[1].title = "Bonus stage";
    expect(contentOf(openPack(two))).not.toBe(content);
  });

  it("gives a round without a name its number, and drops an empty description", () => {
    const sheet = openPack({ ...writtenPack(6, 1), description: "Ducks." });
    const saved = packForSave({
      ...renameRound(renameRound(sheet, 0, "  "), 1, ""),
      description: " ",
    });
    expect(saved.scoring.rounds.map(({ title }) => title)).toEqual(["Round 1", "Round 2"]);
    expect(saved).not.toHaveProperty("description");

    // Also one without a board, where nobody could write a name for it.
    const spare = withScoring(writtenPack(), [1, 2], 1);
    spare.scoring.rounds[1].title = "";
    expect(packForSave(openPack(spare)).scoring.rounds[1].title).toBe("Round 2");
  });

  it("sees a change in the words, not in the id that the server gives", () => {
    const sheet = openPack(writtenPack());
    expect(contentOf(openPack({ ...writtenPack(), id: "other" }))).toBe(contentOf(sheet));
    expect(contentOf({ ...sheet, title: "Other" })).not.toBe(contentOf(sheet));
  });
});

describe("what a pack still needs", () => {
  it("asks a new pack for everything on its board, and one final clue", () => {
    const sheet = newSheet();
    const gaps = gapsIn(sheet);
    const [first] = sheet.rounds[0].categories;
    expect(gaps).toHaveLength(1 + 6 + 30 + 1);
    expect(gaps.slice(0, 3)).toEqual([
      { categoryId: null, clueId: null },
      { categoryId: first.id, clueId: null },
      { categoryId: first.id, clueId: first.clues[0].id },
    ]);
    expect(gaps.at(-1)).toEqual({ categoryId: first.id, clueId: first.finalClue.id });
  });

  it("is happy with a single final clue, in any category", () => {
    const pack = writtenPack(6, 2);
    delete pack.categories[0].finalClue;
    const sheet = openPack(pack);
    expect(gapsIn(sheet)).toHaveLength(1);
    expect(gapsIn(write(sheet, sheet.rounds[1].categories[1].finalClue.id))).toEqual([]);
  });

  it("counts a round before its final clues, and round 2 in between", () => {
    let sheet = openPack(writtenPack(2, 2));
    const [round1, round2] = sheet.rounds;
    const half = [
      round1.categories[0].finalClue.id,
      round2.categories[1].clues[0].id,
      round1.categories[1].clues[2].id,
    ];
    for (const id of half) sheet = updateClue(sheet, id, () => ({ answer: "" }));
    const gaps = gapsIn(sheet);
    expect(gaps.map(({ clueId }) => clueId)).toEqual(half.reverse());
    expect(gaps.map((gap) => tabOf(gap, sheet))).toEqual([0, 1, "final"]);
    expect(tabOf({ categoryId: null, clueId: null }, sheet)).toBeNull();
  });

  it("finds a place in the saved pack on the board", () => {
    const sheet = openPack(writtenPack([2, 3], [3, 4]));
    const { id, clues, finalClue } = sheet.rounds[1].categories[1];
    const find = (path: string) => spotAt(path, sheet);
    expect(find("title")).toEqual({ categoryId: null, clueId: null });
    expect(find("categories[3].title")).toEqual({ categoryId: id, clueId: null });
    const clue = find("categories[3].clues[2].picture.alt");
    expect(clue).toEqual({ categoryId: id, clueId: clues[2].id });
    const final = find("categories[3].finalClue.answer");
    expect(final).toEqual({ categoryId: id, clueId: finalClue.id });
    expect([clue, final, find("title")].map((spot) => describeSpot(spot, sheet))).toEqual([
      "Topic 4 for 1,200",
      "Topic 4, final clue",
      "Pack",
    ]);
  });
});

describe("changing the board", () => {
  it("adds a blank category with as many clues as the others, up to what a pack can hold", () => {
    let sheet = openPack(writtenPack([5, 3]));
    sheet = addCategory(sheet, 0);
    expect(sheet.rounds[0].categories[5].clues.map(isBlankClue)).toEqual([true, true, true]);
    expect(packForSave(sheet).dimensions).toEqual([{ categories: 6, cluesPerCategory: 3 }]);
    expect(validatePackDraft(packForSave(sheet)).ok).toBe(true);
  });

  it("adds a row that goes on with the points in the same steps", () => {
    let sheet = openPack(writtenPack([2, 1]));
    sheet = addRow(sheet, 0); // Nothing to go by yet but the first one.
    expect(sheet.rounds[0].points).toEqual([200, 400]);
    sheet = setPoints(sheet, 0, 1, 500);
    sheet = addRow(sheet, 0);
    expect(sheet.rounds[0].points).toEqual([200, 500, 800]);
    expect(packForSave(sheet).dimensions).toEqual([{ categories: 2, cluesPerCategory: 3 }]);
    // Never less than the row above it, or more than a pack can hold.
    expect(addRow(setPoints(sheet, 0, 2, 100), 0).rounds[0].points).toEqual([200, 500, 100, 100]);
    const high = setPoints(sheet, 0, 2, 900_000);
    expect(addRow(high, 0).rounds[0].points[3]).toBe(1_000_000);
    expect(validatePackDraft(packForSave(addRow(high, 0))).ok).toBe(true);
  });

  it("takes a row out with its points and its clue in every category", () => {
    const sheet = removeRow(openPack(writtenPack(2)), 0, 1);
    expect(sheet.rounds[0].points).toEqual([200, 600, 800, 1000]);
    expect(column(sheet, 1)).toEqual(["clue-2-1", "clue-2-3", "clue-2-4", "clue-2-5"]);
    const saved = packForSave(sheet);
    expect(saved.categories[1].clues.map(({ tier }) => tier)).toEqual([1, 2, 3, 4]);
    expect(validateQuestionPack(saved).ok).toBe(true);
  });

  it("moves the clues of a row, and the points stay", () => {
    const sheet = moveRow(openPack(writtenPack(2)), 0, 0, 1);
    expect(sheet.rounds[0].points).toEqual([200, 400, 600, 800, 1000]);
    expect([0, 1].map((index) => column(sheet, index).slice(0, 3))).toEqual([
      ["clue-1-2", "clue-1-1", "clue-1-3"],
      ["clue-2-2", "clue-2-1", "clue-2-3"],
    ]);
  });

  it("moves a single clue, and the one there takes its place", () => {
    const sheet = moveClue(openPack(writtenPack(2)), { round: 0, column: 1 }, 0, 4);
    expect(column(sheet, 0)[0]).toBe("clue-1-1");
    const { clues } = packForSave(sheet).categories[1];
    expect([clues[0], clues[4]].map(({ id, tier }) => [id, tier])).toEqual([
      ["clue-2-5", 1],
      ["clue-2-1", 5],
    ]);
  });

  it("moves, renames and removes a category of either round", () => {
    let sheet = openPack(writtenPack(2, 3));
    sheet = moveCategory(sheet, 1, 0, 1);
    expect(titles(sheet, 1)).toEqual(["Topic 4", "Topic 3", "Topic 5"]);
    sheet = renameCategory(sheet, 1, 1, "Ducks");
    sheet = removeCategory(sheet, 1, 0);
    expect(titles(sheet, 1)).toEqual(["Ducks", "Topic 5"]);
    expect(titles(sheet)).toEqual(["Topic 1", "Topic 2"]);
    expect(packForSave(sheet).categories.map(({ title }) => title)).toEqual([
      "Topic 1",
      "Topic 2",
      "Ducks",
      "Topic 5",
    ]);
  });

  it("numbers a category until it has a title, on through round 2", () => {
    const sheet = openPack(writtenPack(2, 2));
    const [{ id }] = sheet.rounds[1].categories;
    expect(categoryName(sheet, id)).toBe("Topic 3");
    expect(categoryName(renameCategory(sheet, 1, 0, " "), id)).toBe("Category 3");
  });

  it("changes nothing for a clue that is gone", () => {
    const sheet = openPack(writtenPack(2));
    expect(write(sheet, "gone")).toBe(sheet);
    expect(write(sheet, "clue-1-1")).not.toBe(sheet);
  });

  it("tells a clue with only notes from one that nobody used", () => {
    const [{ clues, finalClue }] = openPack(writtenPack()).rounds[0].categories;
    const blank = { prompt: " ", answer: "" };
    expect([clues[0], finalClue].map(isUnused)).toEqual([false, false]);
    expect([clues[0], finalClue].map((clue) => isUnused({ ...clue, ...blank }))).toEqual([
      true,
      true,
    ]);
    expect(isUnused({ ...finalClue, ...blank, notes: "Something about ducks." })).toBe(false);
  });

  it("finds a clue by id, wherever it is", () => {
    const sheet = openPack(writtenPack(2, 2));
    expect(findClue(sheet, "clue-4-3")).toMatchObject({ round: 1, column: 1, row: 2 });
    expect(findClue(sheet, "final-1")).toMatchObject({ round: 0, column: 0, row: "final" });
    expect(findClue(sheet, "gone")).toBeNull();
  });

  it("goes down each category of a round, or along the final clues of both", () => {
    const sheet = openPack(writtenPack([2, 2], [1, 3]));
    expect(clueOrder(sheet, 0)).toEqual(["clue-1-1", "clue-1-2", "clue-2-1", "clue-2-2"]);
    expect(clueOrder(sheet, 1)).toEqual(["clue-3-1", "clue-3-2", "clue-3-3"]);
    expect(clueOrder(sheet, "final")).toHaveLength(3);
    expect(clueOrder(sheet, "final")[0]).toBe("final-1");
  });
});

describe("round 2", () => {
  it("starts as big as round 1, blank, and pays double", () => {
    const sheet = addRound(setPoints(openPack(writtenPack([4, 3])), 0, 2, 700));
    const [, second] = sheet.rounds;
    expect(second).toMatchObject({ title: "Round 2", points: [400, 800, 1400] });
    expect(second.categories).toHaveLength(4);
    expect(second.categories.every(({ clues }) => clues.every(isBlankClue))).toBe(true);
    const saved = packForSave(sheet);
    expect(roundSizes(saved.dimensions)).toEqual([
      { categories: 4, cluesPerCategory: 3 },
      { categories: 4, cluesPerCategory: 3 },
    ]);
    expect(validatePackDraft(saved).ok).toBe(true);
  });

  it("can't be worth more than a pack can hold, however high round 1 is", () => {
    const sheet = addRound(setPoints(openPack(writtenPack()), 0, 4, 900_000));
    expect(sheet.rounds[1].points).toEqual([400, 800, 1200, 1600, 1_000_000]);
    expect(validatePackDraft(packForSave(sheet)).ok).toBe(true);
  });

  it("leaves nothing behind when it goes, not even its points", () => {
    const one = openPack(writtenPack(2));
    let sheet = setPoints(renameRound(addRound(one), 1, "Hard mode"), 1, 0, 5000);
    expect(packForSave(sheet).scoring.rounds[1]).toMatchObject({
      title: "Hard mode",
      pointsByTier: { 1: 5000, 2: 800 },
    });
    sheet = removeRound2(sheet);
    expect(packForSave(sheet)).toEqual(writtenPack(2));
    expect(addRound(sheet).rounds[1]).toMatchObject({ title: "Round 2", points: { 0: 400 } });
  });

  it("takes the first scoring round to spare, and starts afresh once it was removed", () => {
    let sheet = addRound(openPack(withScoring(writtenPack([2, 3]), [1, 2, 3, 4], 3)));
    expect(sheet.rounds[1]).toMatchObject({ title: "Stage 1", points: [100, 200, 300] });
    const { rounds } = packForSave(sheet).scoring;
    expect(rounds.map(({ id }) => id)).toEqual(["r3", "r1", "r2", "r4"]);
    expect(rounds[1].notes).toBe("About stage 1");
    expect(validatePackDraft(packForSave(sheet)).ok).toBe(true);
    sheet = removeRound2(sheet);
    expect(packForSave(sheet).scoring.rounds.map(({ id }) => id)).toEqual(["r3"]);
    expect(addRound(sheet).rounds[1]).toMatchObject({
      title: "Round 2",
      points: [600, 1200, 1800],
    });
  });
});
