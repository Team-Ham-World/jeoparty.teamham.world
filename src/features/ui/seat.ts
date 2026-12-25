import type { PlayerId, ViewCommon } from "@/features/engine/contract";

/**
 * Every player has one of six colors for the whole game: their place in the
 * room's player list, which is the same on the TV, the host's laptop and every
 * phone. Put the number in `data-seat` and globals.css supplies the colors.
 * Undefined for anyone without a seat, such as someone waiting for the next
 * game, so the attribute is left out and they stay uncolored.
 */
export function seatOf(
  players: readonly { id: PlayerId }[],
  id: PlayerId | null | undefined,
): number | undefined {
  const index = players.findIndex((player) => player.id === id);
  return index < 0 ? undefined : index + 1;
}

/** Who got the current clue right, if anyone has. */
export function solverOf(clue: ViewCommon["clue"]): PlayerId | null {
  return clue?.attempts.find((attempt) => attempt.result === "correct")?.playerId ?? null;
}

/**
 * Whose turn it is, so whose color fills the screen: the player picking,
 * wagering or answering, or the one who just got it right. Null while the
 * floor is open: anyone may buzz, nobody got it, or the game is paused.
 */
export function floorOwner(view: ViewCommon): PlayerId | null {
  if (view.paused) return null;
  switch (view.phase) {
    case "roundIntro":
    case "board":
      return view.controllerId;
    case "clue":
      if (view.clue?.stage === "wager") return view.controllerId;
      if (view.clue?.stage === "answering") return view.clue.answeringPlayerId;
      return solverOf(view.clue);
    case "final":
      return view.final?.stage === "judging" ? view.final.nextResponderId : null;
    default:
      return null;
  }
}
