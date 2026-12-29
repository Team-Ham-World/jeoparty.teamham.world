// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { HostView } from "@/features/engine/contract";
import type { ClientCommand } from "@/features/network/protocol";
import { FIXTURE_NOW, PACKS, PINGS_MIXED, hostFixture } from "@/features/preview/fixtures";
import { mockConnection } from "@/features/preview/mock-connection";
import { HostScreen } from "./host-screen";

function renderView(view: HostView, pings: Record<string, number | null> = {}) {
  const onSend = vi.fn<(cmd: ClientCommand) => void>();
  render(
    <HostScreen
      code="BCDFG"
      connection={mockConnection(view, { onSend, pings })}
      packs={PACKS}
      joinUrl="https://quiz.example/r/BCDFG"
      onCreateDisplayLink={async () => ({
        url: "https://quiz.example/display/BCDFG#key=k",
        linkNumber: 1,
      })}
    />,
  );
  return onSend;
}

const renderHost = (id: Parameters<typeof hostFixture>[0]) => renderView(hostFixture(id));

async function press(key: string) {
  await act(async () => {
    fireEvent.keyDown(window, { key });
  });
}

describe("host announcements", () => {
  it("names a late joiner who is on the waiting list", () => {
    const base = hostFixture("board");
    const props = {
      code: "BCDFG",
      packs: PACKS,
      joinUrl: "https://quiz.example/r/BCDFG",
      onCreateDisplayLink: async () => ({ url: "x", linkNumber: 1 }),
    };
    const { rerender } = render(<HostScreen {...props} connection={mockConnection(base)} />);
    const revision = base.revision + 1;
    rerender(
      <HostScreen
        {...props}
        connection={mockConnection({
          ...base,
          revision,
          lastEvent: { revision, event: { kind: "playerJoined", playerId: "p-john" } },
        })}
      />,
    );
    expect(screen.getByText("John joined.")).toBeInTheDocument();
    expect(screen.queryByText("A player who left joined.")).toBeNull();
  });
});

describe("host pings", () => {
  it("are beside the names in the score sidebar", () => {
    renderView(hostFixture("board"), PINGS_MIXED);
    const scores = screen.getByRole("complementary", { name: "Scores" });
    expect(within(scores).getByText("Ping 38 ms")).toBeInTheDocument();
    expect(within(scores).getByText("Ping 312 ms, slow")).toBeInTheDocument();
    expect(within(scores).getByText("Ping: measuring")).toBeInTheDocument();
  });
});

describe("host top bar", () => {
  it("says during a game when no big screen is connected", () => {
    const bar = () => within(screen.getByRole("banner"));
    const screenWith = (displays: number) => (
      <HostScreen
        code="BCDFG"
        connection={mockConnection(hostFixture("board"), { displays })}
        packs={PACKS}
        joinUrl="https://quiz.example/r/BCDFG"
        onCreateDisplayLink={async () => ({ url: "x", linkNumber: 1 })}
      />
    );
    const { rerender } = render(screenWith(1));
    expect(bar().getByRole("button", { name: "Big screen" })).toBeVisible();
    rerender(screenWith(0));
    expect(bar().getByRole("button", { name: "Big screen off" })).toBeVisible();
  });

  // Leaving mid-game pauses it for the whole room, so the logo isn't a link then.
  it.each([
    ["lobby", 1],
    ["results", 1],
    ["board", 0],
    ["answering", 0],
    ["finalWagers", 0],
    ["paused", 0],
  ] as const)("links the logo home in %s: %i link(s)", (id, links) => {
    renderHost(id);
    const topBar = document.querySelector<HTMLElement>(".host-top")!;
    expect(within(topBar).queryAllByRole("link")).toHaveLength(links);
  });

  it("says which round is on", () => {
    renderHost("board");
    expect(screen.getByText("Round 1 of 2")).toBeVisible();
  });

  it("names the round when the pack gives it its own title", () => {
    const view = hostFixture("board");
    renderView({ ...view, round: { index: 1, total: 2, title: "Lightning" } });
    expect(screen.getByText("Lightning · 2 of 2")).toBeVisible();
  });
});

describe("a host without a connection", () => {
  it("sees no seconds, because the game pauses when the host drops", () => {
    const screenFor = (status: "live" | "reconnecting") => (
      <HostScreen
        code="BCDFG"
        connection={mockConnection(hostFixture("answering"), {
          status,
          clockOffsetMs: FIXTURE_NOW - Date.now(),
        })}
        packs={PACKS}
        joinUrl="https://quiz.example/r/BCDFG"
        onCreateDisplayLink={async () => ({ url: "", linkNumber: 1 })}
      />
    );
    const { rerender } = render(screenFor("live"));
    expect(screen.getByRole("timer")).toBeVisible();
    rerender(screenFor("reconnecting"));
    expect(screen.queryByRole("timer")).toBeNull();
    expect(screen.getByRole("button", { name: /^Correct/ })).toBeDisabled();
  });
});

