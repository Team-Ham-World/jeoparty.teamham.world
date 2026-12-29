/**
 * Pure helpers for editing a QuestionPack.
 *
 * While a pack is open in the editor it is filled up to whole boards: six
 * categories, each with five clues and a final clue. So there is always a cell
 * to write in, and nothing has to be added or sized first. `packForSave` leaves
 * out whatever stayed blank. Every helper returns a new pack and never changes
 * the one it was given.
 */
import {
  packGaps,
  type Category,
  type Clue,
  type DifficultyTier,
  type FinalClue,
  type QuestionPack,
  type ScoringRound,
} from "@/features/content";
import { formatScore } from "@/features/ui/format";

export const TIERS: DifficultyTier[] = [1, 2, 3, 4, 5];
/** A round plays at most six categories, so that is one board. */
export const BOARD_COLUMNS = 6;
/** The row below the clues, for the final clues. */
export const FINAL_ROW = TIERS.length;
/** The most a row can be worth in a saved pack. */
export const MAX_POINTS = 1_000_000;

/** Random id that also works on plain-http LAN addresses (no randomUUID there). */
function newId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

// ------------------------------------------------------------------ blank parts

function blankClue(tier: DifficultyTier): Clue {
  return { id: newId(), tier, type: "text", prompt: "", answer: "" };
}

function blankFinal(): FinalClue {
  return { id: newId(), tier: "final", type: "text", prompt: "", answer: "" };
}

function blankCategories(count: number): Category[] {
  return Array.from({ length: count }, () => ({
    id: newId(),
    title: "",
    clues: TIERS.map(blankClue),
    finalClue: blankFinal(),
  }));
}

export function blankPack(): QuestionPack {
  const roundId = newId();
  return {
    schemaVersion: "3.0.0",
    id: newId(),
    title: "",
    custom: true,
    dimensions: { categories: 0, cluesPerCategory: 0 },
    scoring: {
      defaultRoundId: roundId,
      rounds: [
        {
          id: roundId,
          title: "Round 1",
          pointsByTier: { 1: 200, 2: 400, 3: 600, 4: 800, 5: 1000 },
        },
      ],
    },
    categories: [],
  };
}

const isEmpty = (text: string) => text.trim() === "";

/** Everything the editor shows. A file can say more, like notes, and that is content too. */
const CLUE_FIELDS = ["id", "tier", "type", "prompt", "answer", "picture"];
const CATEGORY_FIELDS = ["id", "title", "clues", "finalClue"];
const saysMore = (part: Category | Clue | FinalClue, shown: string[]) =>
  Object.keys(part).some((key) => !shown.includes(key));

const hasNoText = ({ prompt, answer, picture }: Clue | FinalClue) =>
  isEmpty(prompt) && isEmpty(answer) && !picture;

export function isBlankClue(clue: Clue | FinalClue): boolean {
  return hasNoText(clue) && !saysMore(clue, CLUE_FIELDS);
}

export function isBlankCategory(category: Category): boolean {
  const { title, clues, finalClue } = category;
  return (
    isEmpty(title) &&
    clues.every(isBlankClue) &&
    (!finalClue || isBlankClue(finalClue)) &&
    !saysMore(category, CATEGORY_FIELDS)
  );
}

// -------------------------------------------------------------- opening, saving

/** Fills a pack up to whole boards. What it already has keeps its ids and every other field. */
export function openPack(pack: QuestionPack): QuestionPack {
  const tiersOf = ({ clues }: Category) => clues.map(({ tier }) => tier).sort((a, b) => a - b);
  const tiers = pack.categories[0] ? tiersOf(pack.categories[0]) : [];
  // Usually every category has the same tiers once each, say 1, 2 and 4: then row three is free.
  // Any other mix fills the rows from the top, easiest first, which is also how a game shows it.
  const isRowPerTier =
    new Set(tiers).size === tiers.length &&
    pack.categories.every((category) => tiersOf(category).join() === tiers.join());

  const categories = pack.categories.map((category) => {
    const unused = TIERS.filter((tier) => !category.clues.some((clue) => clue.tier === tier));
    const blanks = unused.slice(0, TIERS.length - category.clues.length).map(blankClue);
    const easiestFirst = (clues: Clue[]) => [...clues].sort((a, b) => a.tier - b.tier);
    return {
      ...category,
      clues: isRowPerTier
        ? easiestFirst([...category.clues, ...blanks])
        : [...easiestFirst(category.clues), ...blanks],
      finalClue: category.finalClue ?? blankFinal(),
    };
  });
  const boards = categories.length > BOARD_COLUMNS ? 2 : 1;
  return {
    ...pack,
    categories: [
      ...categories,
      ...blankCategories(Math.max(0, boards * BOARD_COLUMNS - categories.length)),
    ],
  };
}

/**
 * What gets saved: only the categories somebody started, only the rows somebody
 * used in one of them, and only the final clues with something in them. A pack
 * with nothing in it yet keeps one category with one clue.
 */
