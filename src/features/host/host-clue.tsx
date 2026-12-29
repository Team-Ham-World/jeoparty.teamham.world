"use client";

import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import type {
  AttemptView,
  ClueView,
  FinalView,
  HostView,
  PromptView,
  TimerView,
} from "@/features/engine/contract";
import { hasCluesLeft } from "@/features/board/board-grid";
import { HotHam } from "@/features/ui/brand";
import { CluePicture } from "@/features/ui/clue-picture";
import { Seconds } from "@/features/ui/countdown";
import { FitBlock, FitText } from "@/features/ui/fit-text";
import {
  answeringMargin,
  formatDelta,
  formatScore,
  listNames,
  nameOf,
  ordinal,
} from "@/features/ui/format";
import { Icon, type IconName } from "@/features/ui/icons";
import { floorOwner, seatOf } from "@/features/ui/seat";
import { WagerForm } from "@/features/ui/wager-form";
import type { HostActions } from "./host-screen";

const STAGE_LABEL: Record<ClueView["stage"], string> = {
  wager: "Placing wager",
  reading: "Reading",
  open: "Buzzers open",
  answering: "Answering",
  closed: "Buzzers closed",
  revealed: "Answer revealed",
};

/** The attempt the host is judging right now (the pending one). */
export function currentAttempt(clue: ClueView): AttemptView | null {
  return (
    clue.attempts.find((a) => a.result === "pending" && a.playerId === clue.answeringPlayerId) ??
    null
  );
}

type Shortcut = { key: string; run: () => void };

/** Single-letter shortcuts while no input or dialog has focus. */
function useShortcuts(shortcuts: Shortcut[]) {
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
      const target = event.target;
      if (
        target instanceof Element &&
        target.closest("input, textarea, select, [contenteditable=true], dialog")
      )
        return;
      if (document.querySelector("dialog[open]")) return;
      const match = shortcuts.find((s) => s.key === event.key.toLowerCase());
      if (match) {
        event.preventDefault();
        match.run();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shortcuts]);
}

/**
 * A big host action with its shortcut key. The key letter is drawn by CSS
 * from `data-key` (see host.css), so the button's text and accessible name
 * are only the action; screen readers get the key from aria-keyshortcuts.
 */
function ActionButton({
  label,
  hint,
  tone = "",
  icon,
  enabled,
  busy,
  onClick,
}: {
  label: string;
  hint?: string;
  /** Right and wrong look the same on every color: white with a check, black with a cross. */
  tone?: "" | "btn--primary" | "host-right" | "host-wrong";
  icon?: IconName;
  enabled: boolean;
  busy?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`btn host-button ${tone}`}
      disabled={!enabled}
      aria-busy={busy || undefined}
      aria-keyshortcuts={hint}
      onClick={onClick}
    >
      {icon ? <Icon name={icon} /> : null}
      <span>{label}</span>
      {hint ? <kbd aria-hidden="true" data-key={hint} /> : null}
    </button>
  );
}

/** The two judging buttons, the same for a clue and for a final answer. */
function JudgeButtons({
  stake,
  enabled,
  busy,
  onJudge,
}: {
  stake: number | null;
  enabled: boolean;
  busy: boolean;
  onJudge: (correct: boolean) => void;
}) {
  return (
    <>
      <ActionButton
        label={`Correct ${stake !== null ? formatDelta(stake) : ""}`}
        hint="C"
        tone="host-right"
        icon="check"
        enabled={enabled}
        busy={busy}
        onClick={() => onJudge(true)}
      />
      <ActionButton
        label={`Incorrect ${stake !== null ? formatDelta(-stake) : ""}`}
        hint="X"
        tone="host-wrong"
        icon="cross"
        enabled={enabled}
        busy={busy}
        onClick={() => onJudge(false)}
      />
    </>
  );
}

/**
 * The part under the reading panel: what is happening now and the buttons for
 * it, in the color of whoever has the floor. It keeps one height, so the
 * buttons stay in the same place from one stage to the next.
 */
