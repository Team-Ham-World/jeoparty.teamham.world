"use client";

import { useRef, useState } from "react";
import type { CommandOutcome } from "@/features/network/connection";

/** Holding an arrow key runs through a menu many times a second, and the server hangs up on a flood. */
export const MIN_GAP_MS = 200;

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * For something that applies as the host changes it, without a Save button.
 * `choice` is what to show instead of what the server has: the newest choice,
 * right away, until the server's view has it too or the server refuses it.
 * Each one is sent once the one before it has been answered.
 */
export function useLiveChoice<T>(
  /** Of the view that says what the server has. */
  revision: number,
  send: (choice: T) => Promise<CommandOutcome | null>,
  /** Two choices as one, while the first is still on its way. Usually the newer one replaces it. */
  combine: (older: T, newer: T) => T = (_, newer) => newer,
) {
  // `until`: the first revision that has it. Not known (Infinity) before the server has answered.
  const [choice, setChoice] = useState<{ value: T; until: number } | null>(null);
  const unsent = useRef<{ value: T } | null>(null);
  const sending = useRef<Promise<void> | null>(null);
  const isWaiting = choice !== null && revision < choice.until;

  function choose(value: T) {
    setChoice((last) => ({
      value: last && revision < last.until ? combine(last.value, value) : value,
      until: Infinity,
    }));
    unsent.current = { value: unsent.current ? combine(unsent.current.value, value) : value };
    sending.current ??= sendAll(); // Already running? Then it sends this one next.
  }

  async function sendAll() {
    let outcome: CommandOutcome | null = null;
    while (unsent.current) {
      const next = unsent.current.value;
      unsent.current = null;
      [outcome] = await Promise.all([send(next), pause(MIN_GAP_MS)]);
    }
    sending.current = null;
    const until = outcome?.ok ? outcome.revision : 0;
    setChoice((last) => last && { ...last, until });
  }

  return {
    choice: isWaiting ? choice.value : null,
    isWaiting,
    choose,
    /** Resolves when the server has answered everything chosen so far. */
    settled: async () => {
      await sending.current;
    },
  };
}
