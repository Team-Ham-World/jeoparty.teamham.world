"use client";

import { useEffect, useState } from "react";
import type { GameEvent } from "@/features/engine/contract";

export type Verdict = Extract<GameEvent, { kind: "judged" | "finalJudged" }>;

const VERDICT_MS = 2400;

/**
 * A verdict that has just been given, for as long as it holds the floor: the
 * player's color stays up with "Correct!" or "Incorrect" before the game moves
 * on. A right answer to a normal clue isn't included, because that player
 * keeps the floor anyway. Any newer event ends it early.
 */
export function useVerdict(fresh: { revision: number; event: GameEvent } | null): Verdict | null {
  const [seen, setSeen] = useState<number | null>(null);
  const event = fresh?.event;
  const verdict =
    event?.kind === "finalJudged" || (event?.kind === "judged" && !event.correct) ? event : null;
  const revision = verdict && fresh ? fresh.revision : null;
  useEffect(() => {
    if (revision === null) return;
    const timer = setTimeout(() => setSeen(revision), VERDICT_MS);
    return () => clearTimeout(timer);
  }, [revision]);
  return seen === revision ? null : verdict;
}
