"use client";

import { memo, useEffect, useState, type ReactNode } from "react";
import type {
  ClueView,
  DisplayView,
  FinalView,
  PictureView,
  PublicPlayer,
} from "@/features/engine/contract";
import type { RoomConnection } from "@/features/network/connection";
import { BoardGrid } from "@/features/board/board-grid";
import { SoundControls } from "@/features/sound/sound-controls";
import { HotHam, Lockup } from "@/features/ui/brand";
import { CluePicture } from "@/features/ui/clue-picture";
import { closedCopy } from "@/features/ui/connection-status";
import { shownView, useOpeningLit, useRemaining } from "@/features/ui/clock";
import { clueTime } from "@/features/ui/countdown";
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
import { QrCode } from "@/features/ui/qr-code";
import { floorOwner, seatOf, solverOf } from "@/features/ui/seat";
import { useFreshEvent } from "@/features/ui/use-fresh-event";
import { useVerdict } from "@/features/ui/use-verdict";

/*
  The shared TV / projector. Read-only: it renders the public DisplayView and
  never sends commands. Answers appear only when the view contains them.

  The screen is one floor and a strip of score tabs. When somebody has the
  floor (they pick, they buzzed in, they got it right) it fills with their
  color and joins onto their tab; otherwise it is dark. Everything on it is
  one of two layouts: a question to read, or a moment (one huge thing, a line
  about it, and a number).

  Sizes are in `--u`, 1/1080 of the screen's height (see display.css), so
  1366×768 and 1920×1080 get the same composition.
*/

const SEATS = 6;

/**
 * Six tabs always put the name above the score. So do fewer tabs once a long
 * name wouldn't fit beside it: at 4 players from 17 letters, at 3 from 22.
 */
const CROWDED_FROM = 5;
const CROWDED_LETTERS = 64;

/** Nobody can scroll a TV, so long text gets as small as it must to fit (see FitBlock). */
const LEAST = 0.1;

/** Words where a number usually goes, so they get their own size. */
const TIMES_UP = <span className="tv-words--foot">Time’s up</span>;

