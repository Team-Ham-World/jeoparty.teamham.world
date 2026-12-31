// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DisplayView, FinalView, GameEvent } from "@/features/engine/contract";
import {
  FIXTURE_NOW,
  SIX_PLAYERS,
  SPECS,
  displayFixture,
  displayOf,
  hostFixture,
  type SpecId,
} from "@/features/preview/fixtures";
import { mockConnection } from "@/features/preview/mock-connection";
import { DisplayScreen, shareOut } from "./display-screen";

const ids = Object.keys(SPECS) as SpecId[];

function privateStrings(id: SpecId): string[] {
  const host = hostFixture(id);
  const strings = [
    host.clue?.answer,
    host.final?.answer,
    ...(host.final?.responses.map((r) => r.answer) ?? []),
  ];
  if (host.clue?.stage === "wager")
    strings.push(host.clue.prompt, host.clue.picture?.src, host.clue.picture?.alt);
  if (host.final?.stage === "wagers")
    strings.push(host.final.prompt, host.final.picture?.src, host.final.picture?.alt);
  return strings.filter((s): s is string => typeof s === "string" && s.length > 0);
}

/** Undoes the curly quotes of big type, so a leak is found however it is drawn. */
const asTyped = (text: string) => text.replace(/[‘’]/g, "'").replace(/[“”]/g, '"');

/** The same strings, if the public view really contains them. */
function publicStrings(id: SpecId): string {
  return JSON.stringify(displayFixture(id));
}

describe("display announcements", () => {
  it("names a late joiner who is on the waiting list", () => {
    const joinUrl = "https://quiz.example/r/BCDFG";
    const base = displayFixture("board");
    const { rerender } = render(
      <DisplayScreen connection={mockConnection(base)} joinUrl={joinUrl} />,
    );
    const revision = base.revision + 1;
    rerender(
      <DisplayScreen
        connection={mockConnection({
          ...base,
          revision,
          lastEvent: { revision, event: { kind: "playerJoined", playerId: "p-john" } },
        })}
        joinUrl={joinUrl}
      />,
    );
    expect(screen.getByText("John joined.")).toBeInTheDocument();
  });
});

describe("a display without its room", () => {
  it("says to reload it when nobody gave a reason, as after an update of the app", () => {
    render(
      <DisplayScreen
        connection={mockConnection(displayFixture("board"), { status: "closed" })}
        joinUrl="https://quiz.example/r/BCDFG"
      />,
    );
    expect(screen.getByRole("heading", { name: "Disconnected" })).toBeVisible();
    expect(screen.getByRole("main")).toHaveTextContent(/Reload it, or ask the host for a new link/);
  });
});

describe("display privacy", () => {
  it.each(ids)("%s: renders no answer or hidden prompt the display view doesn't contain", (id) => {
    const { container } = render(
      <DisplayScreen
        connection={mockConnection(displayFixture(id))}
        joinUrl="https://quiz.example/r/BCDFG"
      />,
    );
    const text = asTyped(container.textContent ?? "");
    const html = asTyped(container.innerHTML);
    const visible = publicStrings(id);
    for (const secret of privateStrings(id)) {
      if (visible.includes(JSON.stringify(secret))) continue; // the view made it public
      expect(text).not.toContain(asTyped(secret));
      expect(html).not.toContain(asTyped(secret));
    }
  });

  it("hides a wager clue's picture with its prompt until the wager is in", () => {
    const { container } = render(
      <DisplayScreen
        connection={mockConnection(displayFixture("pictureWager"))}
        joinUrl="https://quiz.example/r/BCDFG"
      />,
    );
    expect(container.querySelector("img")).toBeNull();
    expect(container.innerHTML).not.toContain("/preview/picture.svg");
  });

  it("shows the answer once the view reveals it", () => {
    render(
      <DisplayScreen
        connection={mockConnection(displayFixture("revealed"))}
        joinUrl="https://quiz.example/r/BCDFG"
      />,
    );
    expect(screen.getByRole("heading", { name: "What is Lynx?" })).toBeVisible();
  });

  it("only controls local sound and never sends game commands", () => {
    const onSend = vi.fn();
    const { container } = render(
      <DisplayScreen
        connection={mockConnection(displayFixture("board"), { onSend })}
        joinUrl="https://quiz.example/r/BCDFG"
      />,
    );
    const sound = screen.getByRole("button", { name: "Sound, off" });
    expect([...container.querySelectorAll("button, input, select, textarea")]).toEqual([sound]);
    fireEvent.click(sound);
    fireEvent.change(screen.getByRole("slider", { name: "Volume" }), { target: { value: "40" } });
    fireEvent.click(screen.getByRole("button", { name: "Mute all" }));
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(onSend).not.toHaveBeenCalled();
  });

  it("shows join instructions with the room code in the lobby", () => {
    render(
      <DisplayScreen
        connection={mockConnection(displayFixture("lobby"))}
        joinUrl="https://quiz.example/r/BCDFG"
      />,
    );
    expect(screen.getByLabelText("Room code B C D F G")).toBeVisible();
    expect(screen.getByRole("img", { name: /join room BCDFG/ })).toBeVisible();
  });
});

