"use client";

import { Fragment, useEffectEvent, useLayoutEffect, useRef } from "react";
import { formatScore } from "@/features/ui/format";
import { Icon } from "@/features/ui/icons";
import { focusEnd, goInto, isComposing, isTouchScreen } from "./fields";
import { GrowingField } from "./growing-field";
import { growFrom, shrinkInto } from "./motion";
import { pointsWidths, tileId, type PictureTarget } from "./pack-board";
import { categoryName, describeSpot, type FoundClue, type Sheet } from "./pack-draft";
import { PictureField } from "./picture-field";

const TITLE_ID = "ed-clue-title";
const PROMPT_ID = "ed-prompt";
const ANSWER_ID = "ed-answer";
const PROBLEM_ID = "ed-problem";

/**
 * One clue: what the host reads out, its picture and its answer. It grows out of its box on the
 * board and goes back into it. Everything is written straight into the pack, so there is nothing to
 * confirm or cancel. "Next clue" stays here and goes down the category, then on to the next one.
 */
export function ClueDialog({
  sheet,
  found,
  problem,
  uploading,
  onText,
  onMove,
  onNext,
  onClose,
  onPicture,
  onRemovePicture,
  pictureTarget,
}: {
  sheet: Sheet;
  found: FoundClue;
  /** What is wrong with this clue, or went wrong while it was open. */
  problem: string | undefined;
  uploading: boolean;
  onText: (text: { prompt?: string; answer?: string; alt?: string }) => void;
  /** This clue and the one in that row trade places, and with that what they are worth. */
  onMove: (toRow: number) => void;
  /** Null for the last clue of the round. */
  onNext: (() => void) | null;
  onClose: () => void;
  onPicture: (file: File) => void;
  onRemovePicture: () => void;
  pictureTarget: PictureTarget;
}) {
  const { clue, category, round, row } = found;
  const { points } = sheet.rounds[round];
  const worth = row === "final" ? "Final" : formatScore(points[row]);
  const ref = useRef<HTMLDialogElement>(null);

  const onOpened = useEffectEvent((dialog: HTMLDialogElement) => {
    // jsdom has no showModal; fall back to the open attribute.
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "");
    const tile = document.getElementById(tileId(clue.id));
    if (tile) growFrom(dialog, tile.getBoundingClientRect());
  });
  useLayoutEffect(() => {
    const dialog = ref.current!;
    onOpened(dialog);
    // The browser only gives the focus back to the board if this is closed before it goes.
    return () => {
      if (dialog.open && typeof dialog.close === "function") dialog.close();
    };
  }, []);

  // The cursor starts in what is missing. When nothing is, a touch screen doesn't need its keyboard:
  // it would cover half of the clue.
  const onShown = useEffectEvent((dialog: HTMLDialogElement) => {
    dialog.scrollTop = 0;
    if (clue.prompt.trim() && !clue.answer.trim()) focusEnd(ANSWER_ID);
    else if (!clue.prompt.trim() || !isTouchScreen()) focusEnd(PROMPT_ID);
    else if (!document.activeElement?.closest(".ed-go")) dialog.focus();
  });
  useLayoutEffect(() => onShown(ref.current!), [clue.id]);

  function close() {
    const tile = document.getElementById(tileId(clue.id));
    tile?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    if (tile) shrinkInto(ref.current!, tile.getBoundingClientRect());
    onClose();
  }

  return (
    <dialog
      ref={ref}
      className="ed-dialog"
      tabIndex={-1}
      aria-labelledby={TITLE_ID}
      onKeyDown={(event) => {
        // Or the browser takes it as closing the dialog.
        if (event.key === "Escape" && isComposing(event)) event.preventDefault();
      }}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      // Some browsers close it at the second Escape, whatever we say.
      onClose={() => {
        if (!ref.current?.open) onClose();
      }}
      onMouseDown={(event) => {
        // Beside it. Not a click: that can also be the end of selecting text in here.
        if (event.target !== ref.current) return;
        event.preventDefault(); // Or the browser takes the cursor from the box right after this.
        close();
      }}
      {...pictureTarget}
    >
      <div className="ed-parts">
        <div className="ed-part ed-part--clue" onMouseDown={(event) => goInto(event, PROMPT_ID)}>
          <div className="ed-clue-head">
            {/* What it is worth is at the other end of this line, and only for the eyes. */}
            <h2
              id={TITLE_ID}
              className="name"
              aria-label={describeSpot({ categoryId: category.id, clueId: clue.id }, sheet)}
            >
              {categoryName(sheet, category.id)}
            </h2>
            <div>
              {row === "final" ? null : (
                <>
                  <MoveButton icon="up" to={points[row - 1]} onPress={() => onMove(row - 1)} />
                  <MoveButton icon="down" to={points[row + 1]} onPress={() => onMove(row + 1)} />
                </>
              )}
              <span
                className="ed-worth num"
                aria-hidden="true"
                style={{ fontStretch: row === "final" ? "92%" : pointsWidths(points)[row] }}
              >
                {worth}
              </span>
            </div>
          </div>
          {problem ? (
            <p id={PROBLEM_ID} className="field__error" role="alert">
              {problem}
            </p>
          ) : null}
          {/* New fields for every clue. The browser's Undo would take back in this one what was typed
              in the one before. */}
          <Fragment key={clue.id}>
            <div className="ed-field">
              <label htmlFor={PROMPT_ID}>Clue</label>
              <GrowingField
                id={PROMPT_ID}
                className={`ed-prompt ${lengthClass(clue.prompt)}`}
                aria-describedby={problem ? `${TITLE_ID} ${PROBLEM_ID}` : TITLE_ID}
                placeholder="What the host reads out"
                maxLength={500}
                value={clue.prompt}
                onValue={(prompt) => onText({ prompt })}
                onDone={() => focusEnd(ANSWER_ID)}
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
        </div>
        <div className="ed-part ed-field" onMouseDown={(event) => goInto(event, ANSWER_ID)}>
          <label htmlFor={ANSWER_ID}>Answer</label>
          <GrowingField
            key={clue.id}
            id={ANSWER_ID}
            className="ed-answer"
            aria-describedby={PROMPT_ID}
            placeholder="What is…?"
            maxLength={500}
            value={clue.answer}
            onValue={(answer) => onText({ answer })}
            onDone={onNext ?? close}
          />
        </div>
        <div className="ed-go">
          <button type="button" className="ed-part" onClick={close}>
            Done
          </button>
          {onNext ? (
            <button type="button" className="ed-part" onClick={onNext}>
              Next clue <Icon name="next" />
            </button>
          ) : null}
        </div>
      </div>
    </dialog>
  );
}

/** A long clue gets smaller letters, so that the answer and the buttons stay in view below it. */
function lengthClass(prompt: string): string {
  if (prompt.length > 260) return "ed-prompt--longest";
  return prompt.length > 130 ? "ed-prompt--long" : "";
}

/**
 * One row up or down. At the end of the way it is off, but not `disabled`: that would take the focus
 * from whoever has just moved the clue there with the keyboard.
 */
function MoveButton({
  icon,
  to,
  onPress,
}: {
  icon: "up" | "down";
  /** What the clue will be worth. Undefined when there is no such row. */
  to: number | undefined;
  onPress: () => void;
}) {
  const label = to === undefined ? "Move clue" : `Move clue to ${formatScore(to)}`;
  return (
    <button
      type="button"
      className="ed-move"
      aria-label={label}
      aria-disabled={to === undefined || undefined}
      title={to === undefined ? undefined : label}
      onClick={to === undefined ? undefined : onPress}
    >
      <Icon name={icon} />
    </button>
  );
}