export function DisplayScreen({
  connection,
  joinUrl,
}: {
  connection: RoomConnection<DisplayView>;
  joinUrl: string;
}) {
  const { status, stale, clockOffsetMs } = connection;
  const view = shownView(connection);
  const fresh = useFreshEvent(view, stale);
  const verdict = useVerdict(fresh);

  if (status === "closed") {
    const copy = closedCopy(connection.closeReason, "display");
    return <DisplayNotice title={copy.title}>{copy.body}</DisplayNotice>;
  }
  if (!view) return <DisplayNotice title="Connecting the big screen…" />;

  const paused = view.paused;
  const owner = verdict?.playerId ?? floorOwner(view);
  const isResults = view.phase === "results" && !paused;
  const isWagering = view.clue?.stage === "wager" && !paused;
  const isTall =
    view.phase === "final" && (view.final?.stage === "judging" || view.final?.stage === "done");
  const count = view.phase === "lobby" ? SEATS : view.players.length;
  // Nothing has happened yet while this screen was watching: what it shows is old news, so it
  // is simply there. In the lobby it arrives with its animations, whenever the TV is turned on.
  const isOldNews = !fresh && view.phase !== "lobby";
  const longestName = Math.max(0, ...view.players.map((player) => player.name.length));
  const isCrowded = count >= CROWDED_FROM || longestName * count > CROWDED_LETTERS;
  const rows = Math.ceil(count / 3); // only used in a tall window
  const announcement = fresh ? describeEvent(fresh.event, namedInEvents(view)) : null;

  return (
    <div
      className={[
        "tv",
        `tv--${view.phase}`,
        stale && "tv--stale",
        isWagering && "tv--hot",
        isTall && "tv--tall",
        isCrowded && "tv--dense",
        isOldNews && "is-still",
      ]
        .filter(Boolean)
        .join(" ")}
      style={
        { "--n": count, "--rows": rows, "--across": Math.ceil(count / rows) } as React.CSSProperties
      }
    >
      {/* Outside Floor so changing seats never duplicates or unmounts the local mixer. */}
      <SoundControls view={view} fresh={fresh} stale={stale} clockOffsetMs={clockOffsetMs} />
      {isResults ? (
        <DisplayResults view={view} />
      ) : (
        <>
          <Floor seat={seatOf(view.players, owner)} isUrgent={view.clue?.stage === "open"}>
            <header className="tv-head">
              <Lockup className="tv-head__lockup" />
              <span className="tv-head__title">
                {view.phase === "final"
                  ? "Final round"
                  : (view.round?.title ?? view.pack?.title ?? "")}
              </span>
              <span className="tv-head__join">
                {stale ? null : view.phase !== "lobby" ? (
                  // Not in the lobby, where the join address is the main thing on screen.
                  <>
                    Join at <strong>{shortUrl(joinUrl)}</strong>
                  </>
                ) : view.buzzing.fairBuzzing ? (
                  <>
                    <strong>Fair buzzing on</strong> · fastest reaction wins
                  </>
                ) : null}
              </span>
            </header>
            <main id="main-content" className="tv-main">
              {paused ? (
                <section className="tv-moment" role="status">
                  <h1 className="tv-moment__words">
                    <BigWords
                      className="tv-words"
                      text={pauseMessage(paused.reason).headline}
                      least={LEAST}
                    />
                  </h1>
                  <div className="tv-moment__foot">
                    <p className="tv-moment__note">{pauseMessage(paused.reason).body}</p>
                  </div>
                </section>
              ) : verdict ? (
                <Moment
                  className="tv-judged"
                  words={verdict.correct ? "Correct!" : "Incorrect"}
                  note={nameOf(view.players, verdict.playerId)}
                  recap={(view.clue ?? view.final)?.prompt}
                  number={formatDelta(verdict.delta)}
                />
              ) : (
                <DisplayPhase
                  view={view}
                  stale={stale}
                  joinUrl={joinUrl}
                  clockOffsetMs={clockOffsetMs}
                />
              )}
            </main>
          </Floor>
          {view.phase === "lobby" ? (
            <LobbySeats players={view.players} />
          ) : (
            <ScoreStrip view={view} stale={stale} owner={owner} clockOffsetMs={clockOffsetMs} />
          )}
        </>
      )}

      {stale ? (
        <p className="tv-conn" role="status">
          {status === "connecting" ? "Connecting…" : "Reconnecting… this screen may be behind"}
        </p>
      ) : !paused && !view.hostConnected && view.phase !== "lobby" ? (
        <p className="tv-conn" role="status">
          Host offline
        </p>
      ) : null}

      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </p>
    </div>
  );
}

/** A full-screen message for a TV that isn't showing a game. */
export function DisplayNotice({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <main id="main-content" className="tv tv-notice">
      <Lockup className="tv-notice__lockup" />
      <h1>
        <FitText text={title} lines={3} fill />
      </h1>
      {children ? <p>{children}</p> : null}
      {action}
    </main>
  );
}