function ActionArea({
  seat,
  status,
  timer,
  clockOffsetMs,
  children,
}: {
  seat: number | undefined;
  /** The main words in <strong>, then the rest of the sentence. */
  status: ReactNode;
  timer: TimerView | null;
  clockOffsetMs: number;
  /** The buttons. */
  children: ReactNode;
}) {
  return (
    <div className={`host-act ${seat ? "on-seat" : ""}`} data-seat={seat}>
      <div className="host-status">
        <p className="host-callout">{status}</p>
        {timer ? (
          <span className="host-status__seconds num">
            <Seconds
              timer={timer}
              clockOffsetMs={clockOffsetMs}
              over={<span className="host-status__over">Time’s up</span>}
            />
          </span>
        ) : null}
      </div>
      <div className="host-act__buttons">{children}</div>
    </div>
  );
}

/** A name as the main words. A long one gets narrower letters, then a second line. */
function Who({ name }: { name: string }) {
  return (
    <strong className="name">
      <FitText text={name} lines={2} natural />
    </strong>
  );
}

/** What the host reads: the prompt with its picture, and the answer only they see. */
function Reading({
  shown,
  answer,
  answerNote,
  isBrief = false,
}: {
  shown: PromptView;
  answer: string | null;
  answerNote: string;
  /** Everyone has read it already, so it makes room for what comes after. */
  isBrief?: boolean;
}) {
  return (
    <>
      <div
        className={`host-prompt ${shown.picture ? "host-prompt--picture" : ""} ${isBrief ? "host-prompt--brief" : ""}`}
      >
        {shown.picture ? <CluePicture picture={shown.picture} className="host-picture" /> : null}
        <FitBlock
          className="host-prompt__text"
          refit={shown.prompt ?? ""}
          least={shown.picture ? 0.5 : 0.36}
        >
          {shown.prompt}
        </FitBlock>
      </div>
      <div className="host-answer">
        <p style={{ "--len": answer?.length ?? 0 } as CSSProperties}>{answer}</p>
        <span>{answerNote}</span>
      </div>
    </>
  );
}

