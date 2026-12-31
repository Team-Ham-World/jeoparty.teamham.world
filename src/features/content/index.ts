import type { ValidationResult } from "./types";
import { validatePackDraft, validateQuestionPack } from "./validate-pack";

export type {
  Category,
  Clue,
  CluePicture,
  PictureId,
  ContentMetadata,
  DifficultyTier,
  FinalClue,
  QuestionPack,
  RoundSize,
  ScoringConfig,
  ScoringRound,
  ValidationError,
  ValidationResult,
} from "./types";
export {
  PICTURE_ROUTE,
  MAX_PICTURE_BYTES,
  MAX_PICTURE_ALT,
  parsePictureId,
  pictureSrc,
  pictureOf,
  pictureRefs,
  replacePictures,
} from "./pictures";
export { MAX_CATEGORIES, MAX_CLUES, MAX_ROUNDS, clueCount, roundSizes, roundsOf } from "./rounds";
export { copyTitle, packGaps, validatePackDraft, validateQuestionPack } from "./validate-pack";

/** Parse the JSON of a finished v3 pack without importing answer-bearing content or doing I/O. */
export function parseQuestionPackJson(json: string): ValidationResult {
  return parse(json, validateQuestionPack);
}

/** The same for a pack that may still have blanks. */
export function parsePackDraftJson(json: string): ValidationResult {
  return parse(json, validatePackDraft);
}

function parse(json: string, validate: (input: unknown) => ValidationResult): ValidationResult {
  let input: unknown;
  try {
    input = JSON.parse(json);
  } catch {
    return {
      ok: false,
      errors: [{ path: "$", message: "Invalid JSON syntax. Supply a complete JSON document." }],
    };
  }
  return validate(input);
}
