import type { Category, DifficultyTier, QuestionPack } from "@/features/content";

const TIERS: DifficultyTier[] = [1, 2, 3, 4, 5];

/**
 * A finished pack the way the server stores it. Say how many categories each round has, with five
 * clues each, or [categories, clues]. They are "Topic 1", "Topic 2" and so on through both rounds,
 * with "Prompt 1.1", "Answer 1.1", and one final clue in the first.
 */
export function writtenPack(...rounds: (number | [categories: number, clues: number])[]) {
  const dimensions = (rounds.length > 0 ? rounds : [1]).map((round) => {
    const [categories, cluesPerCategory] = Array.isArray(round) ? round : [round, TIERS.length];
    return { categories, cluesPerCategory };
  });
  const clueCounts = dimensions.flatMap(({ categories, cluesPerCategory }) =>
    Array<number>(categories).fill(cluesPerCategory),
  );
  const categories = clueCounts.map((clueCount, index): Category => {
    const topic = index + 1;
    return {
      id: `category-${topic}`,
      title: `Topic ${topic}`,
      clues: TIERS.slice(0, clueCount).map((tier) => ({
        id: `clue-${topic}-${tier}`,
        tier,
        type: "text",
        prompt: `Prompt ${topic}.${tier}`,
        answer: `Answer ${topic}.${tier}`,
      })),
      ...(index === 0 && {
        finalClue: {
          id: "final-1",
          tier: "final",
          type: "text",
          prompt: "Final prompt",
          answer: "Final answer",
        },
      }),
    };
  });
  return {
    schemaVersion: "3.0.0",
    id: "pack-1",
    title: "Test pack",
    custom: true,
    dimensions,
    scoring: {
      defaultRoundId: "round-1",
      rounds: [
        {
          id: "round-1",
          title: "Round 1",
          pointsByTier: { 1: 200, 2: 400, 3: 600, 4: 800, 5: 1000 },
        },
      ],
    },
    categories,
  } satisfies QuestionPack as QuestionPack;
}

/** The same pack from before rounds had sizes of their own: one size for all the categories. */
export function olderPack(categories: number): QuestionPack {
  const pack = writtenPack(categories);
  return { ...pack, dimensions: { categories, cluesPerCategory: TIERS.length } };
}