const JOIN_URL = "https://quiz.example/r/BCDFG";

/** With the clock at the moment the fixtures were "taken", so timers are still running. */
function renderView(view: DisplayView) {
  const connection = mockConnection(view, { clockOffsetMs: FIXTURE_NOW - Date.now() });
  return render(<DisplayScreen connection={connection} joinUrl={JOIN_URL} />);
}

/** The same screen a moment later, with something new having happened. */
function thenShow(
  rerender: ReturnType<typeof render>["rerender"],
  view: DisplayView,
  revision: number,
  event: GameEvent,
) {
  const next = { ...view, revision, lastEvent: { revision, event } };
  rerender(<DisplayScreen connection={mockConnection(next)} joinUrl={JOIN_URL} />);
}

/** The final round with `count` judged responses (alternately right and wrong). */
function finalWith(stage: "judging" | "done", count: number): DisplayView {
  const base = displayFixture(stage === "done" ? "finalDone" : "finalJudging");
  const players = SIX_PLAYERS.slice(0, count);
  const final: FinalView = {
    ...base.final!,
    eligiblePlayerIds: players.map((p) => p.id),
    responses: players.map((p, i) => ({
      playerId: p.id,
      status: "judged",
      answer: `answer ${i}`,
      wager: 200,
      correct: i % 2 === 0,
      delta: i % 2 === 0 ? 200 : -200,
    })),
  };
  return { ...base, players, final };
}

/** Whose color fills the screen (a seat number), or null while the floor is open. */
function floorSeat(container: HTMLElement): string | null {
  return container.querySelector(".tv-floor:not([aria-hidden])")!.getAttribute("data-seat");
}

