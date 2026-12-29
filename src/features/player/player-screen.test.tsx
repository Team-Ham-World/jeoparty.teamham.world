// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PlayerId, PlayerView } from "@/features/engine/contract";
import type { ClientCommand } from "@/features/network/protocol";
import { FIXTURE_NOW, SPECS, playerOf, type Spec } from "@/features/preview/fixtures";
import { mockConnection } from "@/features/preview/mock-connection";
import { PlayerScreen } from "./player-screen";

function renderView(view: PlayerView | null, onSend?: (cmd: ClientCommand) => void) {
  return render(
    <PlayerScreen
      code="BCDFG"
      connection={mockConnection(view, { onSend })}
      onLeave={async () => {}}
    />,
  );
}

/** The whole phone; `.pl--mine` when it is in this player's color. */
const phone = (container: HTMLElement) => container.querySelector(".pl") as HTMLElement;

const homeLink = () => screen.queryByRole("link", { name: /^HAM ?Quiz$/ });

describe("player screen", () => {
  it("shows a busy notice while connecting", () => {
    renderView(null);
    expect(screen.getByRole("heading", { name: /Connecting/ })).toBeInTheDocument();
    expect(screen.getByRole("main")).toHaveAttribute("aria-busy", "true");
    expect(homeLink()).toHaveAttribute("href", "/");
  });

  it("says so when the first view needs another try", () => {
    const connection = mockConnection(null, { status: "reconnecting" });
    render(<PlayerScreen code="BCDFG" connection={connection} connecting={<p>Joining…</p>} />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Still connecting");
    expect(screen.queryByText("Joining…")).toBeNull();
  });

  it("keeps the join page up until the first view arrives", () => {
    const screenFor = (view: PlayerView | null) => (
      <PlayerScreen code="BCDFG" connection={mockConnection(view)} connecting={<p>Joining…</p>} />
    );
    const { rerender } = render(screenFor(null));
    expect(screen.getByText("Joining…")).toBeVisible();
    expect(screen.queryByText(/Connecting/)).toBeNull();
    rerender(screenFor(playerOf(SPECS.lobby, "p-medchu")));
    expect(screen.getByRole("heading", { name: "You’re in!" })).toBeVisible();
    expect(screen.queryByText("Joining…")).toBeNull();
  });

  describe("whose color the phone is in", () => {
    const states: { name: string; spec: Spec; me: PlayerId; isMine: boolean }[] = [
      { name: "the lobby", spec: SPECS.lobby, me: "p-medchu", isMine: true },
      { name: "your pick", spec: SPECS.board, me: "p-ivvy", isMine: true },
      { name: "somebody else's pick", spec: SPECS.board, me: "p-medchu", isMine: false },
      { name: "open buzzers", spec: SPECS.open, me: "p-medchu", isMine: false },
      { name: "your answer", spec: SPECS.answering, me: "p-medchu", isMine: true },
      { name: "somebody else's answer", spec: SPECS.answering, me: "p-ivvy", isMine: false },
      { name: "your wager", spec: SPECS.wager, me: "p-ivvy", isMine: true },
      { name: "somebody else’s wager", spec: SPECS.wager, me: "p-medchu", isMine: false },
      { name: "final wagers", spec: SPECS.finalWagers, me: "p-ivvy", isMine: true },
      {
        name: "a final round without you",
        spec: SPECS.finalWagers,
        me: "p-scarlet",
        isMine: false,
      },
      { name: "final answers", spec: SPECS.finalAnswering, me: "p-medchu", isMine: true },
      { name: "winning", spec: SPECS.results, me: "p-medchu", isMine: true },
      { name: "losing", spec: SPECS.results, me: "p-scarlet", isMine: false },
    ];
    it.each(states)("$name: $isMine", ({ spec, me, isMine }) => {
      const view = playerOf(spec, me);
      const { container } = renderView(view);
      const seat = view.players.findIndex((player) => player.id === me) + 1;
      expect(phone(container)).toHaveAttribute("data-seat", String(seat));
      expect(phone(container).classList.contains("on-seat")).toBe(isMine);
    });

    it("stays yours while the game is paused, so a form doesn't change under your hands", () => {
      const view = playerOf(SPECS.finalWagers, "p-ivvy");
      const { container } = renderView({ ...view, paused: { reason: "host", since: 0 } });
      expect(phone(container)).toHaveClass("on-seat");
    });

    it("lends its color to the browser's own bar, and takes it back", () => {
      const meta = document.createElement("meta");
      meta.name = "theme-color";
      meta.content = "#121017";
      document.head.append(meta);
      document.documentElement.style.setProperty("--seat-1", "#ffbf1f");
      try {
        const { rerender } = render(
          <PlayerScreen
            code="BCDFG"
            connection={mockConnection(playerOf(SPECS.board, "p-ivvy"))}
          />,
        );
        expect(meta.content).toBe("#ffbf1f");
        rerender(
          <PlayerScreen code="BCDFG" connection={mockConnection(playerOf(SPECS.open, "p-ivvy"))} />,
        );
        expect(meta.content).toBe("#121017");
      } finally {
        meta.remove();
        document.documentElement.style.removeProperty("--seat-1");
      }
    });
  });

  it("links the logo home only in the lobby, on results and on the bench", () => {
    const { unmount } = renderView(playerOf(SPECS.lobby, "p-medchu"));
    expect(homeLink()).toHaveAttribute("href", "/");
    unmount();

    renderView(playerOf(SPECS.results, "p-medchu"));
    expect(homeLink()).toHaveAttribute("href", "/");
  });

  it("does not link the logo home during play, so a stray tap can't leave the buzzer", () => {
    for (const spec of [SPECS.open, SPECS.board, SPECS.finalWagers]) {
      const { unmount } = renderView(playerOf(spec, "p-medchu", { can: { buzz: true } }));
      expect(homeLink()).toBeNull();
      expect(screen.getByLabelText("HAM")).toBeInTheDocument(); // the lockup is still drawn
      unmount();
    }
  });

  it("says who picks: 'You pick!' to that player, their name to the rest", () => {
    const { unmount } = renderView(playerOf(SPECS.board, "p-ivvy"));
    expect(screen.getByRole("heading", { name: "You pick!" })).toBeVisible();
    expect(within(screen.getByRole("region", { name: "You" })).getByText("Ivvy")).toBeVisible();
    unmount();

    renderView(playerOf(SPECS.board, "p-medchu"));
    const heading = screen.getByRole("heading", { name: "Ivvy picks" });
    expect(heading.closest(".on-seat")).toHaveAttribute("data-seat", "1");
  });

  it("shows the scores before the board while somebody else picks", () => {
    const isBefore = (first: HTMLElement, second: HTMLElement) =>
      Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);
    const scores = () => screen.getByRole("heading", { name: "Scores" });
    const category = () => screen.getByText("Internet Lore");
    const { unmount } = renderView(playerOf(SPECS.board, "p-medchu"));
    expect(isBefore(scores(), category())).toBe(true);
    unmount();
    renderView(playerOf(SPECS.board, "p-ivvy"));
    expect(isBefore(category(), scores())).toBe(true);
  });

  it("sends a first edit typed 400 ms before final answers lock", async () => {
    vi.useFakeTimers();
    try {
      const answering = playerOf(SPECS.finalAnswering, "p-ivvy", { can: { finalAnswer: true } });
      const view: PlayerView = {
        ...answering,
        timer: {
          id: "final-answer-timer",
          kind: "finalAnswer",
          endsAt: Date.now() + 400,
          remainingMs: 400,
          durationMs: 5000,
        },
      };
      const onSend = vi.fn();
      const { rerender } = renderView(view, onSend);
      fireEvent.change(screen.getByLabelText("Your answer"), { target: { value: "Late edit" } });
      await act(async () => vi.advanceTimersByTime(399));
      expect(onSend).toHaveBeenCalledExactlyOnceWith({
        type: "submitFinalAnswer",
        text: "Late edit",
      });

      const locked = playerOf(SPECS.finalJudging, "p-ivvy");
      rerender(<PlayerScreen code="BCDFG" connection={mockConnection(locked, { onSend })} />);
      await act(async () => vi.advanceTimersByTime(701));
      expect(onSend).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("final wager: says 'Save wager', then 'Wager saved' with 'Change wager'", async () => {
    const sent: ClientCommand[] = [];
    const bounds = { can: { finalWager: { min: 0, max: 1200 } } };
    const { unmount } = renderView(playerOf(SPECS.finalWagers, "p-ivvy", bounds), (cmd) =>
      sent.push(cmd),
    );
    expect(screen.queryByText("Wager saved")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Half/ }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save wager" }));
    });
    expect(sent).toEqual([{ type: "submitFinalWager", amount: 600 }]);
    unmount();

    renderView(
      playerOf(SPECS.finalWagers, "p-ivvy", { ...bounds, myFinal: { wager: 500, answer: null } }),
    );
    expect(screen.getByText("Wager saved").closest("p")).toHaveTextContent(
      /^Wager saved\s*Your wager: 500\. You can change it until the host shows the clue\.$/,
    );
    expect(screen.getByRole("button", { name: "Change wager" })).toBeInTheDocument();
    expect(screen.queryByText(/Locked in/i)).toBeNull();
    expect(screen.queryByRole("button", { name: "Lock in wager" })).toBeNull();
  });

  it("wager clue: keeps 'Lock in wager', because that wager is final", () => {
    renderView(playerOf(SPECS.wager, "p-ivvy", { can: { wager: { min: 5, max: 1200 } } }));
    expect(screen.getByRole("button", { name: "Lock in wager" })).toBeInTheDocument();
  });

  it("final reveal list: Waiting, Judging…, then the verdict in words and the change", () => {
    const { unmount } = renderView(
      playerOf(SPECS.finalJudging, "p-medchu", {
        myFinal: { wager: 800, answer: "What is Deep Blue?" },
      }),
    );
    const rows = within(screen.getByRole("list")).getAllByRole("listitem");
    expect(rows.map((row) => row.querySelector(".pl-verdict")?.textContent)).toEqual([
      "Correct +800",
      "Judging…",
      "Waiting",
    ]);
    expect(rows.map((row) => row.getAttribute("data-seat"))).toEqual(["2", "1", "4"]);
    unmount();

    renderView(playerOf(SPECS.finalDone, "p-medchu"));
    const done = within(screen.getByRole("list")).getAllByRole("listitem");
    expect(done[1].querySelector(".pl-verdict")).toHaveTextContent("Incorrect −1,200");
  });

  it("final round: your own answer fills your phone while the host judges it", () => {
    renderView(
      playerOf(SPECS.finalJudging, "p-ivvy", {
        myFinal: { wager: 1200, answer: "What is HAL 9000?" },
      }),
    );
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("“What is HAL 9000?”");
    expect(screen.getByText("The host is judging your answer.")).toBeVisible();
    expect(screen.queryByRole("list")).toBeNull();
  });

  describe("the buzzer", () => {
    it("lights in your color, and stays pressed once the buzz is sent", async () => {
      const onSend = vi.fn();
      const { container } = renderView(
        playerOf(SPECS.open, "p-medchu", { can: { buzz: true } }),
        onSend,
      );
      const button = await screen.findByRole("button", { name: "Buzz!" });
      const zone = container.querySelector(".buzz-zone");
      expect(zone).toHaveClass("on-seat");
      expect(zone).toHaveAttribute("data-seat", "2");
      expect(button).toHaveClass("buzz--live");
      expect(button).not.toHaveClass("buzz--sent");
      await act(async () => {
        fireEvent.pointerDown(button, { button: 0 });
      });
      expect(onSend).toHaveBeenCalledTimes(1);
      expect(button).toHaveClass("buzz--sent");
      expect(button).toHaveTextContent("Sent!");
    });

    it("is dark while you wait", () => {
      const { container } = renderView(playerOf(SPECS.reading, "p-medchu"));
      expect(screen.getByRole("button", { name: "Wait" })).toBeDisabled();
      expect(container.querySelector(".buzz-zone")).not.toHaveClass("on-seat");
    });

    it("shows who got there first, in their color", () => {
      const { container } = renderView(playerOf(SPECS.answeringRace, "p-ivvy"));
      const zone = container.querySelector(".buzz-zone") as HTMLElement;
      expect(zone).toHaveClass("on-seat");
      expect(zone).toHaveAttribute("data-seat", "2");
      expect(zone).toHaveTextContent("Medchu");
      expect(screen.getByRole("button", { name: "Hold" })).toBeDisabled();
      expect(screen.getByText("Medchu got there first by 0.04 s.")).toBeVisible();
    });

    it("doesn't tell someone who already missed that they lost a race", () => {
      const view = playerOf(SPECS.answeringRace, "p-ivvy");
      renderView({ ...view, clue: { ...view.clue!, lockedOutPlayerIds: ["p-ivvy"] } });
      expect(screen.getByText("Medchu is answering.")).toBeVisible();
      expect(screen.queryByText(/got there first/)).toBeNull();
    });
  });

  describe("when the time to answer has run out", () => {
    /** What the server sends then: no timer, and a marked attempt. */
    function timedOut(view: PlayerView): PlayerView {
      const attempts = view.clue!.attempts.map((attempt) =>
        attempt.result === "pending" ? { ...attempt, timedOut: true } : attempt,
      );
      return { ...view, timer: null, clue: { ...view.clue!, attempts } };
    }

    it.each([
      { who: "everyone else", spec: SPECS.answering, me: "p-ivvy" },
      { who: "everyone else at a wager clue", spec: SPECS.wagerAnswering, me: "p-medchu" },
    ])("says so to $who, until the host has judged", ({ spec, me }) => {
      renderView(timedOut(playerOf(spec, me)));
      expect(screen.getByText("Time’s up")).toBeVisible();
    });

    it.each([
      { who: "the player answering", spec: SPECS.answering, me: "p-medchu" },
      { who: "the player who wagered", spec: SPECS.wagerAnswering, me: "p-ivvy" },
    ])("tells $who, and no longer asks for an answer", ({ spec, me }) => {
      renderView(timedOut(playerOf(spec, me)));
      const turn = screen.getByRole("region", { name: "Time’s up!" });
      expect(turn).toHaveTextContent("Waiting for the host to judge.");
      expect(turn).not.toHaveTextContent("Say your answer");
    });

    it("changes over on the phone itself, without waiting for the server", () => {
      vi.useFakeTimers();
      const view = playerOf(SPECS.answering, "p-medchu");
      const timer = { ...view.timer!, endsAt: Date.now() + 1_000, remainingMs: 1_000 };
      renderView({ ...view, timer });
      const title = screen.getByRole("heading", { level: 1 });
      expect(title).toHaveTextContent("You’re up!");
      act(() => void vi.advanceTimersByTime(1_100));
      expect(title).toHaveTextContent("Time’s up!");
      vi.useRealTimers();
    });
  });

  it.each([
    { where: "the buzzer", spec: SPECS.open, me: "p-medchu", can: { buzz: true } },
    { where: "your turn", spec: SPECS.answering, me: "p-medchu", can: {} },
    { where: "the final answer", spec: SPECS.finalAnswering, me: "p-medchu", can: {} },
  ])("shows no seconds on $where without a connection", ({ spec, me, can }) => {
    const screenFor = (status: "live" | "reconnecting") => (
      <PlayerScreen
        code="BCDFG"
        connection={mockConnection(playerOf(spec, me, { can }), {
          status,
          clockOffsetMs: FIXTURE_NOW - Date.now(),
        })}
      />
    );
    const { rerender } = render(screenFor("live"));
    expect(screen.getByText(/^\d+s$/)).toBeVisible();
    rerender(screenFor("reconnecting"));
    expect(screen.queryByText(/^\d+s$/)).toBeNull();
    rerender(screenFor("live"));
    expect(screen.getByText(/^\d+s$/)).toBeVisible();
  });

  it("tells the race winner which clue it is, what to do and how far ahead they were", () => {
    renderView({ ...playerOf(SPECS.answeringRace, "p-medchu"), timer: null });
    const turn = screen.getByRole("region", { name: "You’re up!" });
    expect(turn).toHaveTextContent("Pixel Games600");
    expect(turn).toHaveTextContent("Say your answer out loud to the host.");
    expect(turn).toHaveTextContent("You got there first by 0.04 s.");
  });

  describe("what happens while the phone is watching", () => {
    const vibrate = vi.fn();
    beforeEach(() => {
      vibrate.mockClear();
      Object.defineProperty(navigator, "vibrate", { configurable: true, value: vibrate });
    });
    afterEach(() => {
      Reflect.deleteProperty(navigator, "vibrate");
    });

    const screenFor = (view: PlayerView, status: "live" | "reconnecting" = "live") => (
      <PlayerScreen code="BCDFG" connection={mockConnection(view, { status })} />
    );
    const open = playerOf(SPECS.open, "p-medchu");
    const revision = open.revision + 1;
    /** The next thing the server sends: they were first. */
    const myTurn: PlayerView = {
      ...playerOf(SPECS.answering, "p-medchu"),
      revision,
      lastEvent: {
        revision,
        event: { kind: "buzzAccepted", clueId: open.clue!.clueId, playerId: "p-medchu" },
      },
    };

    it("is felt, and moves", () => {
      const { container, rerender } = render(screenFor(open));
      expect(phone(container)).toHaveClass("is-still");
      rerender(screenFor(myTurn));
      expect(phone(container)).not.toHaveClass("is-still");
      expect(vibrate).toHaveBeenCalledTimes(1);
    });

    it("isn't, and doesn't, if it happened while the phone was away", () => {
      const { container, rerender } = render(screenFor(open));
      rerender(screenFor(open, "reconnecting"));
      rerender(screenFor(myTurn));
      expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(/up!$/);
      expect(phone(container)).toHaveClass("is-still");
      expect(vibrate).not.toHaveBeenCalled();
    });

    it("includes the lobby: they have only just joined", () => {
      const { container } = render(screenFor(playerOf(SPECS.lobby, "p-medchu")));
      expect(phone(container)).not.toHaveClass("is-still");
    });
  });

  describe("your verdict", () => {
    afterEach(() => vi.useRealTimers());

    it("holds 'Incorrect' in your color for a moment, then shows the locked buzzer", () => {
      vi.useFakeTimers();
      const before = playerOf(SPECS.open, "p-scarlet");
      const after: PlayerView = {
        ...playerOf(SPECS.closed, "p-scarlet"),
        revision: before.revision + 1,
      };
      const delta = after.clue!.attempts[0].delta!;
      const screenFor = (view: PlayerView) => (
        <PlayerScreen code="BCDFG" connection={mockConnection(view)} />
      );
      const { container, rerender } = render(screenFor(before));
      rerender(
        screenFor({
          ...after,
          lastEvent: {
            revision: after.revision,
            event: { kind: "judged", playerId: "p-scarlet", correct: false, delta },
          } as PlayerView["lastEvent"],
        }),
      );
      expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(/^Incorrect −/);
      expect(screen.getByText("You’re locked out of this clue.")).toBeVisible();
      expect(phone(container)).toHaveClass("on-seat");
      act(() => void vi.advanceTimersByTime(2_500));
      expect(screen.queryByText("You’re locked out of this clue.")).toBeNull();
      expect(phone(container)).not.toHaveClass("on-seat");
      expect(screen.getByRole("button", { name: "Locked" })).toBeDisabled();
    });
  });

  it("leaves the winner's margin out when nobody else buzzed", () => {
    renderView(playerOf(SPECS.answering, "p-medchu"));
    expect(screen.queryByText(/You got there first/)).toBeNull();
  });

  it("names the pack in the lobby, once there is one", () => {
    const view = playerOf(SPECS.lobby, "p-medchu");
    const { unmount } = renderView(view);
    expect(screen.getByText(/^Pack:/)).toHaveTextContent("Pack: HAM Party Pack");
    unmount();
    renderView({ ...view, pack: null });
    expect(screen.queryByText(/^Pack:/)).toBeNull();
  });

  it("warns about early taps in the lobby only while the lockout is on", () => {
    const view = playerOf(SPECS.lobby, "p-medchu");
    const { unmount } = renderView(view);
    expect(screen.getByText("Wait for the light.")).toBeVisible();
    unmount();
    renderView({ ...view, buzzing: { fairBuzzing: true, falseStartLockout: false } });
    expect(screen.queryByText("Wait for the light.")).toBeNull();
  });

  describe("while paused", () => {
    const paused = (view: PlayerView): PlayerView => ({
      ...view,
      paused: { reason: "host", since: 0 },
    });
    const screenFor = (view: PlayerView) => (
      <PlayerScreen code="BCDFG" connection={mockConnection(view)} />
    );

    it("freezes a typed final answer and gives it back on resume", () => {
      const view = playerOf(SPECS.finalAnswering, "p-ivvy", { can: { finalAnswer: true } });
      const { rerender } = render(screenFor(view));
      fireEvent.change(screen.getByLabelText("Your answer"), {
        target: { value: "What is HAL 9000?" },
      });
      rerender(screenFor(paused(view)));
      expect(screen.getByLabelText("Your answer")).toBeDisabled();
      expect(screen.getByLabelText("Your answer")).toHaveValue("What is HAL 9000?");
      expect(screen.getByRole("button", { name: "Submit answer" })).toBeDisabled();
      expect(screen.queryByText("Answers are locked.")).toBeNull();
      rerender(screenFor(view));
      expect(screen.getByLabelText("Your answer")).toBeEnabled();
      expect(screen.getByLabelText("Your answer")).toHaveValue("What is HAL 9000?");
    });

    it.each([
      {
        name: "wager clue",
        spec: SPECS.wager,
        can: { wager: { min: 5, max: 1200 } },
        submit: "Lock in wager",
      },
      {
        name: "final wager",
        spec: SPECS.finalWagers,
        can: { finalWager: { min: 0, max: 1200 } },
        submit: "Save wager",
      },
    ])("freezes a typed $name and gives it back on resume", ({ spec, can, submit }) => {
      const view = playerOf(spec, "p-ivvy", { can });
      const { rerender } = render(screenFor(view));
      fireEvent.change(screen.getByLabelText("Your wager"), { target: { value: "300" } });
      rerender(screenFor(paused(view)));
      expect(screen.getByLabelText("Your wager")).toBeDisabled();
      expect(screen.getByLabelText("Your wager")).toHaveValue("300");
      expect(screen.getByRole("button", { name: submit })).toBeDisabled();
      rerender(screenFor(view));
      expect(screen.getByLabelText("Your wager")).toBeEnabled();
      expect(screen.getByLabelText("Your wager")).toHaveValue("300");
    });

    it.each([
      {
        name: "wager clue",
        spec: SPECS.wager,
        can: { wager: { min: 5, max: 1200 } },
      },
      {
        name: "final wager",
        spec: SPECS.finalWagers,
        can: { finalWager: { min: 0, max: 1200 } },
      },
      { name: "final answer", spec: SPECS.finalAnswering, can: { finalAnswer: true } },
    ])("says beside the button why a $name can't be sent, as without a connection", (each) => {
      const view = playerOf(each.spec, "p-ivvy", { can: each.can });
      const { rerender } = render(screenFor(view));
      expect(screen.queryByText(/You can send this/)).toBeNull();
      rerender(screenFor(paused(view)));
      expect(
        screen.getByText("The game is paused. You can send this when it goes on."),
      ).toBeVisible();
      const offline = mockConnection(view, { status: "reconnecting" });
      rerender(<PlayerScreen code="BCDFG" connection={offline} />);
      expect(screen.getByText("Connection lost. You can send this once it’s back.")).toBeVisible();
    });

    it("never tells the wager player that they themselves are placing a wager", () => {
      const view = playerOf(SPECS.wager, "p-ivvy");
      const me = view.players.find((player) => player.id === view.me.id)!;
      render(screenFor(paused({ ...view, controllerId: me.id })));
      expect(screen.queryByText(/is placing a/)).toBeNull();
      expect(screen.getByText("This wager is yours. Only you answer this one.")).toBeVisible();
    });

    it("still tells an ineligible player what is going on in the final round", () => {
      const view = playerOf(SPECS.finalAnswering, "p-ivvy");
      const final = { ...view.final!, eligiblePlayerIds: ["p-medchu"] };
      render(screenFor(paused({ ...view, final })));
      expect(screen.getByText(/sitting this one out/)).toBeVisible();
      expect(screen.queryByLabelText("Your answer")).toBeNull();
    });

    it("shows a saved answer, not a false lock, to a player with no answer form", () => {
      const view = playerOf(SPECS.finalAnswering, "p-ivvy", {
        myFinal: { wager: 100, answer: "What is HAL 9000?" },
      });
      render(screenFor(view));
      expect(screen.queryByText("Answers are locked.")).toBeNull();
      expect(screen.getByText("What is HAL 9000?")).toBeVisible();
    });
  });

  it("names a late joiner in the screen-reader announcement", () => {
    const view = {
      ...playerOf(SPECS.board, "p-ivvy"),
      waitingPlayers: [{ id: "p-late", name: "Latecomer" }],
    };
    const event = {
      revision: view.revision + 1,
      event: { kind: "playerJoined", playerId: "p-late" },
    };
    const { rerender } = render(<PlayerScreen code="BCDFG" connection={mockConnection(view)} />);
    rerender(
      <PlayerScreen
        code="BCDFG"
        connection={mockConnection({
          ...view,
          revision: view.revision + 1,
          lastEvent: event as PlayerView["lastEvent"],
        })}
      />,
    );
    expect(screen.getByText("Latecomer joined.")).toBeInTheDocument();
  });

  describe("waiting for a seat", () => {
    /** Somebody's phone when they are number `place` in line behind `seated` players. */
    function waiting(spec: Spec, seated: number, place: number) {
      const players = Array.from({ length: seated }, (_, i) => ({
        id: `p${i}`,
        name: `Player ${i}`,
        score: 0,
        connected: true,
      }));
      const line = ["w1", "w2"].map((id) => ({ id, name: id }));
      return playerOf({ ...spec, players, waitingPlayers: line }, `w${place}`);
    }

    it.each([
      { seated: 5, place: 1, title: "You’re in for the next game" },
      { seated: 5, place: 2, title: "Waiting for a seat" },
      { seated: 6, place: 1, title: "Waiting for a seat" },
    ])("$seated players, number $place in line: $title", ({ seated, place, title }) => {
      renderView(waiting(SPECS.board, seated, place));
      expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(title);
      const text = screen.getByText(/A game is already running/);
      if (title === "Waiting for a seat") expect(text).toHaveTextContent("if a seat is free");
      else expect(text).not.toHaveTextContent("if a seat is free");
    });

    it.each([
      { place: 1, text: "you’re in as soon as one is free" },
      { place: 2, text: "with 1 person waiting before you" },
    ])("says in a full lobby where number $place in line stands", ({ place, text }) => {
      renderView(waiting(SPECS.lobby, 6, place));
      expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Waiting for a seat");
      expect(screen.getByText(/All 6 seats are taken/)).toHaveTextContent(text);
      expect(screen.queryByText(/already running/)).toBeNull();
    });
  });

  it.each([
    ["left", "You left this room"],
    ["removed", "You were removed from this room"],
  ] as const)("says plainly that you %s, with a way back in", (closeReason, title) => {
    render(
      <PlayerScreen
        code="BCDFG"
        connection={mockConnection(playerOf(SPECS.lobby, "p-ivvy"), {
          status: "closed",
          closeReason,
        })}
      />,
    );
    expect(screen.getByRole("heading", { name: title })).toBeVisible();
    expect(screen.getByRole("button", { name: "Join again" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Go home" })).toHaveAttribute("href", "/");
  });

  describe("picture clues", () => {
    it("shows no picture on a standard clue, so nothing crowds the buzzer", () => {
      const { container } = renderView(playerOf(SPECS.pictureReading, "p-medchu"));
      expect(screen.getByText(/has corners except this one/)).toBeVisible();
      expect(screen.getByRole("button", { name: "Wait" })).toBeInTheDocument();
      expect(container.querySelector("img")).toBeNull();
    });

    it("keeps a wager clue's picture hidden until the wager is in", () => {
      const { container } = renderView(playerOf(SPECS.pictureWager, "p-medchu"));
      expect(container.querySelector("img")).toBeNull();
      expect(container.innerHTML).not.toContain("/preview/picture.svg");
    });

    it("shows a wager clue's picture while it is answered, where there is no buzzer", () => {
      renderView(playerOf(SPECS.pictureWagerAnswering, "p-ivvy"));
      const picture = screen.getByRole("img", { name: /^Four shapes/ });
      expect(picture).toHaveAttribute("src", "/preview/picture.svg");
      expect(screen.queryByRole("button", { name: /Buzz|Wait/ })).toBeNull();
    });

    it("keeps the picture beside the clue for the player who got a wager clue right", () => {
      const view = playerOf(SPECS.pictureWagerAnswering, "p-ivvy");
      const clue = {
        ...view.clue!,
        stage: "revealed",
        answer: "What is purple?",
        answeringPlayerId: null,
        attempts: [{ ...view.clue!.attempts[0], result: "correct", delta: 1000 }],
      } as PlayerView["clue"];
      renderView({ ...view, clue, timer: null });
      const moment = within(screen.getByRole("region", { name: "Correct! +1,000" }));
      expect(moment.getByRole("img", { name: /^Four shapes/ })).toBeInTheDocument();
      expect(moment.getByText("What is purple?")).toBeVisible();
    });

    it("keeps the final clue's picture while your answer is judged", () => {
      const view = playerOf(SPECS.finalJudging, "p-ivvy");
      const { picture } = SPECS.pictureFinal.final;
      renderView({ ...view, final: { ...view.final!, picture } as PlayerView["final"] });
      const mine = view.final!.responses.find((response) => response.playerId === "p-ivvy")!;
      const moment = within(screen.getByRole("region", { name: `“${mine.answer}”` }));
      expect(moment.getByRole("img", { name: /^Four shapes/ })).toBeInTheDocument();
    });

    it("shows the final clue's picture above the answer form", () => {
      renderView(
        playerOf(SPECS.pictureFinal, "p-medchu", {
          can: { finalAnswer: true },
          myFinal: { wager: 800, answer: null },
        }),
      );
      expect(screen.getByRole("img", { name: /^Four shapes/ })).toHaveAttribute(
        "src",
        "/preview/picture.svg",
      );
    });
  });

  describe("a right answer", () => {
    it("shows the player who got it their verdict, the answer and that they pick next", () => {
      renderView(playerOf(SPECS.judgedCorrect, "p-medchu"));
      const moment = within(screen.getByRole("region", { name: "Correct! +600" }));
      expect(moment.getByText("What is Lynx?")).toBeVisible();
      expect(moment.getByText("You pick next.")).toBeVisible();
    });

    it("shows everyone else the answer and who got it", () => {
      const { container } = renderView(playerOf(SPECS.judgedCorrect, "p-ivvy"));
      const block = container.querySelector(".pl-block")!;
      expect(block).toHaveAttribute("data-seat", "2");
      expect(block).toHaveTextContent("Medchu got it");
      expect(block).toHaveTextContent("+600");
      expect(block.querySelector(".pl-block__words")).toHaveTextContent("What is Lynx?");
      expect(block).toHaveTextContent("Medchu picks next.");
    });
  });

  it("never shows pings, even if a connection carried them", () => {
    for (const spec of [SPECS.lobby, SPECS.board, SPECS.answeringRace]) {
      const { container, unmount } = render(
        <PlayerScreen
          code="BCDFG"
          connection={mockConnection(playerOf(spec, "p-medchu"), {
            pings: { "p-ivvy": 38, "p-medchu": 312 },
          })}
        />,
      );
      expect(container).not.toHaveTextContent(/\b(38|312) ms|\bping\b/i);
      unmount();
    }
  });
});