export function packForSave(sheet: QuestionPack): QuestionPack {
  const started = sheet.categories.filter((category) => !isBlankCategory(category));
  const kept = started.length > 0 ? started : sheet.categories.slice(0, 1);
  const usedRows = TIERS.map((_, row) => row).filter((row) =>
    kept.some(({ clues }) => !isBlankClue(clues[row])),
  );
  const rows = usedRows.length > 0 ? usedRows : [0];

  const { description, ...pack } = sheet;
  return {
    ...pack,
    ...(description && !isEmpty(description) && { description }),
    dimensions: { categories: kept.length, cluesPerCategory: rows.length },
    scoring: {
      ...pack.scoring,
      rounds: pack.scoring.rounds.map((round) =>
        isEmpty(round.title)
          ? { ...round, title: round.id === pack.scoring.defaultRoundId ? "Round 1" : "Round 2" }
          : round,
      ),
    },
    categories: kept.map(({ finalClue, ...category }) => ({
      ...category,
      clues: rows.map((row) => category.clues[row]),
      ...(finalClue && !isBlankClue(finalClue) && { finalClue }),
    })),
  };
}

/** The saved form as text, to see whether anything changed. The server decides the pack's id. */
export function contentOf(sheet: QuestionPack): string {
  return JSON.stringify({ ...packForSave(sheet), id: null });
}

/** A copy gets its title when it is saved. An author who has typed another one since keeps that. */
export function retitled(pack: QuestionPack, from: string, to: string): QuestionPack {
  return pack.title === from ? { ...pack, title: to } : pack;
}

// -------------------------------------------------------------------- categories

export function updateCategory(
  sheet: QuestionPack,
  categoryId: string,
  update: (category: Category) => Category,
): QuestionPack {
  return {
    ...sheet,
    categories: sheet.categories.map((category) =>
      category.id === categoryId ? update(category) : category,
    ),
  };
}

export function moveCategory(sheet: QuestionPack, from: number, to: number): QuestionPack {
  const categories = [...sheet.categories];
  const [moved] = categories.splice(from, 1);
  categories.splice(to, 0, moved);
  return { ...sheet, categories };
}

/** The categories after it move up, and the board gets a blank one at the end. */
export function removeCategory(sheet: QuestionPack, categoryId: string): QuestionPack {
  const rest = sheet.categories.filter(({ id }) => id !== categoryId);
  // Not in a draft with more than two boards, which the editor before this one could leave behind.
  const isTooLong = rest.length >= 2 * BOARD_COLUMNS;
  return { ...sheet, categories: isTooLong ? rest : [...rest, ...blankCategories(1)] };
}

export function addSecondBoard(sheet: QuestionPack): QuestionPack {
  return { ...sheet, categories: [...sheet.categories, ...blankCategories(BOARD_COLUMNS)] };
}

/** Round 2's own name and values go too, so adding it again starts afresh. */
export function removeSecondBoard(sheet: QuestionPack): QuestionPack {
  const { rounds, defaultRoundId } = sheet.scoring;
  return {
    ...sheet,
    scoring: { ...sheet.scoring, rounds: rounds.filter(({ id }) => id === defaultRoundId) },
    categories: sheet.categories.slice(0, BOARD_COLUMNS),
  };
}

/** Whether round 2 has anything to lose: a category, or a name or values of its own. */
export function isSecondBoardWritten(sheet: QuestionPack): boolean {
  return contentOf(removeSecondBoard(sheet)) !== contentOf(sheet);
}

/** "Internet Lore", or "Category 3" while it has no title. */
export function categoryName(sheet: QuestionPack, categoryId: string): string {
  const index = sheet.categories.findIndex(({ id }) => id === categoryId);
  return sheet.categories[index]?.title.trim() || `Category ${index + 1}`;
}

// ------------------------------------------------------------------------- clues

export interface FoundClue {
  category: Category;
  /** Column among all categories, so 6 is the first one on the second board. */
  column: number;
  /** 0 to 4 for the board's rows, FINAL_ROW for a final clue. */
  row: number;
  clue: Clue | FinalClue;
}

/** By id: a clue can move, or be gone, while its picture is still uploading. */
export function findClue(sheet: QuestionPack, clueId: string): FoundClue | null {
  for (const [column, category] of sheet.categories.entries()) {
    const row = category.clues.findIndex(({ id }) => id === clueId);
    if (row >= 0) return { category, column, row, clue: category.clues[row] };
    if (category.finalClue?.id === clueId)
      return { category, column, row: FINAL_ROW, clue: category.finalClue };
  }
  return null;
}

type ClueText = Pick<Clue, "prompt" | "answer" | "picture">;

export function updateClue(
  sheet: QuestionPack,
  clueId: string,
  update: (clue: Clue | FinalClue) => Partial<ClueText>,
): QuestionPack {
  const change = <T extends Clue | FinalClue>(clue: T): T => {
    if (clue.id !== clueId) return clue;
    const changed = { ...clue, ...update(clue) };
    if (!hasNoText(changed)) return changed;
    // Emptied. What a file said about the old clue goes too, or its cell would still be in use.
    const { id, tier, prompt, answer } = changed;
    return { id, tier, type: "text", prompt, answer } as T;
  };
  return {
    ...sheet,
    categories: sheet.categories.map((category) => ({
      ...category,
      clues: category.clues.map(change),
      ...(category.finalClue && { finalClue: change(category.finalClue) }),
    })),
  };
}