export function HostClue({
  view,
  clue,
  actions,
  clockOffsetMs,
}: {
  view: HostView;
  clue: ClueView;
  actions: HostActions;
  clockOffsetMs: number;
}) {
  const attempt = currentAttempt(clue);
  const stake = clue.kind === "wager" ? (clue.wager ?? clue.value) : clue.value;
  const answering = nameOf(view.players, clue.answeringPlayerId);
  const margin = answeringMargin(clue);
  const controller = nameOf(view.players, view.controllerId);

  const can = actions.can;
  const open = () => actions.run({ type: "openBuzzers", clueId: clue.clueId });
  const judge = (correct: boolean) => {
    if (attempt)
      actions.run({ type: "judge", clueId: clue.clueId, attemptId: attempt.id, correct });
  };
  const end = () => actions.run({ type: "endAttempts", clueId: clue.clueId });
  const reveal = () => actions.run({ type: "reveal", clueId: clue.clueId });
  const back = () => actions.run({ type: "returnToBoard", clueId: clue.clueId });

  const last = clue.attempts[clue.attempts.length - 1] ?? null;
  const solver = last?.result === "correct" ? nameOf(view.players, last.playerId) : null;
  const isSettled = clue.stage === "closed" || clue.stage === "revealed";
  const skipped = clue.kind === "wager" && isSettled && clue.attempts.length === 0;
  const cluesLeft = hasCluesLeft(view.board);
  // Show (re)open only while the rules allow it; `can` adds the stale check for enabling.
  const showOpen =
    clue.kind === "standard" &&
    (clue.stage === "reading" ||
      (clue.stage === "closed" && view.allowedCommands.includes("openBuzzers")));
  const canOpen = can("openBuzzers") && (clue.stage === "reading" || clue.stage === "closed");
  const canJudge = can("judge") && clue.stage === "answering" && attempt !== null;
  const canReveal =
    can("reveal") &&
    clue.stage !== "answering" &&
    clue.stage !== "revealed" &&
    clue.stage !== "wager";
  // Stops the buzzing without giving the answer away. When the buzzers are closed there is nothing to stop.
  const canEnd = can("endAttempts") && clue.stage === "open";
  const canBack = can("returnToBoard") && clue.stage === "revealed";
  const timer = clue.stage === "open" || clue.stage === "answering" ? view.timer : null;

  useShortcuts([
    { key: "o", run: () => canOpen && open() },
    { key: "c", run: () => canJudge && judge(true) },
    { key: "x", run: () => canJudge && judge(false) },
    { key: "r", run: () => canReveal && reveal() },
    { key: "e", run: () => canEnd && end() },
    { key: "b", run: () => canBack && back() },
  ]);

  const missed = last?.result === "incorrect" ? nameOf(view.players, last.playerId) : null;
  // A pause doesn't change whose turn it is, so the color stays.
  const seat = seatOf(view.players, floorOwner({ ...view, paused: null }));

  return (
    <section className={`host-clue host-clue--${clue.stage}`} aria-labelledby="host-clue-title">
      <div className="host-read">
        <header className="host-read__head">
          <h2 id="host-clue-title" className="name">
            {clue.categoryTitle} <span className="num">· {formatScore(clue.value)}</span>
          </h2>
          {/* While the wager is placed, "Hot HAM!" already says what this is. */}
          {clue.kind === "wager" ? (
            clue.stage === "wager" ? (
              <HotHam />
            ) : (
              <span className="tag">Wager clue</span>
            )
          ) : null}
          {clue.wager !== null ? (
            <p className="host-note">
              <strong className="name">{controller}</strong> wagered{" "}
              <strong className="num">{formatScore(clue.wager)}</strong>.
            </p>
          ) : null}
          <Attempts view={view} attempts={clue.attempts} />
          <span className="host-read__note">
            {clue.stage === "wager"
              ? "Hidden from everyone else"
              : clue.stage === "reading" || (clue.kind === "wager" && clue.stage === "answering")
                ? "Read this aloud"
                : "On the big screen"}
          </span>
          <span className="sr-only" role="status">
            {skipped ? "Skipped" : STAGE_LABEL[clue.stage]}
          </span>
        </header>
        <Reading
          shown={clue}
          answer={clue.answer}
          answerNote={clue.stage === "revealed" ? "Now on the big screen" : "Only you can see this"}
        />
      </div>

      {clue.stage === "wager" ? (
        <div className="host-act host-act--wager on-seat" data-seat={seat}>
          <div className="host-wager">
            <p className="host-callout">
              <Who name={controller} /> wagers on their phone, or tells you.
            </p>
            <button type="button" className="btn" disabled={!can("endAttempts")} onClick={end}>
              Skip this clue (no score change)
            </button>
          </div>
          {view.wagerBounds ? (
            <WagerForm
              min={view.wagerBounds.min}
              max={view.wagerBounds.max}
              disabled={!can("submitWager")}
              busy={actions.pending === "submitWager"}
              label={`${controller}’s wager`}
              submitLabel={`Lock in for ${controller}`}
              onSubmit={(amount) =>
                actions.run({ type: "submitWager", clueId: clue.clueId, amount })
              }
            />
          ) : null}
        </div>
      ) : (
        <ActionArea
          seat={seat}
          timer={timer}
          clockOffsetMs={clockOffsetMs}
          status={
            clue.stage === "reading" ? (
              <>
                <strong>Read the clue aloud.</strong> Then open the buzzers.
              </>
            ) : clue.stage === "open" ? (
              <>
                <strong>Buzzers are open.</strong> Waiting for a buzz…
              </>
            ) : clue.stage === "answering" ? (
              <>
                <Who name={answering} /> is answering
                {attempt?.timedOut ? (
                  " · time ran out, judge anyway"
                ) : margin ? (
                  <span className="host-margin"> · first {margin}</span>
                ) : null}
                .
              </>
            ) : solver ? (
              <>
                <Who name={solver} /> got it{cluesLeft ? " and picks next" : ""}.
              </>
            ) : clue.stage === "revealed" ? (
              <>
                <strong>{skipped ? "Wager clue skipped." : "Nobody got it."}</strong>
                {cluesLeft ? ` ${controller} picks next.` : null}
              </>
            ) : skipped ? (
              <>
                <strong>Wager clue skipped.</strong> No score change. Reveal the answer to move on.
              </>
            ) : clue.kind === "wager" && missed ? (
              <>
                <Who name={missed} /> missed it. Reveal the answer to move on.
              </>
            ) : view.paused ? (
              <>
                <strong>The game is paused.</strong> Resume it to carry on.
              </>
            ) : showOpen ? (
              <>
                <strong>Buzzers are closed.</strong> Reopen for players who haven’t tried, or reveal
                the answer.
              </>
            ) : (
              <>
                <strong>No more attempts on this clue.</strong> Reveal the answer.
              </>
            )
          }
        >
          {clue.stage === "answering" ? (
            <JudgeButtons
              stake={stake}
              enabled={canJudge}
              busy={actions.pending === "judge"}
              onJudge={judge}
            />
          ) : clue.stage === "revealed" ? (
            <ActionButton
              label={cluesLeft ? "Back to board" : "Continue"}
              hint="B"
              tone="btn--primary"
              enabled={canBack}
              busy={actions.pending === "returnToBoard"}
              onClick={back}
            />
          ) : (
            <>
              {showOpen ? (
                <ActionButton
                  label={clue.stage === "closed" ? "Reopen buzzers" : "Open buzzers"}
                  hint="O"
                  tone="btn--primary"
                  enabled={canOpen}
                  busy={actions.pending === "openBuzzers"}
                  onClick={open}
                />
              ) : null}
              <ActionButton
                label="Reveal answer"
                hint="R"
                tone={clue.stage === "closed" && !showOpen ? "btn--primary" : ""}
                enabled={canReveal}
                busy={actions.pending === "reveal"}
                onClick={reveal}
              />
              {clue.stage === "open" ? (
                <ActionButton
                  label="End attempts"
                  hint="E"
                  enabled={canEnd}
                  busy={actions.pending === "endAttempts"}
                  onClick={end}
                />
              ) : null}
            </>
          )}
        </ActionArea>
      )}
    </section>
  );
}

