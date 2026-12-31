import type { Category, QuestionPack, RoundSize } from "./types";

/** The most a pack can have. */
export const MAX_ROUNDS = 2;
export const MAX_CATEGORIES = 6; // in a round
export const MAX_CLUES = 5; // in a category

/** How big each round of a pack is. */
export function roundSizes(dimensions: QuestionPack["dimensions"]): RoundSize[] {
  if (Array.isArray(dimensions)) return dimensions;
  // An older pack counts all its categories together. The first round is full before the next begins.
  const { categories, cluesPerCategory } = dimensions;
  const first = Math.min(categories, MAX_CATEGORIES);
  return [first, categories - first]
    .filter((count) => count > 0)
    .map((count) => ({ categories: count, cluesPerCategory }));
}

/** A pack's categories, round by round. */
export function roundsOf(pack: Pick<QuestionPack, "dimensions" | "categories">): Category[][] {
  let end = 0;
  return roundSizes(pack.dimensions).map(({ categories }) =>
    pack.categories.slice(end, (end += categories)),
  );
}

/** How many clues there are to pick, without the final ones. */
export function clueCount(rounds: readonly RoundSize[]): number {
  return rounds.reduce((sum, round) => sum + round.categories * round.cluesPerCategory, 0);
}