describe("who has the floor", () => {
  const cases: { id: SpecId; seat: string | null; who: string }[] = [
    { id: "board", seat: "1", who: "the player picking" },
    { id: "wager", seat: "1", who: "the player wagering" },
    { id: "answering", seat: "2", who: "the player who buzzed in" },
    { id: "judgedCorrect", seat: "2", who: "the player who got it right" },
    { id: "revealed", seat: null, who: "nobody, because nobody got it" },
    { id: "finalJudging", seat: "1", who: "the player being judged" },
    { id: "lobby", seat: null, who: "nobody" },
    { id: "reading", seat: null, who: "nobody" },
    { id: "open", seat: null, who: "nobody" },
    { id: "closed", seat: null, who: "nobody, after a miss" },
    { id: "finalAnswering", seat: null, who: "nobody" },
    { id: "paused", seat: null, who: "nobody" },
  ];
  it.each(cases)("$id: seat $seat, $who", ({ id, seat }) => {
    const { container } = renderView(displayFixture(id));
    expect(floorSeat(container)).toBe(seat);
    const lit = container.querySelector(".tv-score--lit");
    expect(lit?.getAttribute("data-seat") ?? null).toBe(seat);
  });

  it("gives the TV and the score tab the same color for a player", () => {
    const { container } = renderView(displayFixture("answeringRace"));
    const lit = container.querySelector(".tv-score--lit")!;
    expect(lit).toHaveTextContent("Medchu");
    expect(lit.getAttribute("data-seat")).toBe(floorSeat(container));
  });

  /** Shows one view after another, and returns the floors that are on screen just after. */
  function changeOver(from: DisplayView, ...next: DisplayView[]) {
    const { container, rerender } = renderView(from);
    next.forEach((view, index) => {
      const connection = mockConnection({ ...view, revision: from.revision + 1 + index });
      rerender(<DisplayScreen connection={connection} joinUrl={JOIN_URL} />);
    });
    return { floors: () => [...container.querySelectorAll<HTMLElement>(".tv-floor")] };
  }

  describe("while it changes hands", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it("keeps the old screen under a new color until it is covered", () => {
      const open = displayFixture("open");
      const { floors } = changeOver(open, displayFixture("answering"));
      // The new screen comes first, so a browser looking up an id finds that one.
      const [now, leaving, ...rest] = floors();
      expect(rest).toEqual([]);
      expect(now).toHaveAttribute("data-seat", "2");
      expect(now).toHaveClass("tv-floor--flood");
      expect(now).toHaveTextContent("Buzzed in first");
      expect(leaving).toHaveAttribute("aria-hidden");
      expect(leaving.querySelector(".tv-prompt")).toHaveTextContent(open.clue!.prompt!);

      act(() => void vi.advanceTimersByTime(700));
      expect(floors()).toEqual([now]);
    });

    it("drains the old color off the new screen", () => {
      const { floors } = changeOver(displayFixture("answering"), displayFixture("closed"));
      const [now, leaving] = floors();
      expect(now).not.toHaveAttribute("data-seat");
      expect(now.querySelector(".tv-prompt")).toBeInTheDocument();
      expect(leaving).toHaveClass("tv-floor--drain");
      expect(leaving).toHaveAttribute("data-seat", "2");
      expect(leaving).toHaveAttribute("aria-hidden");
      expect(leaving).toHaveTextContent("Buzzed in first");

      act(() => void vi.advanceTimersByTime(700));
      expect(floors()).toEqual([now]);
    });

    it("drops the old screen at once when people can buzz, so it never covers the clue", () => {
      const [answering, closed, open] = [
        displayFixture("answering"),
        displayFixture("closed"),
        displayFixture("open"),
      ];
      expect(changeOver(answering, open).floors()).toHaveLength(1);
      // Also if it was still on its way out.
      expect(changeOver(answering, closed, open).floors()).toHaveLength(1);
    });
  });
});

describe("what happened before the TV was watching", () => {
  const isStill = (container: HTMLElement) =>
    container.querySelector(".tv")!.classList.contains("is-still");
  const screenFor = (view: DisplayView, status: "live" | "reconnecting" = "live") => (
    <DisplayScreen connection={mockConnection(view, { status })} joinUrl={JOIN_URL} />
  );
  const answering = displayFixture("answering");
  const buzz: GameEvent = {
    kind: "buzzAccepted",
    clueId: answering.clue!.clueId,
    playerId: "p-medchu",
  };

  it("is simply there; only news moves", () => {
    const { container, rerender } = render(screenFor(displayFixture("open")));
    expect(isStill(container)).toBe(true);
    thenShow(rerender, answering, 90, buzz);
    expect(isStill(container)).toBe(false);
  });

  it("is simply there after a lost connection too", () => {
    const { container, rerender } = render(screenFor(displayFixture("open")));
    rerender(screenFor(displayFixture("open"), "reconnecting"));
    thenShow(rerender, answering, 90, buzz);
    expect(isStill(container)).toBe(true);
  });

  it("doesn't hold back the lobby, whenever the TV is turned on", () => {
    expect(isStill(render(screenFor(displayFixture("lobby"))).container)).toBe(false);
  });
});