/** Two clues of a category trade places, and with that their values. */
export function swapClues(
  sheet: QuestionPack,
  categoryId: string,
  rowA: number,
  rowB: number,
): QuestionPack {
  return updateCategory(sheet, categoryId, (category) => {
    const clues = [...category.clues];
    const [a, b] = [clues[rowA], clues[rowB]];
    clues[rowA] = { ...b, tier: a.tier };
    clues[rowB] = { ...a, tier: b.tier };
    return { ...category, clues };
  });
}

/** Writing order: down each category, then the final clues. Null after the last one. */
export function nextClueId(sheet: QuestionPack, clueId: string): string | null {
  const order = [
    ...sheet.categories.flatMap(({ clues }) => clues),
    ...sheet.categories.flatMap(({ finalClue }) => finalClue ?? []),
  ].map(({ id }) => id);
  return order[order.indexOf(clueId) + 1] ?? null;
}

// ----------------------------------------------------------------------- scoring

type RoundScoring = Pick<ScoringRound, "title" | "pointsByTier">;

function scoringRound(sheet: QuestionPack, roundIndex: number): ScoringRound | undefined {
  const { rounds, defaultRoundId } = sheet.scoring;
  return rounds.find(({ id }) => (id === defaultRoundId) === (roundIndex === 0));
}

/** What a round is called and pays. Without its own values, round 2 pays double (docs/RULES.md). */
export function roundScoring(sheet: QuestionPack, roundIndex: number): RoundScoring {
  const own = scoringRound(sheet, roundIndex);
  if (own) return own;
  const first = roundScoring(sheet, 0).pointsByTier;
  return {
    title: "Round 2",
    pointsByTier: {
      1: first[1] * 2,
      2: first[2] * 2,
      3: first[3] * 2,
      4: first[4] * 2,
      5: first[5] * 2,
    },
  };
}

/** The first change to round 2 gives it values of its own, and those can't go over the limit. */
export function updateRoundScoring(
  sheet: QuestionPack,
  roundIndex: number,
  patch: Partial<RoundScoring>,
): QuestionPack {
  const own = scoringRound(sheet, roundIndex);
  const changed = { id: newId(), ...roundScoring(sheet, roundIndex), ...patch };
  const pointsByTier = { ...changed.pointsByTier };
  for (const tier of TIERS) pointsByTier[tier] = Math.min(MAX_POINTS, pointsByTier[tier]);
  return {
    ...sheet,
    scoring: {
      ...sheet.scoring,
      rounds: own
        ? sheet.scoring.rounds.map((round) => (round === own ? { ...round, ...patch } : round))
        : [...sheet.scoring.rounds, { ...changed, pointsByTier }],
    },
  };
}

// ------------------------------------------------------------- gaps and problems

/** Somewhere in the pack: its title (no ids), a category's title, or a clue. */
export interface Spot {
  categoryId: string | null;
  clueId: string | null;
}

/** What the open pack calls the place that `path` points to in the saved one. */
export function spotAt(path: string, saved: QuestionPack, sheet: QuestionPack): Spot {
  const match = /^categories\[(\d+)\](?:\.clues\[(\d+)\]|\.(finalClue))?/.exec(path);
  const category = match && saved.categories[Number(match[1])];
  if (!category) return { categoryId: null, clueId: null };
  const clue = match[3]
    ? sheet.categories.find(({ id }) => id === category.id)?.finalClue
    : category.clues[Number(match[2])];
  return { categoryId: category.id, clueId: clue?.id ?? null };
}

/** "Famous Barns for 200", "Famous Barns, final clue", "Famous Barns", or "Pack". */
export function describeSpot({ categoryId, clueId }: Spot, sheet: QuestionPack): string {
  if (!categoryId) return "Pack";
  const found = clueId ? findClue(sheet, clueId) : null;
  const name = categoryName(sheet, categoryId);
  if (!found) return name;
  if (found.clue.tier === "final" || found.row === FINAL_ROW) return `${name}, final clue`;
  const { pointsByTier } = roundScoring(sheet, Math.floor(found.column / BOARD_COLUMNS));
  return `${name} for ${formatScore(pointsByTier[found.clue.tier])}`;
}

/**
 * What still has to be written before the pack can be played the way it stands
 * here. That includes the rest of round 2: a game only plays whole rounds, so it
 * would leave out a round 2 that is still short of categories.
 */
export function gapsIn(sheet: QuestionPack): Spot[] {
  const saved = packForSave(sheet);
  const missing =
    sheet.categories.length > BOARD_COLUMNS ? sheet.categories.filter(isBlankCategory) : [];
  return [
    ...packGaps(saved).map((path) => spotAt(path, saved, sheet)),
    ...missing.map(({ id }) => ({ categoryId: id, clueId: null })),
  ];
}
