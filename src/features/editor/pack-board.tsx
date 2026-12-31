"use client";

import {
  Fragment,
  useRef,
  useState,
  type ClipboardEvent,
  type CSSProperties,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import { flushSync } from "react-dom";
import { MAX_CATEGORIES, MAX_CLUES, type Clue, type FinalClue } from "@/features/content";
import { nextCell, type CellPosition, type PickGrid } from "@/features/board/board-grid";
import { formatScore } from "@/features/ui/format";
import { Icon } from "@/features/ui/icons";
import { focusEnd, goInto, isComposing } from "./fields";
import { GrowingField } from "./growing-field";
import { rearrange } from "./motion";
import {
  MAX_POINTS,
  addCategory,
  addRow,
  categoryName,
  isUnused,
  moveCategory,
  moveRow,
  removeCategory,
  removeRow,
  renameCategory,
  roundName,
  setPoints,
  type Sheet,
  type SheetRound,
} from "./pack-draft";
import { useFittedNames } from "./use-fitted-names";

/*
  A round, drawn as the board it will be in the game: a category per column, a value per row, and
  in each box the answer of its clue. Above a column stands the category's name, and before a row
  what it is worth. Both are written right there, and while somebody does that, the first two boxes
  of that line make room for what can be done with all of it: move or remove it. Once they type, the
  boxes are back, because that is where they go next.

  Outlines are for what isn't there yet: a clue with nothing in it, another category, another row.
*/

/** Paste and drop handlers that give a clue its picture. */
export interface PictureTarget {
  onPaste: (event: ClipboardEvent<HTMLElement>) => void;
  onDragOver: (event: DragEvent<HTMLElement>) => void;
  onDrop: (event: DragEvent<HTMLElement>) => void;
}

interface TileProps {
  /** Opens the clue in its dialog. */
  onOpen: (clueId: string) => void;
  pictureTarget: (clueId: string) => PictureTarget;
}

export const tileId = (clueId: string) => `tile-${clueId}`;
export const titleId = (categoryId: string) => `category-${categoryId}`;
const pointsId = (row: number) => `points-${row}`;

export const focusTile = (clueId: string) => document.getElementById(tileId(clueId))?.focus();

/** The tools of a name or number come right after it. On a phone they can be out of view. */
const toolsOf = (fieldId: string) =>
  document.getElementById(fieldId)?.closest(".ed-name, .ed-points")?.nextElementSibling;
const showTools = (fieldId: string) =>
  toolsOf(fieldId)?.scrollIntoView?.({ block: "nearest", inline: "nearest" });

/**
 * How wide the digits of each row's number are: the further down, the wider, as on the big screen.
 * They start at 70% of their usual width and go up to 120%, or as far as the longest number still
 * fits its column. That is 2.4 times as wide as the letters are high (`--num` in editor.css).
 */
export function pointsWidths(points: readonly number[]): string[] {
  const last = points.length - 1;
  const most = Math.min(50, ...points.slice(1).map((n, i) => (roomToWiden(n) * last) / (i + 1)));
  return points.map((_, row) => `${70 + (most * row) / Math.max(1, last)}%`);
}

/** By how many percent a number can still widen. In ems, a digit is 0.31 wide at 70%, a comma 0.1. */
function roomToWiden(points: number): number {
  const text = formatScore(points);
  const commas = text.split(",").length - 1;
  const digits = text.length - commas;
  return (2.4 - digits * 0.31 - commas * 0.1) / (digits * 0.0088 + commas * 0.0016);
}

// ----------------------------------------------------------------------- a round

export function RoundBoard({
  sheet,
  roundIndex,
  onChange,
  onRemove,
  ...tiles
}: {
  sheet: Sheet;
  roundIndex: number;
  onChange: (sheet: Sheet) => void;
  /** For what can be taken back. `what` is "Famous Barns", or "Row for 400". */
  onRemove: (what: string, sheet: Sheet) => void;
} & TileProps) {
  const round = sheet.rounds[roundIndex];
  const { categories, points } = round;
  const [lastColumn, lastRow] = [categories.length - 1, points.length - 1];
  // The names of categories without one count on through both rounds.
  const before = sheet.rounds.slice(0, roundIndex).flatMap((other) => other.categories).length;

  const board = useRef<HTMLDivElement>(null);
  useFittedNames(
    board,
    categories.map(({ title }) => title || "Category"),
  );
  const grid = categories.map(({ clues }) => clues.map(({ id }) => id));
  const tabStop = useTabStop(grid);
  const widths = pointsWidths(points);

  /** The name or number that is being typed. Its tools are away until somebody presses it again. */
  const [typingId, setTypingId] = useState<string | null>(null);
  const around = (fieldId: string) => ({
    onChange: () => setTypingId(fieldId),
    onMouseDown(event: MouseEvent<HTMLElement>) {
      setTypingId(null);
      goInto(event, fieldId);
    },
    onFocus: () => showTools(fieldId),
    onClick: () => showTools(fieldId), // They are back when it is pressed again after typing.
    onBlur: () => setTypingId(null),
  });

  function addColumn() {
    const next = addCategory(sheet, roundIndex);
    rearrange(() => onChange(next));
    focusEnd(titleId(next.rounds[roundIndex].categories[lastColumn + 1].id));
  }

  function addLine() {
    const next = addRow(sheet, roundIndex);
    rearrange(() => onChange(next));
    focusTile(next.rounds[roundIndex].categories[0].clues[lastRow + 1].id);
  }

  /** The cursor goes to what takes its place. */
  function removeColumn(column: number) {
    const next = removeCategory(sheet, roundIndex, column);
    onRemove(categoryName(sheet, categories[column].id), next);
    const neighbor = next.rounds[roundIndex].categories[Math.min(column, lastColumn - 1)];
    focusTile(neighbor.clues[0].id);
  }

  function removeLine(row: number) {
    const next = removeRow(sheet, roundIndex, row);
    onRemove(`Row for ${formatScore(points[row])}`, next);
    const [first] = next.rounds[roundIndex].categories;
    focusTile(first.clues[Math.min(row, lastRow - 1)].id);
  }

  /** The board scrolls along as far as it can, so that the same button can be pressed again. */
  function moveColumn(from: number, to: number) {
    const place = () =>
      document.getElementById(titleId(categories[from].id))!.getBoundingClientRect();
    rearrange(() => {
      const before = place();
      flushSync(() => onChange(moveCategory(sheet, roundIndex, from, to)));
      board.current!.parentElement!.scrollLeft += place().left - before.left;
    });
  }

  /** The points stay where they are, so the cursor goes along with the clues. */
  function moveLine(from: number, to: number, tool: HTMLElement) {
    const isOnTool = tool === document.activeElement;
    rearrange(() => onChange(moveRow(sheet, roundIndex, from, to)));
    const field = document.getElementById(pointsId(to));
    const same = toolsOf(pointsId(to))?.querySelector<HTMLElement>(
      `[data-tool="${tool.dataset.tool}"]`,
    );
    (isOnTool ? same : field)?.focus();
  }

  return (
    <div className="ed-scroll">
      <div
        ref={board}
        className="ed-board"
        role="group"
        aria-label={roundName(round, roundIndex)}
        style={{ "--cols": categories.length, "--rows": points.length } as CSSProperties}
        onKeyDown={leaveOnEscape}
      >
        {categories.map((category, column) => {
          const name = categoryName(sheet, category.id);
          return (
            <div key={category.id} className="ed-col" role="group" aria-label={name}>
              <div className="ed-name" data-part={category.id} {...around(titleId(category.id))}>
                <GrowingField
                  oneLine
                  id={titleId(category.id)}
                  aria-label={`Category ${before + column + 1} title`}
                  placeholder="Category"
                  maxLength={120}
                  value={category.title}
                  onValue={(title) => onChange(renameCategory(sheet, roundIndex, column, title))}
                  onDone={() =>
                    column < lastColumn
                      ? focusEnd(titleId(categories[column + 1].id))
                      : focusTile(grid[0][0])
                  }
                />
              </div>
              <div className="ed-tools" inert={typingId === titleId(category.id)}>
                <Tool
                  icon="back"
                  label={`Move ${name} left`}
                  isOff={column === 0}
                  onPress={() => moveColumn(column, column - 1)}
                />
                <Tool
                  icon="next"
                  label={`Move ${name} right`}
                  isOff={column === lastColumn}
                  onPress={() => moveColumn(column, column + 1)}
                />
                <Tool
                  label={`Remove ${name}`}
                  isOff={lastColumn === 0}
                  onPress={() => removeColumn(column)}
                />
              </div>
              {category.clues.map((clue, row) => (
                <ClueTile
                  key={clue.id}
                  {...tiles}
                  {...tabStop}
                  clue={clue}
                  name={`${name} for ${formatScore(points[row])}`}
                  grid={grid}
                  position={{ col: column, row }}
                />
              ))}
            </div>
          );
        })}

        {/* On a phone the points stay in view, and the board fades out where it goes under them. */}
        <div className="ed-rail" />
        {points.map((value, row) => {
          const worth = formatScore(value);
          const line = { gridRow: `${row + 2} / ${row + 3}` }; // Below the names.
          return (
            <Fragment key={row}>
              <div
                className="ed-points num"
                data-row={row}
                style={{ ...line, fontStretch: widths[row] }}
                {...around(pointsId(row))}
              >
                <PointsField
                  id={pointsId(row)}
                  label={`Points in row ${row + 1}`}
                  points={value}
                  onPoints={(typed) => onChange(setPoints(sheet, roundIndex, row, typed))}
                  onDone={() =>
                    row < lastRow ? focusEnd(pointsId(row + 1)) : focusTile(grid[0][0])
                  }
                />
              </div>
              <div
                className="ed-tools ed-tools--row"
                style={line}
                inert={typingId === pointsId(row)}
              >
                <Tool
                  icon="up"
                  label={`Move the clues for ${worth} up`}
                  isOff={row === 0}
                  onPress={(tool) => moveLine(row, row - 1, tool)}
                />
                <Tool
                  icon="down"
                  label={`Move the clues for ${worth} down`}
                  isOff={row === lastRow}
                  onPress={(tool) => moveLine(row, row + 1, tool)}
                />
                <Tool
                  label={`Remove the row for ${worth}`}
                  isOff={lastRow === 0}
                  onPress={() => removeLine(row)}
                />
              </div>
            </Fragment>
          );
        })}

        {categories.length < MAX_CATEGORIES ? (
          <button type="button" className="ed-add ed-add--category" onClick={addColumn}>
            <Icon name="plus" />
            <span>Add category</span>
          </button>
        ) : null}
        {points.length < MAX_CLUES ? (
          <button type="button" className="ed-add ed-add--row" onClick={addLine}>
            <Icon name="plus" />
            <span>Add row</span>
          </button>
        ) : null}
      </div>
    </div>
  );
}

// --------------------------------------------------------------- the final clues

/** The final clues, each below the name of its category: a line of them for every round. */
export function FinalBoard({ sheet, ...tiles }: { sheet: Sheet } & TileProps) {
  const lines = sheet.rounds.map(({ categories }) => categories.map((c) => c.finalClue.id));
  const columns = Math.max(MAX_CATEGORIES, ...lines.map(({ length }) => length));
  const grid = Array.from({ length: columns }, (_, column) =>
    lines.map((line) => line[column] ?? null),
  );
  const tabStop = useTabStop(grid);
  return (
    <div className="ed-scroll ed-finals" style={{ "--cols": columns } as CSSProperties}>
      {sheet.rounds.map((round, line) => (
        <FinalLine
          key={line}
          {...tiles}
          {...tabStop}
          sheet={sheet}
          round={round}
          line={line}
          grid={grid}
        />
      ))}
    </div>
  );
}

function FinalLine({
  sheet,
  round,
  line,
  ...tiles
}: { sheet: Sheet; round: SheetRound; line: number; grid: PickGrid } & TabStop & TileProps) {
  const names = round.categories.map(({ id }) => categoryName(sheet, id));
  const board = useRef<HTMLDivElement>(null);
  useFittedNames(board, names);
  return (
    <div ref={board} className="ed-board" role="group" aria-label={roundName(round, line)}>
      {round.categories.map(({ id, finalClue }, column) => (
        <div key={id} className="ed-col">
          <div className="ed-name">
            <span>{names[column]}</span>
          </div>
          <ClueTile
            {...tiles}
            clue={finalClue}
            name={`${names[column]}, final clue`}
            position={{ col: column, row: line }}
          />
        </div>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ a clue's box

const MOVE_KEYS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"]);

interface TabStop {
  stopId: string | null;
  onStop: (clueId: string) => void;
}

/** All boxes of a board are one tab stop: the last one that was used, or the first. */
function useTabStop(grid: PickGrid): TabStop {
  const [last, setLast] = useState<string | null>(null);
  const isThere = last !== null && grid.some((column) => column.includes(last));
  return { stopId: isThere ? last : grid[0][0], onStop: setLast };
}

function ClueTile({
  clue,
  name,
  grid,
  position,
  stopId,
  onStop,
  onOpen,
  pictureTarget,
}: {
  clue: Clue | FinalClue;
  /** "Famous Barns for 200" */
  name: string;
  /** Every box of the board, for the arrow keys. */
  grid: PickGrid;
  position: CellPosition;
} & TabStop &
  TileProps) {
  const { text, missing } = tileWords(clue);

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (!MOVE_KEYS.has(event.key) || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const to = nextCell(grid, position, event.key);
    const clueId = to && grid[to.col][to.row];
    if (clueId) focusTile(clueId);
  }

  return (
    <button
      id={tileId(clue.id)}
      type="button"
      className={`ed-tile ${missing ? "ed-tile--open" : ""}`}
      data-part={clue.id}
      data-row={position.row}
      aria-haspopup="dialog"
      aria-label={[name, text, missing, clue.picture ? "with a picture" : null]
        .filter(Boolean)
        .join(", ")}
      tabIndex={clue.id === stopId ? 0 : -1}
      onFocus={() => onStop(clue.id)}
      onClick={() => onOpen(clue.id)}
      onKeyDown={onKeyDown}
      {...pictureTarget(clue.id)}
    >
      {text ? (
        <span className="ed-tile__text">
          {clue.picture ? <Icon name="picture" /> : null}
          {text}
        </span>
      ) : (
        <Icon name="plus" />
      )}
      {text && missing ? <strong>{missing}</strong> : null}
    </button>
  );
}

/** What stands in the box: the answer, or what there is while something is still missing. */
function tileWords(clue: Clue | FinalClue): { text: string; missing: string | null } {
  if (isUnused(clue)) return { text: "", missing: "empty" };
  const [prompt, answer] = [clue.prompt.trim(), clue.answer.trim()];
  if (!prompt) return { text: answer || (clue.picture ? "Picture" : "Notes"), missing: "No clue" };
  if (!answer) return { text: prompt, missing: "No answer" };
  return { text: answer, missing: null };
}

// ------------------------------------------------------------- names and numbers

/** Out of a name, a number or its tools: then the boxes they cover are there again. */
function leaveOnEscape(event: KeyboardEvent) {
  const { key, target } = event;
  if (key !== "Escape" || isComposing(event)) return;
  if (target instanceof HTMLElement && !target.matches(".ed-tile")) target.blur();
}

/**
 * Something to do with a whole category or row. The mouse leaves the cursor in the field, because
 * the tools are only there as long as that has it. When there is nothing left to do it is off, but
 * not `disabled`: that would take the focus from whoever has just moved something with the keyboard.
 */
function Tool({
  icon,
  label,
  isOff,
  onPress,
}: {
  /** An arrow. Without one it says "Remove". */
  icon?: "up" | "down" | "back" | "next";
  label: string;
  isOff: boolean;
  onPress: (tool: HTMLElement) => void;
}) {
  return (
    <button
      type="button"
      data-tool={icon}
      aria-label={label}
      aria-disabled={isOff || undefined}
      title={icon && !isOff ? label : undefined}
      onMouseDown={(event) => event.preventDefault()}
      onClick={(event) => {
        if (!isOff) onPress(event.currentTarget);
      }}
    >
      {icon ? <Icon name={icon} /> : "Remove"}
    </button>
  );
}

/** What a row is worth. Digits only; an empty field goes back to the last number. */
function PointsField({
  id,
  label,
  points,
  onPoints,
  onDone,
}: {
  id: string;
  label: string;
  points: number;
  onPoints: (points: number) => void;
  onDone: () => void;
}) {
  const [typing, setTyping] = useState<string | null>(null);
  const isFirstClick = useRef(false);
  return (
    <input
      id={id}
      inputMode="numeric"
      enterKeyHint="next"
      aria-label={label}
      value={typing ?? formatScore(points)}
      // Typing replaces the number, and only a second click goes in between its digits. Safari takes
      // the selection away again when the first one ends.
      onFocus={(event) => event.currentTarget.select()}
      onMouseDown={({ currentTarget }) => {
        isFirstClick.current = currentTarget !== document.activeElement;
      }}
      onMouseUp={(event) => {
        if (!isFirstClick.current) return;
        event.preventDefault();
        event.currentTarget.select();
      }}
      onChange={(event) => {
        const digits = event.target.value.replace(/\D/g, "");
        const typed = Math.min(MAX_POINTS, Number(digits));
        setTyping(digits && String(typed));
        if (typed > 0) onPoints(typed);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" && !isComposing(event)) onDone();
      }}
      onBlur={() => setTyping(null)}
    />
  );
}
