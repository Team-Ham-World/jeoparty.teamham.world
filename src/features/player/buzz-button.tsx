"use client";

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type PointerEvent,
  type MouseEvent,
} from "react";
import type { ClueView, PlayerView } from "@/features/engine/contract";
import type { CommandOutcome } from "@/features/network/connection";
import type { ClientCommand } from "@/features/network/protocol";
import { clueTime, timerLabel } from "@/features/ui/countdown";
import { FitText } from "@/features/ui/fit-text";
import { answeringMargin, nameOf } from "@/features/ui/format";
import { vibrate } from "@/features/ui/haptics";
import { seatOf } from "@/features/ui/seat";
import type { RunOptions } from "@/features/ui/use-command";
import { useBuzzerTiming } from "./use-buzzer-timing";

/** What the big button says and why, from the view alone. */
export function buzzCopy(
  view: PlayerView,
  clue: ClueView,
  stale: boolean,
): { label: string; help: string } {
  if (stale) return { label: "Offline", help: "Reconnecting. Buzzing is off until we catch up." };
  if (view.paused) return { label: "Paused", help: "Buzzing is off until the host resumes." };
  if (view.can.buzz)
    return {
      label: "Buzz!",
      help: view.buzzing.fairBuzzing
        ? "Fastest reaction wins."
        : "First buzz the server gets wins.",
    };
  const isLockedOut = clue.lockedOutPlayerIds.includes(view.me.id);
  if (isLockedOut && clue.stage !== "answering")
    return { label: "Locked", help: "You already had a go at this clue." };
  switch (clue.stage) {
    case "reading":
      return { label: "Wait", help: "Buzzers open when the host finishes reading." };
    case "open":
      return { label: "Wait", help: "You can’t buzz on this clue." };
    case "answering": {
      const who = nameOf(view.players, clue.answeringPlayerId);
      // Someone who already missed wasn't in this race.
      if (isLockedOut) return { label: "Hold", help: `${who} is answering.` };
      const margin = answeringMargin(clue);
      return {
        label: "Hold",
        help: margin ? `${who} got there first ${margin}.` : `${who} got there first.`,
      };
    }
    case "closed":
      // The host may still open them again, and may not: the view doesn't tell.
      return { label: "Closed", help: "Buzzers are closed. Wait for the host." };
    default:
      return { label: "Closed", help: "Buzzing is closed." };
  }
}

/** The false-start lockout: the buzzer lit, but this phone tapped in the second before. */
const TOO_EARLY_COPY = {
  label: "Too early!",
  help: "Locked for a moment: you tapped before it lit.",
} as const;

/** Once the lockout lifts, the button is a normal "Buzz!" and the help says why it was late. */
const AFTER_EARLY_HELP = "Go! You were held back for tapping early.";

/**
 * What the button can say from one moment to the next. All of these are fitted
 * when the clue comes up and then only shown or hidden, so a phone has nothing
 * to work out at the moment the buzzers open.
 */
const RACE_WORDS = ["Wait", "Buzz!", "Too early!", "Sent!"];

/**
 * Previews only: holds the buzzer in a timing state that lasts a moment in
 * play (the 250 ms "Too early!" lockout), so it can be looked at. Play never
 * provides it.
 */
export const PinnedBuzzerTiming = createContext<{
  lit: boolean;
  lockedOut: boolean;
  falseStart: boolean;
} | null>(null);

/**
 * Whether a tap landed on the button. The gaps outside its round corners don't
 * count; which corners are round depends on how the phone is held (player.css).
 */
function isOnButton(button: HTMLElement, x: number, y: number) {
  const box = button.getBoundingClientRect();
  if (x < box.left || x > box.right || y < box.top || y > box.bottom) return false;
  const fromLeft = x - box.left;
  const fromRight = box.right - x;
  const fromTop = y - box.top;
  const fromBottom = box.bottom - y;
  const style = getComputedStyle(button);
  const [left, right] =
    fromTop < fromBottom
      ? [style.borderTopLeftRadius, style.borderTopRightRadius]
      : [style.borderBottomLeftRadius, style.borderBottomRightRadius];
  const radius = parseFloat(fromLeft < fromRight ? left : right) || 0;
  const inX = radius - Math.min(fromLeft, fromRight);
  const inY = radius - Math.min(fromTop, fromBottom);
  return inX <= 0 || inY <= 0 || Math.hypot(inX, inY) <= radius;
}

/**
 * The phone buzzer: the whole lower part of the screen. Fires on pointer-down
 * for the fastest possible send (and on click for keyboards). It only sends
 * when the view says `can.buzz` and the connection is fresh.
 *
 * It lights in this player's color. When somebody else gets there first it
 * turns their color and shows their name.
 */