describe("an answer that is out", () => {
  it("shows with the verdict as soon as somebody gets it right", () => {
    const { container, rerender } = renderView(displayFixture("answering"));
    const { answer, prompt } = displayFixture("judgedCorrect").clue!;
    expect(container).not.toHaveTextContent(answer!);
    const judged = displayFixture("judgedCorrect");
    thenShow(rerender, judged, 90, judged.lastEvent!.event);
    expect(screen.getByRole("heading", { name: answer! })).toBeVisible();
    expect(container.querySelector(".tv-moment__note")).toHaveTextContent(
      "Correct! Medchu picks next.",
    );
    expect(container.querySelector(".tv-moment__number")).toHaveTextContent("+600");
    expect(container.querySelector(".tv-moment__recap")).toHaveTextContent(prompt!);
  });

  it("doesn't say who picks next when it was the last clue", () => {
    const { board, ...view } = displayFixture("judgedCorrect");
    const played = board!.categories.map((category) => ({
      ...category,
      cells: category.cells.map((cell) =>
        cell.state === "available" ? { ...cell, state: "completed" as const } : cell,
      ),
    }));
    const { container } = renderView({ ...view, board: { ...board!, categories: played } });
    expect(container.querySelector(".tv-moment__note")).toHaveTextContent(
      "Correct! Medchu got it.",
    );
  });

  it("says so when nobody got it", () => {
    const { container } = renderView(displayFixture("revealed"));
    expect(container.querySelector(".tv-moment__note")).toHaveTextContent(
      "Nobody got this one. Ivvy picks next.",
    );
    expect(container.querySelector(".tv-moment__number")).toBeNull();
  });
});

describe("verdicts", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("holds a miss on screen in the player's color, then opens the floor again", () => {
    const { container, rerender } = renderView(displayFixture("open"));
    thenShow(rerender, displayFixture("closed"), 90, {
      kind: "judged",
      clueId: "clue-0-3-2",
      playerId: "p-scarlet",
      correct: false,
      delta: -600,
    });
    expect(screen.getByRole("heading", { name: "Incorrect" })).toBeVisible();
    expect(container.querySelector(".tv-judged")).toHaveTextContent("−600");
    expect(floorSeat(container)).toBe("3");

    act(() => void vi.advanceTimersByTime(2500));
    expect(screen.queryByRole("heading", { name: "Incorrect" })).toBeNull();
    expect(floorSeat(container)).toBeNull();
    expect(container.querySelector(".tv-cue")).toHaveTextContent("Scarlet missed it");
  });

  it("holds each final verdict before the next answer comes up", () => {
    const { container, rerender } = renderView(displayFixture("finalJudging"));
    thenShow(rerender, displayFixture("finalJudging"), 90, {
      kind: "finalJudged",
      playerId: "p-medchu",
      correct: true,
      delta: 800,
    });
    expect(screen.getByRole("heading", { name: "Correct!" })).toBeVisible();
    expect(floorSeat(container)).toBe("2");
    act(() => void vi.advanceTimersByTime(2500));
    expect(floorSeat(container)).toBe("1");
  });

  it("doesn't replay an old verdict when the TV is opened late", () => {
    renderView(displayFixture("closed"));
    expect(screen.queryByRole("heading", { name: "Incorrect" })).toBeNull();
  });
});

