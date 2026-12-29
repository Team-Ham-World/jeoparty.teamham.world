"use client";

import { useCallback, useId, useMemo, useState, type FormEvent } from "react";
import {
  MAX_ADJUSTMENT_DELTA,
  MAX_ADJUSTMENT_REASON_LENGTH,
  type HostCommandType,
  type HostView,
  type PlayerId,
} from "@/features/engine/contract";
import type { CommandOutcome, RoomConnection } from "@/features/network/connection";
import { errorMessage } from "@/features/network/client/api";
import type {
  ClientCommand,
  ClientHostCommand,
  DisplayLinkResponse,
  PackSummary,
} from "@/features/network/protocol";
import { BoardGrid } from "@/features/board/board-grid";
import { SoundControls } from "@/features/sound/sound-controls";
import { Lockup } from "@/features/ui/brand";
import { shownView } from "@/features/ui/clock";
import { ClosedNotice, ConnectionPill, StaleBanner } from "@/features/ui/connection-status";
import { ConfirmDialog, Dialog } from "@/features/ui/dialog";
import { describeEvent, pauseMessage } from "@/features/ui/events";
import { formatDelta, formatScore, nameOf, namedInEvents } from "@/features/ui/format";
import { Icon } from "@/features/ui/icons";
import { NoticeShell } from "@/features/ui/page-chrome";
import { seatOf } from "@/features/ui/seat";
import { ToastProvider, useToast } from "@/features/ui/toasts";
import { useCommand, type RunOptions } from "@/features/ui/use-command";
import { useFreshEvent } from "@/features/ui/use-fresh-event";
import { BigScreen, BigScreenStatus, useTvLink } from "./display-link";
import { HostClue, HostFinal, HostResults } from "./host-clue";
import { HostLobby } from "./host-lobby";
import { RosterRow } from "./roster-row";
import { SWAP_GUARD_MS, hostStepKey, swapGuardProps, useSettled } from "./swap-guard";

export interface HostActions {
  /** True when the view allows this command right now and the connection is fresh. */
  can: (type: HostCommandType) => boolean;
  /** Null when the command was ignored, because another was on its way or the page is offline. */
  run: (cmd: ClientHostCommand, options?: RunOptions) => Promise<CommandOutcome | null>;
  pending: ClientCommand["type"] | null;
}

/**
 * The host's control room. Shows the private HostView (answers, wager
 * cells) and only enables commands listed in `allowedCommands`.
 *
 * What the host reads is on a dark panel. What they do next is right below
 * it, in the color of whoever has the floor, so a glance says who that is.
 */
export function HostScreen(props: {
  code: string;
  connection: RoomConnection<HostView>;
  packs: PackSummary[];
  joinUrl: string;
  /** Makes a fresh link for the TV; rejects if it couldn't. */
  onCreateDisplayLink: () => Promise<DisplayLinkResponse>;
  /** Closes the room for everyone and leaves this page; rejects if it couldn't. */
  onCloseRoom?: () => Promise<void>;
}) {
  return (
    <ToastProvider>
      <HostBody {...props} />
    </ToastProvider>
  );
}