export function BuzzButton({
  view,
  clue,
  stale,
  run,
  clockOffsetMs = 0,
}: {
  view: PlayerView;
  clue: ClueView;
  stale: boolean;
  clockOffsetMs?: number;
  run: (cmd: ClientCommand, options?: RunOptions) => Promise<CommandOutcome | null>;
}) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  /** How to take back the early tap each finger is still holding down. */
  const earlyTapUndo = useRef(new Map<number, () => void>());
  const [sentFor, setSentFor] = useState<number | null>(null);
  const { openingId } = clue;
  const measured = useBuzzerTiming({
    opensAt: clue.opensAt,
    openingId,
    active: clue.stage === "open" && !view.paused && !stale,
    clockOffsetMs,
    fairBuzzing: view.buzzing.fairBuzzing,
    lockoutEnabled: view.buzzing.falseStartLockout,
    clueId: clue.clueId,
  });
  const pinned = useContext(PinnedBuzzerTiming);
  const timing = pinned ? { ...measured, ...pinned } : measured;
  const visiblyLit = openingId !== null && view.can.buzz && !stale && !view.paused && timing.lit;
  // Locked for a false start: lit like everyone else's, but not pressable yet.
  const early = visiblyLit && timing.lockedOut;
  const enabled = visiblyLit && !timing.lockedOut;
  const sent =
    openingId !== null && !stale && !view.paused && sentFor === openingId && clue.stage === "open";
  const copy =
    stale || view.paused
      ? buzzCopy(view, clue, stale)
      : early
        ? TOO_EARLY_COPY
        : view.can.buzz && !timing.lit
          ? { label: "Wait", help: "Buzzers are about to open." }
          : enabled && timing.falseStart
            ? { label: "Buzz!", help: AFTER_EARLY_HELP }
            : buzzCopy(view, clue, stale);

  // A short double pulse in the hand says "locked" without looking down.
  useEffect(() => {
    if (early && !pinned) vibrate([30, 40, 30]);
  }, [early, pinned]);

  function buzz() {
    if (openingId === null || !enabled || sent) return;
    setSentFor(openingId);
    vibrate(35);
    // Losing the race is normal: the button already says who got there first, so no error toast.
    void run(
      {
        type: "buzz",
        clueId: clue.clueId,
        openingId,
        reactionMs: timing.reactionMs(),
        falseStart: timing.falseStart,
      },
      { quiet: ["buzzersClosed", "staleOpening", "alreadyAttempted"] },
    ).then((outcome) => {
      if (!outcome?.ok) setSentFor((current) => (current === openingId ? null : current));
    });
  }

  function onPointerDown(event: PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0) return;
    buzz();
  }

  function onClick(event: MouseEvent<HTMLButtonElement>) {
    // Pointer presses were already handled on pointer-down; this covers Enter/Space.
    if (event.detail === 0) buzz();
  }

  const isTaken = clue.stage === "answering" && !stale && !view.paused;
  const isLockedOut = clue.lockedOutPlayerIds.includes(view.me.id);
  const isDimmed = early || copy.label === "Locked";
  // The server takes `can.buzz` back once it has this player's buzz; the color stays.
  const isLit = visiblyLit || sent;
  const word = isTaken ? null : sent ? "Sent!" : copy.label;
  const words = word === null || RACE_WORDS.includes(word) ? RACE_WORDS : [...RACE_WORDS, word];
  const time = clueTime(view, clockOffsetMs);
  return (
    <div
      className={[
        "pl-block",
        "buzz-zone",
        (isLit || isTaken) && !early && "on-seat",
        isTaken && "buzz-zone--taken",
        isDimmed && "buzz-zone--low",
        sent && "buzz-zone--sent",
      ]
        .filter(Boolean)
        .join(" ")}
      data-seat={seatOf(view.players, isTaken ? clue.answeringPlayerId : view.me.id)}
      // The other player's color rises over the color this buzzer had until now.
      style={
        isTaken
          ? ({ "--was": isLockedOut ? "var(--me-low)" : "var(--me)" } as React.CSSProperties)
          : undefined
      }
      onPointerDownCapture={(event) => {
        earlyTapUndo.current.delete(event.pointerId);
        if (stale || view.paused || event.button !== 0) return;
        // Disabled buttons pass pointer events to the wrapper, including taps outside the button.
        const button = buttonRef.current;
        if (button && isOnButton(button, event.clientX, event.clientY))
          earlyTapUndo.current.set(event.pointerId, timing.recordEarlyTap());
      }}
      onPointerUpCapture={(event) => earlyTapUndo.current.delete(event.pointerId)}
      // The browser cancels a touch that turns into a scroll, so it was never a tap.
      onPointerCancelCapture={(event) => {
        earlyTapUndo.current.get(event.pointerId)?.();
        earlyTapUndo.current.delete(event.pointerId);
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        className={`buzz ${early ? "buzz--early" : isLit ? "buzz--live" : ""} ${sent ? "buzz--sent" : ""}`}
        disabled={!enabled}
        aria-disabled={sent || undefined}
        onPointerDown={onPointerDown}
        onClick={onClick}
        aria-describedby="buzz-help"
      >
        {isTaken ? <span className="sr-only">{copy.label}</span> : null}
        <span className="pl-block__words buzz__words">
          {words.map((each) => (
            <span key={each} style={{ visibility: each === word ? undefined : "hidden" }}>
              <FitText text={each} lines={2} fill />
            </span>
          ))}
          {isTaken ? (
            <span aria-hidden="true">
              <FitText text={nameOf(view.players, clue.answeringPlayerId)} lines={3} fill spread />
            </span>
          ) : null}
        </span>
      </button>
      {/* Drawn over the button, but taps go through to it. */}
      <p className="pl-block__top">
        {time ? (
          <>
            <span>{timerLabel(clue.stage === "answering" ? "answer" : "buzz")}</span>
            <span className="num">{time}</span>
          </>
        ) : null}
      </p>
      <p id="buzz-help" className="pl-block__note">
        {sent ? "Buzz sent. Waiting for the server…" : copy.help}
      </p>
    </div>
  );
}
