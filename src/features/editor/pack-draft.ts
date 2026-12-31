/**
 * A pack while it is open in the editor, and pure helpers that change it.
 *
 * It is a `Sheet` then: rounds, each with rows and categories. That is exactly
 * what the board shows and exactly what gets saved, blank parts too. Every helper
 * returns a new sheet and never changes the one it was given.
 */
import {
  MAX_CATEGORIES,
  MAX_CLUES,
  packGaps,
  type Category,
  type Clue,
  type DifficultyTier,
  type FinalClue,
  type QuestionPack,
  type ScoringRound,
} from "@/features/content";
import { formatScore } from "@/features/ui/format";

/** The clues of a row all have the same tier when they are saved: 1 in the top row. */
export const TIERS: DifficultyTier[] = [1, 2, 3, 4, 5];
/** The most a row can be worth in a saved pack. */
export const MAX_POINTS = 1_000_000;

/** There is always a final clue to write in. One that stays blank isn't saved. */
export type SheetCategory = Category & { finalClue: FinalClue };

export interface SheetRound {
  title: string;
  /** What each row is worth, from the top. */
  points: number[];
  /** Every one has a clue per row. */
  categories: SheetCategory[];
  /** The round in `scoring.rounds` as it was opened, with whatever else a file says about it. */
  opened: ScoringRound;
}

export interface Sheet {
  title: string;
  description: string;
  rounds: SheetRound[];
  /** Rounds in `scoring.rounds` that have no board. Adding a round uses the first of them. */
  spare: ScoringRound[];
  /** The pack as it was opened. It has what the editor doesn't show, like the notes in a file. */
  opened: QuestionPack;
}

/** The editor shows one part of the pack at a time: a round by its index, or the final clues. */
export type Tab = number | "final";

/** Random id that also works on plain-http LAN addresses (no randomUUID there). */
function newId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const times = <T>(count: number, make: (index: number) => T): T[] =>
  Array.from({ length: count }, (_, index) => make(index));

const isEmpty = (text: string) => text.trim() === "";

// ------------------------------------------------------------------ blank parts

function blankClue(row: number): Clue {
  return { id: newId(), tier: TIERS[row], type: "text", prompt: "", answer: "" };
}

function blankFinal(): FinalClue {
  return { id: newId(), tier: "final", type: "text", prompt: "", answer: "" };
}

function blankCategory(rows: number): SheetCategory {
  return { id: newId(), title: "", clues: times(rows, blankClue), finalClue: blankFinal() };
}

/** A new pack: one round, as big as a round can be. */
export function blankPack(): QuestionPack {
  const roundId = newId();
  return {
    schemaVersion: "3.0.0",
    id: newId(),
    title: "",
    custom: true,
    dimensions: [{ categories: MAX_CATEGORIES, cluesPerCategory: MAX_CLUES }],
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
    categories: times(MAX_CATEGORIES, () => blankCategory(MAX_CLUES)),
  };
}

export function isBlankClue({ prompt, answer, picture }: Clue | FinalClue): boolean {
  return isEmpty(prompt) && isEmpty(answer) && !picture;
}

/** Blank, and without anything that only a file can say, like notes. */
export function isUnused(clue: Clue | FinalClue): boolean {
  const shown = ["id", "tier", "type", "prompt", "answer", "picture"];
  return isBlankClue(clue) && Object.keys(clue).every((key) => shown.includes(key));
}

// -------------------------------------------------------------- opening, saving

export function openPack(pack: QuestionPack): Sheet {
  const { dimensions, categories } = pack;
  const { rounds, defaultRoundId } = pack.scoring;
  // An older pack has one list for both rounds, and the first six are round 1 (docs/RULES.md).
  // Round 2 has all the others. A draft can hold too many, and then its author takes some out here.
  const first = Array.isArray(dimensions) ? dimensions[0].categories : MAX_CATEGORIES;
  const scoring = rounds.find(({ id }) => id === defaultRoundId) ?? rounds[0];
  const others = rounds.filter(({ id }) => id !== scoring.id);
  const sheet: Sheet = {
    title: pack.title,
    description: pack.description ?? "",
    rounds: [openRound(categories.slice(0, first), scoring)],
    spare: others,
    opened: pack,
  };
  if (categories.length > first) {
    const [own = doubled(scoring, pack), ...spare] = others;
    sheet.rounds.push(openRound(categories.slice(first), own));
    sheet.spare = spare;
  }
  return sheet;
}