describe("a TV without a connection", () => {
  const screenFor = (view: DisplayView, status: "live" | "reconnecting") => (
    <DisplayScreen
      connection={mockConnection(view, { status, clockOffsetMs: FIXTURE_NOW - Date.now() })}
      joinUrl={JOIN_URL}
    />
  );

  it("doesn't say that anyone can buzz now, or how long they still have", async () => {
    const open = displayFixture("open");
    const { container, rerender } = render(screenFor(open, "live"));
    expect(await screen.findByText("Buzz now!")).toBeVisible();
    expect(screen.getByRole("timer")).toBeVisible();

    rerender(screenFor(open, "reconnecting"));
    expect(screen.queryByText("Buzz now!")).toBeNull();
    expect(screen.queryByRole("timer")).toBeNull();
    expect(screen.getByText("Watch your phone for the light.")).toBeVisible();
    expect(screen.getByText(/this screen may be behind/)).toBeVisible();
    for (const tab of container.querySelectorAll<HTMLElement>(".tv-score"))
      expect(tab.style.getPropertyValue("--up")).toBe("0");
  });

  it("doesn't play a verdict it missed once it is back", () => {
    const open = displayFixture("open");
    const { container, rerender } = render(screenFor(open, "live"));
    rerender(screenFor(open, "reconnecting"));
    const closed = displayFixture("closed");
    const revision = open.revision + 4;
    rerender(
      screenFor({ ...closed, revision, lastEvent: { ...closed.lastEvent!, revision } }, "live"),
    );
    expect(screen.queryByRole("heading", { name: "Incorrect" })).toBeNull();
    expect(container.querySelector(".tv-cue")).toHaveTextContent("Scarlet missed it");
  });
});

describe("display pictures", () => {
  const alt = hostFixture("pictureReading").clue!.picture!.alt;
  const src = hostFixture("pictureReading").clue!.picture!.src;

  it("shows the picture beside the prompt, with its description only as alt text", () => {
    const view = displayFixture("pictureReading");
    const { container } = renderView(view);
    const picture = screen.getByRole("img", { name: alt });
    expect(picture).toHaveAttribute("src", src);
    expect(picture.closest(".tv-question--picture")).toHaveTextContent(view.clue!.prompt!);
    expect(container.textContent).not.toContain(alt);
  });

  it("shows the final clue's picture while players answer, and leaves it out of the recap", () => {
    renderView(displayFixture("pictureFinal"));
    expect(screen.getByRole("img", { name: alt })).toHaveAttribute("src", src);

    const { container } = renderView(
      displayOf({
        ...SPECS.pictureFinal,
        final: { ...SPECS.pictureFinal.final, stage: "judging" },
      }),
    );
    expect(container.querySelector(".tv-moment__recap")).toBeInTheDocument();
    expect(container.querySelector("img")).toBeNull();
  });
});