function shortUrl(url: string): string {
  return url.replace(/^https?:\/\//, "");
}

// ------------------------------------------------------------------ the floor

interface Plane {
  seat: number | undefined;
  /** Counts changes of owner, so each one gets a new element and its own animation. */
  turn: number;
}

/** The floor has changed hands by then: see `tv-flood` and `tv-drain` in display.css. */
const CHANGEOVER_MS = 620;

/** What stands on a floor. Once that floor is on its way out, it keeps what it last showed. */
const Standing = memo(
  function Standing({ children }: { isLeaving: boolean; children: ReactNode }) {
    return children;
  },
  (_, next) => next.isLeaving,
);

/**
 * The colored plane everything stands on. A new owner's color floods out of
 * their tab over the old floor; when nobody has the floor, the last owner's
 * drains back into their tab and uncovers the new one. The old floor stays as
 * it was until it is out of sight, so the TV is never blank in between. When it
 * `isUrgent`, because people can buzz, the old floor is gone at once.
 */
function Floor({
  seat,
  isUrgent,
  children,
}: {
  seat: number | undefined;
  isUrgent: boolean;
  children: ReactNode;
}) {
  const [{ now, leaving }, setPlanes] = useState<{ now: Plane; leaving: Plane | null }>({
    now: { seat, turn: 0 },
    leaving: null,
  });
  if (now.seat !== seat)
    setPlanes({ now: { seat, turn: now.turn + 1 }, leaving: isUrgent ? null : now });
  else if (isUrgent && leaving) setPlanes({ now, leaving: null });

  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(
      () => setPlanes((last) => ({ ...last, leaving: null })),
      CHANGEOVER_MS,
    );
    return () => clearTimeout(timer);
  }, [leaving]);

  // The new floor comes first, so looking up an id never finds the old one.
  return (leaving ? [now, leaving] : [now]).map((plane) => {
    const isLeaving = plane === leaving;
    return (
      <div
        key={plane.turn}
        className={[
          "tv-floor",
          plane.seat && "on-seat",
          plane.seat && plane.turn > 0 && "tv-floor--flood",
          isLeaving && !now.seat && "tv-floor--drain",
        ]
          .filter(Boolean)
          .join(" ")}
        data-seat={plane.seat}
        style={{ "--at": (plane.seat ?? 1) - 1 } as React.CSSProperties}
        aria-hidden={isLeaving || undefined}
      >
        <Standing isLeaving={isLeaving}>{children}</Standing>
      </div>
    );
  });
}

// ---------------------------------------------------------------- two layouts

/** One huge thing, with a line about it and a number. */
function Moment({
  className = "",
  words,
  isAnswer = false,
  note,
  recap,
  picture = null,
  number,
}: {
  className?: string;
  words: string;
  /** Somebody wrote these words, so they are drawn as they are (see BigWords). */
  isAnswer?: boolean;
  note: ReactNode;
  /** The clue, smaller, for anyone who missed it. */
  recap?: string | null;
  picture?: PictureView | null;
  number?: ReactNode;
}) {
  return (
    <section
      className={`tv-moment ${picture ? "tv-moment--picture" : ""} ${className}`}
      aria-labelledby="tv-title"
    >
      <h1 id="tv-title" className={`tv-moment__words ${isAnswer ? "tv-answer" : ""}`}>
        <BigWords className="tv-words" text={words} least={LEAST} isAnswer={isAnswer} />
      </h1>
      {picture ? <CluePicture picture={picture} className="tv-picture" /> : null}
      <div className="tv-moment__foot">
        <div className="tv-moment__about">
          <p className="tv-moment__note">{note}</p>
          {recap ? (
            <FitBlock className="tv-moment__recap" refit={recap} least={LEAST}>
              {recap}
            </FitBlock>
          ) : null}
        </div>
        {number != null ? (
          <span
            className="tv-moment__number num"
            style={
              { "--len": typeof number === "string" ? number.length : 3 } as React.CSSProperties
            }
          >
            {number}
          </span>
        ) : null}
      </div>
    </section>
  );
}

/** A clue to read: where it's from, the prompt as big as it fits, and what to do. */
function Question({
  className = "",
  category,
  value,
  prompt,
  picture,
  cue,
  seconds,
}: {
  className?: string;
  category: string;
  value?: ReactNode;
  prompt: string;
  picture: PictureView | null;
  cue: ReactNode;
  seconds: ReactNode;
}) {
  return (
    <section
      className={`tv-question ${picture ? "tv-question--picture" : ""} ${className}`}
      aria-labelledby="tv-title"
    >
      <header className="tv-question__top">
        <h1 id="tv-title" className="name">
          {category}
        </h1>
        {value !== undefined ? <span className="tv-clue__value num">{value}</span> : null}
      </header>
      {picture ? <CluePicture picture={picture} className="tv-picture" /> : null}
      <FitBlock className="tv-prompt" refit={prompt} least={LEAST}>
        {prompt}
      </FitBlock>
      <footer className="tv-question__foot">
        <p className="tv-cue">{cue}</p>
        {seconds ? <span className="tv-question__number num">{seconds}</span> : null}
      </footer>
    </section>
  );
}

