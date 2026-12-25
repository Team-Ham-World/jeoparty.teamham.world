"use client";

import {
  Fragment,
  useEffect,
  useEffectEvent,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import {
  MAX_PLAYERS,
  type ClueView,
  type GameEvent,
  type FinalResponseView,
  type FinalView,
  type PictureView,
  type PlayerId,
  type PlayerView,
  type PublicPlayer,
} from "@/features/engine/contract";
import type { RoomConnection } from "@/features/network/connection";
import { errorMessage } from "@/features/network/client/api";
import { BoardGrid } from "@/features/board/board-grid";
import { HotHam, Lockup } from "@/features/ui/brand";
import { shownView, useRemaining } from "@/features/ui/clock";
import { CluePicture } from "@/features/ui/clue-picture";
import { ClosedNotice, ConnectionPill, StaleBanner } from "@/features/ui/connection-status";
import { Countdown, clueTime, isTimedOut } from "@/features/ui/countdown";
import { describeEvent, pauseMessage } from "@/features/ui/events";
import { BigWords, FitBlock, FitText } from "@/features/ui/fit-text";
import {
  answeringMargin,
  formatDelta,
  formatScore,
  listNames,
  nameOf,
  namedInEvents,
  ordinal,
  plural,
} from "@/features/ui/format";
import { vibrate } from "@/features/ui/haptics";
import { Icon } from "@/features/ui/icons";
import { NoticeShell } from "@/features/ui/page-chrome";
import { floorOwner, seatOf, solverOf } from "@/features/ui/seat";
import { ToastProvider, useToast } from "@/features/ui/toasts";
import { useCommand } from "@/features/ui/use-command";
import { useFreshEvent } from "@/features/ui/use-fresh-event";
import { useVerdict, type Verdict } from "@/features/ui/use-verdict";
import { WagerForm } from "@/features/ui/wager-form";
import { BuzzButton } from "./buzz-button";
import { FinalAnswerForm } from "./final-answer-form";

/*
  The player's phone. Renders the PlayerView and asks for commands; every
  "can I?" comes from `view.can`, never from local rules.

  When it's this player's turn the whole phone is in their color (`Moment` for
  one huge thing, or a form). The rest of the time it is dark, and during a
  clue it splits: the clue on top, and below it a block that is either their
  buzzer or shows, in color, who has the floor.
*/

type Run = ReturnType<typeof useCommand<PlayerView>>["run"];
type Pending = ReturnType<typeof useCommand<PlayerView>>["pending"];

/** In the last seconds before final answers lock, phones send typed text by themselves. */
const FINAL_AUTOSAVE_WINDOW_MS = 5_000;

/** How small long text may get before it scrolls, as a share of its largest size (see FitBlock). */
const LEAST_WORDS = 0.33;
const LEAST_CLUE = 0.66;

export function PlayerScreen({
  code,
  connection,
  connecting,
  onLeave,
}: {
  code: string;
  connection: RoomConnection<PlayerView>;
  /** What to show until the first view arrives, instead of a notice. */
  connecting?: ReactNode;
  /** Leaves the room and this page; rejects if it couldn't. */
  onLeave?: () => Promise<void>;
}) {
  return (
    <ToastProvider>
      <PlayerBody code={code} connection={connection} connecting={connecting} onLeave={onLeave} />
    </ToastProvider>
  );
}

/**
 * Whether the whole phone is in this player's color: they just joined, it's
 * their turn, everyone is writing at once, or they won. A pause changes
 * nothing here, so a form someone is filling in stays as it was.
 */
function hasFloor(view: PlayerView): boolean {
  const { me, phase, final, results } = view;
  if (me.status === "waiting") return false;
  if (phase === "lobby") return true;
  if (phase === "results") return results?.winnerIds.includes(me.id) ?? false;
  if (phase === "final" && (final?.stage === "wagers" || final?.stage === "answering"))
    return final.eligiblePlayerIds.includes(me.id);
  return floorOwner({ ...view, paused: null }) === me.id;
}

/** Lets the browser's own bar join in when the phone is in this player's color. */
function useBrowserBarColor(seat: number | undefined) {
  useEffect(() => {
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (!meta || seat === undefined) return;
    const before = meta.content;
    const styles = getComputedStyle(document.documentElement);
    meta.content = styles.getPropertyValue(`--seat-${seat}`).trim() || before;
    return () => {
      meta.content = before;
    };
  }, [seat]);
}

/** A pulse in the hand for news about this player: their turn, right (three short) or wrong (one long). */
function pulseFor(event: GameEvent, me: PlayerId): number | number[] | null {
  if (!("playerId" in event) || event.playerId !== me) return null;
  switch (event.kind) {
    case "buzzAccepted":
    case "wagerSubmitted":
      return [70, 50, 70];
    case "judged":
    case "finalJudged":
      return event.correct ? [40, 40, 40] : 120;
    default:
      return null;
  }
}

/** Why nothing can be sent right now, for beside the button that is off. */
function whyOff(view: PlayerView, stale: boolean): string | null {
  if (stale) return "Connection lost. You can send this once it’s back.";
  if (view.paused) return "The game is paused. You can send this when it goes on.";
  return null;
}

function PlayerBody({
  code,
  connection,
  connecting,
  onLeave,
}: {
  code: string;
  connection: RoomConnection<PlayerView>;
  connecting?: ReactNode;
  onLeave?: () => Promise<void>;
}) {
  const { status, stale } = connection;
  const view = shownView(connection);
  const { run, pending } = useCommand(connection);
  const fresh = useFreshEvent(view, stale);
  const anyVerdict = useVerdict(fresh);
  const toast = useToast();
  const [leaving, setLeaving] = useState(false);
  const seat = view ? seatOf(view.players, view.me.id) : undefined;
  const verdict = view && anyVerdict?.playerId === view.me.id ? anyVerdict : null;
  const isMine = view !== null && seat !== undefined && (verdict !== null || hasFloor(view));
  useBrowserBarColor(isMine ? seat : undefined);

  const pulse = useEffectEvent(() => {
    const pattern = fresh && view ? pulseFor(fresh.event, view.me.id) : null;
    if (pattern) vibrate(pattern);
  });
  const newsAt = fresh?.revision;
  useEffect(() => {
    if (newsAt !== undefined) pulse();
  }, [newsAt]);

  if (status === "closed") {
    return <ClosedNotice reason={connection.closeReason} role="player" returnTo={`/r/${code}`} />;
  }

  if (!view) {
    const isFirstTry = status === "connecting";
    if (connecting && isFirstTry) return connecting;
    return (
      <NoticeShell busy>
        <h1>
          {isFirstTry ? "Connecting" : "Still connecting"}
          <span className="loading-dots" />
        </h1>
        <p className="muted">
          {isFirstTry ? (
            <>
              Hang tight. Your phone becomes a buzzer for room <strong>{code}</strong> in a second.
            </>
          ) : (
            <>
              No answer from room <strong>{code}</strong> yet. This page keeps trying by itself.
            </>
          )}
        </p>
      </NoticeShell>
    );
  }

  const announcement = fresh ? describeEvent(fresh.event, namedInEvents(view), view.me.id) : null;
  // Leaving is safe only when you're not mid-game: the lobby, results, or the bench.
  // During play the logo isn't a link, so a stray tap can't leave the buzzer.
  const canLeave =
    view.phase === "lobby" || view.phase === "results" || view.me.status === "waiting";
  // Nothing has happened yet while this phone was watching: what it shows is old news, so it is
  // simply there. In the lobby it arrives with its animations: they have just joined.
  const isOldNews = !fresh && view.phase !== "lobby";

  async function leave() {
    if (!onLeave) return;
    setLeaving(true);
    try {
      await onLeave();
    } catch (error) {
      setLeaving(false);
      toast(`Couldn’t leave the room. ${errorMessage(error)}`);
    }
  }

  return (
    <div
      className={["pl", `pl--${view.phase}`, isMine && "pl--mine on-seat", isOldNews && "is-still"]
        .filter(Boolean)
        .join(" ")}
      data-seat={seat}
    >
      <header className="pl-top">
        <Lockup href={canLeave ? "/" : undefined} />
        <span className="room-code" aria-label={`Room ${view.roomCode.split("").join(" ")}`}>
          {view.roomCode}
        </span>
        <ConnectionPill status={status} />
      </header>

      <section className="pl-me" aria-label="You">
        <strong className="pl-me__name name">
          <FitText text={view.me.name} lines={2} natural fill />
        </strong>
        {view.me.status === "playing" ? (
          <span className="pl-me__score">
            <span className="sr-only">Your score: </span>
            <strong className="score">{formatScore(view.me.score)}</strong>
          </span>
        ) : null}
      </section>

      <div className="pl-banners">
        <StaleBanner status={status} />
        {view.paused ? (
          <div className="banner" role="status">
            <p>{pauseMessage(view.paused.reason).body}</p>
          </div>
        ) : !view.hostConnected ? (
          <div className="banner" role="status">
            <span>Host offline</span>
            <p>Hang on; the host’s connection dropped.</p>
          </div>
        ) : null}
      </div>

      <main id="main-content" className="pl-main">
        {verdict ? (
          <VerdictMoment view={view} verdict={verdict} />
        ) : (
          <PlayerPhase
            view={view}
            stale={stale}
            run={run}
            pending={pending}
            clockOffsetMs={connection.clockOffsetMs}
          />
        )}
      </main>

      {onLeave && canLeave ? (
        <footer className="pl-foot">
          <button
            type="button"
            className="btn"
            disabled={leaving}
            aria-busy={leaving || undefined}
            onClick={() => void leave()}
          >
            {leaving ? "Leaving…" : "Leave room"}
          </button>
        </footer>
      ) : null}

      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </p>
    </div>
  );
}

// ------------------------------------------------------------------ the parts

/** Huge words, each line stretched to both edges at its own size. */
function BigLines({ lines }: { lines: string[] }) {
  return (
    <h1 id="pl-title" className="pl-big">
      {lines.map((line, index) => (
        <Fragment key={line}>
          {index > 0 ? " " : null}
          <FitText text={line} spread />
        </Fragment>
      ))}
    </h1>
  );
}

/**
 * One huge thing that fills the phone, with a line about it and a number.
 * Pass `lines` for words we chose and `text` for anything a person wrote.
 */
function Moment({
  lines,
  text,
  isAnswer = false,
  recap,
  picture = null,
  note,
  number,
}: {
  lines?: string[];
  text?: string;
  /** Somebody wrote it, so it is drawn as it is (see BigWords). */
  isAnswer?: boolean;
  /** The clue, smaller, and its picture beside it. */
  recap?: string | null;
  picture?: PictureView | null;
  note?: ReactNode;
  number?: ReactNode;
}) {
  return (
    <section className="pl-moment" aria-labelledby="pl-title">
      {lines ? (
        <BigLines lines={lines} />
      ) : (
        <h1 id="pl-title" className="pl-moment__words">
          <BigWords
            className="pl-words"
            text={text ?? ""}
            lines={4}
            least={LEAST_WORDS}
            isAnswer={isAnswer}
          />
        </h1>
      )}
      {recap ? (
        <FitBlock className="pl-moment__recap" refit={recap} least={0.7}>
          {recap}
        </FitBlock>
      ) : null}
      {picture ? <CluePicture picture={picture} className="pl-moment__snap" /> : null}
      <MomentFoot note={note} number={number} />
    </section>
  );
}

/** A line about the moment and its number, or the seconds left. A long number goes below the line. */
function MomentFoot({ note, number }: { note?: ReactNode; number?: ReactNode }) {
  if (!note && !number) return null;
  const length = typeof number === "string" ? number.length : 4; // as in "1:30"
  return (
    <div className="pl-moment__foot">
      <div className="pl-moment__note">{note}</div>
      {number ? (
        <span className="pl-moment__number num" style={{ "--len": length } as CSSProperties}>
          {number}
        </span>
      ) : null}
    </div>
  );
}

/** A clue screen for someone who isn't answering: what it asks, above the buzzer or a `Block`. */
function Split({
  title,
  value,
  prompt,
  picture = null,
  foot,
  children,
}: {
  title: string;
  value?: ReactNode;
  prompt?: string | null;
  picture?: PictureView | null;
  /** News about this clue, under the prompt. */
  foot?: ReactNode;
  /** The buzzer or the block below. */
  children: ReactNode;
}) {
  return (
    <div className="pl-split">
      <article className="pl-read" aria-labelledby="pl-title">
        <ClueHead title={title} value={value} />
        {picture ? <CluePicture picture={picture} className="pl-read__picture" /> : null}
        {prompt ? (
          <FitBlock className="pl-prompt" refit={prompt} least={LEAST_CLUE}>
            {prompt}
          </FitBlock>
        ) : null}
        {foot}
      </article>
      {children}
    </div>
  );
}

/** Where a clue is from and what it is worth. `isTitle` unless the screen has bigger words. */
function ClueHead({
  title,
  value,
  isTitle = true,
}: {
  title: string;
  value?: ReactNode;
  isTitle?: boolean;
}) {
  const Title = isTitle ? "h1" : "p";
  return (
    <header className="pl-clue-head">
      <Title
        id={isTitle ? "pl-title" : undefined}
        className="name"
        style={{ "--chars": title.length } as CSSProperties}
      >
        {title}
      </Title>
      {value ? <span className="num">{value}</span> : null}
    </header>
  );
}

/** The lower part of a clue screen when it isn't a buzzer: who has the floor, in their color. */
function Block({
  seat,
  isDimmed = false,
  top,
  number,
  words,
  isAnswer = false,
  note,
}: {
  seat?: number;
  /** The low version of their color: they had their go. */
  isDimmed?: boolean;
  top?: string;
  number?: ReactNode;
  words: string;
  /** Somebody wrote it, so it is drawn as it is (see BigWords). */
  isAnswer?: boolean;
  note: ReactNode;
}) {
  return (
    <section
      className={`pl-block ${seat ? "on-seat" : ""} ${isDimmed ? "is-low" : ""}`}
      data-seat={seat}
    >
      <p className="pl-block__top">
        <span style={{ "--chars": top?.length } as CSSProperties}>{top}</span>
        {number ? <span className="num">{number}</span> : null}
      </p>
      <div className="pl-block__words">
        <BigWords className="pl-words" text={words} least={LEAST_WORDS} isAnswer={isAnswer} />
      </div>
      <p className="pl-block__note">{note}</p>
    </section>
  );
}

/** A list of people, each a row in their own color. */
function People({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="pl-sheet" aria-labelledby="pl-people">
      <header className="pl-sheet__head">
        <h2 id="pl-people">{title}</h2>
        {aside ? <span className="muted num">{aside}</span> : null}
      </header>
      <ol className="pl-rows">{children}</ol>
    </section>
  );
}

function Person({
  view,
  id,
  name = nameOf(view.players, id),
  before,
  said,
  isOut = false,
  children,
}: {
  view: PlayerView;
  id: PlayerId;
  /** Instead of their name; it should say "You" by itself for this player. */
  name?: string;
  before?: ReactNode;
  /** What they wrote, under their name. */
  said?: string | null;
  isOut?: boolean;
  children?: ReactNode;
}) {
  return (
    <li className={`pl-row on-seat ${isOut ? "is-low" : ""}`} data-seat={seatOf(view.players, id)}>
      {before}
      <span className="pl-row__name name">
        <FitText text={name} lines={2} natural />
      </span>
      {id === view.me.id && !name.startsWith("You ") ? <span className="tag">You</span> : null}
      {children}
      {said ? <span className="pl-row__said">“{said}”</span> : null}
    </li>
  );
}

function Scoreboard({ view, title }: { view: PlayerView; title: string }) {
  return (
    <People title={title}>
      {view.players.map((player: PublicPlayer) => (
        <Person key={player.id} view={view} id={player.id}>
          <span className="score">{formatScore(player.score)}</span>
        </Person>
      ))}
    </People>
  );
}

// -------------------------------------------------------------------- screens

/** Your own verdict, held for a moment before the game moves on. */
function VerdictMoment({ view, verdict }: { view: PlayerView; verdict: Verdict }) {
  const isLockedOut = verdict.kind === "judged" && view.clue?.kind === "standard";
  return (
    <Moment
      lines={[verdict.correct ? "Correct!" : "Incorrect", formatDelta(verdict.delta)]}
      note={isLockedOut ? "You’re locked out of this clue." : null}
    />
  );
}

function PlayerPhase({
  view,
  stale,
  run,
  pending,
  clockOffsetMs,
}: {
  view: PlayerView;
  stale: boolean;
  run: Run;
  pending: Pending;
  clockOffsetMs: number;
}) {
  if (view.me.status === "waiting") return <WaitingForNextGame view={view} />;

  switch (view.phase) {
    case "lobby":
      return <PlayerLobby view={view} />;
    case "roundIntro": {
      const round = view.round ? `Round ${view.round.index + 1} of ${view.round.total}` : null;
      return view.controllerId === view.me.id ? (
        <Moment
          lines={["You pick", "first!"]}
          note={
            <>
              Tell the host which clue you want.
              {round ? <small>{round}</small> : null}
            </>
          }
        />
      ) : (
        <Moment
          text={view.round?.title ?? "Next round"}
          note={
            <>
              {nameOf(view.players, view.controllerId)} picks first.
              {round ? <small>{round}</small> : null}
            </>
          }
        />
      );
    }
    case "board":
      return <PlayerBoard view={view} />;
    case "clue":
      return view.clue ? (
        <PlayerClue
          view={view}
          clue={view.clue}
          stale={stale}
          run={run}
          pending={pending}
          clockOffsetMs={clockOffsetMs}
        />
      ) : null;
    case "final":
      return view.final ? (
        <PlayerFinal
          view={view}
          final={view.final}
          stale={stale}
          run={run}
          pending={pending}
          clockOffsetMs={clockOffsetMs}
        />
      ) : null;
    case "results":
      return <PlayerResults view={view} />;
  }
}

function Seated({ view }: { view: PlayerView }) {
  return (
    <People title="Players" aside={`${view.players.length} of ${MAX_PLAYERS}`}>
      {view.players.map((player) => (
        <Person key={player.id} view={view} id={player.id} isOut={!player.connected}>
          {!player.connected ? <span className="pl-row__note">Away</span> : null}
        </Person>
      ))}
    </People>
  );
}

function PlayerLobby({ view }: { view: PlayerView }) {
  return (
    <>
      <div className="pl-intro">
        <BigLines lines={["You’re in!"]} />
        <p className="pl-lede">This color is you, here and on the big screen.</p>
        <p>
          Keep this page open until the host starts. Your phone is your buzzer.
          {view.buzzing.falseStartLockout ? (
            <>
              {" "}
              <strong>Wait for the light.</strong> Tapping before your buzzer lights up locks it for
              a moment.
            </>
          ) : null}
        </p>
        {view.pack ? (
          <p className="pl-pack">
            Pack: <strong className="name">{view.pack.title}</strong>
          </p>
        ) : null}
      </div>
      <Seated view={view} />
    </>
  );
}

/** They have joined, but aren't in this game: it had started, or all six seats were taken. */
function WaitingForNextGame({ view }: { view: PlayerView }) {
  const { phase, players, waitingPlayers, me } = view;
  // Whoever has waited longest gets the first free seat.
  const ahead = waitingPlayers.findIndex((waiting) => waiting.id === me.id);
  if (phase === "lobby")
    return (
      <>
        <div className="pl-intro">
          <h1 className="pl-title">Waiting for a seat</h1>
          <p>
            {ahead < 1
              ? `All ${MAX_PLAYERS} seats are taken. Keep this page open: you’re in as soon as one is free.`
              : `All ${MAX_PLAYERS} seats are taken, with ${plural(ahead, "person", "people")} waiting before you. Keep this page open: you’re in when it’s your turn and a seat is free.`}
          </p>
        </div>
        <Seated view={view} />
      </>
    );
  const hasSeat = players.length + ahead < MAX_PLAYERS;
  const isOver = phase === "results";
  return (
    <>
      <div className="pl-intro">
        <h1 className="pl-title">
          {hasSeat ? "You’re in for the next game" : "Waiting for a seat"}
        </h1>
        <p>
          {isOver ? "This game just finished." : "A game is already running."} When the host chooses{" "}
          <strong>Play again</strong>, you’ll join automatically
          {hasSeat ? "." : " if a seat is free."}
        </p>
      </div>
      <Scoreboard view={view} title={isOver ? "Final scores" : "Current game"} />
    </>
  );
}

function PlayerBoard({ view }: { view: PlayerView }) {
  const board = view.board ? <BoardGrid board={view.board} variant="phone" /> : null;
  const scores = <Scoreboard view={view} title="Scores" />;
  if (view.controllerId === view.me.id)
    return (
      <>
        <div className="pl-intro">
          <BigLines lines={["You pick!"]} />
          <p className="pl-lede">Tell the host which clue you want.</p>
          {board}
        </div>
        {scores}
      </>
    );
  // Nothing to pick, so the scores come before the board.
  return (
    <>
      {/* CSS keeps it at the bottom of the screen, where the buzzer will be. */}
      <header
        className="pl-block pl-block--picks on-seat"
        data-seat={seatOf(view.players, view.controllerId)}
      >
        <h1 className="pl-block__words">
          <FitText
            text={`${nameOf(view.players, view.controllerId)} picks`}
            lines={2}
            fill
            spread
          />
        </h1>
        <p className="pl-block__note">Thumbs ready for the next clue.</p>
      </header>
      {scores}
      <div className="pl-intro">{board}</div>
    </>
  );
}

function PlayerClue({
  view,
  clue,
  stale,
  run,
  pending,
  clockOffsetMs,
}: {
  view: PlayerView;
  clue: ClueView;
  stale: boolean;
  run: Run;
  pending: Pending;
  clockOffsetMs: number;
}) {
  const me = view.me.id;
  const solver = solverOf(clue);
  const lastAttempt = clue.attempts[clue.attempts.length - 1];
  const isBoardLeft = view.board?.categories.some((category) =>
    category.cells.some((cell) => cell.state === "available"),
  );

  if (clue.stage === "wager")
    return (
      <PlayerWager
        view={view}
        clue={clue}
        stale={stale}
        run={run}
        busy={pending === "submitWager"}
      />
    );

  const stake =
    clue.kind === "wager" && clue.wager !== null
      ? `Wager ${formatScore(clue.wager)}`
      : formatScore(clue.value);

  // Next to a buzzer there is no room for a picture; a wager clue has no buzzer.
  const picture = clue.kind === "wager" ? clue.picture : null;

  if (clue.stage === "answering" && clue.answeringPlayerId === me)
    return (
      <YourTurn
        view={view}
        clue={clue}
        stake={stake}
        picture={picture}
        clockOffsetMs={clockOffsetMs}
      />
    );

  const nextPick = !isBoardLeft
    ? null
    : view.controllerId === me
      ? "You pick next."
      : `${nameOf(view.players, view.controllerId)} picks next.`;
  const delta = formatDelta(lastAttempt?.delta ?? 0);

  if (solver === me)
    return clue.stage === "revealed" && clue.answer ? (
      <Moment
        text={clue.answer}
        isAnswer
        recap={clue.prompt}
        picture={picture}
        note="You got it."
        number={delta}
      />
    ) : (
      <Moment lines={["Correct!", delta]} recap={clue.prompt} picture={picture} note={nextPick} />
    );

  const read = { title: clue.categoryTitle, value: stake, prompt: clue.prompt, picture };
  const isSkipped = clue.kind === "wager" && !lastAttempt && clue.stage !== "answering";
  const skippedNote = "The host skipped this wager clue. No score change.";

  if (clue.stage === "revealed" && clue.answer)
    return (
      <Split {...read}>
        <Block
          seat={seatOf(view.players, solver)}
          top={
            solver
              ? `${nameOf(view.players, solver)} got it`
              : isSkipped
                ? "The answer was"
                : "Nobody got this one"
          }
          number={solver ? delta : undefined}
          words={clue.answer}
          isAnswer
          note={isSkipped ? skippedNote : nextPick}
        />
      </Split>
    );

  if (solver)
    return (
      <Split {...read}>
        <Block
          seat={seatOf(view.players, solver)}
          top="Correct"
          number={delta}
          words={nameOf(view.players, solver)}
          note={isBoardLeft ? "got it and picks next." : "got it."}
        />
      </Split>
    );

  if (isSkipped)
    return (
      <Split {...read}>
        <Block words="Skipped" note={skippedNote} />
      </Split>
    );

  if (clue.kind === "wager") {
    const isOver = clue.stage !== "answering";
    return (
      <Split {...read}>
        <Block
          seat={seatOf(view.players, lastAttempt.playerId)}
          isDimmed={isOver}
          top={isOver ? "Incorrect" : "Time to answer"}
          number={isOver ? delta : clueTime(view, clockOffsetMs)}
          words={nameOf(view.players, lastAttempt.playerId)}
          note={isOver ? "missed it." : "is answering. Only they can."}
        />
      </Split>
    );
  }

  return (
    <Split
      {...read}
      foot={
        clue.stage === "closed" && lastAttempt ? (
          <ul className="pl-rows">
            <Person
              view={view}
              id={lastAttempt.playerId}
              name={`${lastAttempt.playerId === me ? "You" : nameOf(view.players, lastAttempt.playerId)} missed it`}
              isOut
            >
              <span className="score">{delta}</span>
            </Person>
          </ul>
        ) : null
      }
    >
      <BuzzButton view={view} clue={clue} stale={stale} run={run} clockOffsetMs={clockOffsetMs} />
    </Split>
  );
}

/**
 * Their turn to answer. The clue, the time and what to do get their room
 * first; the huge words fill what is left. With a picture that is one line,
 * because the picture gets the rest.
 */
function YourTurn({
  view,
  clue,
  stake,
  picture,
  clockOffsetMs,
}: {
  view: PlayerView;
  clue: ClueView;
  stake: string;
  picture: PictureView | null;
  clockOffsetMs: number;
}) {
  const left = useRemaining(view.timer, clockOffsetMs);
  const isOver = left === null ? isTimedOut(view) : left <= 0;
  const margin = answeringMargin(clue);
  const words = isOver ? "Time’s up!" : "You’re up!";
  return (
    <section
      className={`pl-moment pl-moment--turn ${isOver ? "pl-moment--over" : ""}`}
      aria-labelledby="pl-title"
    >
      <h1 id="pl-title" className="pl-moment__words">
        <FitText text={words} lines={picture ? 1 : 2} fill={!picture} spread />
      </h1>
      <ClueHead title={clue.categoryTitle} value={stake} isTitle={false} />
      {picture ? <CluePicture picture={picture} className="pl-moment__picture" /> : null}
      <FitBlock className="pl-prompt" refit={clue.prompt ?? ""} least={LEAST_CLUE}>
        {clue.prompt}
      </FitBlock>
      <MomentFoot
        note={
          isOver ? (
            "Waiting for the host to judge."
          ) : (
            <>
              Say your answer out loud to the host.
              {margin ? <small>You got there first {margin}.</small> : null}
            </>
          )
        }
        number={isOver ? null : clueTime(view, clockOffsetMs)}
      />
    </section>
  );
}

/** The wager itself: a form for the player who picked it, and who that is for the rest. */
function PlayerWager({
  view,
  clue,
  stale,
  run,
  busy,
}: {
  view: PlayerView;
  clue: ClueView;
  stale: boolean;
  run: Run;
  busy: boolean;
}) {
  const bounds = view.can.wager;
  const off = whyOff(view, stale);
  if (view.controllerId !== view.me.id)
    return (
      <div className="pl-split">
        <article className="pl-read" aria-labelledby="pl-title">
          <ClueHead title={clue.categoryTitle} value={formatScore(clue.value)} />
          <HotHam className="hot-ham--phone" />
        </article>
        <Block
          seat={seatOf(view.players, view.controllerId)}
          top="Wager clue"
          words={nameOf(view.players, view.controllerId)}
          note="is placing a wager. Only they answer this one."
        />
      </div>
    );
  return (
    <div className="pl-intro">
      <h1 id="pl-title">
        <HotHam className="hot-ham--phone" />
      </h1>
      <ClueHead title={clue.categoryTitle} value={formatScore(clue.value)} isTitle={false} />
      {bounds ? (
        <section className="stack" aria-labelledby="wager-title">
          <h2 id="wager-title">Place your wager</h2>
          <p>Only you answer this one. Right adds your wager, wrong takes it away.</p>
          <WagerForm
            min={bounds.min}
            max={bounds.max}
            disabled={off !== null}
            note={off}
            busy={busy}
            submitLabel="Lock in wager"
            onSubmit={(amount) => void run({ type: "submitWager", clueId: clue.clueId, amount })}
          />
        </section>
      ) : (
        <p className="pl-lede">This wager is yours. Only you answer this one.</p>
      )}
    </div>
  );
}

function PlayerFinal({
  view,
  final,
  stale,
  run,
  pending,
  clockOffsetMs,
}: {
  view: PlayerView;
  final: FinalView;
  stale: boolean;
  run: Run;
  pending: Pending;
  clockOffsetMs: number;
}) {
  const remaining = useRemaining(final.stage === "answering" ? view.timer : null, clockOffsetMs);
  const endsAt = view.timer?.endsAt;
  const autosaveUntil =
    endsAt != null && remaining !== null && remaining > 0 && remaining <= FINAL_AUTOSAVE_WINDOW_MS
      ? endsAt - clockOffsetMs
      : null;
  const eligible = final.eligiblePlayerIds.includes(view.me.id);
  const wager = view.myFinal?.wager ?? null;
  const off = whyOff(view, stale);
  const head = (
    <ClueHead
      title={final.categoryTitle}
      value={wager !== null ? `Wager ${formatScore(wager)}` : "Final round"}
    />
  );
  const clue = final.prompt ? (
    <>
      {final.picture ? <CluePicture picture={final.picture} className="pl-picture" /> : null}
      <p className="pl-ask">{final.prompt}</p>
    </>
  ) : null;

  if (!eligible && (final.stage === "wagers" || final.stage === "answering"))
    return (
      <div className="pl-intro">
        {head}
        <p className="pl-title">You’re sitting this one out.</p>
        <p>
          The final round is for players who had more than 0 points when it began. Watch the big
          screen!
        </p>
        {clue}
      </div>
    );

  if (final.stage === "wagers") {
    const bounds = view.can.finalWager;
    return (
      <div className="pl-intro">
        <h1 id="pl-title" className="pl-title name">
          {final.categoryTitle}
        </h1>
        <p>
          That’s the final round. You’ll see the clue after wagers lock.{" "}
          {final.wagerSubmittedIds.length} of {plural(final.eligiblePlayerIds.length, "player")}{" "}
          {final.wagerSubmittedIds.length === 1 ? "has" : "have"} wagered.
        </p>
        {bounds ? (
          <section className="stack" aria-labelledby="final-wager-title">
            <h2 id="final-wager-title">
              {wager === null ? "Place your final wager" : "Change your wager"}
            </h2>
            <WagerForm
              key={wager ?? "none"}
              min={bounds.min}
              max={bounds.max}
              initial={wager}
              disabled={off !== null}
              note={off}
              busy={pending === "submitFinalWager"}
              submitLabel={wager === null ? "Save wager" : "Change wager"}
              onSubmit={(amount) => void run({ type: "submitFinalWager", amount })}
            />
          </section>
        ) : null}
        {/* "Saved", not "locked": the wager can still change until the clue shows. */}
        {wager !== null ? (
          <p className="pl-status" role="status">
            <Icon name="check" />
            <strong>Wager saved</strong>{" "}
            <span>
              Your wager: <strong className="num">{formatScore(wager)}</strong>. You can change it
              until the host shows the clue.
            </span>
          </p>
        ) : null}
      </div>
    );
  }

  if (final.stage === "answering")
    return (
      <div className="pl-intro">
        {head}
        {clue}
        {view.timer ? <Countdown timer={view.timer} clockOffsetMs={clockOffsetMs} /> : null}
        {view.can.finalAnswer ? (
          <FinalAnswerForm
            submitted={view.myFinal?.answer ?? null}
            revision={view.revision}
            disabled={off !== null}
            note={off}
            busy={pending !== null}
            autosaveUntil={autosaveUntil}
            onSubmit={async (text, auto) => {
              const outcome = await run({ type: "submitFinalAnswer", text }, { silent: auto });
              return outcome?.ok ? outcome.revision : null;
            }}
          />
        ) : (
          <p className="pl-lede">
            {view.myFinal?.answer ? (
              <>
                You answered: <strong className="name">{view.myFinal.answer}</strong>
              </>
            ) : (
              "Watch the big screen."
            )}
          </p>
        )}
      </div>
    );

  if (final.stage === "judging" && final.nextResponderId === view.me.id) {
    const mine = final.responses.find((response) => response.playerId === view.me.id);
    return mine?.status === "revealed" ? (
      <Moment
        text={mine.answer ? `“${mine.answer}”` : "No answer"}
        isAnswer
        recap={final.prompt}
        picture={final.picture}
        note="The host is judging your answer."
      />
    ) : (
      <Moment lines={["You’re", "next"]} note="Your answer is about to go up on the big screen." />
    );
  }

  return (
    <>
      <div className="pl-intro">
        {head}
        {final.answer ? <p className="pl-title name">{final.answer}</p> : null}
        {clue}
        {view.myFinal?.answer ? (
          <p>
            You answered: <strong className="name">{view.myFinal.answer}</strong>
          </p>
        ) : null}
      </div>
      <People title={final.stage === "done" ? "All answers" : "What everyone wrote"}>
        {final.responses.map((response) => (
          <Person key={response.playerId} view={view} id={response.playerId} said={response.answer}>
            <FinalVerdict response={response} />
          </Person>
        ))}
      </People>
    </>
  );
}

/** Where one final response stands: waiting, being judged, or judged with its score change. */
function FinalVerdict({ response }: { response: FinalResponseView }) {
  if (response.status !== "judged")
    return (
      <span className="pl-verdict">{response.status === "hidden" ? "Waiting" : "Judging…"}</span>
    );
  return (
    <span className="pl-verdict">
      <span>{response.correct ? "Correct" : "Incorrect"}</span>{" "}
      {response.delta !== null ? (
        <span className="score">{formatDelta(response.delta)}</span>
      ) : null}
    </span>
  );
}

function PlayerResults({ view }: { view: PlayerView }) {
  const results = view.results;
  if (!results) return null;
  const { standings, winnerIds } = results;
  const mine = standings.find((s) => s.playerId === view.me.id);
  const isWinner = winnerIds.includes(view.me.id);
  const isShared = winnerIds.length > 1;
  const others = standings
    .filter((s) => winnerIds.includes(s.playerId) && s.playerId !== view.me.id)
    .map((s) => s.name);
  return (
    <>
      <div className="pl-intro">
        <BigLines
          lines={
            isWinner
              ? isShared
                ? ["Shared", "win!"]
                : ["You", "won!"]
              : mine
                ? ["You placed", ordinal(mine.rank)]
                : ["Thanks for", "playing"]
          }
        />
        <p className="pl-lede">
          {isWinner
            ? isShared
              ? `You share the top spot with ${listNames(others)}.`
              : "Top score. Take a bow."
            : `${isShared ? "Winners" : "Winner"}: ${listNames(others)}`}
        </p>
        <p>The host can start another game from here. Stay on this page to play again.</p>
      </div>
      <People title="Final scores">
        {standings.map((standing) => (
          <Person
            key={standing.playerId}
            view={view}
            id={standing.playerId}
            name={standing.name}
            before={<span className="pl-row__rank num">{ordinal(standing.rank)}</span>}
          >
            <span className="score">{formatScore(standing.score)}</span>
          </Person>
        ))}
      </People>
    </>
  );
}
