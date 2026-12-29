"use client";

import { Fragment } from "react";
import type { QuestionPack } from "@/features/content";
import { formatScore } from "@/features/ui/format";
import { Icon, type IconName } from "@/features/ui/icons";
import { GrowingField } from "./growing-field";
import { phoneOrder, type PictureTarget } from "./pack-board";
import {
  BOARD_COLUMNS,
  FINAL_ROW,
  categoryName,
  isBlankCategory,
  roundScoring,
  type FoundClue,
} from "./pack-draft";
import { PictureField } from "./picture-field";

export const PANEL_ID = "ed-panel";
/** The fields that opening a clue can put the cursor in. */
export const PROMPT_ID = "ed-prompt";
export const ANSWER_ID = "ed-answer";

/** The open clue: its words, its picture, and where it stands on the board. */
export function CluePanel({
  sheet,
  open,
  problem,
  uploading,
  locked,
  onText,
  onMoveClue,
  onNext,
  onEscape,
  onPicture,
  onRemovePicture,
  onMoveCategory,
  onRemoveCategory,
  pictureTarget,
}: {
  sheet: QuestionPack;
  open: FoundClue;
  /** What the server found wrong with this clue. */
  problem?: string;
  uploading: boolean;
  /** Nothing can be changed any more: the editor is about to close. */
  locked: boolean;
  onText: (text: { prompt?: string; answer?: string; alt?: string }) => void;
  /** This clue and the one in that row trade places, and with that their values. */
  onMoveClue: (toRow: number) => void;
  /** Null after the last clue. */
  onNext: (() => void) | null;
  onEscape: () => void;
  onPicture: (file: File) => void;
  onRemovePicture: () => void;
  onMoveCategory: (toColumn: number) => void;
  onRemoveCategory: () => void;
  pictureTarget: PictureTarget;
}) {
  const { category, column, row, clue } = open;
  const name = categoryName(sheet, category.id);
  const { pointsByTier } = roundScoring(sheet, Math.floor(column / BOARD_COLUMNS));
  const values = category.clues.map(({ tier }) => formatScore(pointsByTier[tier]));
  const isFinal = row === FINAL_ROW;
  const moveClueTo = (to: number) => (values[to] ? `Move clue to ${values[to]}` : "Move clue");
  return (
    <section
      id={PANEL_ID}
      className="panel ed-panel"
      tabIndex={-1}
      inert={locked}
      aria-labelledby="ed-panel-title"
      style={phoneOrder(column + 0.5)}
      onKeyDown={(event) => {
        if (event.key === "Escape") onEscape();
      }}
      {...pictureTarget}
    >
      <div className="ed-panel__head">
        <h2 id="ed-panel-title" className="name">
          {name}
          <span className="sr-only">{isFinal ? ", final clue" : ` for ${values[row]}`}</span>
        </h2>
        <span className="tag num" aria-hidden="true">
          {isFinal ? "Final" : values[row]}
        </span>
      </div>
      {problem ? (
        <p id="ed-problem" className="field__error">
          {problem}
        </p>
      ) : null}
      {/* New fields for every clue. The browser's Undo would take back in this one what was typed in
          the one before. */}
      <Fragment key={clue.id}>
        <div className="field">
          <label className="field__label" htmlFor={PROMPT_ID}>
            Clue
          </label>
          <GrowingField
            id={PROMPT_ID}
            className="ed-prompt"
            aria-describedby={problem ? "ed-panel-title ed-problem" : "ed-panel-title"}
            placeholder="What the host reads out"
            maxLength={500}
            value={clue.prompt}
            onValue={(prompt) => onText({ prompt })}
            onDone={() => document.getElementById(ANSWER_ID)?.focus()}
          />
        </div>
        <div className="field">
          <label className="field__label" htmlFor={ANSWER_ID}>
            Answer
          </label>
          <GrowingField
            id={ANSWER_ID}
            placeholder="What is…?"
            maxLength={500}
            value={clue.answer}
            onValue={(answer) => onText({ answer })}
            onDone={() => onNext?.()}
          />
        </div>
        <PictureField
          picture={clue.picture}
          uploading={uploading}
          onFile={onPicture}
          onRemove={onRemovePicture}
          onDescribe={(alt) => onText({ alt })}
        />
      </Fragment>
      <div className="ed-panel__next">
        <button
          type="button"
          className="btn btn--block"
          disabled={!onNext}
          onClick={() => onNext?.()}
        >
          Next <Icon name="next" />
        </button>
      </div>
      {isBlankCategory(category) ? null : (
        <div className="ed-moves">
          {isFinal ? null : (
            <>
              <span>Move clue</span>
              <MoveButton
                icon="up"
                label={moveClueTo(row - 1)}
                isAtEnd={row === 0}
                onClick={() => onMoveClue(row - 1)}
              />
              <MoveButton
                icon="down"
                label={moveClueTo(row + 1)}
                isAtEnd={row === values.length - 1}
                onClick={() => onMoveClue(row + 1)}
              />
            </>
          )}
          <span>Move category</span>
          <MoveButton
            icon="back"
            label={`Move ${name} earlier`}
            isAtEnd={column === 0}
            onClick={() => onMoveCategory(column - 1)}
          />
          <MoveButton
            icon="next"
            label={`Move ${name} later`}
            isAtEnd={column === sheet.categories.length - 1}
            onClick={() => onMoveCategory(column + 1)}
          />
          <button type="button" className="btn btn--small btn--quiet" onClick={onRemoveCategory}>
            Remove <span className="sr-only">{name}</span>
          </button>
        </div>
      )}
    </section>
  );
}

/**
 * One place over on the board. On a phone the board lies on its side, so there its arrow turns too.
 * At the end of the way it is off but not `disabled`: that would take the focus from whoever has
 * just moved something there with the keyboard.
 */
function MoveButton({
  icon,
  label,
  isAtEnd,
  onClick,
}: {
  icon: IconName;
  label: string;
  isAtEnd: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`btn btn--small ed-move ed-move--${icon}`}
      aria-disabled={isAtEnd || undefined}
      aria-label={label}
      title={isAtEnd ? undefined : label}
      onClick={isAtEnd ? undefined : onClick}
    >
      <Icon name={icon} />
    </button>
  );
}
