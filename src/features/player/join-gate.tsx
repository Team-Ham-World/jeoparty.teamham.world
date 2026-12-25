"use client";

import type { ReactNode } from "react";
import { MAX_PLAYERS } from "@/features/engine/contract";
import { loginUrl } from "@/features/network/client/api";
import type { AuthMode, RoomSummary } from "@/features/network/protocol";
import { FixtureTag, Lockup } from "@/features/ui/brand";
import { FitText } from "@/features/ui/fit-text";
import { useAuthErrorMessage } from "@/features/ui/page-chrome";

/*
  The phone before the game: whose game it is on top, who is in it, and one
  huge button where the buzzer will be, so joining already feels like buzzing
  in. The button has the color of the next free seat and grows into "You're in!".
*/

function Gate({
  code,
  title,
  children,
  tone,
  seat,
  action,
  note,
}: {
  /** Shown in the top bar, unless the title already says it. */
  code?: string;
  title: ReactNode;
  children?: ReactNode;
  /** Without a seat: the main thing to press, or a calmer one. */
  tone: "main" | "plain";
  seat?: number;
  /** A button or link with the class `buzz`. */
  action: ReactNode;
  note: string;
}) {
  return (
    <div className="pl">
      <header className="pl-top">
        <Lockup href="/" />
        {code ? (
          <span className="room-code" aria-label={`Room ${code.split("").join(" ")}`}>
            {code}
          </span>
        ) : null}
      </header>
      <main id="main-content" className="pl-main">
        <div className="pl-split">
          <div className="pl-read gate">
            <h1 className="pl-title">{title}</h1>
            {children}
          </div>
          <div
            className={`pl-block buzz-zone ${seat ? "on-seat" : `buzz-zone--${tone}`}`}
            data-seat={seat}
          >
            {action}
            <p id="gate-note" className="pl-block__note">
              {note}
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}

/**
 * The seats, as tall as the screen has room for: in color once taken, and
 * outlined in their color while they could be yours.
 */
function Seats({ count, taken, yours }: { count: number; taken: number; yours?: number | "any" }) {
  return (
    <div className="gate__seats" aria-hidden="true">
      {Array.from({ length: count }, (_, index) => {
        const seat = index + 1;
        const isYours = yours === "any" || yours === seat;
        return (
          <span
            key={seat}
            className={seat <= taken ? "on-seat" : isYours ? "gate__seat--yours" : undefined}
            data-seat={seat}
          />
        );
      })}
    </div>
  );
}

/** Not signed in yet: the link they scanned, and a way back to it. */
export function SignInGate({ code, authMode }: { code: string; authMode: AuthMode }) {
  const authError = useAuthErrorMessage();
  return (
    <Gate
      title={`Join room ${code}`}
      tone="main"
      action={
        <a className="buzz buzz--live" href={loginUrl(`/r/${code}`)} aria-describedby="gate-note">
          <span className="pl-block__words">
            <FitText text="Sign in with HAM" lines={2} fill spread />
          </span>
        </a>
      }
      note="Sign in with your HAM account to grab a buzzer. You’ll come straight back here."
    >
      {authError ? (
        <div className="banner banner--bad" role="alert">
          {authError}
        </div>
      ) : null}
      {authMode === "fixture" ? <FixtureTag /> : null}
      <Seats count={MAX_PLAYERS} taken={0} yours="any" />
    </Gate>
  );
}

/** Signed in, but not in this room yet. The server decides whether there is a seat. */
export function JoinGate({
  code,
  summary,
  isFull,
  isBusy,
  problem,
  onJoin,
  onCheckAgain,
}: {
  code: string;
  summary: RoomSummary;
  /** The server said "room full": offer another look instead of a join that would fail again. */
  isFull: boolean;
  isBusy: boolean;
  /** Why joining failed, when it wasn't because the room is full. */
  problem: string | null;
  onJoin: () => void;
  onCheckAgain: () => void;
}) {
  const { hostName, playerCount, maxPlayers, status } = summary;
  const isPlaying = status !== "lobby";
  const nextSeat = !isPlaying && !isFull && playerCount < maxPlayers ? playerCount + 1 : undefined;
  const label = isFull
    ? isBusy
      ? "Checking…"
      : "Check again"
    : isBusy
      ? "Joining…"
      : isPlaying
        ? "Join the next game"
        : "Join game";
  return (
    <Gate
      code={code}
      title={
        status === "playing" ? (
          "A game is in progress"
        ) : status === "finished" ? (
          "This game just finished"
        ) : (
          <FitText text={`${hostName}’s game`} lines={3} natural />
        )
      }
      tone={isFull ? "plain" : "main"}
      seat={nextSeat}
      action={
        <button
          type="button"
          className="buzz buzz--live"
          onClick={isFull ? onCheckAgain : onJoin}
          disabled={isBusy}
          aria-busy={isBusy || undefined}
          aria-describedby="gate-note"
        >
          <span className="pl-block__words">
            <FitText text={label} lines={2} fill spread />
          </span>
        </button>
      }
      note={
        isPlaying
          ? "You can join now. When the host chooses Play again, you’re in if a seat is free."
          : "Your phone becomes your buzzer. The board and questions show on the big screen."
      }
    >
      {isFull ? (
        <div className="banner banner--bad" role="alert">
          <span>This game is full</span>
          <p>Ask the host to make room or start a new game, then check again.</p>
        </div>
      ) : problem ? (
        <div className="banner banner--bad" role="alert">
          <span>Couldn’t join</span>
          <p>{problem}</p>
        </div>
      ) : null}
      <dl className="gate__facts">
        <div>
          <dt>Players</dt>
          <dd className="num">
            {playerCount} of {maxPlayers}
          </dd>
        </div>
        {/* In the lobby the heading already names the host. */}
        {isPlaying ? (
          <div>
            <dt>Host</dt>
            <dd className="name">{hostName}</dd>
          </div>
        ) : null}
        <div>
          <dt>Status</dt>
          <dd>
            {status === "lobby" ? "In the lobby" : status === "playing" ? "Playing" : "Finished"}
          </dd>
        </div>
      </dl>
      <Seats count={maxPlayers} taken={playerCount} yours={nextSeat} />
    </Gate>
  );
}
