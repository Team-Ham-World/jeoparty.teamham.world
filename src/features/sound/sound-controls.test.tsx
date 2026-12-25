// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DisplayView, GameEvent } from "@/features/engine/contract";
import { DisplayScreen } from "@/features/display/display-screen";
import { displayFixture, FIXTURE_NOW, SIX_PLAYERS, type SpecId } from "@/features/preview/fixtures";
import { mockConnection } from "@/features/preview/mock-connection";
import { cueFor, finalTiming } from "./cues";

// Keep Web Audio's clock separate from both the server and the device clock.
// Carry the requested filename through decoding to see exactly what starts.
const start = vi.fn();
const stop = vi.fn();
const close = vi.fn();
const resume = vi.fn(async () => {});
const request = vi.fn(async (url: string) => ({ ok: true, arrayBuffer: async () => url }));
let audioTime: number;
class Speakers {
  state = "running";
  onstatechange: (() => void) | null = null;
  changeState(state: string) {
    this.state = state;
    this.onstatechange?.();
  }
  get currentTime() {
    return audioTime;
  }
  resume = resume;
  close = close;
  async decodeAudioData(url: string) {
    return { url, duration: 45 };
  }
  createGain() {
    return {
      connect: vi.fn(),
      gain: {
        setValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
        cancelScheduledValues: vi.fn(),
        setTargetAtTime: vi.fn(),
      },
    };
  }
  createBufferSource() {
    return {
      buffer: { url: "" },
      playbackRate: { value: 1 },
      connect: (gain: GainNode) => gain,
      start(when: number, offset: number) {
        start(this.buffer.url, when, offset);
      },
      stop,
    };
  }
}

const audioContext = vi.fn(Speakers);

