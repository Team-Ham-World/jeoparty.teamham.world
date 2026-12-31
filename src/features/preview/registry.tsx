"use client";

import { useEffect, useState, type ReactNode } from "react";
import type { QuestionPack } from "@/features/content";
import type { HostView, PlayerId, PlayerView } from "@/features/engine/contract";
import type { ConnectionStatus } from "@/features/network/connection";
import type { CloseReason, RoomSummary } from "@/features/network/protocol";
import { DisplayScreen } from "@/features/display/display-screen";
import { packDraftKey, writeStoredDraft } from "@/features/editor/pack-autosave";
import { PackEditor, type PackEditorProps } from "@/features/editor/pack-editor";
import { addRound, blankPack, openPack, packForSave } from "@/features/editor/pack-draft";
import { PacksList } from "@/features/editor/packs-list";
import { HostScreen } from "@/features/host/host-screen";
import { HomeScreen } from "@/features/lobby/home-screen";
import { PinnedBuzzerTiming } from "@/features/player/buzz-button";
import { JoinGate, SignInGate } from "@/features/player/join-gate";
import { PlayerScreen } from "@/features/player/player-screen";
import { ErrorNotice, LoadingNotice, PageHeader, SignInNotice } from "@/features/ui/page-chrome";
import { ToastProvider } from "@/features/ui/toasts";
import {
  FIXTURE_NOW,
  OPEN_ROOMS,
  PACKS,
  PINGS,
  PINGS_MIXED,
  ROOM,
  SESSION_SIGNED_IN,
  SESSION_SIGNED_OUT,
  SPECS,
  displayFixture,
  hostFixture,
  playerOf,
  type Spec,
  type SpecId,
} from "./fixtures";
import { mockConnection } from "./mock-connection";
import { Sequenced, atRevision } from "./sequenced";

export type PreviewViewport = "phone" | "laptop" | "tv";

export interface PreviewEntry {
  id: string;
  group: "Player" | "Host" | "Display" | "Home" | "Packs";
  title: string;
  viewport: PreviewViewport;
  render: () => ReactNode;
}

// Countdowns in previews run from the fixture's remaining time at page load.
const CLOCK_OFFSET = typeof window === "undefined" ? 0 : FIXTURE_NOW - Date.now();
const JOIN_URL = `https://quiz.teamham.world/r/${ROOM}`;
const log = (label: string) => (cmd: unknown) => console.info(`[preview ${label}] send`, cmd);

type ConnOpts = {
  status?: ConnectionStatus;
  closeReason?: CloseReason;
  reject?: string;
  pings?: Record<PlayerId, number | null>;
  displays?: number;
};

function player(
  id: string,
  title: string,
  spec: Spec,
  me: PlayerId,
  extra: Parameters<typeof playerOf>[2] = {},
  conn: ConnOpts = {},
): PreviewEntry {
  return {
    id: `player-${id}`,
    group: "Player",
    title,
    viewport: "phone",
    render: () => {
      const view: PlayerView | null =
        conn.status === "connecting" ? null : playerOf(spec, me, extra);
      return (
        <PlayerScreen
          code={ROOM}
          connection={mockConnection(view, {
            ...conn,
            clockOffsetMs: CLOCK_OFFSET,
            onSend: log("player"),
          })}
          onLeave={async () => console.info("[preview] leave")}
        />
      );
    },
  };
}

function gate(
  id: string,
  title: string,
  room: Partial<RoomSummary>,
  state: { isFull?: boolean; problem?: string } = {},
): PreviewEntry {
  return {
    id: `player-gate-${id}`,
    group: "Player",
    title,
    viewport: "phone",
    render: () => (
      <JoinGate
        code={ROOM}
        summary={{
          code: ROOM,
          status: "lobby",
          hostName: "quizmaster",
          playerCount: 0,
          maxPlayers: 6,
          myRole: null,
          ...room,
        }}
        isFull={state.isFull ?? false}
        isBusy={false}
        problem={state.problem ?? null}
        onJoin={() => console.info("[preview] join")}
        onCheckAgain={() => console.info("[preview] check again")}
      />
    ),
  };
}

