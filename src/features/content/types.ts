export type DifficultyTier = 1 | 2 | 3 | 4 | 5;

/** Optional content metadata; unknown extension fields are preserved. */
export interface ContentMetadata {
  author?: string;
  notes?: string;
  tags?: string[];
  metadata?: Record<string, unknown>;
  [key: string]: unknown;
}

export type PictureId = string & { readonly __brand: "PictureId" };

export interface CluePicture {
  id: PictureId;
  alt: string;
}
export interface Clue extends ContentMetadata {
  id: string;
  tier: DifficultyTier;
  type?: "text";
  prompt: string;
  answer: string;
  picture?: CluePicture;
}

export interface FinalClue extends ContentMetadata {
  id: string;
  tier: "final";
  type?: "text";
  prompt: string;
  answer: string;
  picture?: CluePicture;
}

export interface Category extends ContentMetadata {
  id: string;
  title: string;
  clues: Clue[];
  /** The final round plays one of these per game, so a pack needs at least one, not one each. */
  finalClue?: FinalClue;
}

export interface ScoringRound extends ContentMetadata {
  id: string;
  title: string;
  pointsByTier: Record<DifficultyTier, number>;
}

export interface ScoringConfig extends ContentMetadata {
  defaultRoundId: string;
  rounds: ScoringRound[];
}

/** Every category in a round has the same number of clues. */
export interface RoundSize {
  categories: number;
  cluesPerCategory: number;
}

export interface QuestionPack extends ContentMetadata {
  schemaVersion: "3.0.0";
  id: string;
  title: string;
  description?: string;
  custom?: boolean;
  /**
   * The size of each round. `categories` lists the first round's, then the second's.
   * An older pack has one size for all its categories: read both with `roundSizes`.
   */
  dimensions: RoundSize[] | RoundSize;
  scoring: ScoringConfig;
  categories: Category[];
}

export interface ValidationError {
  /** "$" denotes the root; other paths use dot notation and array indexes. */
  path: string;
  message: string;
}

export type ValidationResult =
  { ok: true; data: QuestionPack } | { ok: false; errors: ValidationError[] };
