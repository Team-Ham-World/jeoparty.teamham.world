// @vitest-environment jsdom
import { act, renderHook, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { CommandOutcome } from "@/features/network/connection";
import type { ClientCommand } from "@/features/network/protocol";
import { mockConnection } from "@/features/preview/mock-connection";
import { ToastProvider } from "./toasts";
import { useCommand } from "./use-command";

/** A server that answers when the test says so, in the order it was asked. */
function setup(status: "live" | "reconnecting" = "live") {
  const answers: PromiseWithResolvers<CommandOutcome>[] = [];
  const send = vi.fn<(cmd: ClientCommand) => Promise<CommandOutcome>>(() => {
    const answer = Promise.withResolvers<CommandOutcome>();
    answers.push(answer);
    return answer.promise;
  });
  const connection = { ...mockConnection({ revision: 0 }, { status }), send };
  const { result } = renderHook(() => useCommand(connection), { wrapper: ToastProvider });
  return { command: result, send, answers };
}

const started: CommandOutcome = { ok: true, revision: 1 };

describe("useCommand", () => {
  it("ignores a second command while one is on its way, like a double click", async () => {
    const { command, send, answers } = setup();
    let second: unknown;
    await act(async () => {
      void command.current.run({ type: "startGame" });
      second = await command.current.run({ type: "startGame" });
    });
    expect(second).toBeNull();
    expect(send).toHaveBeenCalledTimes(1);
    expect(command.current.pending).toBe("startGame");

    await act(async () => answers[0].resolve(started));
    expect(command.current.pending).toBeNull();
  });

  it.each([
    ["was answered", (answer: PromiseWithResolvers<CommandOutcome>) => answer.resolve(started)],
    ["failed", (answer: PromiseWithResolvers<CommandOutcome>) => answer.reject(new Error("Gone"))],
  ])("sends a waiting command once the one before it %s", async (_how, finish) => {
    const { command, send, answers } = setup();
    await act(async () => {
      void command.current.run({ type: "choosePack", packId: "one" });
      void command.current.run({ type: "choosePack", packId: "two" }, { wait: true });
    });
    expect(send).toHaveBeenCalledTimes(1);

    await act(async () => finish(answers[0]));
    expect(send).toHaveBeenLastCalledWith({ type: "choosePack", packId: "two" });
    expect(send).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["says so, because a dialog can still be open then", {}, 1],
    ["keeps quiet about what nobody asked for", { silent: true }, 0],
  ])("sends nothing without a connection, and %s", async (_what, options, messages) => {
    const { command, send } = setup("reconnecting");
    await act(async () => {
      expect(await command.current.run({ type: "endGame" }, options)).toBeNull();
    });
    expect(send).not.toHaveBeenCalled();
    expect(screen.queryAllByText(/^You’re offline/)).toHaveLength(messages);
  });
});
