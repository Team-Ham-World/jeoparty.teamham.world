// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CommandOutcome } from "@/features/network/connection";
import { MIN_GAP_MS, useLiveChoice } from "./use-live-choice";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

/** The server has "a" at revision 1, and answers when the test says so. */
function setup(combine?: (older: string, newer: string) => string) {
  const answers: ((outcome: CommandOutcome | null) => void)[] = [];
  const send = vi.fn<(choice: string) => Promise<CommandOutcome | null>>(
    () =>
      new Promise((resolve) => {
        answers.push(resolve);
      }),
  );
  const { result, rerender } = renderHook(
    ({ saved, revision }) => {
      const live = useLiveChoice(revision, send, combine);
      return { ...live, value: live.choice ?? saved };
    },
    { initialProps: { saved: "a", revision: 1 } },
  );
  return {
    shown: () => [result.current.value, result.current.isWaiting],
    choose: (value: string) => act(async () => void result.current.choose(value)),
    /** Answers the last send, `after` which the next one can have gone out. */
    answer: async (outcome: CommandOutcome | null, after = MIN_GAP_MS) => {
      await act(async () => answers.at(-1)!(outcome));
      await wait(after);
    },
    newView: rerender,
    sent: () => send.mock.calls.map(([choice]) => choice),
  };
}

describe("useLiveChoice", () => {
  it("shows the choice at once, and until the server's view has it", async () => {
    const live = setup();
    await live.choose("b");
    expect(live.sent()).toEqual(["b"]);
    expect(live.shown()).toEqual(["b", true]);

    // The answer comes just before the view does, and must not bring "a" back for a moment.
    await live.answer({ ok: true, revision: 3 });
    expect(live.shown()).toEqual(["b", true]);
    live.newView({ saved: "a", revision: 2 }); // somebody joined meanwhile
    expect(live.shown()).toEqual(["b", true]);
    live.newView({ saved: "b", revision: 3 });
    expect(live.shown()).toEqual(["b", false]);

    live.newView({ saved: "c", revision: 4 });
    expect(live.shown()).toEqual(["c", false]);
  });

  it.each([
    ["refuses", { ok: false, error: "invalidSettings", message: "No." } satisfies CommandOutcome],
    ["never got it", null],
  ])("goes back to what the server has when it %s", async (_what, outcome) => {
    const live = setup();
    await live.choose("b");
    await live.answer(outcome);
    expect(live.shown()).toEqual(["a", false]);
  });

  it("sends the newest choice after the one on its way, and skips those in between", async () => {
    const live = setup();
    await live.choose("b");
    await live.choose("c");
    await live.choose("d");
    expect(live.sent()).toEqual(["b"]);
    expect(live.shown()).toEqual(["d", true]);

    await live.answer({ ok: true, revision: 2 });
    live.newView({ saved: "b", revision: 2 });
    expect(live.sent()).toEqual(["b", "d"]);
    expect(live.shown()).toEqual(["d", true]);

    await live.answer({ ok: true, revision: 3 });
    live.newView({ saved: "d", revision: 3 });
    expect(live.shown()).toEqual(["d", false]);
  });

  it("can put choices together, and sends each part once", async () => {
    const live = setup((older, newer) => older + newer);
    await live.choose("b");
    await live.choose("c");
    await live.choose("d");
    expect(live.shown()).toEqual(["bcd", true]);
    await live.answer({ ok: true, revision: 2 });
    live.newView({ saved: "ab", revision: 2 });
    expect(live.sent()).toEqual(["b", "cd"]);
    expect(live.shown()).toEqual(["bcd", true]);

    await live.answer({ ok: true, revision: 3 });
    live.newView({ saved: "abcd", revision: 3 });
    expect(live.shown()).toEqual(["abcd", false]);
    // The next one has nothing to do with those: the server has them.
    await live.choose("e");
    expect(live.shown()).toEqual(["e", true]);
    expect(live.sent()).toEqual(["b", "cd", "e"]);
  });

  it("leaves time between two sends, however fast the server answers", async () => {
    const live = setup();
    await live.choose("b");
    await live.answer({ ok: true, revision: 2 }, MIN_GAP_MS - 1);
    await live.choose("c");
    expect(live.sent()).toEqual(["b"]);
    await wait(1);
    expect(live.sent()).toEqual(["b", "c"]);
  });
});