// -------------------------------------------------------------------- screens

function DisplayPhase({
  view,
  stale,
  joinUrl,
  clockOffsetMs,
}: {
  view: DisplayView;
  stale: boolean;
  joinUrl: string;
  clockOffsetMs: number;
}) {
  switch (view.phase) {
    case "lobby":
      return <DisplayLobby view={view} joinUrl={joinUrl} />;
    case "roundIntro":
      return (
        <Moment
          words={view.round?.title ?? "Next round"}
          note={
            <span className="tv-words--foot">
              {nameOf(view.players, view.controllerId)} picks first
            </span>
          }
          number={
            view.round && view.round.total > 1 ? (
              <span className="tv-words--small">
                {ordinal(view.round.index + 1)} of {plural(view.round.total, "round")}
              </span>
            ) : undefined
          }
        />
      );
    case "board": {
      const name = nameOf(view.players, view.controllerId);
      // A short name needs more words to reach the other edge of the screen.
      const picks = name.length <= 6 ? `${name} picks a clue` : `${name} picks`;
      return (
        <section className="tv-board" aria-label="Board">
          <p className="tv-board__picks">
            <FitText text={picks} fill spread />
          </p>
          {view.board ? <BoardGrid board={view.board} variant="stage" /> : null}
        </section>
      );
    }
    case "clue":
      return view.clue ? (
        <DisplayClue view={view} clue={view.clue} stale={stale} clockOffsetMs={clockOffsetMs} />
      ) : null;
    case "final":
      return view.final ? (
        <DisplayFinal view={view} final={view.final} clockOffsetMs={clockOffsetMs} />
      ) : null;
    case "results":
      return null;
  }
}

function DisplayLobby({ view, joinUrl }: { view: DisplayView; joinUrl: string }) {
  return (
    <section className="tv-lobby" aria-labelledby="tv-title">
      <h1 id="tv-title" className="tv-lobby__title">
        <FitText text={["Grab your phone.", "You’re the buzzer."]} />
      </h1>
      <p className="tv-lobby__how">
        Scan the code or go to <strong>{shortUrl(joinUrl)}</strong>, then sign in with HAM.
      </p>
      <div className="tv-code" aria-label={`Room code ${view.roomCode.split("").join(" ")}`}>
        <span aria-hidden="true">Room code</span>
        <span aria-hidden="true" className="tv-code__letters">
          <FitText text={view.roomCode} fill />
        </span>
      </div>
      <QrCode
        className="tv-lobby__qr"
        value={joinUrl}
        label={`QR code: join room ${view.roomCode}`}
      />
    </section>
  );
}