function HostBody({
  code,
  connection,
  packs,
  joinUrl,
  onCreateDisplayLink,
  onCloseRoom,
}: {
  code: string;
  connection: RoomConnection<HostView>;
  packs: PackSummary[];
  joinUrl: string;
  onCreateDisplayLink: () => Promise<DisplayLinkResponse>;
  onCloseRoom?: () => Promise<void>;
}) {
  const { status, stale } = connection;
  const view = shownView(connection);
  const { run, pending } = useCommand(connection);
  const fresh = useFreshEvent(view, stale);
  const toast = useToast();
  const tvLink = useTvLink(connection, onCreateDisplayLink);
  const [dialog, setDialog] = useState<
    null | "end" | "close" | "display" | { adjust: PlayerId | null }
  >(null);
  const [closing, setClosing] = useState(false);
  // A double click must not land on the next step's button (see swap-guard.ts).
  const swapGuard = swapGuardProps(useSettled(hostStepKey(view), SWAP_GUARD_MS));

  const allowed = view?.allowedCommands;
  const can = useCallback(
    (type: HostCommandType) => !stale && !!allowed?.includes(type),
    [stale, allowed],
  );
  const actions = useMemo<HostActions>(() => ({ can, run, pending }), [can, run, pending]);

  if (status === "closed")
    return <ClosedNotice reason={connection.closeReason} role="host" returnTo={`/host/${code}`} />;

  if (!view) {
    return (
      <NoticeShell busy>
        <h1>
          Opening room {code}
          <span className="loading-dots" />
        </h1>
      </NoticeShell>
    );
  }

  const inGame = view.phase !== "lobby";
  // Leaving this page mid-game pauses it for everyone (host offline), so the
  // logo only links home before the game and after it.
  const homeLink = view.phase === "lobby" || view.phase === "results";
  const announcement = fresh ? describeEvent(fresh.event, namedInEvents(view)) : null;

  async function closeRoom() {
    setDialog(null);
    setClosing(true);
    try {
      await onCloseRoom?.();
    } catch (error) {
      setClosing(false);
      toast(`Couldn’t close the room. ${errorMessage(error)}`);
    }
  }

  return (
    <div className={`host host--${view.phase}`}>
      <header className="topbar host-top">
        <Lockup href={homeLink ? "/" : undefined} />
        <div className="topbar__mid">
          <span>
            Room <strong className="room-code">{view.roomCode}</strong>
          </span>
          {view.pack ? <span className="host-top__pack name">{view.pack.title}</span> : null}
          {view.round && view.phase !== "final" && view.phase !== "results" ? (
            <span>{roundLabel(view.round)}</span>
          ) : view.phase === "final" ? (
            <span>Final round</span>
          ) : null}
        </div>
        <div className="topbar__end">
          <ConnectionPill status={status} />
          <SoundControls
            view={view}
            fresh={fresh}
            stale={stale}
            clockOffsetMs={connection.clockOffsetMs}
          />
          {/* The lobby has it on the page. Here it says when the screen drops out behind the host's back. */}
          {inGame ? (
            <button type="button" className="btn btn--small" onClick={() => setDialog("display")}>
              {connection.displays > 0 ? "Big screen" : "Big screen off"}
            </button>
          ) : null}
          {homeLink && onCloseRoom ? (
            <button
              type="button"
              className="btn btn--small"
              disabled={closing}
              aria-busy={closing || undefined}
              onClick={() => setDialog("close")}
            >
              {closing ? "Closing…" : "Close room"}
            </button>
          ) : null}
          {/* While paused, the banner below carries the one Resume button. */}
          {!view.paused && inGame && view.phase !== "results" ? (
            <button
              type="button"
              className="btn btn--small"
              disabled={!can("pause")}
              onClick={() => actions.run({ type: "pause" })}
            >
              Pause
            </button>
          ) : null}
          {inGame && view.phase !== "results" ? (
            <button
              type="button"
              className="btn btn--small"
              disabled={!can("endGame")}
              onClick={() => setDialog("end")}
            >
              End game
            </button>
          ) : null}
        </div>
      </header>

      <div className="host-banners">
        <StaleBanner status={status} />
        {view.paused ? (
          <div className="banner host-paused" role="status">
            <span>{pauseMessage(view.paused.reason).title}</span>
            <p>
              {view.paused.reason === "host"
                ? "Players see a pause screen. Timers are frozen."
                : "Resume when everyone is ready."}
            </p>
            <button
              type="button"
              className="btn btn--primary"
              disabled={!can("resume")}
              onClick={() => actions.run({ type: "resume" })}
            >
              Resume game
            </button>
          </div>
        ) : null}
      </div>

      {view.phase === "lobby" ? (
        <main id="main-content" className="host-page" {...swapGuard}>
          <h1 className="host-title">Set up the game</h1>
          <HostLobby
            view={view}
            packs={packs}
            joinUrl={joinUrl}
            pings={connection.pings}
            displays={connection.displays}
            actions={actions}
            tvLink={tvLink}
          />
        </main>
      ) : (
        <div className="host-grid">
          <main id="main-content" className="host-main" {...swapGuard}>
            <HostPhase view={view} actions={actions} clockOffsetMs={connection.clockOffsetMs} />
          </main>
          <aside className="host-side" aria-label="Scores">
            <Scores
              view={view}
              pings={connection.pings}
              canAdjust={can("adjustScore")}
              onAdjust={(playerId) => setDialog({ adjust: playerId })}
            />
            <ScoreLog view={view} />
          </aside>
        </div>
      )}

      <ConfirmDialog
        open={dialog === "end"}
        title="End the game now?"
        description="Play stops and everyone sees the results with the current scores. You can play again from there."
        confirmLabel="End game"
        cancelLabel="Keep playing"
        onCancel={() => setDialog(null)}
        onConfirm={() => {
          actions.run({ type: "endGame" });
          setDialog(null);
        }}
      />
      <ConfirmDialog
        open={dialog === "close"}
        title="Close this room?"
        description="Everyone in the room is disconnected, including the big screen. The room can’t be reopened."
        confirmLabel="Close room"
        cancelLabel="Keep it open"
        onCancel={() => setDialog(null)}
        onConfirm={() => void closeRoom()}
      />
      <Dialog
        open={dialog === "display"}
        onClose={() => setDialog(null)}
        title="Big screen"
        footer={
          <>
            <BigScreenStatus connected={connection.displays} />
            <button type="button" className="btn" onClick={() => setDialog(null)}>
              Done
            </button>
          </>
        }
      >
        <BigScreen link={tvLink} connected={connection.displays} />
      </Dialog>
      {typeof dialog === "object" && dialog !== null ? (
        <AdjustDialog
          view={view}
          initialPlayer={dialog.adjust}
          actions={actions}
          onClose={() => setDialog(null)}
        />
      ) : null}

      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </p>
    </div>
  );
}

