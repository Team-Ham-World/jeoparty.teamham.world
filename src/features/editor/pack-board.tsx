"use client";

import {
  useState,
  type ClipboardEvent,
  type CSSProperties,
  type DragEvent,
  type KeyboardEvent,
} from "react";
import type { Category, Clue, FinalClue, QuestionPack } from "@/features/content";
import { nextCell, type CellPosition } from "@/features/board/board-grid";
import { formatScore } from "@/features/ui/format";
import { Icon } from "@/features/ui/icons";
import { GrowingField } from "./growing-field";
import {
  BOARD_COLUMNS,
  MAX_POINTS,
  TIERS,
  categoryName,
  isBlankClue,
  roundScoring,
  updateRoundScoring,
} from "./pack-draft";

/*
  One round of the pack, drawn as the board it will be in the game: a column
  per category, a row per value and a last row for the final clues. A cell
  shows its value until it has a clue, then the answer. Pressing it opens the
  clue in the panel beside the board.

  Outlines are for what is empty, and a brighter one is something the pack still
  needs. Writing one clue of a row therefore lights up the rest of that row.

  On a phone the board is turned on its side, a row per category (editor.css).
*/

/** Paste and drop handlers that give a clue its picture. */
export interface PictureTarget {
  onPaste: (event: ClipboardEvent<HTMLElement>) => void;
  onDragOver: (event: DragEvent<HTMLElement>) => void;
  onDrop: (event: DragEvent<HTMLElement>) => void;
}

export const cellId = (clueId: string) => `cell-${clueId}`;
export const titleId = (categoryId: string) => `category-${categoryId}`;

/**
 * On a phone all of it is one column, with the open clue right below its own
 * category. So there everything has a place: `column` 0 for the first category,
 * a half more for what comes after it.
 */
export const phoneOrder = (column: number) =>
  ({ "--order": Math.round(column * 10) + 10 }) as CSSProperties;

const MOVE_KEYS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"]);