function openRound(categories: Category[], scoring: ScoringRound): SheetRound {
  const columns = categories.map(({ clues }) => [...clues].sort((a, b) => a.tier - b.tier));
  const rows = Math.max(...columns.map(({ length }) => length));
  /**
   * Usually all clues in a row have the same tier. An older pack can have different ones there, and
   * then the row keeps its own: 1 at the top. If none of them has that, the first one counts.
   */
  const tierOf = (row: number) => {
    const tiers = columns.filter((clues) => row < clues.length).map((clues) => clues[row].tier);
    return tiers.includes(TIERS[row]) ? TIERS[row] : tiers[0];
  };
  return {
    title: scoring.title,
    points: times(rows, (row) => scoring.pointsByTier[tierOf(row)]),
    categories: categories.map((category, column) => ({
      ...category,
      clues: times(rows, (row) => columns[column][row] ?? blankClue(row)),
      finalClue: category.finalClue ?? blankFinal(),
    })),
    opened: scoring,
  };
}

const double = (points: number) => Math.min(MAX_POINTS, points * 2);

/** An id that nothing in the pack has. A pack always gets the same one, or it would look changed. */
function freeRoundId(pack: QuestionPack): string {
  const text = JSON.stringify(pack);
  let number = 2;
  while (text.includes(`"round-${number}"`)) number += 1;
  return `round-${number}`;
}

/** Round 2 pays double when a pack gives it no values of its own (docs/RULES.md). */
function doubled({ pointsByTier: points }: ScoringRound, pack: QuestionPack): ScoringRound {
  return {
    id: freeRoundId(pack),
    title: "Round 2",
    pointsByTier: {
      1: double(points[1]),
      2: double(points[2]),
      3: double(points[3]),
      4: double(points[4]),
      5: double(points[5]),
    },
  };
}

/**
 * Whether a game with the pack as it was opened pays what the board shows. An older pack can have
 * clues of different values in a row, and here a row has only one. And where round 2 has no values
 * of its own a game doubles those of round 1, beyond what a row can be worth here.
 */
export function paysAsShown({ rounds, opened }: Sheet): boolean {
  const [{ opened: first }] = rounds;
  return rounds.every(({ points, categories, opened: scoring }) => {
    const hasOwn = opened.scoring.rounds.includes(scoring);
    const inGame = (tier: DifficultyTier) =>
      hasOwn ? scoring.pointsByTier[tier] : first.pointsByTier[tier] * 2;
    return categories.every(({ clues }) =>
      clues.every(({ tier }, row) => inGame(tier) === points[row]),
    );
  });
}

/** What gets saved: everything on the board. Only the final clues that stayed blank are left out. */
export function packForSave({ title, description, rounds, spare, opened }: Sheet): QuestionPack {
  const pack: QuestionPack = {
    ...opened,
    title,
    description,
    dimensions: rounds.map(({ categories, points }) => ({
      categories: categories.length,
      cluesPerCategory: points.length,
    })),
    scoring: {
      ...opened.scoring,
      defaultRoundId: rounds[0].opened.id,
      rounds: [
        ...rounds.map((round, index) => ({
          ...round.opened,
          title: roundName(round, index),
          pointsByTier: pointsByTier(round),
        })),
        ...spare.map((round) => ({ ...round, title: roundName(round, 1) })),
      ],
    },
    categories: rounds.flatMap(({ categories }) =>
      categories.map(({ finalClue, ...category }) => ({
        ...category,
        clues: category.clues.map((clue, row) => ({ ...clue, tier: TIERS[row] })),
        ...(!isUnused(finalClue) && { finalClue }),
      })),
    ),
  };
  if (isEmpty(description)) delete pack.description;
  return pack;
}

/** A pack always says what all five tiers are worth. Those below the last row stay as they were. */
function pointsByTier({ points, opened }: SheetRound): ScoringRound["pointsByTier"] {
  const all = { ...opened.pointsByTier };
  for (const [row, value] of points.entries()) all[TIERS[row]] = value;
  return all;
}

/** The saved form as text, to see whether anything changed. The server decides the pack's id. */
export function contentOf(sheet: Sheet): string {
  return JSON.stringify({ ...packForSave(sheet), id: null });
}

/** A copy gets its title when it is saved. An author who has typed another one since keeps that. */
export function retitled<T extends { title: string }>(pack: T, from: string, to: string): T {
  return pack.title === from ? { ...pack, title: to } : pack;
}

// ---------------------------------------------------------------------- rounds