function DisplayClue({
  view,
  clue,
  stale,
  clockOffsetMs,
}: {
  view: DisplayView;
  clue: ClueView;
  stale: boolean;
  clockOffsetMs: number;
}) {
  const lit = useOpeningLit(clue.opensAt, clockOffsetMs);
  const controller = nameOf(view.players, view.controllerId);
  const lastAttempt = clue.attempts[clue.attempts.length - 1] ?? null;
  const solver = solverOf(clue);
  const { prompt, picture } = clue;

  if (clue.stage === "wager") {
    return (
      <section className="tv-hot" aria-labelledby="tv-title">
        <h1 id="tv-title" className="tv-hot__title">
          <HotHam />
        </h1>
        <p className="tv-hot__line">
          <span>
            <strong className="name">{controller}</strong> is placing a wager. Only they can answer.
          </span>
          <span>
            {clue.categoryTitle}&nbsp;·&nbsp;
            <span className="num">{formatScore(clue.value)}</span>
          </span>
        </p>
      </section>
    );
  }

  const seconds = clueTime(view, clockOffsetMs, TIMES_UP);

  if (clue.stage === "answering" && clue.kind === "standard") {
    const margin = answeringMargin(clue);
    return (
      <Moment
        words={nameOf(view.players, clue.answeringPlayerId)}
        note={
          <span className="tv-margin">Buzzed in{margin ? <>, first {margin}</> : " first"}</span>
        }
        recap={prompt}
        picture={picture}
        number={seconds}
      />
    );
  }

  if (clue.stage === "revealed" && clue.answer !== null) {
    const isBoardLeft = view.board?.categories.some((category) =>
      category.cells.some((cell) => cell.state === "available"),
    );
    return (
      <Moment
        isAnswer
        words={clue.answer}
        note={
          <>
            {solver
              ? `${nameOf(view.players, solver)} got it${isBoardLeft ? " and picks next" : ""}.`
              : clue.kind === "wager" && !lastAttempt
                ? "Skipped, no score change."
                : "Nobody got this one."}
            {!solver && isBoardLeft ? ` ${controller} picks next.` : null}
          </>
        }
        recap={prompt}
        picture={picture}
        number={solver && lastAttempt?.delta != null ? formatDelta(lastAttempt.delta) : undefined}
      />
    );
  }

  if (solver && lastAttempt) {
    return (
      <Moment
        className="tv-judged"
        words="Correct!"
        note={`${nameOf(view.players, solver)} got it.`}
        recap={prompt}
        picture={picture}
        number={formatDelta(lastAttempt.delta ?? 0)}
      />
    );
  }

  const isOpen = clue.stage === "open" && lit && !stale;
  return (
    <Question
      className={clue.stage === "answering" ? "" : "tv-question--floor"}
      category={clue.categoryTitle}
      value={
        clue.kind === "wager" ? (
          clue.wager === null ? (
            "Wager clue"
          ) : (
            <>
              <span className="tv-clue__stake">Wager </span>
              {formatScore(clue.wager)}
            </>
          )
        ) : (
          formatScore(clue.value)
        )
      }
      prompt={prompt ?? ""}
      picture={picture}
      seconds={isOpen || clue.stage === "answering" ? seconds : null}
      cue={
        clue.stage === "answering" ? (
          <>
            <strong className="name">{controller}</strong> is answering
          </>
        ) : isOpen ? (
          <strong className="tv-cue__go">Buzz now!</strong>
        ) : clue.stage !== "closed" ? (
          stale ? (
            "Watch your phone for the light."
          ) : (
            "Listen up. Buzzers open soon."
          )
        ) : lastAttempt ? (
          <>
            <strong className="name">{nameOf(view.players, lastAttempt.playerId)}</strong> missed it
          </>
        ) : clue.kind === "wager" ? (
          "Skipped, no score change"
        ) : (
          "Buzzers are closed"
        )
      }
    />
  );
}

function DisplayFinal({
  view,
  final,
  clockOffsetMs,
}: {
  view: DisplayView;
  final: FinalView;
  clockOffsetMs: number;
}) {
  const total = final.eligiblePlayerIds.length;

  if (final.stage === "wagers") {
    return (
      <Moment
        className="tv-final tv-moment--floor"
        words={final.categoryTitle}
        note="Players are wagering. The clue appears once every wager is locked."
        number={
          <span className="tv-words--foot">
            Wagers in: {final.wagerSubmittedIds.length} of {total}
          </span>
        }
      />
    );
  }

  if (final.stage === "answering") {
    return (
      <Question
        className="tv-final tv-question--floor"
        category={final.categoryTitle}
        prompt={final.prompt ?? ""}
        picture={final.picture}
        seconds={clueTime(view, clockOffsetMs, TIMES_UP)}
        cue={`Answers in: ${final.answerSubmittedIds.length} of ${total}`}
      />
    );
  }

  if (final.stage === "done") {
    return (
      <Moment
        className="tv-final"
        isAnswer
        words={final.answer ?? ""}
        note="That was the answer."
        recap={final.prompt}
      />
    );
  }

  const responder = nameOf(view.players, final.nextResponderId);
  const response = final.responses.find((r) => r.playerId === final.nextResponderId);
  const isRevealed = response?.status === "revealed";
  return (
    <Moment
      className={`tv-final ${isRevealed ? "tv-final--revealed" : ""}`}
      isAnswer={isRevealed}
      words={!isRevealed ? responder : response.answer ? `“${response.answer}”` : "No answer"}
      note={
        isRevealed ? (
          <>
            <strong className="name">{responder}</strong> wrote this. Is it right?
          </>
        ) : (
          "is up next. What did they write?"
        )
      }
      recap={final.prompt}
    />
  );
}