describe("the score strip", () => {
  const tabs = (container: HTMLElement) =>
    [...container.querySelectorAll<HTMLElement>(".tv-scores li")].map((tab) => ({
      name: tab.querySelector(".tv-score__name")?.textContent,
      isUp: Number(tab.style.getPropertyValue("--up")) > 0,
      isOut: tab.classList.contains("tv-score--out"),
      tag: tab.querySelector(".tv-score__tag")?.textContent,
    }));

  it("stands up the tabs of everyone who can buzz, and says why the rest can't", async () => {
    const { container } = renderView(displayFixture("open"));
    await waitFor(() => expect(tabs(container)[0].isUp).toBe(true));
    expect(tabs(container)).toEqual([
      { name: "Ivvy", isUp: true, isOut: false },
      { name: "Medchu", isUp: true, isOut: false },
      { name: "Scarlet", isUp: true, isOut: false },
      { name: "Maximilian Featherstonehaugh III", isUp: false, isOut: true, tag: "Away" },
    ]);
    const closed = renderView(displayFixture("closed")).container;
    expect(tabs(closed)[2]).toEqual({
      name: "Scarlet",
      isUp: false,
      isOut: true,
      tag: "Locked out",
    });
  });

  it("stands up a tab when that player's final wager or answer is in", () => {
    const wagers = displayFixture("finalWagers");
    const { container } = renderView(wagers);
    const upNames = tabs(container)
      .filter((tab) => tab.isUp)
      .map((tab) => tab.name);
    const inNames = wagers.players
      .filter((p) => wagers.final!.wagerSubmittedIds.includes(p.id))
      .map((p) => p.name);
    expect(upNames).toEqual(inNames);
    expect(tabs(container)[2]).toMatchObject({ name: "Scarlet", tag: "Sitting out" });
  });

  it("says who picks, with another word after a short name to fill the line", () => {
    const base = displayFixture("board");
    const headline = (name: string) => {
      const players = base.players.map((p) => (p.id === base.controllerId ? { ...p, name } : p));
      const { container } = renderView({ ...base, players });
      return container.querySelector(".tv-board__picks")!.textContent;
    };
    expect(headline("Ivvy")).toBe("Ivvy picks a clue");
    expect(headline("Bartholomew")).toBe("Bartholomew picks");
  });

  it("puts names above scores once they wouldn't fit beside them", () => {
    const isDense = (names: string[]) => {
      const base = displayFixture("board");
      const players = names.map((name, i) => ({ ...SIX_PLAYERS[i], name }));
      const { container } = renderView({ ...base, players });
      return container.querySelector(".tv")!.classList.contains("tv--dense");
    };
    expect(isDense(["Ivvy", "Medchu", "Scarlet", "Bo"])).toBe(false);
    expect(isDense(["Ivvy", "Medchu", "Scarlet", "Maximilian Featherstonehaugh III"])).toBe(true);
    expect(isDense(["Ivvy", "Maximilian Featherstonehaugh III"])).toBe(false);
    expect(isDense(["Ivvy", "Medchu", "Scarlet", "Bo", "Jo"])).toBe(true);
  });

  it("keeps six long names whole", () => {
    const { container } = renderView(displayFixture("sixBoard"));
    expect(tabs(container).map((tab) => tab.name)).toEqual(SIX_PLAYERS.map((p) => p.name));
  });

  it.each([2, 3, 4, 5, 6])("shows %i final answers and verdicts, each in its own tab", (count) => {
    const { container } = renderView(finalWith("done", count));
    const items = [...container.querySelectorAll(".tv-scores li")];
    expect(items).toHaveLength(count);
    items.forEach((item, i) => {
      expect(item.querySelector(".tv-response__said")).toHaveTextContent(`“answer ${i}”`);
      expect(item.querySelector(".tv-response__result")).toHaveTextContent(
        i % 2 === 0 ? "Correct +200" : "Incorrect −200",
      );
    });
    expect(container.querySelector(".tv-answer")).toHaveTextContent("What is Deep Blue?");
  });

  it("shows six seats in the lobby, so the room can see who is missing", () => {
    renderView(displayFixture("lobby"));
    const seats = screen.getByRole("contentinfo", { name: "4 players in" });
    const items = within(seats).getAllByRole("listitem");
    expect(items).toHaveLength(6);
    expect(items[0]).toHaveTextContent("Ivvy");
    expect(items[5]).toHaveTextContent("Open seat");
  });
});

describe("display details", () => {
  it.each(["answering", "wagerAnswering"] as const)(
    "%s: says that the time is up until the host has judged",
    (id) => {
      const view = displayFixture(id);
      // What the server sends once the time has run out: no timer, and a marked attempt.
      const attempts = view.clue!.attempts.map((attempt) =>
        attempt.result === "pending" ? { ...attempt, timedOut: true } : attempt,
      );
      renderView({ ...view, timer: null, clue: { ...view.clue!, attempts } });
      expect(screen.getByText("Time’s up")).toBeVisible();
    },
  );

  it("shows the stake of a wager clue where the value goes", () => {
    const { container } = renderView(displayFixture("wagerAnswering"));
    expect(container.querySelector(".tv-clue__value")).toHaveTextContent("Wager 1,000");
  });

  it("says who buzzed in and by how much", () => {
    const { container } = renderView(displayFixture("answeringRace"));
    expect(screen.getByRole("heading", { name: "Medchu" })).toBeVisible();
    expect(container.querySelector(".tv-margin")).toHaveTextContent("Buzzed in, first by 0.04 s");
  });

  it("says 'by a hair' for a near tie, and no margin with a single contender", () => {
    expect(
      renderView(displayFixture("answeringRaceClose")).container.querySelector(".tv-margin"),
    ).toHaveTextContent("first by a hair");
    expect(
      renderView(displayFixture("answering")).container.querySelector(".tv-margin"),
    ).toHaveTextContent(/^Buzzed in first$/);
  });

  it("tells the room in the lobby when fair buzzing is on", () => {
    const lobby = displayFixture("lobby");
    expect(renderView(lobby).container.querySelector(".tv-head")).toHaveTextContent(
      "Fair buzzing on · fastest reaction wins",
    );
    const off = { ...lobby, buzzing: { fairBuzzing: false, falseStartLockout: true } };
    expect(renderView(off).container.querySelector(".tv-head")).not.toHaveTextContent(
      "Fair buzzing",
    );
  });

  it("never shows pings, even if a connection carried them", () => {
    for (const id of ["lobby", "board", "answeringRace"] as const) {
      const { container, unmount } = render(
        <DisplayScreen
          connection={mockConnection(displayFixture(id), { pings: { "p-ivvy": 38 } })}
          joinUrl={JOIN_URL}
        />,
      );
      expect(container).not.toHaveTextContent(/\b38 ms|\bping\b/i);
      unmount();
    }
  });

  it("keeps the join address in the header, except in the lobby where it is the main thing", () => {
    expect(
      renderView(displayFixture("lobby")).container.querySelector(".tv-head"),
    ).not.toHaveTextContent("Join at");
    expect(
      renderView(displayFixture("board")).container.querySelector(".tv-head"),
    ).toHaveTextContent("Join at quiz.example/r/BCDFG");
  });
});