const DISPLAY_LINK = `https://quiz.teamham.world/display/${ROOM}#key=preview-only-key`;

/** Clicks these buttons, in order, to reach a state that only exists after a press. */
function PressOnOpen({ labels, children }: { labels: readonly string[]; children: ReactNode }) {
  useEffect(() => {
    const timers = labels.map((label, index) =>
      window.setTimeout(
        () => {
          const buttons = [...document.querySelectorAll("button")];
          buttons.find((button) => button.textContent?.trim() === label)?.click();
        },
        150 * (index + 1),
      ),
    );
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [labels]);
  return <>{children}</>;
}

function host(
  id: string,
  title: string,
  spec: SpecId,
  {
    press = [],
    view = {},
    ...conn
  }: ConnOpts & { press?: readonly string[]; view?: Partial<HostView> } = {},
): PreviewEntry {
  return {
    id: `host-${id}`,
    group: "Host",
    title,
    viewport: "laptop",
    render: () => (
      <PressOnOpen labels={press}>
        <HostScreen
          code={ROOM}
          connection={mockConnection(
            { ...hostFixture(spec), ...view },
            {
              ...conn,
              pings: conn.pings ?? PINGS,
              displays: conn.displays ?? 1,
              clockOffsetMs: CLOCK_OFFSET,
              onSend: log("host"),
            },
          )}
          packs={PACKS}
          joinUrl={JOIN_URL}
          onCreateDisplayLink={async () => ({ url: DISPLAY_LINK, linkNumber: 1 })}
          onCloseRoom={async () => {}}
        />
      </PressOnOpen>
    ),
  };
}

function display(id: string, title: string, spec: SpecId, conn: ConnOpts = {}): PreviewEntry {
  return {
    id: `display-${id}`,
    group: "Display",
    title,
    viewport: "tv",
    render: () => (
      <DisplayScreen
        connection={mockConnection(conn.status === "connecting" ? null : displayFixture(spec), {
          ...conn,
          clockOffsetMs: CLOCK_OFFSET,
        })}
        joinUrl={JOIN_URL}
      />
    ),
  };
}

/**
 * A phone buzzer held in a state that only lasts a moment in play (see
 * PinnedBuzzerTiming): the 250 ms "Too early!" lockout, or just after it.
 */
function pinnedBuzzer(
  id: string,
  title: string,
  timing: { lit: boolean; lockedOut: boolean; falseStart: boolean },
): PreviewEntry {
  return {
    id: `player-${id}`,
    group: "Player",
    title,
    viewport: "phone",
    render: () => (
      <PinnedBuzzerTiming.Provider value={timing}>
        <PlayerScreen
          code={ROOM}
          connection={mockConnection(playerOf(SPECS.open, ME, { can: { buzz: true } }), {
            clockOffsetMs: CLOCK_OFFSET,
            onSend: log("player"),
          })}
        />
      </PinnedBuzzerTiming.Provider>
    ),
  };
}

/**
 * A real opening, played once: the clue is read, then buzzers are scheduled
 * to light two seconds later. Tap during "Wait" to trigger a false start.
 */
function LightUpPreview() {
  const [view, setView] = useState(() => playerOf(SPECS.reading, ME));
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const open = playerOf(SPECS.open, ME, { can: { buzz: true } });
      const opensAt = Date.now() + CLOCK_OFFSET + 2000;
      setView(atRevision({ ...open, clue: { ...open.clue!, opensAt, openingId: 61 } }, 61));
    }, 800);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <PlayerScreen
      code={ROOM}
      connection={mockConnection(view, { clockOffsetMs: CLOCK_OFFSET, onSend: log("player") })}
    />
  );
}

/** Plays one player's phone through a clue, so the color can be seen moving. */
function PlayerSequence({ me, specs }: { me: PlayerId; specs: SpecId[] }) {
  return (
    <Sequenced
      steps={specs.map((id, index) => ({
        at: [0, 700, 2700][index],
        view: atRevision(playerOf(SPECS[id], me, { can: { buzz: id === "open" } }), 60 + index),
      }))}
      clockOffsetMs={CLOCK_OFFSET}
    >
      {(connection) => <PlayerScreen code={ROOM} connection={connection} />}
    </Sequenced>
  );
}

