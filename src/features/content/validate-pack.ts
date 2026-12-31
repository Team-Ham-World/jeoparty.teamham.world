import { MAX_PICTURE_ALT, parsePictureId } from "./pictures";
import { MAX_CATEGORIES, MAX_CLUES, MAX_ROUNDS, roundSizes } from "./rounds";
import type { QuestionPack, RoundSize, ValidationError, ValidationResult } from "./types";

const liveStateFields = new Set([
  "scores",
  "buzzers",
  "used",
  "currentClue",
  "players",
  "credentials",
  "usedClues",
]);

/** For the names in a pack: titles and ids. */
const MAX_TITLE = 120;
// Keeps doubled round values and running scores well inside the safe-integer range.
const MAX_POINTS_PER_CLUE = 1_000_000;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function fieldPath(parent: string, key: string): string {
  return parent ? `${parent}.${key}` : key;
}

/** Validate a finished pack, without coercion, mutation, I/O, or gameplay side effects. */
export function validateQuestionPack(input: unknown): ValidationResult {
  return validate(input, { isDraft: false });
}

/**
 * The same checks for a pack somebody is still writing. Its titles, clues and
 * answers may be blank and the final clue may be missing; `packGaps` says where.
 */
export function validatePackDraft(input: unknown): ValidationResult {
  return validate(input, { isDraft: true });
}

/**
 * What still has to be written before a valid draft can be played, in board
 * order and without repeats: "title", "categories[2].title",
 * "categories[2].clues[0]", "categories[0].finalClue". Empty exactly when
 * `validateQuestionPack` accepts the pack.
 */
export function packGaps(draft: QuestionPack): string[] {
  const result = validateQuestionPack(draft);
  if (result.ok) return [];
  return [...new Set(result.errors.map(({ path }) => path.replace(/\.(prompt|answer)$/, "")))];
}

/** What a second pack of the same name is called. A long title is cut, so that "(copy)" always fits. */
export function copyTitle(title: string): string {
  const mark = " (copy)";
  const start = title
    .trim()
    .slice(0, MAX_TITLE - mark.length)
    .trimEnd();
  return start && start + mark;
}