/** Who has tried this clue, in the panel's title row: there a new one never moves the buttons. */
function Attempts({ view, attempts }: { view: HostView; attempts: AttemptView[] }) {
  if (attempts.length === 0) return null;
  return (
    <ol className="host-attempts" aria-label="Attempts on this clue">
      {attempts.map((a) => (
        <li
          key={a.id}
          className={`tag on-seat ${a.result === "incorrect" ? "is-low" : ""}`}
          data-seat={seatOf(view.players, a.playerId)}
        >
          {a.result === "pending" ? null : (
            <Icon name={a.result === "correct" ? "check" : "cross"} />
          )}
          <span className="name">{nameOf(view.players, a.playerId)}</span>{" "}
          <span>
            {a.result === "pending" ? "answering" : <span className="sr-only">{a.result}</span>}
            {a.delta !== null ? <span className="num">{formatDelta(a.delta)}</span> : null}
            {a.timedOut ? " · time ran out" : ""}
          </span>
        </li>
      ))}
    </ol>
  );
}

export function HostFinal({
  view,
  final,
  actions,
  clockOffsetMs,
}: {
  view: HostView;
  final: FinalView;
  actions: HostActions;
  clockOffsetMs: number;
}) {
  const can = actions.can;
  const next = final.responses.find((r) => r.playerId === final.nextResponderId) ?? null;
  const nextName = next ? nameOf(view.players, next.playerId) : "";
  const nextWager = next?.wager ?? null;
  // The one step the host takes next; it picks the button, its shortcut and the status line.
  const step =
    final.stage === "wagers"
      ? "showClue"
      : final.stage === "answering"
        ? "lock"
        : final.stage === "judging" && next
          ? next.status === "hidden"
            ? "reveal"
            : "judge"
          : "finish";
  const timer = final.stage === "answering" ? view.timer : null;

  const showClue = () => actions.run({ type: "showFinalClue" });
  const lock = () => actions.run({ type: "lockFinalAnswers" });
  const revealNext = () => {
    if (next) actions.run({ type: "revealFinalResponse", playerId: next.playerId });
  };
  const judgeNext = (correct: boolean) => {
    if (next) actions.run({ type: "judgeFinal", playerId: next.playerId, correct });
  };
  const finish = () => actions.run({ type: "finishGame" });

  const canShowClue = step === "showClue" && can("showFinalClue");
  const canLock = step === "lock" && can("lockFinalAnswers");
  const canReveal = step === "reveal" && can("revealFinalResponse");
  const canJudge = step === "judge" && can("judgeFinal");
  const canFinish = step === "finish" && can("finishGame");

  useShortcuts([
    { key: "s", run: () => canShowClue && showClue() },
    { key: "l", run: () => canLock && lock() },
    { key: "r", run: () => canReveal && revealNext() },
    { key: "c", run: () => canJudge && judgeNext(true) },
    { key: "x", run: () => canJudge && judgeNext(false) },
    { key: "f", run: () => canFinish && finish() },
  ]);

  // Keep the response being revealed or judged in view, clear of the sticky
  // action bar, as the host works down the list.
  const responsesRef = useRef<HTMLOListElement>(null);
  const nextKey = next ? `${next.playerId}:${next.status}` : "";
  useEffect(() => {
    const row = responsesRef.current?.querySelector<HTMLElement>(".is-next");
    if (!row) return;
    const bar = row.closest(".host-clue")?.querySelector<HTMLElement>(".host-act");
    row.style.scrollMarginBottom = `${(bar?.offsetHeight ?? 0) + 16}px`;
    row.scrollIntoView({ block: "nearest" });
  }, [nextKey]);

  return (
    <section
      className={`host-clue host-final host-final--${final.stage}`}
      aria-labelledby="host-final-title"
    >
      <div className="host-read">
        <header className="host-read__head">
          <h2 id="host-final-title" className="name">
            Final round · {final.categoryTitle}
          </h2>
          <span className="host-read__note">
            {final.stage === "wagers" ? "Hidden until wagers lock" : "On the big screen"}
          </span>
          <span className="sr-only" role="status">
            {final.stage === "wagers"
              ? "Wagers"
              : final.stage === "answering"
                ? "Answering"
                : final.stage === "judging"
                  ? "Judging"
                  : "Done"}
          </span>
        </header>
        <Reading
          shown={final}
          answer={final.answer}
          answerNote={final.stage === "done" ? "Now on the big screen" : "Only you can see this"}
          isBrief={final.stage === "judging" || final.stage === "done"}
        />

        {final.stage === "wagers" || final.stage === "answering" ? (
          <ul
            className="host-checklist"
            aria-label={final.stage === "wagers" ? "Wagers in" : "Answers in"}
          >
            {final.eligiblePlayerIds.map((id) => {
              const done = (
                final.stage === "wagers" ? final.wagerSubmittedIds : final.answerSubmittedIds
              ).includes(id);
              return (
                <li
                  key={id}
                  className={`on-seat ${done ? "is-done" : "is-low"}`}
                  data-seat={seatOf(view.players, id)}
                >
                  <span className="name">
                    <FitText text={nameOf(view.players, id)} lines={2} natural />
                  </span>
                  <span className="host-checklist__state">
                    {done ? <Icon name="check" /> : null}
                    {done ? (final.stage === "wagers" ? "Wagered" : "Answered") : "Waiting"}
                  </span>
                </li>
              );
            })}
          </ul>
        ) : (
          <ol ref={responsesRef} className="host-responses" aria-label="Responses in reveal order">
            {final.responses.map((r) => (
              <li
                key={r.playerId}
                className={`on-seat ${r.playerId === final.nextResponderId ? "is-next" : "is-low"}`}
                data-seat={seatOf(view.players, r.playerId)}
              >
                <span className="host-responses__who">
                  <strong className="name">
                    <FitText text={nameOf(view.players, r.playerId)} lines={2} natural />
                  </strong>
                  {r.wager !== null ? <span>wager {formatScore(r.wager)}</span> : null}
                </span>
                <span className="host-responses__said">
                  {r.answer ? `“${r.answer}”` : "(no answer)"}
                </span>
                <span className="host-responses__state num">
                  {r.status === "judged" ? (
                    <>
                      <Icon name={r.correct ? "check" : "cross"} />
                      <span className="sr-only">{r.correct ? "correct" : "incorrect"}</span>
                      {r.delta !== null ? formatDelta(r.delta) : null}
                    </>
                  ) : r.status === "revealed" ? (
                    "On screen"
                  ) : (
                    "Not shown yet"
                  )}
                </span>
              </li>
            ))}
          </ol>
        )}
      </div>

      <ActionArea
        seat={seatOf(view.players, floorOwner({ ...view, paused: null }))}
        timer={timer}
        clockOffsetMs={clockOffsetMs}
        status={
          step === "showClue" ? (
            <>
              <strong>
                {final.wagerSubmittedIds.length} of {final.eligiblePlayerIds.length} wagers in.
              </strong>{" "}
              Missing wagers count as 0.
            </>
          ) : step === "lock" ? (
            <>
              <strong>
                {final.answerSubmittedIds.length} of {final.eligiblePlayerIds.length} answers in.
              </strong>{" "}
              {view.settings.timers.enabled
                ? "Answers lock when time runs out."
                : "Lock them once everyone has answered."}
            </>
          ) : step === "reveal" ? (
            <>
              <Who name={nextName} /> is next. Reveal their response, then judge it.
            </>
          ) : step === "judge" ? (
            <>
              <span className="name">{nextName} wrote</span>{" "}
              <strong
                className="host-callout__said"
                style={{ "--len": next?.answer?.length ?? 0 } as CSSProperties}
              >
                {next?.answer ? `“${next.answer}”` : "(no answer)"}
              </strong>
            </>
          ) : (
            <>
              <strong>Every response is judged.</strong> The answer is on the big screen.
            </>
          )
        }
      >
        {step === "showClue" ? (
          <ActionButton
            label="Show final clue"
            hint="S"
            tone="btn--primary"
            enabled={canShowClue}
            busy={actions.pending === "showFinalClue"}
            onClick={showClue}
          />
        ) : step === "lock" ? (
          <ActionButton
            label="Lock answers"
            hint="L"
            tone="btn--primary"
            enabled={canLock}
            busy={actions.pending === "lockFinalAnswers"}
            onClick={lock}
          />
        ) : step === "reveal" ? (
          <ActionButton
            label={`Reveal ${nextName}’s response`}
            hint="R"
            tone="btn--primary"
            enabled={canReveal}
            busy={actions.pending === "revealFinalResponse"}
            onClick={revealNext}
          />
        ) : step === "judge" ? (
          <JudgeButtons
            stake={nextWager}
            enabled={canJudge}
            busy={actions.pending === "judgeFinal"}
            onJudge={judgeNext}
          />
        ) : (
          <ActionButton
            label="Show results"
            hint="F"
            tone="btn--primary"
            enabled={canFinish}
            busy={actions.pending === "finishGame"}
            onClick={finish}
          />
        )}
      </ActionArea>
    </section>
  );
}