/** Clue and answer, easiest first; "" is still to be written. */
const WRITTEN: [title: string, clues: [prompt: string, answer: string][]][] = [
  [
    "Internet Lore",
    [
      ["This 1992 browser draws pages in your terminal.", "What is Lynx?"],
      ["The first emoticon was posted at this university.", "What is Carnegie Mellon?"],
      ["RFC 2324 defines this protocol for coffee pots.", "What is HTCPCP?"],
      ["This hamster dance page went live in this year.", "What is 1998?"],
      ["This was the first item ever sold on eBay.", "What is a broken laser pointer?"],
    ],
  ],
  [
    "Kitchen Science",
    [
      ["Baking soda is this chemical compound.", "What is sodium bicarbonate?"],
      ["This reaction browns your toast.", "What is the Maillard reaction?"],
      ["Cream of tartar is left over from making this drink.", "What is wine?"],
      ["Water boils at this many degrees Celsius at sea level.", "What is 100?"],
      ["This scale measures the heat of chili peppers.", "What is the Scoville scale?"],
    ],
  ],
  [
    "Movies With Pigs",
    [
      ["This 1995 pig wants to be a sheepdog.", "Who is Babe?"],
      ["In this 2007 film Homer adopts a pig.", "What is The Simpsons Movie?"],
      ["Wilbur's best friend is this spider.", "Who is Charlotte?"],
      ["This Ghibli pilot is a pig.", ""],
      ["", ""],
    ],
  ],
  ["Songs Without Words", []],
];

/**
 * A pack with these rounds, each as [categories, clues]: without gaps, or with the ones above. The
 * first `finals` categories have a final clue.
 */
function samplePack({
  rounds = [[3, 5]],
  isFinished = true,
  finals = 1,
}: { rounds?: [number, number][]; isFinished?: boolean; finals?: number } = {}): QuestionPack {
  const sheet = openPack(blankPack());
  const both = rounds.length > 1 ? addRound(sheet) : sheet;
  let index = 0;
  return packForSave({
    ...both,
    title: "Friday Night Brain Melt",
    description: "Internet trivia and kitchen chemistry for the group chat.",
    rounds: both.rounds.map((round, r) => {
      const [columns, rows] = rounds[r];
      return {
        ...round,
        points: round.points.slice(0, rows),
        categories: round.categories.slice(0, columns).map((category) => {
          const [title, clues] = WRITTEN[isFinished ? index % 2 : index % WRITTEN.length];
          const isWithFinal = index++ < finals;
          return {
            ...category,
            title,
            clues: category.clues.slice(0, rows).map((clue, k) => ({
              ...clue,
              prompt: clues[k]?.[0] ?? "",
              answer: clues[k]?.[1] ?? "",
            })),
            finalClue: {
              ...category.finalClue,
              prompt: isWithFinal ? "This chess computer beat the world champion in 1997." : "",
              answer: isWithFinal ? "What is Deep Blue?" : "",
            },
          };
        }),
      };
    }),
  });
}

function PreviewEditor(props: Partial<PackEditorProps>) {
  return (
    <ToastProvider>
      <PageHeader session={SESSION_SIGNED_IN} onSignOut={() => {}} />
      <main id="main-content" className="page">
        <PackEditor
          initial={samplePack()}
          storedId="preview"
          onSave={async () => "preview"}
          onHost={async () => {}}
          onUploadPicture={async () => {
            throw new Error("The preview gallery can't upload pictures.");
          }}
          onNavigate={() => {}}
          {...props}
        />
      </main>
    </ToastProvider>
  );
}

/** A pack with unsaved edits waiting in this tab, the way a return visit finds it. */
function StoredDraftEditor(props: Partial<PackEditorProps>) {
  const draftKey = packDraftKey("preview", "stored-draft");
  const [initial] = useState(() => {
    const pack = samplePack();
    writeStoredDraft(draftKey, { ...pack, title: `${pack.title} (edited)` });
    return pack;
  });
  return <PreviewEditor initial={initial} draftKey={draftKey} {...props} />;
}