describe("host clue", () => {
  it("lists the attempts beside the clue's name, where a new one can't move the buttons", () => {
    renderHost("answering");
    const attempts = screen.getByRole("list", { name: "Attempts on this clue" });
    expect(attempts.closest("header")).toContainElement(
      screen.getByRole("heading", { name: /^Pixel Games/ }),
    );
    expect(within(attempts).getAllByRole("listitem").at(-1)).toHaveTextContent("Medchu answering");
  });

  it("says how far ahead the answering player buzzed", () => {
    renderHost("answeringRace");
    expect(document.querySelector(".host-callout")).toHaveTextContent(
      "Medchu is answering · first by 0.04 s.",
    );
  });

  it("leaves the margin out when only one player buzzed", () => {
    const view = hostFixture("answeringRace");
    renderView({
      ...view,
      clue: {
        ...view.clue!,
        buzzResult: { winnerId: "p-medchu", marginMs: null, contenderCount: 1 },
      },
    });
    expect(document.querySelector(".host-callout")).toHaveTextContent(/^Medchu is answering\.$/);
  });

  it('says "Placing wager", not "Wager clue", while the wager is placed', () => {
    renderHost("wager");
    expect(screen.getByText("Placing wager")).toBeVisible();
    expect(screen.queryByText("Wager clue")).toBeNull();
  });
});

describe("the host's colors", () => {
  // jsdom has no layout, so no scrollIntoView; the final round calls it.
  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn();
  });

  // Ivvy, Medchu, Scarlet and Maximilian joined in that order: seats 1 to 4.
  it.each([
    ["Ivvy picks", "board", ".host-board", "1"],
    ["Ivvy wagers", "wager", ".host-act", "1"],
    ["Medchu is answering", "answering", ".host-act", "2"],
    ["anyone may buzz", "open", ".host-act", null],
    ["nobody got it", "closed", ".host-act", null],
    ["Ivvy's final response is on screen", "finalJudging", ".host-act", "1"],
    ["two players share the win", "results", ".host-act", null],
  ] as const)("when %s", (_what, id, part, seat) => {
    renderHost(id);
    expect(document.querySelector(part)?.getAttribute("data-seat")).toBe(seat);
  });

  it("puts the results in the winner's color", () => {
    const view = hostFixture("results");
    renderView({ ...view, results: { ...view.results!, winnerIds: ["p-medchu"] } });
    expect(document.querySelector(".host-act")).toHaveAttribute("data-seat", "2");
    expect(document.querySelector("#host-results-title")).toHaveTextContent("Medchu wins!");
  });

  it("keeps the color of whoever is answering through a pause", () => {
    renderView({ ...hostFixture("answering"), paused: { reason: "host", since: 0 } });
    expect(document.querySelector(".host-act")).toHaveAttribute("data-seat", "2");
  });

  it("outlines the seats still free in the lobby, in the colors they will have", () => {
    renderHost("lobby");
    const seats = [...document.querySelectorAll(".host-open-seats [data-seat]")];
    expect(seats.map((seat) => seat.getAttribute("data-seat"))).toEqual(["5", "6"]);
  });
});

describe("host clue with open buzzers", () => {
  it("can close them without giving the answer away", async () => {
    const onSend = renderHost("open");
    const buttons = within(document.querySelector<HTMLElement>(".host-act")!).getAllByRole(
      "button",
    );
    expect(buttons.map((button) => button.textContent)).toEqual(["Reveal answer", "End attempts"]);
    const { clueId } = hostFixture("open").clue!;
    await press("e");
    expect(onSend).toHaveBeenCalledExactlyOnceWith({ type: "endAttempts", clueId });
    await act(async () => fireEvent.click(buttons[1]));
    expect(onSend).toHaveBeenCalledTimes(2);
    expect(onSend).toHaveBeenLastCalledWith({ type: "endAttempts", clueId });
  });

  it.each(["reading", "answering", "closed"] as const)(
    "has nothing to close while it is %s",
    async (stage) => {
      const onSend = renderHost(stage);
      expect(screen.queryByRole("button", { name: "End attempts" })).toBeNull();
      await press("e");
      expect(onSend).not.toHaveBeenCalled();
    },
  );
});