describe("results", () => {
  it("lists everyone by rank in their own color and names the winners", () => {
    const { container } = renderView(displayFixture("results"));
    expect(
      screen.getByRole("heading", {
        name: "Shared win: Medchu and Maximilian Featherstonehaugh III",
      }),
    ).toBeInTheDocument();
    const rows = [...container.querySelectorAll(".tv-share")];
    expect(rows.map((row) => row.getAttribute("data-seat"))).toEqual(["2", "4", "1", "3"]);
    expect(rows[0]).toHaveTextContent("Medchu Shared win2,400");
    expect(rows[2]).toHaveTextContent("Ivvy 3rd1,600");
  });

  it("never makes a name larger than the winner's, also after a corrected score", () => {
    // Just enough layout to fit names: every letter is as wide as the next, on one line.
    const style = document.createElement("style");
    style.textContent = ".fit { font-size: 400px; padding: 0px; }";
    document.head.append(style);
    const box = HTMLElement.prototype;
    vi.spyOn(box, "clientWidth", "get").mockReturnValue(800);
    vi.spyOn(box, "clientHeight", "get").mockReturnValue(300);
    vi.spyOn(box, "offsetWidth", "get").mockImplementation(function (this: HTMLElement) {
      return this.textContent.length * 200;
    });
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);

    const view = displayFixture("sixResults");
    const { container, rerender } = renderView(view);
    const most = () =>
      parseFloat(container.querySelector("ol")!.style.getPropertyValue("--most") || "0");
    const longName = most();
    expect(longName).toBeGreaterThan(0);

    const winner = view.players.find((player) => player.name === "Medchu")!;
    const results = { ...view.results!, winnerIds: [winner.id] };
    const event: GameEvent = { kind: "scoreAdjusted", playerId: winner.id, delta: 9000 };
    thenShow(rerender, { ...view, results }, 90, event);
    expect(most()).toBeGreaterThan(longName);

    vi.restoreAllMocks();
    style.remove();
  });

  it("shares out the wall by score", () => {
    expect(shareOut([600, 200, 200])).toEqual([0.6, 0.2, 0.2]);
  });

  it("keeps a readable band for low, zero and negative scores", () => {
    const shares = shareOut([12_400, 8_800, 1_200, 600, 0, -600]);
    expect(shares.reduce((sum, share) => sum + share, 0)).toBeCloseTo(1);
    expect(shares.slice(2)).toEqual([0.11, 0.11, 0.11, 0.11]);
    expect(shares[0] / shares[1]).toBeCloseTo(12_400 / 8_800);
  });

  it("gives everyone the same when nobody scored", () => {
    expect(shareOut([0, -200])).toEqual([0.5, 0.5]);
  });
});