const ME = "p-medchu";

const RESTORE_THEN_SAVE = ["Restore", "Save"];
const NEXT_GAP = ["2 to go"];
const FINAL_TAB = ["Final"];

export const PREVIEWS: PreviewEntry[] = [
  // ---------------------------------------------------------------- home
  {
    id: "home-signed-out",
    group: "Home",
    title: "Signed out (dev fixture)",
    viewport: "laptop",
    render: () => (
      <HomeScreen
        session={SESSION_SIGNED_OUT}
        packs={null}
        onCreateGame={async () => {}}
        onJoin={() => {}}
        onSignOut={() => {}}
      />
    ),
  },
  {
    id: "home-signed-in",
    group: "Home",
    title: "Signed in",
    viewport: "laptop",
    render: () => (
      <HomeScreen
        session={SESSION_SIGNED_IN}
        packs={PACKS}
        onCreateGame={async () => {}}
        onJoin={() => {}}
        onSignOut={() => {}}
      />
    ),
  },
  {
    id: "home-open-rooms",
    group: "Home",
    title: "Signed in, with open rooms",
    viewport: "laptop",
    render: () => (
      <HomeScreen
        session={SESSION_SIGNED_IN}
        packs={PACKS}
        openRooms={OPEN_ROOMS}
        onCreateGame={async () => {}}
        onJoin={() => {}}
        onSignOut={() => {}}
      />
    ),
  },

  // -------------------------------------------------------------- player
  player("lobby", "Lobby", SPECS.lobby, ME),
  player("waiting", "Waiting for the next game", SPECS.board, "p-john"),
  player("round-intro", "Round intro", SPECS.roundIntro, ME),
  player("board", "Board: someone else picks", SPECS.board, ME),
  player("board-you-pick", "Board: you pick", SPECS.board, "p-ivvy"),
  player("reading", "Clue: reading", SPECS.reading, ME),
  player("open", "Clue: buzz now", SPECS.open, ME, { can: { buzz: true } }),
  {
    id: "player-light-up",
    group: "Player",
    title: "Clue: buzzer lights up (plays it; tap early to false-start)",
    viewport: "phone",
    render: () => <LightUpPreview />,
  },
  {
    id: "player-floor",
    group: "Player",
    title: "Clue: you buzz in, then miss (plays the motion)",
    viewport: "phone",
    render: () => <PlayerSequence me="p-scarlet" specs={["open", "answeringFirst", "closed"]} />,
  },
  {
    id: "player-floor-other",
    group: "Player",
    title: "Clue: someone else gets there first (plays the motion)",
    viewport: "phone",
    render: () => <PlayerSequence me="p-ivvy" specs={["open", "answeringRace", "judgedCorrect"]} />,
  },
  pinnedBuzzer("too-early", "Clue: too early (250 ms lockout, held)", {
    lit: true,
    lockedOut: true,
    falseStart: true,
  }),
  pinnedBuzzer("after-early", "Clue: buzz after a false start", {
    lit: true,
    lockedOut: false,
    falseStart: true,
  }),
  player("open-locked", "Clue: locked out", SPECS.closed, "p-scarlet"),
  player("answering-you", "Clue: you're up", SPECS.answering, ME),
  player("answering-other", "Clue: someone else answering", SPECS.answering, "p-ivvy"),
  player("answering-you-race", "Clue: you won the race by 0.04 s", SPECS.answeringRace, ME),
  player("answering-other-race", "Clue: someone else won by 0.04 s", SPECS.answeringRace, "p-ivvy"),
  player("closed", "Clue: buzzers closed", SPECS.closed, ME),
  player("judged-other", "Clue: someone else got it", SPECS.judgedCorrect, "p-ivvy"),
  player("revealed", "Clue: nobody got it", SPECS.revealed, ME),
  {
    id: "player-judged",
    group: "Player",
    title: "Clue: you got it (plays the effect)",
    viewport: "phone",
    render: () => (
      <Sequenced
        steps={[
          { at: 0, view: playerOf(SPECS.answering, ME) },
          { at: 500, view: atRevision(playerOf(SPECS.judgedCorrect, ME), 61) },
        ]}
        clockOffsetMs={CLOCK_OFFSET}
      >
        {(connection) => <PlayerScreen code={ROOM} connection={connection} />}
      </Sequenced>
    ),
  },
  player("wager-you", "Wager clue: your wager", SPECS.wager, "p-ivvy", {
    can: { wager: { min: 5, max: 1200 } },
  }),
  player("wager-other", "Wager clue: watching", SPECS.wager, ME),
  player("wager-answering", "Wager clue: you're up", SPECS.wagerAnswering, "p-ivvy"),
  player("long", "Long name + 300-character prompt", SPECS.longClue, "p-max"),
  player(
    "picture-reading",
    "Picture clue: reading (no picture beside a buzzer)",
    SPECS.pictureReading,
    ME,
  ),
  player("picture-wager", "Picture clue: wager, you're up", SPECS.pictureWagerAnswering, "p-ivvy"),
  player("picture-final", "Picture clue: final, type your answer", SPECS.pictureFinal, ME, {
    can: { finalAnswer: true },
    myFinal: { wager: 800, answer: null },
  }),
  player("final-wager", "Final: wager", SPECS.finalWagers, "p-ivvy", {
    can: { finalWager: { min: 0, max: 1200 } },
  }),
  player("final-wager-submitted", "Final: wager locked in", SPECS.finalWagers, "p-ivvy", {
    can: { finalWager: { min: 0, max: 1200 } },
    myFinal: { wager: 500, answer: null },
  }),
  player("final-ineligible", "Final: sitting out", SPECS.finalAnswering, "p-scarlet"),
  player("final-answer", "Final: type your answer", SPECS.finalAnswering, "p-medchu", {
    can: { finalAnswer: true },
    myFinal: { wager: 800, answer: null },
  }),
  player("final-answer-submitted", "Final: answer submitted", SPECS.finalAnswering, "p-ivvy", {
    can: { finalAnswer: true },
    myFinal: { wager: 1200, answer: "What is HAL 9000?" },
  }),
  player("final-judging", "Final: judging", SPECS.finalJudging, "p-ivvy", {
    myFinal: { wager: 1200, answer: "What is HAL 9000?" },
  }),
  player("final-done", "Final: done", SPECS.finalDone, ME, {
    myFinal: { wager: 800, answer: "Deep Blue" },
  }),
  player("six-lobby", "Six long names: lobby", SPECS.sixLobby, "p6"),
  player("six-open", "500-character prompt: buzzers open", SPECS.sixOpen, "p4", {
    can: { buzz: true },
  }),
  player("six-answering-you", "500-character prompt: you're up", SPECS.sixAnswering, "p2"),
  player("six-answering-other", "500-character prompt: longest name", SPECS.sixAnswering, "p5"),
  player("six-revealed", "500-character prompt and answer", SPECS.sixRevealed, "p5"),
  player("six-judging", "Six long names: final answers", SPECS.sixJudging, "p1"),
  player("six-results", "Six long names: results", SPECS.sixResults, "p5"),
  player("millions", "Board with the highest values", SPECS.millions, ME),
  player("results-win", "Results: shared win", SPECS.results, ME),
  player("results-lose", "Results: 3rd place", SPECS.results, "p-ivvy"),
  player("paused", "Paused by host", SPECS.paused, ME),
  player("host-offline", "Host offline", SPECS.hostOffline, ME),
  player("restored", "Restored after restart", SPECS.restored, ME),
  player(
    "stale",
    "Reconnecting (actions off)",
    SPECS.open,
    ME,
    { can: { buzz: true } },
    { status: "reconnecting" },
  ),
  player(
    "rejected",
    "Rejected command toast",
    SPECS.open,
    ME,
    { can: { buzz: true } },
    { reject: "Buzzers are closed for this clue." },
  ),
  player("connecting", "Connecting", SPECS.lobby, ME, {}, { status: "connecting" }),
  player(
    "closed-removed",
    "Closed: removed",
    SPECS.lobby,
    ME,
    {},
    { status: "closed", closeReason: "removed" },
  ),
  player(
    "closed-elsewhere",
    "Closed: signed in elsewhere",
    SPECS.lobby,
    ME,
    {},
    { status: "closed", closeReason: "signedInElsewhere" },
  ),
  player(
    "closed-auth",
    "Closed: sign-in expired",
    SPECS.lobby,
    ME,
    {},
    { status: "closed", closeReason: "authExpired" },
  ),
  player(
    "closed-room",
    "Closed: room closed",
    SPECS.lobby,
    ME,
    {},
    { status: "closed", closeReason: "roomClosed" },
  ),
  player(
    "closed-left",
    "Closed: you left",
    SPECS.lobby,
    ME,
    {},
    { status: "closed", closeReason: "left" },
  ),
  {
    id: "player-gate-signin",
    group: "Player",
    title: "Gate: sign in to join",
    viewport: "phone",
    render: () => <SignInGate code={ROOM} authMode="fixture" />,
  },
  gate("join", "Gate: join a lobby", { playerCount: 3 }),
  gate("join-long", "Gate: join, longest host name", {
    playerCount: 0,
    hostName: "bartholomewfeatherstonehaughthe3",
  }),
  gate("full", "Gate: the room is full", { playerCount: 6 }, { isFull: true }),
  gate("next", "Gate: join the next game", { playerCount: 4, status: "playing" }),
  gate(
    "failed",
    "Gate: joining failed",
    { playerCount: 3 },
    { problem: "The quiz server didn’t answer. Check your connection and try again." },
  ),
  {
    id: "player-gate-loading",
    group: "Player",
    title: "Gate: finding the room",
    viewport: "phone",
    render: () => <LoadingNotice label={`Finding room ${ROOM}`} />,
  },
  {
    id: "player-gate-missing",
    group: "Player",
    title: "Gate: no such room",
    viewport: "phone",
    render: () => (
      <ErrorNotice
        title={`No room ${ROOM}`}
        body="That room doesn't exist or has closed. Check the code with your host."
      />
    ),
  },

  // ---------------------------------------------------------------- host
  host("lobby", "Lobby: ready to start", "lobby"),
  host("lobby-blocked", "Lobby: just opened, start blocked", "lobbyAlone", { displays: 0 }),
  host("lobby-own-pack", "Lobby: the host's own pack, settings open", "lobby", {
    press: ["Settings"],
    view: {
      pack: { id: PACKS[2].id, title: PACKS[2].title, rounds: PACKS[2].rounds },
      settings: { ...hostFixture("lobby").settings, rounds: 1, wagerClues: [1, 0] },
    },
  }),
  host("lobby-link", "Lobby: big screen link for another device", "lobby", {
    displays: 0,
    press: ["Open on another device"],
  }),
  host("lobby-pings", "Lobby: pings, one slow, one measuring", "lobby", { pings: PINGS_MIXED }),
  host("round-intro", "Round intro", "roundIntro"),
  host("board", "Board (wager cell marked)", "board"),
  host("board-pings", "Board: pings, one slow, one measuring", "board", { pings: PINGS_MIXED }),
  host("reading", "Clue: reading", "reading"),
  host("open", "Clue: buzzers open", "open"),
  host("answering", "Clue: judge the answer", "answering"),
  host("answering-race", "Clue: judge, won the race by 0.04 s", "answeringRace"),
  host("closed", "Clue: closed after a miss", "closed"),
  host("judged", "Clue: judged correct, answer out", "judgedCorrect"),
  host("revealed", "Clue: nobody got it, answer out", "revealed"),
  host("wager", "Wager clue: enter wager", "wager"),
  host("wager-answering", "Wager clue: judge", "wagerAnswering"),
  host("long", "Long name + 300-character prompt", "longClue"),
  host("picture-reading", "Picture clue: reading", "pictureReading"),
  host("picture-wager", "Picture clue: wager, only the host sees it", "pictureWager"),
  host("picture-final", "Picture clue: final, answering", "pictureFinal"),
  host("final-wagers", "Final: wagers", "finalWagers"),
  host("final-answering", "Final: answering", "finalAnswering"),
  host("final-judging", "Final: reveal + judge", "finalJudging"),
  host("final-done", "Final: done", "finalDone"),
  host("results", "Results", "results"),
  host("paused", "Paused", "paused"),
  host("restored", "Restored after restart", "restored"),
  host("close-confirm", "Close room: confirm", "lobby", { press: ["Close room"] }),
  host("big-screen", "Big screen: connected", "board", { press: ["Big screen"] }),
  host("big-screen-confirm", "Big screen: confirm a new link", "board", {
    press: ["Big screen", "Open on another device"],
  }),
  host("stale", "Reconnecting (actions off)", "answering", { status: "reconnecting" }),
  host("room-closed", "Closed: room closed", "lobby", {
    status: "closed",
    closeReason: "roomClosed",
  }),
  {
    id: "host-gate-signin",
    group: "Host",
    title: "Gate: sign in to host",
    viewport: "laptop",
    render: () => (
      <SignInNotice
        returnTo={`/host/${ROOM}`}
        authMode="fixture"
        title={`Host room ${ROOM}`}
        body="Sign in with the HAM account that created this room."
      />
    ),
  },

  // ------------------------------------------------------------- display
  display("lobby", "Lobby: join instructions", "lobby"),
  display("lobby-empty", "Lobby: nobody yet", "lobbyAlone"),
  display("round-intro", "Round intro", "roundIntro"),
  display("board", "Board", "board"),
  display("reading", "Clue: reading", "reading"),
  display("open", "Clue: buzzers open", "open"),
  display("answering", "Clue: someone buzzed", "answering"),
  display("answering-race", "Clue: buzzed in, won by 0.04 s", "answeringRace"),
  display("answering-race-close", "Clue: buzzed in, won by a hair", "answeringRaceClose"),
  {
    id: "display-floor",
    group: "Display",
    title: "Clue: someone takes the floor, then misses (plays the motion)",
    viewport: "tv",
    render: () => (
      <Sequenced
        steps={[
          { at: 0, view: displayFixture("open") },
          { at: 600, view: atRevision(displayFixture("answeringRace"), 61) },
          { at: 2600, view: atRevision(displayFixture("closed"), 62) },
        ]}
        clockOffsetMs={CLOCK_OFFSET}
      >
        {(connection) => <DisplayScreen connection={connection} joinUrl={JOIN_URL} />}
      </Sequenced>
    ),
  },
  {
    id: "display-judged",
    group: "Display",
    title: "Clue: judged correct, answer out (plays the effect)",
    viewport: "tv",
    render: () => (
      <Sequenced
        steps={[
          { at: 0, view: displayFixture("answering") },
          { at: 500, view: atRevision(displayFixture("judgedCorrect"), 61) },
        ]}
        clockOffsetMs={CLOCK_OFFSET}
      >
        {(connection) => <DisplayScreen connection={connection} joinUrl={JOIN_URL} />}
      </Sequenced>
    ),
  },
  display("closed", "Clue: incorrect, closed", "closed"),
  display("revealed", "Clue: nobody got it, answer out", "revealed"),
  display("wager", "Wager clue: Hot HAM!", "wager"),
  display("wager-answering", "Wager clue: answering", "wagerAnswering"),
  display("long", "Long name + 300-character prompt", "longClue"),
  display("six-lobby", "Six long names: lobby", "sixLobby"),
  display("six-board", "Six long names: board", "sixBoard"),
  display("six-open", "Six long names, 500-character prompt: buzzers open", "sixOpen"),
  display("six-answering", "Six long names, 500-character prompt: answering", "sixAnswering"),
  display("six-revealed", "Six long names, 500-character answer", "sixRevealed"),
  display("six-judging", "Six long names: final judging", "sixJudging"),
  display("six-results", "Six long names: results", "sixResults"),
  display("millions", "Board with the highest values", "millions"),
  display("picture-reading", "Picture clue: reading", "pictureReading"),
  display("picture-wager", "Picture clue: wager, answering", "pictureWagerAnswering"),
  display("picture-final", "Picture clue: final, answering", "pictureFinal"),
  display("final-wagers", "Final: wagers", "finalWagers"),
  display("final-answering", "Final: answering", "finalAnswering"),
  display("final-judging", "Final: reveal + judge", "finalJudging"),
  display("final-done", "Final: done", "finalDone"),
  display("results", "Results: shared win", "results"),
  display("paused", "Paused", "paused"),
  display("host-offline", "Host offline", "hostOffline"),
  display("restored", "Restored after restart", "restored"),
  display("stale", "Reconnecting", "board", { status: "reconnecting" }),
  display("connecting", "Connecting", "lobby", { status: "connecting" }),
  display("link-replaced", "Closed: display link replaced", "lobby", {
    status: "closed",
    closeReason: "displayRevoked",
  }),

  // --------------------------------------------------------------- packs
  {
    id: "packs-list",
    group: "Packs",
    title: "My packs",
    viewport: "laptop",
    render: () => (
      <ToastProvider>
        <PageHeader session={SESSION_SIGNED_IN} onSignOut={() => {}} />
        <main id="main-content" className="page">
          <PacksList
            packs={PACKS}
            busyId={null}
            onImport={() => {}}
            onHost={() => {}}
            onDuplicate={() => {}}
            onExport={() => {}}
            onDelete={() => {}}
          />
        </main>
      </ToastProvider>
    ),
  },
  {
    id: "packs-new",
    group: "Packs",
    title: "New pack",
    viewport: "laptop",
    render: () => <PreviewEditor initial={blankPack()} storedId={null} />,
  },
  {
    id: "packs-editor",
    group: "Packs",
    title: "Editor: a pack in progress",
    viewport: "laptop",
    render: () => (
      <PreviewEditor initial={samplePack({ rounds: [[4, 5]], isFinished: false, finals: 0 })} />
    ),
  },
  {
    id: "packs-editor-finished",
    group: "Packs",
    title: "Editor: a finished pack",
    viewport: "laptop",
    render: () => <PreviewEditor initial={samplePack({ rounds: [[6, 5]] })} />,
  },
  {
    id: "packs-editor-two-rounds",
    group: "Packs",
    title: "Editor: two rounds of different sizes",
    viewport: "laptop",
    render: () => (
      <PreviewEditor
        initial={samplePack({
          rounds: [
            [6, 5],
            [3, 4],
          ],
          finals: 9,
        })}
      />
    ),
  },
  {
    id: "packs-editor-clue",
    group: "Packs",
    title: "Editor: a clue, open",
    viewport: "laptop",
    render: () => (
      <PressOnOpen labels={NEXT_GAP}>
        <PreviewEditor initial={samplePack({ rounds: [[3, 5]], isFinished: false })} />
      </PressOnOpen>
    ),
  },
  {
    id: "packs-editor-final",
    group: "Packs",
    title: "Editor: the final clues",
    viewport: "laptop",
    render: () => (
      <PressOnOpen labels={FINAL_TAB}>
        <PreviewEditor
          initial={samplePack({
            rounds: [
              [6, 5],
              [3, 4],
            ],
            finals: 2,
          })}
        />
      </PressOnOpen>
    ),
  },
  {
    id: "packs-editor-problems",
    group: "Packs",
    title: "Editor: the server refused two pictures",
    viewport: "laptop",
    render: () => (
      <PreviewEditor
        initialErrors={["categories[0].clues[2].picture", "categories[0].finalClue.picture"].map(
          (path) => ({
            path,
            message: "This picture isn't in your account any more. Add it again.",
          }),
        )}
      />
    ),
  },
  {
    id: "packs-editor-restore",
    group: "Packs",
    title: "Editor: restore unsaved edits",
    viewport: "laptop",
    render: () => <StoredDraftEditor />,
  },
  {
    id: "packs-editor-conflict",
    group: "Packs",
    title: "Editor: save conflict (restores, then presses Save)",
    viewport: "laptop",
    render: () => (
      <PressOnOpen labels={RESTORE_THEN_SAVE}>
        <StoredDraftEditor
          onSave={async () => {
            throw Object.assign(new Error("This pack changed in another tab."), {
              code: "conflict",
            });
          }}
        />
      </PressOnOpen>
    ),
  },
];

export function findPreview(id: string): PreviewEntry | undefined {
  return PREVIEWS.find((entry) => entry.id === id);
}
