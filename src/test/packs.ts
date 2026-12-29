import type { Category, DifficultyTier, QuestionPack } from "@/features/content";

/**
 * A finished pack the way the server stores it: "Topic 1", "Topic 2" and so on,
 * each with five clues ("Prompt 1.1", "Answer 1.1"), and one final clue in the first.
 */
export function writtenPack(categoryCount = 1): QuestionPack {
  const tiers: DifficultyTier[] = [1, 2, 3, 4, 5];
  const categories = Array.from({ length: categoryCount }, (_, index): Category => {
    const topic = index + 1;
    return {
      id: `category-${topic}`,
      title: `Topic ${topic}`,
      clues: tiers.map((tier) => ({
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
    dimensions: { categories: categoryCount, cluesPerCategory: tiers.length },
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
  };
}