// ------------------------------------------------------------ the score strip

interface Tab {
  /** One word or two about their state; color never says it alone. */
  tag: string;
  /** Standing up: they can buzz, or their wager or answer is in. */
  isUp: boolean;
  /** Out of this clue or the final round. */
  isOut: boolean;
}

function tabFor(view: DisplayView, player: PublicPlayer, buzzersLit: boolean): Tab {
  const { clue, final } = view;
  if (view.phase === "final" && final) {
    if (!final.eligiblePlayerIds.includes(player.id))
      return { tag: "Sitting out", isUp: false, isOut: true };
    if (final.stage === "wagers" || final.stage === "answering") {
      const isWager = final.stage === "wagers";
      const isIn = (isWager ? final.wagerSubmittedIds : final.answerSubmittedIds).includes(
        player.id,
      );
      const waiting = !player.connected ? "Away" : isWager ? "Wagering" : "Writing";
      return {
        tag: isIn ? (isWager ? "Wager in" : "Answer in") : waiting,
        isUp: isIn,
        isOut: false,
      };
    }
    const response = final.responses.find((r) => r.playerId === player.id);
    return { tag: "", isUp: response?.status === "judged", isOut: false };
  }
  // "Locked out" only matters while someone could still buzz.
  if (clue?.lockedOutPlayerIds.includes(player.id) && clue.stage !== "revealed" && !solverOf(clue))
    return { tag: "Locked out", isUp: false, isOut: true };
  if (!player.connected) return { tag: "Away", isUp: false, isOut: true };
  return { tag: "", isUp: clue?.stage === "open" && buzzersLit, isOut: false };
}

function ScoreStrip({
  view,
  stale,
  owner,
  clockOffsetMs,
}: {
  view: DisplayView;
  stale: boolean;
  owner: string | null;
  clockOffsetMs: number;
}) {
  const lit = useOpeningLit(view.clue?.opensAt ?? null, clockOffsetMs);
  const ms = useRemaining(view.timer, clockOffsetMs);
  // Standing tabs sink as the buzzer time runs out; without a timer they just stand.
  const left =
    view.timer?.kind === "buzz" && ms !== null ? Math.min(1, ms / view.timer.durationMs) : 1;
  return (
    <footer className="tv-scores" aria-label="Scores">
      <ul>
        {view.players.map((player, index) => {
          const tab = tabFor(view, player, lit && !view.paused && !stale);
          const isLit = player.id === owner;
          const response = view.final?.responses.find((r) => r.playerId === player.id);
          const score = formatScore(player.score);
          return (
            <li
              key={player.id}
              className={[
                "tv-score",
                "on-seat",
                isLit && "tv-score--lit",
                tab.isOut && !isLit && "tv-score--out",
              ]
                .filter(Boolean)
                .join(" ")}
              data-seat={index + 1}
              style={{ "--up": tab.isUp ? left : 0, "--len": score.length } as React.CSSProperties}
            >
              {response?.status === "judged" ? (
                <div className="tv-response">
                  <FitBlock
                    className="tv-response__said"
                    refit={response.answer ?? ""}
                    least={0.55}
                    asTyped
                  >
                    {response.answer ? `“${response.answer}”` : "No answer"}
                  </FitBlock>
                  <p className="tv-response__result">
                    {response.correct ? "Correct" : "Incorrect"}{" "}
                    <span className="num">{formatDelta(response.delta ?? 0)}</span>
                  </p>
                </div>
              ) : null}
              <span className="tv-score__name">
                <FitText text={player.name} lines={2} natural fill />
              </span>
              <span className="tv-score__pts num">{score}</span>
              {tab.tag ? <span className="tv-score__tag">{tab.tag}</span> : null}
            </li>
          );
        })}
      </ul>
    </footer>
  );
}

/**
 * The six seats in the lobby: taken ones in their color, the rest waiting for
 * someone. There are no scores to line up yet, so a long name gets a wider one.
 */