beforeEach(() => {
  audioTime = 10;
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(FIXTURE_NOW - 500);
  vi.stubGlobal("AudioContext", audioContext);
  vi.stubGlobal("fetch", request);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function tv(view: DisplayView, stale = false) {
  return (
    <DisplayScreen
      connection={mockConnection(view, {
        status: stale ? "reconnecting" : "live",
        clockOffsetMs: 500,
      })}
      joinUrl="https://quiz.example/r/BCDFG"
    />
  );
}

function next(spec: SpecId, revision: number, event?: GameEvent): DisplayView {
  const view = displayFixture(spec);
  return { ...view, revision, lastEvent: { revision, event: event ?? view.lastEvent!.event } };
}

function settings() {
  fireEvent.click(screen.getByRole("button", { name: /^Sound,/ }));
}

async function toggle(name: "Music" | "Sound effects") {
  await act(async () => {
    fireEvent.click(screen.getByRole("checkbox", { name }));
  });
}

describe("local sound", () => {
  it("loads only what was turned on, supports a sound check and closes on exit", async () => {
    const { unmount } = render(tv(displayFixture("lobby")));
    settings();
    expect(request).not.toHaveBeenCalled();
    expect(resume).not.toHaveBeenCalled();
    const test = screen.getByRole("button", { name: "Test buzzer" });
    expect(test).toBeDisabled();
    await toggle("Sound effects");
    expect(request.mock.calls.flat().join()).not.toContain("the-floor-is-yours");
    fireEvent.click(test);
    expect(start).toHaveBeenCalledWith("/audio/buzz.mp3", 10, 0);
    await toggle("Music");
    expect(start).toHaveBeenCalledWith("/audio/the-floor-is-yours.mp3", 10, 0);
    fireEvent.click(screen.getByRole("button", { name: "Mute all" }));
    expect(stop).toHaveBeenCalledTimes(2);
    expect(test).toBeDisabled();
    unmount();
    expect(close).toHaveBeenCalledOnce();
  });

  it("never repeats a buzz on a refresh, mute change, or reconnect", async () => {
    const { rerender } = render(tv(displayFixture("answering")));
    settings();
    await toggle("Sound effects");
    expect(start).not.toHaveBeenCalled();
    const accepted = next("answeringRace", 62);
    rerender(tv(accepted));
    rerender(tv({ ...accepted, revision: 63 }));
    await toggle("Sound effects");
    await toggle("Sound effects");
    rerender(tv(accepted, true));
    rerender(tv(next("judgedCorrect", 64)));
    expect(start.mock.calls).toEqual([["/audio/buzz.mp3", 10, 0]]);
    rerender(tv(next("wager", 65)));
    expect(start).toHaveBeenLastCalledWith("/audio/hot-ham.mp3", 10, 0);
  });

  it("waits for the light, cancels on pause and uses the new opening on resume", async () => {
    const { rerender } = render(tv(displayFixture("reading")));
    settings();
    await toggle("Sound effects");
    const opening = next("open", 61);
    opening.clue = { ...opening.clue!, opensAt: FIXTURE_NOW + 250 };
    rerender(tv(opening));
    expect(start).toHaveBeenCalledWith("/audio/open.mp3", 10.25, 0);
    rerender(tv(next("paused", 62, { kind: "paused", reason: "host" })));
    expect(stop).toHaveBeenCalledWith();
    rerender(tv(next("open", 63, { kind: "resumed" })));
    expect(start).toHaveBeenLastCalledWith("/audio/open.mp3", 10, 0);
  });

  it("resyncs final music after a disconnect and stops on early lock, even with no new event", async () => {
    const { rerender } = render(tv(displayFixture("board")));
    settings();
    await toggle("Music");
    const final = next("finalAnswering", 61);
    rerender(tv(final));
    expect(start).toHaveBeenLastCalledWith("/audio/the-floor-is-yours.mp3", 10, 11);
    rerender(tv({ ...final, revision: 62 }));
    expect(start).toHaveBeenCalledOnce();
    rerender(tv(final, true));
    expect(stop).toHaveBeenCalledOnce();
    vi.setSystemTime(Date.now() + 5000);
    rerender(tv(final));
    expect(start).toHaveBeenLastCalledWith("/audio/the-floor-is-yours.mp3", 10, 16);
    rerender(tv({ ...displayFixture("finalJudging"), revision: 63, lastEvent: final.lastEvent }));
    expect(stop).toHaveBeenCalledTimes(2);
    rerender(tv(next("results", 64)));
    expect(start).toHaveBeenLastCalledWith("/audio/results.mp3", 10, 0);
  });

  it("resumes an untimed final from the paused position and leaves effects off", async () => {
    const { rerender } = render(tv(displayFixture("board")));
    settings();
    await toggle("Music");
    const final = { ...next("finalAnswering", 61), timer: null };
    rerender(tv(final));
    expect(start).toHaveBeenLastCalledWith("/audio/the-floor-is-yours.mp3", 10, 0);
    audioTime = 17;
    rerender(tv({ ...final, paused: { reason: "host", since: FIXTURE_NOW } }));
    audioTime = 25;
    rerender(tv(final));
    expect(start).toHaveBeenLastCalledWith("/audio/the-floor-is-yours.mp3", 25, 7);
    rerender(tv(next("finalJudging", 62, { kind: "timerExpired", timer: "finalAnswer" })));
    expect(start).toHaveBeenCalledTimes(2);
    expect(stop).toHaveBeenCalledTimes(2);
  });

  it("keeps music playing if a sound effect is unavailable and retries that channel", async () => {
    render(tv(displayFixture("lobby")));
    settings();
    await toggle("Music");
    request.mockRejectedValueOnce(new Error("Network offline"));
    await toggle("Sound effects");
    expect(screen.getByText(/Couldn’t play sound/)).toBeVisible();
    expect(screen.getByRole("checkbox", { name: "Sound effects" })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Music" })).toBeChecked();
    await toggle("Sound effects");
    expect(screen.getByRole("button", { name: "Test buzzer" })).toBeEnabled();
    expect(start).toHaveBeenCalledOnce();
    expect(stop).not.toHaveBeenCalled();
  });

  it("leaves a finished lobby theme silent across repeated reconnects", async () => {
    const lobby = displayFixture("lobby");
    const { rerender } = render(tv(lobby));
    settings();
    await toggle("Music");
    audioTime += 46;
    rerender(tv(lobby, true));
    rerender(tv(lobby));
    rerender(tv(lobby, true));
    rerender(tv(lobby));
    expect(start).toHaveBeenCalledOnce();
  });

  it("recovers interrupted speakers and resyncs music to the remaining final time", async () => {
    render(tv(displayFixture("finalAnswering")));
    settings();
    await toggle("Music");
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    const speakers = audioContext.mock.instances[0];
    act(() => speakers.changeState("interrupted"));
    expect(stop).toHaveBeenCalledWith();
    vi.setSystemTime(Date.now() + 5000);
    fireEvent.click(screen.getByRole("button", { name: "Sound, interrupted" }));
    expect(resume).toHaveBeenCalledTimes(2);
    act(() => speakers.changeState("running"));
    expect(start).toHaveBeenLastCalledWith("/audio/the-floor-is-yours.mp3", 10, 16);
    expect(screen.getByRole("button", { name: "Sound, on" })).toBeVisible();
  });

  it("stays muted if switched off during loading", async () => {
    const ready = Promise.withResolvers<void>();
    resume.mockReturnValueOnce(ready.promise);
    render(tv(displayFixture("lobby")));
    settings();
    await toggle("Music");
    fireEvent.click(screen.getByRole("button", { name: "Mute all" }));
    await act(async () => ready.resolve());
    expect(start).not.toHaveBeenCalled();
    expect(screen.getByRole("checkbox", { name: "Music" })).not.toBeChecked();
  });

  it("ignores a late failure if music has been switched off and on again", async () => {
    const first = Promise.withResolvers<void>();
    const retry = Promise.withResolvers<void>();
    resume.mockReturnValueOnce(first.promise).mockReturnValueOnce(retry.promise);
    render(tv(displayFixture("lobby")));
    settings();
    await toggle("Music");
    await toggle("Music");
    await toggle("Music");
    await act(async () => first.reject(new Error("Output interrupted")));
    expect(screen.getByText("Loading…")).toBeVisible();
    await act(async () => retry.resolve());
    expect(start).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "Sound, on" })).toBeVisible();
  });

  it("recovers when an output device never starts, without disabling the game", async () => {
    resume.mockReturnValueOnce(new Promise(() => {}));
    render(tv(displayFixture("lobby")));
    settings();
    await toggle("Music");
    await act(() => vi.advanceTimersByTimeAsync(12_000));
    expect(screen.getByText(/Couldn’t play sound/)).toBeVisible();
    expect(start).not.toHaveBeenCalled();
    await toggle("Music");
    expect(start).toHaveBeenCalledOnce();
    expect(screen.getByLabelText(/Room code/)).toBeInTheDocument();
  });
});

it("gives each seat a distinct pitch that follows the player from join to buzz", () => {
  const view = displayFixture("sixLobby");
  const pitches = SIX_PLAYERS.map(({ id: playerId }) => {
    const join = cueFor({ kind: "playerJoined", playerId }, view);
    const buzz = cueFor({ kind: "buzzAccepted", playerId, clueId: "a" }, view);
    expect(join?.rate).toBe(buzz?.rate);
    return join?.rate;
  });
  expect(new Set(pitches).size).toBe(6);
  expect(cueFor({ kind: "playerJoined", playerId: "waiting" }, view)).toBeNull();
});

it("keeps the ending in time on default, long and short final clocks", () => {
  expect(finalTiming(45_000)).toEqual({ delay: 3, offset: 0 });
  expect(finalTiming(180_000)).toEqual({ delay: 138, offset: 0 });
  expect(finalTiming(10_000)).toEqual({ delay: 0, offset: 32 });
});