function validate(input: unknown, { isDraft }: { isDraft: boolean }): ValidationResult {
  const errors: ValidationError[] = [];
  const ids = new Map<string, string>();
  const error = (path: string, message: string) => {
    errors.push({ path: path || "$", message });
  };

  function object(value: unknown, path: string): value is Record<string, unknown> {
    if (isObject(value)) return true;
    error(path, "Expected an object.");
    return false;
  }

  function text(value: unknown, path: string, max = MAX_TITLE): value is string {
    if (typeof value === "string" && value.trim().length > 0) {
      if (value.length <= max) return true;
      error(path, `Must be at most ${max} characters.`);
      return false;
    }
    error(path, "Expected a non-empty string.");
    return false;
  }

  /** Words the author writes: in a draft they may still be missing. */
  function written(value: unknown, path: string, max?: number) {
    if (isDraft && typeof value === "string" && value.trim() === "") return;
    text(value, path, max);
  }

  function positiveInteger(value: unknown, path: string): value is number {
    if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) {
      return true;
    }
    error(path, "Expected a positive safe integer.");
    return false;
  }

  function array(value: unknown, path: string): value is unknown[] {
    if (Array.isArray(value)) return true;
    error(path, "Expected an array.");
    return false;
  }

  function id(value: unknown, path: string) {
    if (!text(value, path)) return;
    const firstPath = ids.get(value);
    if (firstPath !== undefined) {
      error(path, `Duplicate ID "${value}"; first defined at ${firstPath}.`);
    } else {
      ids.set(value, path);
    }
  }

  function metadata(value: Record<string, unknown>, path: string) {
    for (const key of ["author", "notes"] as const) {
      if (Object.hasOwn(value, key) && typeof value[key] !== "string") {
        error(fieldPath(path, key), "Expected a string.");
      } else if (
        typeof value[key] === "string" &&
        value[key].length > (key === "notes" ? 1000 : 120)
      ) {
        error(fieldPath(path, key), `Must be at most ${key === "notes" ? 1000 : 120} characters.`);
      }
    }
    if (Object.hasOwn(value, "tags") && array(value.tags, fieldPath(path, "tags"))) {
      value.tags.forEach((tag, index) => text(tag, `${fieldPath(path, "tags")}[${index}]`));
    }
    if (Object.hasOwn(value, "metadata")) {
      object(value.metadata, fieldPath(path, "metadata"));
    }
  }

  // Check even unknown extension objects, so metadata cannot hide live state.
  const ancestors = new Set<object>();
  function checkLiveState(value: unknown, path: string) {
    if (typeof value !== "object" || value === null) return;
    if (ancestors.has(value)) {
      error(path, "Circular references are not valid JSON content.");
      return;
    }
    ancestors.add(value);
    if (Array.isArray(value)) {
      value.forEach((child, index) => checkLiveState(child, `${path}[${index}]`));
    } else {
      for (const [key, child] of Object.entries(value)) {
        const childPath = fieldPath(path, key);
        if (liveStateFields.has(key)) {
          error(childPath, `Live game state field "${key}" is not allowed in a question pack.`);
        }
        checkLiveState(child, childPath);
      }
    }
    ancestors.delete(value);
  }

  function clue(value: unknown, path: string, final: boolean) {
    if (!object(value, path)) return;
    id(value.id, `${path}.id`);
    written(value.prompt, `${path}.prompt`, 500);
    written(value.answer, `${path}.answer`, 500);
    metadata(value, path);
    if (value.picture !== undefined) {
      const picture = value.picture;
      const picturePath = `${path}.picture`;
      if (!isObject(picture)) {
        error(picturePath, "A picture needs an id and a description.");
      } else {
        for (const key of Object.keys(picture)) {
          if (key !== "id" && key !== "alt") error(picturePath, `Unknown picture field "${key}".`);
        }
        if (!parsePictureId(picture.id))
          error(
            picturePath,
            "This picture reference isn't valid. Remove the picture and add it again.",
          );
        if (typeof picture.alt !== "string") error(`${picturePath}.alt`, "Expected a string.");
        else if (picture.alt.length > MAX_PICTURE_ALT)
          error(`${picturePath}.alt`, `Must be at most ${MAX_PICTURE_ALT} characters.`);
      }
    }
    if (final) {
      if (value.tier !== "final") error(`${path}.tier`, 'Expected the tier "final".');
    } else if (
      typeof value.tier !== "number" ||
      !Number.isInteger(value.tier) ||
      value.tier < 1 ||
      value.tier > 5
    ) {
      error(`${path}.tier`, "Expected an integer tier between 1 and 5.");
    }
    if (Object.hasOwn(value, "type") && value.type !== "text") {
      error(`${path}.type`, 'Only text clues are supported; omit type or use "text".');
    }
    for (const key of ["points", "defaultPoints"] as const) {
      if (Object.hasOwn(value, key)) {
        error(
          `${path}.${key}`,
          "Static clue points are not supported; use tier and scoring.rounds.",
        );
      }
    }
  }

  if (!object(input, "")) return { ok: false, errors };
  checkLiveState(input, "");
  id(input.id, "id");
  written(input.title, "title");
  metadata(input, "");
  if (input.schemaVersion !== "3.0.0") {
    error("schemaVersion", 'Expected schema version "3.0.0".');
  }
  if (Object.hasOwn(input, "description")) text(input.description, "description", 1000);
  if (Object.hasOwn(input, "custom") && typeof input.custom !== "boolean") {
    error("custom", "Expected a boolean.");
  }

  function isSize(value: unknown, path: string, maxCategories: number): value is RoundSize {
    if (!object(value, path)) return false;
    const { categories, cluesPerCategory } = value;
    const before = errors.length;
    if (positiveInteger(categories, `${path}.categories`) && categories > maxCategories)
      error(`${path}.categories`, `Must be at most ${maxCategories} categories.`);
    if (
      positiveInteger(cluesPerCategory, `${path}.cluesPerCategory`) &&
      cluesPerCategory > MAX_CLUES
    )
      error(`${path}.cluesPerCategory`, `Must be at most ${MAX_CLUES} clues per category.`);
    return errors.length === before;
  }

  /** The size of each round, or null when what the pack says about them makes no sense. */
  function sizes(dimensions: unknown): RoundSize[] | null {
    if (!Array.isArray(dimensions))
      return isSize(dimensions, "dimensions", MAX_CATEGORIES * MAX_ROUNDS)
        ? roundSizes(dimensions)
        : null;
    if (dimensions.length < 1 || dimensions.length > MAX_ROUNDS)
      error("dimensions", `Expected 1 to ${MAX_ROUNDS} rounds.`);
    const valid = dimensions.filter((size, index) =>
      isSize(size, `dimensions[${index}]`, MAX_CATEGORIES),
    );
    return valid.length === dimensions.length ? valid : null;
  }

  /** How many clues each category should have, one number per category. */
  const clueCounts = sizes(input.dimensions)?.flatMap(({ categories, cluesPerCategory }) =>
    Array<number>(categories).fill(cluesPerCategory),
  );

  if (object(input.scoring, "scoring")) {
    const scoring = input.scoring;
    metadata(scoring, "scoring");
    const validDefault = text(scoring.defaultRoundId, "scoring.defaultRoundId");
    if (array(scoring.rounds, "scoring.rounds")) {
      if (scoring.rounds.length === 0)
        error("scoring.rounds", "Expected at least one scoring round.");
      if (scoring.rounds.length > 4) error("scoring.rounds", "Must be at most 4 scoring rounds.");
      scoring.rounds.forEach((round, index) => {
        const path = `scoring.rounds[${index}]`;
        if (!object(round, path)) return;
        id(round.id, `${path}.id`);
        text(round.title, `${path}.title`);
        metadata(round, path);
        if (object(round.pointsByTier, `${path}.pointsByTier`)) {
          for (let tier = 1; tier <= 5; tier++) {
            const points = round.pointsByTier[tier];
            const pointsPath = `${path}.pointsByTier.${tier}`;
            if (positiveInteger(points, pointsPath) && points > MAX_POINTS_PER_CLUE) {
              error(pointsPath, "Must be at most 1,000,000 points.");
            }
          }
        }
      });
      if (
        validDefault &&
        !scoring.rounds.some((round) => isObject(round) && round.id === scoring.defaultRoundId)
      ) {
        error("scoring.defaultRoundId", "Must reference an ID in scoring.rounds.");
      }
    }
  }

  if (array(input.categories, "categories")) {
    if (clueCounts && input.categories.length !== clueCounts.length) {
      error(
        "dimensions",
        `Declared ${clueCounts.length} categories, but found ${input.categories.length}.`,
      );
    }
    if (input.categories.length > MAX_CATEGORIES * MAX_ROUNDS)
      error("categories", `Must be at most ${MAX_CATEGORIES * MAX_ROUNDS} categories.`);
    input.categories.forEach((category, index) => {
      const path = `categories[${index}]`;
      if (!object(category, path)) return;
      id(category.id, `${path}.id`);
      written(category.title, `${path}.title`);
      metadata(category, path);
      if (array(category.clues, `${path}.clues`)) {
        const expected = clueCounts?.[index];
        if (expected !== undefined && category.clues.length !== expected) {
          error(
            `${path}.clues`,
            `Expected ${expected} clues from dimensions, but found ${category.clues.length}.`,
          );
        }
        if (category.clues.length > MAX_CLUES)
          error(`${path}.clues`, `Must be at most ${MAX_CLUES} clues per category.`);
        category.clues.forEach((value, clueIndex) =>
          clue(value, `${path}.clues[${clueIndex}]`, false),
        );
      }
      if (category.finalClue !== undefined) clue(category.finalClue, `${path}.finalClue`, true);
    });
    if (!isDraft && !input.categories.some((c) => isObject(c) && c.finalClue !== undefined))
      error("categories[0].finalClue", "Expected a final clue in at least one category.");
  }

  // Every required and known optional property is checked above. Return the
  // original object, including extensions, rather than silently rewriting it.
  return errors.length > 0
    ? { ok: false, errors }
    : { ok: true, data: input as unknown as QuestionPack };
}
