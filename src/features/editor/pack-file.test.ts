import { describe, expect, it } from "vitest";
import type { PictureId, QuestionPack } from "@/features/content";
import { writtenPack } from "@/test/packs";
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

  it("leaves out rows, categories and final clues with nothing in them, and keeps notes", async () => {
    const pack = writtenPack(3);
    pack.categories[0].clues[0].notes = "Say it slowly.";
    const empty = { prompt: "", answer: "" };
    const file = structuredClone(pack);
    for (const { clues } of file.categories) Object.assign(clues[4], empty);
    file.categories[1].finalClue = { id: "final-2", tier: "final", type: "text", ...empty };
    Object.assign(file.categories[2], { title: " " });
    for (const clue of file.categories[2].clues) Object.assign(clue, empty);

    pack.categories.length = 2;
    for (const category of pack.categories) category.clues.length = 4;
    pack.dimensions = { categories: 2, cluesPerCategory: 4 };
    await expect(readPackFile(fileOf(file))).resolves.toEqual({ pack });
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

  it("leaves out a clue that was only such a picture", () => {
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
    expect(rest.pack.dimensions).toEqual({ categories: 1, cluesPerCategory: 4 });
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