/** "The easy ones", or "Round 1" while it has no name of its own. */
export function roundName({ title }: { title: string }, index: number): string {
  return isEmpty(title) ? `Round ${index + 1}` : title;
}

/** Another round as big as the first one. It pays double, unless the pack has a round to spare. */
export function addRound(sheet: Sheet): Sheet {
  const [first] = sheet.rounds;
  const played = { ...first.opened, pointsByTier: pointsByTier(first) };
  const [scoring = doubled(played, sheet.opened), ...spare] = sheet.spare;
  const rows = first.points.length;
  const second: SheetRound = {
    title: scoring.title,
    points: times(rows, (row) => scoring.pointsByTier[TIERS[row]]),
    categories: first.categories.map(() => blankCategory(rows)),
    opened: scoring,
  };
  return { ...sheet, rounds: [first, second], spare };
}

/** Its name and points go too, so adding it again starts afresh. */
export function removeRound2(sheet: Sheet): Sheet {
  return { ...sheet, rounds: sheet.rounds.slice(0, 1), spare: [] };
}

function changeRound(
  sheet: Sheet,
  index: number,
  change: (round: SheetRound) => Partial<SheetRound>,
): Sheet {
  return {
    ...sheet,
    rounds: sheet.rounds.map((round, i) => (i === index ? { ...round, ...change(round) } : round)),
  };
}

export function renameRound(sheet: Sheet, round: number, title: string): Sheet {
  return changeRound(sheet, round, () => ({ title }));
}

// ---------------------------------------------------------- categories and rows

const without = <T>(list: T[], index: number): T[] => list.filter((_, i) => i !== index);

function swapped<T>(list: T[], a: number, b: number): T[] {
  const result = [...list];
  [result[a], result[b]] = [list[b], list[a]];
  return result;
}

export function renameCategory(sheet: Sheet, round: number, column: number, title: string): Sheet {
  return changeRound(sheet, round, ({ categories }) => ({
    categories: categories.map((category, i) => (i === column ? { ...category, title } : category)),
  }));
}

export function addCategory(sheet: Sheet, round: number): Sheet {
  return changeRound(sheet, round, ({ categories, points }) => ({
    categories: [...categories, blankCategory(points.length)],
  }));
}

export function removeCategory(sheet: Sheet, round: number, column: number): Sheet {
  return changeRound(sheet, round, ({ categories }) => ({
    categories: without(categories, column),
  }));
}

/** The two categories trade places. */
export function moveCategory(sheet: Sheet, round: number, from: number, to: number): Sheet {
  return changeRound(sheet, round, ({ categories }) => ({
    categories: swapped(categories, from, to),
  }));
}

export function setPoints(sheet: Sheet, round: number, row: number, value: number): Sheet {
  return changeRound(sheet, round, ({ points }) => ({
    points: points.map((old, i) => (i === row ? value : old)),
  }));
}

/** The points go on in the same steps: 1,200 after 800 and 1,000. */
export function addRow(sheet: Sheet, round: number): Sheet {
  return changeRound(sheet, round, ({ points, categories }) => {
    const last = points[points.length - 1];
    const step = points.length > 1 ? last - points[points.length - 2] : last;
    return {
      points: [...points, Math.min(MAX_POINTS, last + Math.max(0, step))],
      categories: categories.map((category) => ({
        ...category,
        clues: [...category.clues, blankClue(points.length)],
      })),
    };
  });
}

export function removeRow(sheet: Sheet, round: number, row: number): Sheet {
  return changeRound(sheet, round, ({ points, categories }) => ({
    points: without(points, row),
    categories: categories.map((category) => ({
      ...category,
      clues: without(category.clues, row),
    })),
  }));
}

/** The clues of the two rows trade places. The points stay where they are. */
export function moveRow(sheet: Sheet, round: number, from: number, to: number): Sheet {
  return changeRound(sheet, round, ({ categories }) => ({
    categories: categories.map((category) => ({
      ...category,
      clues: swapped(category.clues, from, to),
    })),
  }));
}

/** "Internet Lore", or "Category 8" while it has no title. The numbers go on through round 2. */
export function categoryName(sheet: Sheet, categoryId: string): string {
  const all = sheet.rounds.flatMap(({ categories }) => categories);
  const index = all.findIndex(({ id }) => id === categoryId);
  return all[index]?.title.trim() || `Category ${index + 1}`;
}

// ----------------------------------------------------------------------- clues

export interface FoundClue {
  round: number;
  column: number;
  row: number | "final";
  category: SheetCategory;
  clue: Clue | FinalClue;
}

