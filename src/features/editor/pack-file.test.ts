import { describe, expect, it } from "vitest";
import type { PictureId, QuestionPack } from "@/features/content";
import { olderPack, writtenPack } from "@/test/packs";
import { exportFileName, readPackFile, withoutPictures } from "./pack-file";

const fileOf = (pack: QuestionPack) => new File([JSON.stringify(pack)], "friday.json");

describe("importing a pack", () => {
  it("reads a finished pack and an unfinished one", async () => {
    const pack = writtenPack(2);
    await expect(readPackFile(fileOf(pack))).resolves.toEqual({ pack });
    pack.title = "";
    pack.categories[1].clues[3].answer = "";
    await expect(readPackFile(fileOf(pack))).resolves.toEqual({ pack });
  });

  it("keeps every clue and category, blank ones too, but no blank final clue", async () => {
    const pack = writtenPack([3, 4], [2, 5]);
    pack.scoring.rounds.push({ ...pack.scoring.rounds[0], id: "round-2", title: "Round 2" });
    pack.categories[0].clues[0].notes = "Say it slowly.";
    const blank = { prompt: "", answer: "" };
    Object.assign(pack.categories[1].clues[3], blank);
    Object.assign(pack.categories[2], { title: "" });
    const file = structuredClone(pack);
    file.categories[1].finalClue = { id: "final-2", tier: "final", type: "text", ...blank };
    await expect(readPackFile(fileOf(file))).resolves.toEqual({ pack });
  });

  it("gives an older file the sizes of its rounds", async () => {
    const read = await readPackFile(fileOf(olderPack(8)));
    expect(read).toMatchObject({
      pack: {
        dimensions: [
          { categories: 6, cluesPerCategory: 5 },
          { categories: 2, cluesPerCategory: 5 },
        ],
      },
    });
  });

  it("begins with the scoring round that an older file calls its default", async () => {
    const pack = olderPack(8);
    const [round] = pack.scoring.rounds;
    pack.scoring = {
      defaultRoundId: "third",
      rounds: ["first", "second", "third", "fourth"].map((id, index) => ({
        ...round,
        id,
        title: `The ${id}`,
        pointsByTier: { 1: 100 + index, 2: 200 + index, 3: 300, 4: 400, 5: 500 },
      })),
    };
    const { rounds } = pack.scoring;
    await expect(readPackFile(fileOf(pack))).resolves.toMatchObject({
      pack: {
        // Round 2 is the first of the others. The rest stays in the file, in its order.
        scoring: { defaultRoundId: "third", rounds: [2, 0, 1, 3].map((index) => rounds[index]) },
      },
    });
  });

  it("says where the first problem is, in the words of the board", async () => {
    const pack = writtenPack(2);
    pack.categories[1].clues[3].answer = "x".repeat(501);
    pack.scoring.rounds[0].pointsByTier[1] = 0;
    await expect(readPackFile(fileOf(pack))).resolves.toEqual({
      problem: expect.stringMatching(/^Couldn’t import friday\.json\. .+ \(and 1 more problem\)$/),
    });
    pack.scoring.rounds[0].pointsByTier[1] = 200;
    await expect(readPackFile(fileOf(pack))).resolves.toEqual({
      problem: expect.stringContaining("Category 2, clue 4, answer: "),
    });
  });

  it("says how many clues are missing in a category", async () => {
    const pack = writtenPack(2, 2);
    pack.categories[3].clues.length = 4;
    await expect(readPackFile(fileOf(pack))).resolves.toEqual({
      problem:
        "Couldn’t import friday.json. Category 4, clues: Every category in a round needs the same number of clues: 5 here, but this one has 4.",
    });
  });

  it("refuses a file that isn't a pack", async () => {
    for (const content of ["hello", "[]", JSON.stringify({ title: "My notes" })])
      await expect(readPackFile(new File([content], "notes.txt"))).resolves.toEqual({
        problem: "Couldn’t import notes.txt. It isn’t a question pack.",
      });
  });

  it("can leave out the pictures the server refused, and names their clues", () => {
    const pack = writtenPack();
    const [{ clues, finalClue }] = pack.categories;
    const picture = (letter: string) => ({
      id: `pic_${letter.repeat(43)}` as PictureId,
      alt: `Picture ${letter}`,
    });
    clues[0].picture = picture("a");
    clues[1].picture = picture("b");
    finalClue!.picture = picture("a");
    const refused = ["categories[0].clues[0].picture", "categories[0].finalClue.picture"];
    const rest = withoutPictures(
      pack,
      refused.map((path) => ({ path, message: "Not stored." })),
    );
    const plain = writtenPack();
    plain.categories[0].clues[1].picture = picture("b");
    expect(rest).toEqual({ pack: plain, clues: ["Topic 1 for 200", "Topic 1, final clue"] });
    expect(clues[0].picture).toEqual(picture("a")); // the pack that was read stays as it is
  });

  it("blanks a clue that was only such a picture", () => {
    const pack = writtenPack();
    const [{ clues, finalClue }] = pack.categories;
    for (const clue of [clues[4], finalClue!])
      Object.assign(clue, {
        prompt: "",
        answer: "",
        picture: { id: `pic_${"a".repeat(43)}`, alt: "" },
      });
    const refused = ["categories[0].clues[4].picture", "categories[0].finalClue.picture"];
    const rest = withoutPictures(
      pack,
      refused.map((path) => ({ path, message: "Not stored." })),
    );
    expect(rest.clues).toEqual(["Topic 1 for 1,000", "Topic 1, final clue"]);
    expect(rest.pack.categories[0].clues[4]).not.toHaveProperty("picture");
    expect(rest.pack.categories[0]).not.toHaveProperty("finalClue");
  });
});

describe("the name of an exported file", () => {
  it("comes from the pack's title", () => {
    expect(exportFileName("Friday Night: Brain Melt!")).toBe("friday-night-brain-melt.json");
  });

  it("has a default for a title that leaves nothing to use", () => {
    for (const title of ["日本語クイズ", "???", "   ", ""])
      expect(exportFileName(title)).toBe("ham-quiz-pack.json");
  });
});
