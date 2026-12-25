import type { GameEvent, ViewCommon } from "@/features/engine/contract";
import { seatOf } from "@/features/ui/seat";

export const clips = {
  effects: ["join", "pick", "hot-ham", "open", "buzz", "correct", "incorrect", "time"],
  music: ["the-floor-is-yours", "round", "results"],
} as const;

export type Channel = keyof typeof clips;
export type Clip = (typeof clips)[Channel][number];

export function channelFor(clip: Clip): Channel {
  return clips.music.some((name) => name === clip) ? "music" : "effects";
}

export interface Cue {
  clip: Clip;
  rate?: number;
  /** Server time. A fair opening is announced before the phones light. */
  opensAt?: number;
}

// The six voices land on E, F♯, A, B, D and E. The join pop and the end of
// the buzz recording are both B, so a seat gets the same note in each.
const SEMITONES = [-7, -5, -2, 0, 3, 5];

/** Only public events and the public seat order can pick a sound. */
export function cueFor(event: GameEvent, view: ViewCommon): Cue | null {
  switch (event.kind) {
    case "playerJoined":
    case "buzzAccepted": {
      if (event.kind === "playerJoined" && view.phase !== "lobby") return null;
      const seat = seatOf(view.players, event.playerId);
      if (!seat) return null;
      return {
        clip: event.kind === "playerJoined" ? "join" : "buzz",
        rate: 2 ** (SEMITONES[seat - 1] / 12),
      };
    }
    case "roundStarted":
    case "finalStarted":
      return { clip: "round" };
    case "clueSelected":
      return { clip: event.wager ? "hot-ham" : "pick" };
    case "finalResponseRevealed":
      return { clip: "pick" };
    case "buzzersOpened":
    case "resumed":
      return view.clue?.stage === "open" && view.clue.opensAt !== null
        ? { clip: "open", opensAt: view.clue.opensAt }
        : null;
    case "judged":
    case "finalJudged":
      return { clip: event.correct ? "correct" : "incorrect" };
    case "timerExpired":
      return { clip: "time" };
    case "gameOver":
      return { clip: "results" };
    default:
      return null;
  }
}

/** The closing chord hits at 41.2 s. Leave just under a second for it to ring
 * before the bell. Longer clocks get quiet reading time, shorter ones join
 * the track in progress, always at its natural tempo. */
export function finalTiming(remainingMs: number) {
  const start = remainingMs / 1000 - 42;
  return { delay: Math.max(0, start), offset: Math.max(0, -start) };
}
