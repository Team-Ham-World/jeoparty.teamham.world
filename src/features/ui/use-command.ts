"use client";

import { useCallback, useRef, useState } from "react";
import type { CommandOutcome, RoomConnection } from "@/features/network/connection";
import type { AckError, ClientCommand } from "@/features/network/protocol";
import { useToast } from "./toasts";

const OFFLINE = "You’re offline. Try again once the connection is back.";
const FALLBACK: Partial<Record<string, string>> = {
  offline: OFFLINE,
  timeout: "The server didn’t answer in time. Check the screen, then try again.",
  rateLimited: "Slow down a little and try again.",
};

export interface RunOptions {
  /** Rejections the screen already explains in place, so no toast is needed (e.g. a lost buzz race). */
  quiet?: readonly (AckError | "offline" | "timeout")[];
  /** Never show a toast for this command. For sends the person did not ask for. */
  silent?: boolean;
  /** Send it after the command that is on its way, instead of ignoring it like a double click. */
  wait?: boolean;
}

/**
 * Sends commands for a screen and turns rejections into a toast. `pending`
 * holds the command type in flight so its button can show a busy state and
 * ignore double clicks.
 */
export function useCommand<V>(connection: RoomConnection<V>) {
  const toast = useToast();
  const [pending, setPending] = useState<ClientCommand["type"] | null>(null);
  const inFlight = useRef<Promise<unknown> | null>(null);

  const run = useCallback(
    async (cmd: ClientCommand, options: RunOptions = {}): Promise<CommandOutcome | null> => {
      while (options.wait && inFlight.current) await inFlight.current.catch(() => {});
      if (inFlight.current) return null;
      if (connection.stale) {
        // Its button is off, but a dialog that was open before still takes its click.
        if (!options.silent) toast(OFFLINE);
        return null;
      }
      setPending(cmd.type);
      try {
        const sending = connection.send(cmd);
        inFlight.current = sending;
        const outcome = await sending;
        if (!outcome.ok && !options.silent && !options.quiet?.includes(outcome.error))
          toast(FALLBACK[outcome.error] ?? outcome.message);
        return outcome;
      } catch {
        if (!options.silent) toast("That didn’t send. Try again.");
        return null;
      } finally {
        inFlight.current = null;
        setPending(null);
      }
    },
    [connection, toast],
  );

  return { run, pending };
}