/** "Round 1 of 2", or "Warm-up · 1 of 2" when the pack gives the round its own name. */
function roundLabel(round: NonNullable<HostView["round"]>): string {
  const position = `${round.index + 1} of ${round.total}`;
  return round.title === `Round ${round.index + 1}`
    ? `Round ${position}`
    : `${round.title} · ${position}`;
}

function HostPhase({
  view,
  actions,
  clockOffsetMs,
}: {
  view: HostView;
  actions: HostActions;
  clockOffsetMs: number;
}) {
  const controller = nameOf(view.players, view.controllerId);
  const seat = seatOf(view.players, view.controllerId);
  switch (view.phase) {
    case "lobby":
      return null;
    case "roundIntro":
      return (
        <section
          className="host-board on-seat"
          data-seat={seat}
          aria-label={view.round?.title ?? "Next round"}
        >
          <div className="host-board__head">
            <div className="host-callout">
              <h1>{view.round?.title ?? "Next round"}</h1>
              <p>
                <strong className="name">{controller}</strong> picks first. The big screen is
                showing the round title.
              </p>
            </div>
            <button
              type="button"
              className="btn btn--primary btn--big"
              disabled={!actions.can("continue")}
              onClick={() => actions.run({ type: "continue" })}
            >
              Show the board
            </button>
          </div>
          {view.board ? (
            <BoardGrid
              board={view.board}
              variant="host"
              label={`${view.board.roundTitle} board preview`}
            />
          ) : null}
        </section>
      );
    case "board":
      return (
        <div className="host-board on-seat" data-seat={seat}>
          <div className="host-board__head">
            <p className="host-callout host-picker">
              <span className="host-callout__main">
                <strong className="name">{controller}</strong> picks
              </span>{" "}
              Click the clue they call out.
            </p>
            <p className="host-legend">
              <span className="board__hot">Hot</span> Wager clue. Only you can see these.
            </p>
          </div>
          {view.board ? (
            <BoardGrid
              board={view.board}
              variant="host"
              onSelect={(clueId) => actions.run({ type: "selectClue", clueId })}
              disabled={!actions.can("selectClue")}
            />
          ) : null}
        </div>
      );
    case "clue":
      return view.clue ? (
        <HostClue
          key={view.clue.clueId}
          view={view}
          clue={view.clue}
          actions={actions}
          clockOffsetMs={clockOffsetMs}
        />
      ) : null;
    case "final":
      return view.final ? (
        <HostFinal view={view} final={view.final} actions={actions} clockOffsetMs={clockOffsetMs} />
      ) : null;
    case "results":
      return <HostResults view={view} actions={actions} />;
  }
}

function Scores({
  view,
  pings,
  canAdjust,
  onAdjust,
}: {
  view: HostView;
  pings: Record<string, number | null>;
  canAdjust: boolean;
  onAdjust: (id: PlayerId | null) => void;
}) {
  const answeringId = view.clue?.stage === "answering" ? view.clue.answeringPlayerId : null;
  const showPicks = view.phase === "roundIntro" || view.phase === "board" || view.phase === "clue";
  // On the results screen the final scores are the main thing, so only the log is left here.
  const isOver = view.phase === "results";
  return (
    <section className="host-scores" aria-labelledby="host-scores-title">
      <div className="host-side__head">
        <h2 id="host-scores-title">{isOver ? "Score log" : "Scores"}</h2>
        <button
          type="button"
          className="btn btn--small"
          disabled={!canAdjust}
          onClick={() => onAdjust(null)}
        >
          Adjust a score
        </button>
      </div>
      {isOver ? null : (
        <ul className="host-roster">
          {view.players.map((player) => (
            <RosterRow
              key={player.id}
              view={view}
              player={player}
              ping={pings[player.id]}
              doing={
                player.id === answeringId
                  ? "Answering"
                  : showPicks && player.id === view.controllerId
                    ? "Picks"
                    : null
              }
            >
              <span className="score">{formatScore(player.score)}</span>
              <button
                type="button"
                className="btn host-roster__button"
                disabled={!canAdjust}
                onClick={() => onAdjust(player.id)}
                aria-label={`Adjust ${player.name}’s score`}
                title="Adjust score"
              >
                <Icon name="plusMinus" />
              </button>
            </RosterRow>
          ))}
        </ul>
      )}
      {view.waitingPlayers.length > 0 ? (
        <p className="host-waiting">
          Next game: {view.waitingPlayers.map((w) => w.name).join(", ")}
        </p>
      ) : null}
    </section>
  );
}