/** By id: a clue can move, or be gone, while its picture is still uploading. */
export function findClue(sheet: Sheet, clueId: string): FoundClue | null {
  for (const [round, { categories }] of sheet.rounds.entries()) {
    for (const [column, category] of categories.entries()) {
      const { clues, finalClue } = category;
      const row = clues.findIndex(({ id }) => id === clueId);
      if (row >= 0) return { round, column, row, category, clue: clues[row] };
      if (finalClue.id === clueId)
        return { round, column, row: "final", category, clue: finalClue };
    }
  }
  return null;
}

export function updateClue(
  sheet: Sheet,
  clueId: string,
  update: (clue: Clue | FinalClue) => Partial<Pick<Clue, "prompt" | "answer" | "picture">>,
): Sheet {
  if (!findClue(sheet, clueId)) return sheet;
  const change = <T extends Clue | FinalClue>(clue: T): T => {
    if (clue.id !== clueId) return clue;
    const changed = { ...clue, ...update(clue) };
    if (!isBlankClue(changed)) return changed;
    // Emptied. What a file said about the old clue goes with it.
    const { id, tier, prompt, answer } = changed;
    return { id, tier, type: "text", prompt, answer } as T;
  };
  return {
    ...sheet,
    rounds: sheet.rounds.map((round) => ({
      ...round,
      categories: round.categories.map((category) => ({
        ...category,
        clues: category.clues.map(change),
        finalClue: change(category.finalClue),
      })),
    })),
  };
}

/** Two clues of a category trade places, and with that what they are worth. */
export function moveClue(
  sheet: Sheet,
  { round, column }: Pick<FoundClue, "round" | "column">,
  from: number,
  to: number,
): Sheet {
  return changeRound(sheet, round, ({ categories }) => ({
    categories: categories.map((category, i) =>
      i === column ? { ...category, clues: swapped(category.clues, from, to) } : category,
    ),
  }));
}

/** The ids of a tab's clues in the order they are written: down each category, then the next one. */
export function clueOrder(sheet: Sheet, tab: Tab): string[] {
  const clues =
    tab === "final"
      ? sheet.rounds.flatMap(({ categories }) => categories.map(({ finalClue }) => finalClue))
      : sheet.rounds[tab].categories.flatMap((category) => category.clues);
  return clues.map(({ id }) => id);
}

// ------------------------------------------------------------ gaps and problems

/** Somewhere in the pack: its title (no ids), a category's title, or a clue. */
export interface Spot {
  categoryId: string | null;
  clueId: string | null;
}

/** The place that a path of the saved pack points to, like "categories[7].clues[0].answer". */
export function spotAt(path: string, sheet: Sheet): Spot {
  const match = /^categories\[(\d+)\](?:\.clues\[(\d+)\]|\.(finalClue))?/.exec(path);
  const categories = sheet.rounds.flatMap((round) => round.categories);
  const category = match && categories[Number(match[1])];
  if (!category) return { categoryId: null, clueId: null };
  const clue = match[3] ? category.finalClue : category.clues[Number(match[2])];
  return { categoryId: category.id, clueId: clue?.id ?? null };
}

/** The tab that shows it. Null for the title of the pack, which is above all of them. */
export function tabOf({ categoryId, clueId }: Spot, sheet: Sheet): Tab | null {
  const round = sheet.rounds.findIndex(({ categories }) =>
    categories.some(({ id }) => id === categoryId),
  );
  if (round < 0) return null;
  return clueId && findClue(sheet, clueId)?.row === "final" ? "final" : round;
}

/** "Famous Barns for 200", "Famous Barns, final clue", "Famous Barns", or "Pack". */
export function describeSpot({ categoryId, clueId }: Spot, sheet: Sheet): string {
  if (!categoryId) return "Pack";
  const name = categoryName(sheet, categoryId);
  const found = clueId ? findClue(sheet, clueId) : null;
  if (!found) return name;
  if (found.row === "final") return `${name}, final clue`;
  return `${name} for ${formatScore(sheet.rounds[found.round].points[found.row])}`;
}

/** What still has to be written before the pack can be played, in the order of the tabs. */
export function gapsIn(sheet: Sheet): Spot[] {
  const paths = packGaps(packForSave(sheet));
  const isFinal = (path: string) => path.endsWith(".finalClue");
  return [...paths.filter((path) => !isFinal(path)), ...paths.filter(isFinal)].map((path) =>
    spotAt(path, sheet),
  );
}