export function PackBoard({
  sheet,
  roundIndex,
  selectedId,
  needed,
  onChange,
  onOpen,
  onTitle,
  onTitleDone,
  pictureTarget,
}: {
  sheet: QuestionPack;
  roundIndex: 0 | 1;
  selectedId: string;
  /** Ids of the categories and clues that something is still missing from. */
  needed: ReadonlySet<string>;
  onChange: (sheet: QuestionPack) => void;
  /** Shows a clue in the panel. The cursor goes there too, unless the focus stays on the board. */
  onOpen: (clueId: string, focus: "field" | "cell") => void;
  onTitle: (categoryId: string, title: string) => void;
  onTitleDone: (category: Category) => void;
  pictureTarget: (clueId: string) => PictureTarget;
}) {
  const firstColumn = roundIndex * BOARD_COLUMNS;
  // Round 2 has all the others: six, or more in an old draft (see `removeCategory`).
  const categories = sheet.categories.slice(
    firstColumn,
    roundIndex === 0 ? BOARD_COLUMNS : undefined,
  );
  const scoring = roundScoring(sheet, roundIndex);
  const name = scoring.title.trim() || `Round ${roundIndex + 1}`;
  const grid = categories.map(({ clues, finalClue }) =>
    [...clues, finalClue].map((clue) => clue?.id ?? null),
  );
  // The board is one tab stop: the open clue, or its first cell while another board has that.
  const tabStop = grid.some((column) => column.includes(selectedId)) ? selectedId : grid[0][0];

  function onCellKeyDown(event: KeyboardEvent<HTMLButtonElement>, from: CellPosition) {
    if (!MOVE_KEYS.has(event.key) || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const to = nextCell(grid, from, event.key, isTurned(event.currentTarget));
    const clueId = to && grid[to.col][to.row];
    if (clueId) onOpen(clueId, "cell");
  }

  function cell(clue: Clue | FinalClue, category: Category, position: CellPosition) {
    const value = clue.tier === "final" ? "Final" : formatScore(scoring.pointsByTier[clue.tier]);
    const words = cellWords(clue);
    return (
      <button
        key={clue.id}
        id={cellId(clue.id)}
        type="button"
        className={`ed-cell ed-cell--${words.state}`}
        data-needed={needed.has(clue.id) || undefined}
        data-final={clue.tier === "final" || undefined}
        // A pack can be written with other values than its row's. Then the cell says which.
        data-other-value={(clue.tier !== "final" && clue.tier !== TIERS[position.row]) || undefined}
        aria-current={clue.id === selectedId || undefined}
        aria-label={[
          clue.tier === "final"
            ? `${categoryName(sheet, category.id)}, final clue`
            : `${categoryName(sheet, category.id)} for ${value}`,
          words.text ?? "empty",
          clue.picture ? "with a picture" : null,
        ]
          .filter(Boolean)
          .join(", ")}
        tabIndex={clue.id === tabStop ? 0 : -1}
        onClick={() => onOpen(clue.id, "field")}
        onKeyDown={(event) => onCellKeyDown(event, position)}
        {...pictureTarget(clue.id)}
      >
        <span className="ed-cell__value num">{value}</span>
        {words.text ? <span className="ed-cell__text">{words.text}</span> : null}
        {clue.picture ? <Icon name="picture" className="ed-cell__picture" /> : null}
      </button>
    );
  }

  return (
    <section className="ed-board" aria-label={name}>
      <div
        className="ed-values"
        role="group"
        aria-label={`${name}, points`}
        style={phoneOrder(firstColumn - 0.3)}
      >
        <GrowingField
          oneLine
          className="ed-inline ed-values__round"
          aria-label={`Round ${roundIndex + 1} name`}
          placeholder={`Round ${roundIndex + 1}`}
          maxLength={120}
          value={scoring.title}
          onValue={(title) => onChange(updateRoundScoring(sheet, roundIndex, { title }))}
          onDone={() => onOpen(grid[0][0]!, "field")}
        />
        {TIERS.map((tier) => (
          <PointsField
            key={tier}
            label={`Points in row ${tier}`}
            points={scoring.pointsByTier[tier]}
            onPoints={(points) =>
              onChange(
                updateRoundScoring(sheet, roundIndex, {
                  pointsByTier: { ...scoring.pointsByTier, [tier]: points },
                }),
              )
            }
          />
        ))}
        <p className="ed-values__final">
          Final <span>one is enough</span>
        </p>
      </div>
      {categories.map((category, col) => (
        <div
          key={category.id}
          className="ed-col"
          role="group"
          aria-label={categoryName(sheet, category.id)}
          style={phoneOrder(firstColumn + col)}
        >
          <GrowingField
            oneLine
            id={titleId(category.id)}
            className="ed-inline ed-col__title"
            data-needed={needed.has(category.id) || undefined}
            aria-label={`Category ${firstColumn + col + 1} title`}
            placeholder={`Category ${firstColumn + col + 1}`}
            maxLength={120}
            value={category.title}
            onValue={(title) => onTitle(category.id, title)}
            onDone={() => onTitleDone(category)}
          />
          {category.clues.map((clue, row) => cell(clue, category, { col, row }))}
          {category.finalClue
            ? cell(category.finalClue, category, { col, row: category.clues.length })
            : null}
        </div>
      ))}
    </section>
  );
}

/** Whether the stylesheet has turned the board on its side. */
export function isTurned(cell: Element): boolean {
  return getComputedStyle(cell).getPropertyValue("--turned").trim() === "1";
}

function cellWords(clue: Clue | FinalClue): {
  state: "blank" | "partial" | "written";
  text: string | null;
} {
  if (isBlankClue(clue)) return { state: "blank", text: null };
  if (!clue.prompt.trim()) return { state: "partial", text: "No clue" };
  if (!clue.answer.trim()) return { state: "partial", text: "No answer" };
  return { state: "written", text: clue.answer };
}

/** What a row is worth. Digits only; an empty field goes back to the last number. */
function PointsField({
  label,
  points,
  onPoints,
}: {
  label: string;
  points: number;
  onPoints: (points: number) => void;
}) {
  const [typing, setTyping] = useState<string | null>(null);
  return (
    <input
      className="ed-points num"
      inputMode="numeric"
      aria-label={label}
      value={typing ?? formatScore(points)}
      onChange={(event) => {
        const digits = event.target.value.replace(/\D/g, "");
        const typed = Math.min(MAX_POINTS, Number(digits));
        setTyping(digits && String(typed));
        if (typed > 0) onPoints(typed);
      }}
      onBlur={() => setTyping(null)}
    />
  );
}