function LobbySeats({ players }: { players: PublicPlayer[] }) {
  return (
    <footer className="tv-scores tv-seats" aria-label={`${plural(players.length, "player")} in`}>
      <ul>
        {Array.from({ length: SEATS }, (_, index) => {
          const player = players[index];
          return player ? (
            <li
              key={player.id}
              className="tv-score tv-seat on-seat"
              data-seat={index + 1}
              style={{ "--len": player.name.length } as React.CSSProperties}
            >
              <span className="tv-score__name">
                <FitText text={player.name} lines={2} natural fill />
              </span>
            </li>
          ) : (
            <li key={index} className="tv-seat tv-seat--open">
              Open seat
            </li>
          );
        })}
      </ul>
    </footer>
  );
}

// ------------------------------------------------------------------- results

/**
 * How much of the wall each player gets, as shares that add up to 1. Scores
 * share it out in proportion, but nobody gets less than `least`: the rest is
 * shared among those above it. Zero or negative scores all get the least, and
 * if nobody scored, everyone gets the same.
 */
export function shareOut(scores: readonly number[], least = 0.11): number[] {
  const points = scores.map((score) => Math.max(0, score));
  if (points.every((score) => score === 0)) return scores.map(() => 1 / scores.length);
  let small = points.map((score) => score === 0);
  for (;;) {
    const room = 1 - small.filter(Boolean).length * least;
    const total = points.reduce((sum, score, i) => (small[i] ? sum : sum + score), 0);
    const shares = points.map((score, i) => (small[i] ? least : (score / total) * room));
    const next = shares.map((share, i) => small[i] || share < least);
    if (next.every((isSmall, i) => isSmall === small[i])) return shares;
    small = next;
  }
}

/**
 * The wall is shared out by score: the winner owns most of the room. Nobody's
 * name is set larger than a winner's, however long that one is.
 */
function DisplayResults({ view }: { view: DisplayView }) {
  /** How large each name comes out by itself, in px. */
  const [sizes, setSizes] = useState<Record<string, number>>({});
  const results = view.results;
  if (!results) return null;
  const { standings, winnerIds } = results;
  // No name is larger than a winner's. Infinity until those are measured.
  const most = Math.min(...winnerIds.map((id) => sizes[id] ?? Infinity));
  const winners = standings.filter((s) => winnerIds.includes(s.playerId));
  const shares = shareOut(standings.map((s) => s.score));
  return (
    <main id="main-content" className="tv-results" aria-labelledby="tv-title">
      <h1 id="tv-title" className="sr-only">
        {winners.length > 1
          ? `Shared win: ${listNames(winners.map((w) => w.name))}`
          : `Winner: ${winners[0]?.name ?? "nobody"}`}
      </h1>
      <ol
        style={
          {
            gridTemplateRows: shares.map((share) => `${share}fr`).join(" "),
            "--most": Number.isFinite(most) ? `${most}px` : undefined,
          } as React.CSSProperties
        }
      >
        {standings.map((s, index) => {
          const isWinner = winnerIds.includes(s.playerId);
          return (
            <li
              key={s.playerId}
              className={`tv-share on-seat ${isWinner ? "tv-share--won" : ""}`}
              data-seat={seatOf(view.players, s.playerId)}
              style={
                {
                  "--h": shares[index] * 1080,
                  "--late": standings.length - 1 - index,
                } as React.CSSProperties
              }
            >
              <span className="tv-share__name">
                <FitText
                  text={s.name}
                  lines={2}
                  natural
                  fill
                  spread
                  onFit={(size) => setSizes((last) => ({ ...last, [s.playerId]: size }))}
                  after={
                    <span className="tv-share__rank">
                      {" "}
                      {!isWinner ? ordinal(s.rank) : winners.length > 1 ? "Shared win" : "Winner"}
                    </span>
                  }
                />
              </span>
              <span className="tv-share__score num">
                <FitText text={formatScore(s.score)} natural fill end />
              </span>
            </li>
          );
        })}
      </ol>
    </main>
  );
}