export function HostResults({ view, actions }: { view: HostView; actions: HostActions }) {
  const results = view.results;
  if (!results) return null;
  const { standings, winnerIds } = results;
  const winners = standings.filter((s) => winnerIds.includes(s.playerId));
  const isShared = winners.length > 1;
  const seat = isShared ? undefined : seatOf(view.players, winners[0]?.playerId);
  return (
    <section className="host-clue" aria-labelledby="host-results-title">
      <div className="host-read">
        <header className="host-read__head">
          <h2>Final scores</h2>
          <span className="host-read__note">On the big screen</span>
        </header>
        <ol className="host-standings" style={{ "--n": standings.length } as CSSProperties}>
          {standings.map((s) => (
            <li key={s.playerId} className="on-seat" data-seat={seatOf(view.players, s.playerId)}>
              <span className="host-standings__rank num">{ordinal(s.rank)}</span>
              <span className="name">
                <FitText text={s.name} lines={2} natural />
              </span>
              <span className="score">{formatScore(s.score)}</span>
            </li>
          ))}
        </ol>
      </div>
      <div className={`host-act ${seat ? "on-seat" : ""}`} data-seat={seat}>
        <div className="host-callout">
          <h1 id="host-results-title">
            <FitText
              text={
                isShared
                  ? `Shared win: ${listNames(winners.map((winner) => winner.name))}`
                  : `${winners[0]?.name ?? "Nobody"} wins!`
              }
              lines={2}
              natural
            />
          </h1>
          Playing again takes everyone back to the lobby and resets the scores.
        </div>
        <div className="host-act__buttons">
          <ActionButton
            label="Play again"
            tone="btn--primary"
            enabled={actions.can("playAgain")}
            busy={actions.pending === "playAgain"}
            onClick={() => actions.run({ type: "playAgain" })}
          />
        </div>
      </div>
    </section>
  );
}