describe("host clue with no more attempts", () => {
  const closedClue = (view: HostView) => ({
    ...view.clue!,
    stage: "closed" as const,
    answeringPlayerId: null,
    attempts: [],
  });

  it("says the game is paused, not that everyone had a go", () => {
    const view = hostFixture("closed");
    renderView({
      ...view,
      clue: closedClue(view),
      paused: { reason: "host", since: 0 },
      allowedCommands: [],
    });
    expect(document.querySelector(".host-callout")).toHaveTextContent(
      "The game is paused. Resume it to carry on.",
    );
    expect(screen.queryByText(/Everyone has had a go/)).toBeNull();
  });

  it("stays neutral when there are no attempts left and nobody tried", () => {
    const view = hostFixture("closed");
    renderView({ ...view, clue: closedClue(view), allowedCommands: ["reveal", "pause"] });
    expect(document.querySelector(".host-callout")).toHaveTextContent(
      "No more attempts on this clue. Reveal the answer.",
    );
  });

  it("has two ways on from closed buzzers: open them again, or reveal the answer", async () => {
    const onSend = renderHost("closed");
    const buttons = within(document.querySelector<HTMLElement>(".host-act")!).getAllByRole(
      "button",
    );
    expect(buttons.map((button) => button.textContent)).toEqual([
      "Reopen buzzers",
      "Reveal answer",
    ]);
    await press("r");
    expect(onSend).toHaveBeenCalledExactlyOnceWith({
      type: "reveal",
      clueId: hostFixture("closed").clue!.clueId,
    });
  });

  it("only has the way back to the board once somebody got it: the answer is out", async () => {
    const onSend = renderHost("judgedCorrect");
    expect(document.querySelector(".host-callout")).toHaveTextContent(
      "Medchu got it and picks next.",
    );
    const buttons = within(document.querySelector<HTMLElement>(".host-act")!).getAllByRole(
      "button",
    );
    expect(buttons.map((button) => button.textContent)).toEqual(["Back to board"]);
    await press("r");
    await press("e");
    expect(onSend).not.toHaveBeenCalled();
    await press("b");
    expect(onSend).toHaveBeenCalledWith({
      type: "returnToBoard",
      clueId: hostFixture("judgedCorrect").clue!.clueId,
    });
  });

  it("goes on, not back to a board that is finished", () => {
    const view = hostFixture("judgedCorrect");
    const categories = view.board!.categories.map((category) => ({
      ...category,
      cells: category.cells.map((cell) => ({ ...cell, state: "completed" as const })),
    }));
    renderView({ ...view, board: { ...view.board!, categories } });
    expect(document.querySelector(".host-callout")).toHaveTextContent(/^Medchu got it\.$/);
    expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled();
  });

  it("still offers a reopen while the rules allow one", () => {
    const view = hostFixture("closed");
    renderView({ ...view, clue: closedClue(view), allowedCommands: ["openBuzzers", "reveal"] });
    expect(document.querySelector(".host-callout")).toHaveTextContent(
      "Reopen for players who haven’t tried, or reveal the answer.",
    );
  });
});

describe("host final round", () => {
  const scroll = vi.fn();
  beforeEach(() => {
    // jsdom has no layout, so no scrollIntoView; judging calls it on every change.
    scroll.mockClear();
    Element.prototype.scrollIntoView = scroll;
  });

  it("shows the final clue with S", async () => {
    const onSend = renderHost("finalWagers");
    expect(screen.getByRole("button", { name: "Show final clue" })).toHaveAttribute(
      "aria-keyshortcuts",
      "S",
    );
    await press("s");
    expect(onSend).toHaveBeenCalledWith({ type: "showFinalClue" });
  });

  it("locks answers with L", async () => {
    const onSend = renderHost("finalAnswering");
    await press("l");
    expect(onSend).toHaveBeenCalledWith({ type: "lockFinalAnswers" });
  });

  it("reveals the next response with R, keeping its name free of the key", async () => {
    const base = hostFixture("finalJudging");
    const onSend = renderView({
      ...base,
      final: { ...base.final!, nextResponderId: "p-max" },
      allowedCommands: ["revealFinalResponse", "judgeFinal", "pause", "endGame"],
    });
    const button = screen.getByRole("button", { name: /^Reveal .*’s response$/ });
    expect(button.textContent).toMatch(/’s response$/);
    expect(button).toHaveAttribute("aria-keyshortcuts", "R");
    await press("c"); // Nothing to judge until it's revealed.
    expect(onSend).not.toHaveBeenCalled();
    await press("r");
    expect(onSend).toHaveBeenCalledWith({ type: "revealFinalResponse", playerId: "p-max" });
  });

  it("judges the revealed response with C and X", async () => {
    const onSend = renderHost("finalJudging");
    await press("x");
    expect(onSend).toHaveBeenCalledWith({
      type: "judgeFinal",
      playerId: "p-ivvy",
      correct: false,
    });
  });

  it("shows results with F once every response is judged", async () => {
    const onSend = renderHost("finalDone");
    await press("r");
    expect(onSend).not.toHaveBeenCalled();
    await press("f");
    expect(onSend).toHaveBeenCalledWith({ type: "finishGame" });
  });

  it("scrolls the response being judged into view", () => {
    renderHost("finalJudging");
    expect(scroll).toHaveBeenCalledWith({ block: "nearest" });
    expect(scroll.mock.contexts[0]).toHaveClass("is-next");
  });
});

describe("host picture clues", () => {
  it("shows the host a wager clue's picture while everyone else waits for the wager", () => {
    renderHost("pictureWager");
    expect(screen.getByText("Hidden from everyone else")).toBeVisible();
    expect(screen.getByRole("img", { name: /^Four shapes/ })).toHaveAttribute(
      "src",
      "/preview/picture.svg",
    );
  });

  it("draws no picture when a clue has none", () => {
    renderHost("reading");
    expect(document.querySelector("img")).toBeNull();
  });
});
