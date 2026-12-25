// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { expect, it } from "vitest";
import type { ViewCommon } from "@/features/engine/contract";
import { SPECS, displayOf } from "@/features/preview/fixtures";
import { useFreshEvent } from "./use-fresh-event";

/** A view whose newest event is a verdict with this revision. */
function judgedAt(revision: number): ViewCommon {
  return {
    ...displayOf(SPECS.closed),
    revision,
    lastEvent: {
      revision,
      event: { kind: "judged", clueId: "c", playerId: "p-scarlet", correct: false, delta: -400 },
    },
  };
}

function watch() {
  const { result, rerender } = renderHook(
    ({ view, stale }: { view: ViewCommon | null; stale: boolean }) => useFreshEvent(view, stale),
    { initialProps: { view: null as ViewCommon | null, stale: true } },
  );
  return (view: ViewCommon | null, stale: boolean) => {
    rerender({ view, stale });
    return result.current?.revision ?? null;
  };
}

it("only counts what happens after the first view", () => {
  const see = watch();
  expect(see(judgedAt(5), false)).toBeNull();
  expect(see({ ...judgedAt(5), revision: 6 }, false)).toBeNull();
  expect(see(judgedAt(7), false)).toBe(7);
});

it("never replays what happened while the connection was gone", () => {
  const see = watch();
  see(judgedAt(5), false);
  expect(see(judgedAt(5), true)).toBeNull();
  expect(see(judgedAt(8), false)).toBeNull();
  expect(see(judgedAt(9), false)).toBe(9);
});

it("keeps an event that was already on screen when the connection went", () => {
  const see = watch();
  see(judgedAt(5), false);
  expect(see(judgedAt(6), false)).toBe(6);
  expect(see(judgedAt(6), true)).toBe(6);
});

it("counts nothing while a page opens without a connection", () => {
  const see = watch();
  expect(see(judgedAt(5), true)).toBeNull();
});