function ScoreLog({ view }: { view: HostView }) {
  const entries = [...view.scoreLog].reverse();
  return (
    <section className="host-log" aria-label="Score log">
      {entries.length === 0 ? (
        <p>No points yet.</p>
      ) : (
        <ol>
          {entries.map((entry) => (
            <li key={`${entry.revision}-${entry.playerId}`} className="name">
              <strong>
                <span className="num">{formatDelta(entry.delta)}</span>{" "}
                {nameOf(view.players, entry.playerId)}
              </strong>{" "}
              · {entry.kind === "adjustment" ? `Adjusted: ${entry.reason}` : entry.reason}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function AdjustDialog({
  view,
  initialPlayer,
  actions,
  onClose,
}: {
  view: HostView;
  initialPlayer: PlayerId | null;
  actions: HostActions;
  onClose: () => void;
}) {
  const id = useId();
  const [playerId, setPlayerId] = useState<PlayerId>(initialPlayer ?? view.players[0]?.id ?? "");
  const [direction, setDirection] = useState<1 | -1>(1);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<{ amount?: string; reason?: string }>({});

  function submit(event: FormEvent) {
    event.preventDefault();
    const n = Number(amount);
    const next: typeof errors = {};
    if (!Number.isInteger(n) || n < 1 || n > MAX_ADJUSTMENT_DELTA)
      next.amount = `Enter a whole number from 1 to ${formatScore(MAX_ADJUSTMENT_DELTA)}.`;
    if (!reason.trim()) next.reason = "Say why, so everyone can see it in the score log.";
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    actions.run({ type: "adjustScore", playerId, delta: direction * n, reason: reason.trim() });
    onClose();
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title="Adjust a score"
      description="Fix a judging mistake. This is logged and doesn’t change clue progress."
    >
      <form id={`${id}-form`} className="stack" onSubmit={submit} noValidate>
        <div className="field">
          <label className="field__label" htmlFor={`${id}-player`}>
            Player
          </label>
          <select
            id={`${id}-player`}
            className="input"
            value={playerId}
            onChange={(event) => setPlayerId(event.target.value)}
          >
            {view.players.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({formatScore(p.score)})
              </option>
            ))}
          </select>
        </div>
        <div className="row">
          <div className="segmented" role="group" aria-label="Add or subtract">
            <button type="button" aria-pressed={direction === 1} onClick={() => setDirection(1)}>
              Add
            </button>
            <button type="button" aria-pressed={direction === -1} onClick={() => setDirection(-1)}>
              Subtract
            </button>
          </div>
          <div className="field" style={{ flex: 1 }}>
            <label className="field__label sr-only" htmlFor={`${id}-amount`}>
              Points
            </label>
            <input
              id={`${id}-amount`}
              className="input num"
              inputMode="numeric"
              placeholder="Points"
              value={amount}
              onChange={(event) => setAmount(event.target.value.replace(/[^0-9]/g, ""))}
              aria-invalid={errors.amount ? true : undefined}
              aria-describedby={errors.amount ? `${id}-amount-error` : undefined}
            />
          </div>
        </div>
        {errors.amount ? (
          <span id={`${id}-amount-error`} className="field__error">
            {errors.amount}
          </span>
        ) : null}
        <div className="field">
          <label className="field__label" htmlFor={`${id}-reason`}>
            Reason
          </label>
          <input
            id={`${id}-reason`}
            className="input"
            maxLength={MAX_ADJUSTMENT_REASON_LENGTH}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Accepted a misspelling"
            aria-invalid={errors.reason ? true : undefined}
            aria-describedby={`${id}-reason-hint`}
          />
          <span id={`${id}-reason-hint`} className={errors.reason ? "field__error" : "field__hint"}>
            {errors.reason ?? `${MAX_ADJUSTMENT_REASON_LENGTH - reason.length} characters left`}
          </span>
        </div>
        <div className="dialog__actions row">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn--primary" disabled={!actions.can("adjustScore")}>
            {amount
              ? `${direction > 0 ? "Add" : "Subtract"} ${formatScore(Number(amount))}`
              : "Apply"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
