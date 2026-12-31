// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HostView } from "@/features/engine/contract";
import type { CommandOutcome } from "@/features/network/connection";
import type { ClientCommand, PackSummary } from "@/features/network/protocol";
import { PACKS, PINGS_MIXED, hostFixture } from "@/features/preview/fixtures";
import { mockConnection } from "@/features/preview/mock-connection";
import { HostScreen } from "./host-screen";
import { withPatch } from "./lobby-settings";
import { MIN_GAP_MS } from "./use-live-choice";

const [BUILT_IN, SMALL, OWN, UNFINISHED] = PACKS;

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const inUse = ({ id, title, rounds }: PackSummary): Partial<HostView> => ({
  pack: { id, title, rounds },
});

/** The host's own pack with rounds of these sizes: [categories, clues]. */
const sized = (...sizes: [categories: number, clues: number][]): PackSummary => ({
  ...OWN,
  rounds: sizes.map(([categories, cluesPerCategory]) => ({ categories, cluesPerCategory })),
});

const withSettings = (settings: Partial<HostView["settings"]>): Partial<HostView> => ({
  settings: { ...hostFixture("lobby").settings, ...settings },
});

/** The lobby, and a server that does what the host asks unless it `refuses`. */
function renderLobby(
  start: Partial<HostView> = {},
  {
    packs = PACKS,
    displays = 0,
    pings = {},
    status = "live",
    refuses,
    meanwhile = {},
  }: {
    packs?: PackSummary[];
    displays?: number;
    pings?: Record<string, number | null>;
    status?: "live" | "reconnecting";
    /** What the server says no with. */
    refuses?: string;
    /** What the host changes in another tab, right before this one's first command gets there. */
    meanwhile?: Partial<HostView>;
  } = {},
) {
  const onSend = vi.fn<(cmd: ClientCommand) => void>();
  const first: HostView = { ...hostFixture("lobby"), ...start };

  function changesFrom(cmd: ClientCommand, { settings, players }: HostView): Partial<HostView> {
    if (cmd.type === "updateSettings") return { settings: withPatch(settings, cmd.patch) };
    if (cmd.type === "removePlayer")
      return { players: players.filter(({ id }) => id !== cmd.playerId) };
    if (cmd.type === "choosePack") return inUse(packs.find((pack) => pack.id === cmd.packId)!);
    return {};
  }

  function Lobby() {
    const [view, setView] = useState(first);
    async function send(cmd: ClientCommand): Promise<CommandOutcome> {
      onSend(cmd);
      if (refuses) return { ok: false, error: "invalidSettings", message: refuses };
      const count = onSend.mock.calls.length;
      const revision = first.revision + count;
      setView((last) => {
        const now = count === 1 ? { ...last, ...meanwhile } : last;
        return { ...now, ...changesFrom(cmd, now), revision };
      });
      return { ok: true, revision };
    }
    return (
      <HostScreen
        code="BCDFG"
        connection={{ ...mockConnection(view, { displays, pings, status }), send }}
        packs={packs}
        joinUrl="https://quiz.example/r/BCDFG"
        onCreateDisplayLink={async () => ({
          url: "https://quiz.example/display/BCDFG#key=k",
          linkNumber: 1,
        })}
      />
    );
  }

  render(<Lobby />);
  return onSend;
}

/** Long enough for the server to answer. */
const settle = () => act(() => vi.advanceTimersByTimeAsync(MIN_GAP_MS));

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const choose = (label: string, value: string | number) =>
  fireEvent.change(screen.getByRole("combobox", { name: label }), { target: { value } });
const flip = (name: string) => fireEvent.click(screen.getByRole("checkbox", { name }));
const rounds = (count: 1 | 2) =>
  within(screen.getByRole("group", { name: "Rounds" })).getByRole("button", { name: `${count}` });
const choicesOf = (label: string) =>
  within(screen.getByRole("combobox", { name: label }))
    .getAllByRole("option")
    .map((option) => option.textContent);
const summary = () => document.querySelector(".host-setup p");
const startBar = () => screen.getByRole("region", { name: "Start" });

describe("the game's settings in the lobby", () => {
  function openSettings(...args: Parameters<typeof renderLobby>) {
    const onSend = renderLobby(...args);
    fireEvent.click(button("Settings"));
    return onSend;
  }

  it("stay out of the way until the host opens them, summed up in one line", () => {
    renderLobby();
    expect(screen.queryByRole("group", { name: "Game settings" })).toBeNull();
    expect(button("Settings")).toHaveAttribute("aria-expanded", "false");
    expect(summary()).toHaveTextContent(
      "2 rounds · 12 categories · 3 wager clues · Final round · Timers on",
    );

    fireEvent.click(button("Settings"));
    expect(screen.getByRole("group", { name: "Game settings" })).toBeVisible();
    expect(button("Settings")).toHaveAttribute("aria-expanded", "true");
  });

  /** What was sent, one patch for each time. */
  const patches = (onSend: ReturnType<typeof renderLobby>) =>
    onSend.mock.calls.map(([cmd]) => cmd.type === "updateSettings" && cmd.patch);

  it("apply as soon as they're changed, without a Save button", async () => {
    const onSend = openSettings();
    choose("Time to buzz", 20);
    expect(screen.queryByRole("button", { name: /save/i })).toBeNull();
    await settle();
    flip("Final round");
    await settle();

    expect(patches(onSend)).toEqual([{ timers: { buzzWindowMs: 20_000 } }, { finalRound: false }]);
    expect(summary()).toHaveTextContent(/No final round/);
    expect(screen.getByRole("combobox", { name: "Time to buzz" })).toHaveValue("20");
  });

  it("leave alone what the host changes in another tab in the meantime", async () => {
    openSettings({}, { meanwhile: withSettings({ finalRound: false, wagerClues: [0, 0] }) });
    choose("Time to buzz", 20);
    flip("Fair buzzing");
    await settle();
    await settle();
    expect(summary()).toHaveTextContent(/ · No wager clues · No final round · /);
    expect(screen.getByRole("combobox", { name: "Time to buzz" })).toHaveValue("20");
    expect(screen.getByRole("checkbox", { name: "Fair buzzing" })).not.toBeChecked();
  });

  it.each([
    ["the first round's wager clues", "Wager clues, round 1", { wagerClues: [0, 3] }],
    ["the second round's wager clues", "Wager clues, round 2", { wagerClues: [3, 0] }],
  ] as const)("leave the other round alone with %s", async (_what, menu, both) => {
    // The other tab gets there first, with 3 for the other round.
    openSettings(withSettings({ wagerClues: [1, 1] }), {
      meanwhile: withSettings({
        wagerClues: menu === "Wager clues, round 1" ? [1, 3] : [3, 1],
      }),
    });
    choose(menu, 0);
    await settle();
    const [first, second] = both.wagerClues;
    expect(screen.getByRole("combobox", { name: "Wager clues, round 1" })).toHaveValue(`${first}`);
    expect(screen.getByRole("combobox", { name: "Wager clues, round 2" })).toHaveValue(`${second}`);
  });

  it("go out together when they change faster than the server answers", async () => {
    const onSend = openSettings();
    flip("Fair buzzing");
    choose("Time to buzz", 20);
    choose("Time to answer", 30);
    flip("Final round");
    expect(summary()).toHaveTextContent(/No final round/);
    expect(screen.getByRole("combobox", { name: "Time to buzz" })).toHaveValue("20");
    await settle();
    await settle();
    expect(patches(onSend)).toEqual([
      { fairBuzzing: false },
      { timers: { buzzWindowMs: 20_000, answerWindowMs: 30_000 }, finalRound: false },
    ]);
  });

  it("hold Start back until the server has them", async () => {
    openSettings();
    expect(button("Start game")).toBeEnabled();
    flip("Fair buzzing");
    expect(button("Start game")).toBeDisabled();
    await settle();
    expect(button("Start game")).toBeEnabled();
  });

  it("go back to what the server has when it refuses, and say why", async () => {
    openSettings({}, { refuses: "That doesn’t fit this pack." });
    choose("Time to answer", 30);
    expect(screen.getByRole("combobox", { name: "Time to answer" })).toHaveValue("30");
    await settle();
    expect(screen.getByRole("combobox", { name: "Time to answer" })).toHaveValue("10");
    expect(screen.getByText("That doesn’t fit this pack.")).toBeVisible();
    expect(button("Start game")).toBeEnabled();
  });

  it("put the times away with the timers off, and keep them", async () => {
    const onSend = openSettings();
    flip("Timers");
    await settle();
    expect(screen.queryByRole("combobox", { name: "Time to buzz" })).toBeNull();
    expect(summary()).toHaveTextContent(/Timers off/);
    expect(patches(onSend)).toEqual([{ timers: { enabled: false } }]);

    flip("Timers");
    expect(screen.getByRole("combobox", { name: "Time to buzz" })).toHaveValue("10");
  });

  it("have a time for the final answer only while there is a final round", () => {
    openSettings();
    expect(screen.getByRole("combobox", { name: "Final answer" })).toBeVisible();
    flip("Final round");
    expect(screen.queryByRole("combobox", { name: "Final answer" })).toBeNull();
    expect(screen.getByRole("combobox", { name: "Time to buzz" })).toBeVisible();
  });

  it("count only the wager clues of the rounds that are played", () => {
    openSettings(withSettings({ wagerClues: [0, 2] }));
    expect(summary()).toHaveTextContent(/ · 2 wager clues · /);
    fireEvent.click(rounds(1));
    expect(summary()).toHaveTextContent(/^1 round · 6 of 12 categories · No wager clues · /);
  });

  it("say what they leave out of the pack", () => {
    openSettings(inUse(sized([5, 4], [6, 5])));
    expect(summary()).toHaveTextContent(/^2 rounds · 11 categories · /);
    choose("Categories per round", 5);
    expect(summary()).toHaveTextContent(/^2 rounds · 10 of 11 categories · /);
    fireEvent.click(rounds(1));
    expect(summary()).toHaveTextContent(/^1 round · 5 of 11 categories · /);
  });

  it("keep a time that isn't one of the usual choices", () => {
    const { timers } = hostFixture("lobby").settings;
    openSettings(withSettings({ timers: { ...timers, answerWindowMs: 13_000 } }));
    expect(screen.getByRole("combobox", { name: "Time to answer" })).toHaveValue("13");
    expect(choicesOf("Time to answer")).toEqual(
      expect.arrayContaining(["12 sec", "13 sec", "15 sec"]),
    );
    expect(choicesOf("Time to buzz")).not.toContain("13 sec");
  });

  it("say in a few words what the two buzzing rules do", () => {
    openSettings();
    const rule = (name: string) => screen.getByRole("checkbox", { name });
    expect(rule("Fair buzzing")).toBeChecked();
    expect(rule("Fair buzzing")).toHaveAccessibleDescription("Evens out phone lag");
    expect(rule("False-start lockout")).toBeChecked();
    expect(rule("False-start lockout")).toHaveAccessibleDescription("¼ second for tapping early");
  });

  it("can't be changed when the game doesn't allow it", () => {
    openSettings({ allowedCommands: ["startGame"] });
    expect(screen.getByRole("group", { name: "Game settings" })).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: "Fair buzzing" })).toBeDisabled();
  });

  describe("only offer what makes a difference with the pack", () => {
    const perRound = () => screen.getByRole("combobox", { name: "Categories per round" });

    it("has as many categories as the biggest round, or all of them", async () => {
      const onSend = openSettings(inUse(sized([5, 4], [6, 5])));
      expect(choicesOf("Categories per round")).toEqual(["1", "2", "3", "4", "5", "All"]);
      expect(perRound()).toHaveDisplayValue("All");
      choose("Categories per round", 2);
      await settle();
      choose("Categories per round", 6);
      await settle();
      expect(perRound()).toHaveDisplayValue("All");
      expect(patches(onSend)).toEqual([{ categoriesPerRound: 2 }, { categoriesPerRound: 6 }]);
    });

    it("goes by the first round when the game has only that one", async () => {
      const onSend = openSettings({
        ...inUse(sized([3, 4], [6, 5])),
        ...withSettings({ categoriesPerRound: 4 }),
      });
      expect(perRound()).toHaveDisplayValue("4");
      fireEvent.click(rounds(1));
      expect(choicesOf("Categories per round")).toEqual(["1", "2", "All"]);
      expect(perRound()).toHaveDisplayValue("All");
      // Nothing was lost: the limit still counts for the second round.
      fireEvent.click(rounds(2));
      expect(perRound()).toHaveDisplayValue("4");
      await settle();
      await settle();
      expect(patches(onSend)).toEqual([{ rounds: 1 }, { rounds: 2 }]);
    });

    it("has no second round for a pack with one", async () => {
      const onSend = openSettings(inUse(OWN));
      expect(rounds(1)).toHaveAttribute("aria-pressed", "true");
      expect(rounds(2)).toHaveAttribute("aria-pressed", "false");
      expect(rounds(2)).toBeDisabled();
      expect(summary()).toHaveTextContent(/^1 round · 6 categories · 1 wager clue · /);
      expect(screen.getByRole("combobox", { name: "Wager clues" })).toHaveValue("1");
      // It has one round already. A limit would only show with the next pack that has two.
      fireEvent.click(rounds(1));
      await settle();
      expect(onSend).not.toHaveBeenCalled();
    });

    it("has at most as many wager clues as clues", () => {
      openSettings({
        ...inUse(sized([1, 1], [2, 5])),
        ...withSettings({ wagerClues: [3, 2] }),
      });
      expect(choicesOf("Wager clues, round 1")).toEqual(["0", "1"]);
      expect(screen.getByRole("combobox", { name: "Wager clues, round 1" })).toHaveValue("1");
      expect(choicesOf("Wager clues, round 2")).toEqual(["0", "1", "2", "3"]);
      expect(summary()).toHaveTextContent(/ · 3 wager clues · /);
    });

    it("goes by the room's own copy, not by a saved pack that shrank since", () => {
      openSettings(inUse(OWN), { packs: [sized([1, 5])] });
      expect(choicesOf("Categories per round")).toEqual(["1", "2", "3", "4", "5", "All"]);
    });
  });
});

describe("the question pack in the lobby", () => {
  const picker = () => screen.getByRole("combobox", { name: "Question pack" });

  it("is in the game as soon as it's chosen", async () => {
    const onSend = renderLobby();
    choose("Question pack", SMALL.id);
    expect(picker()).toHaveValue(SMALL.id);
    expect(button("Start game")).toBeDisabled();
    await settle();
    expect(onSend).toHaveBeenCalledTimes(1);
    expect(onSend).toHaveBeenCalledWith({ type: "choosePack", packId: SMALL.id });
    expect(picker()).toHaveValue(SMALL.id);
    expect(button("Start game")).toBeEnabled();
  });

  it("goes with settings still on their way, and keeps them", async () => {
    const onSend = renderLobby();
    fireEvent.click(button("Settings"));
    choose("Categories per round", 2);
    choose("Question pack", SMALL.id);
    choose("Time to buzz", 20);
    await settle();
    await settle();
    expect(onSend.mock.calls.map(([{ type }]) => type).sort()).toEqual([
      "choosePack",
      "updateSettings",
      "updateSettings",
    ]);
    expect(summary()).toHaveTextContent(/^1 round · 2 of 3 categories · /);
    expect(screen.getByRole("combobox", { name: "Time to buzz" })).toHaveValue("20");
    expect(picker()).toHaveValue(SMALL.id);
    expect(button("Start game")).toBeEnabled();
  });

  it("starts on a placeholder when there is none yet", () => {
    renderLobby({ pack: null });
    expect(picker()).toHaveValue("");
    expect(screen.getByRole("option", { name: "Choose a pack…" })).toBeDisabled();
  });

  it("lists the host's own packs and the built-in ones, with an unfinished one switched off", () => {
    renderLobby();
    expect(
      screen.getAllByRole("group", { name: /^(Built in|My packs)$/ }).map((group) => ({
        name: group.getAttribute("label"),
        packs: [...group.querySelectorAll("option")].map((option) => option.textContent),
      })),
    ).toEqual([
      {
        name: "My packs",
        packs: ["Scarlet's Birthday Bash · 30 clues", "Kitchen Disasters · 12 to go"],
      },
      {
        name: "Built in",
        packs: ["HAM Party Pack · 60 clues", "Team Ham Small Trivia Pack · 9 clues"],
      },
    ]);
    const off = screen.getAllByRole("option").filter((option) => option.matches(":disabled"));
    expect(off.map((option) => option.textContent)).toEqual(["Kitchen Disasters · 12 to go"]);
  });

  it("says beside Edit that the saved pack has gaps again, while the room still has the old one", () => {
    renderLobby(inUse(OWN), { packs: [BUILT_IN, { ...OWN, toGo: 2 }] });
    expect(screen.getByText("2 to go")).toBeVisible();
    expect(picker()).toHaveDisplayValue("Scarlet's Birthday Bash · 30 clues");
  });

  it("still shows by name when the saved pack was deleted", () => {
    renderLobby(inUse(OWN), { packs: [BUILT_IN] });
    expect(picker()).toHaveDisplayValue(OWN.title);
  });

  it.each([
    ["has gaps again", { ...UNFINISHED, id: OWN.id }],
    ["was renamed since the list was loaded", { ...sized([2, 5]), title: "Old name" }],
  ])("shows as the room has it when the saved pack %s", (_what, saved) => {
    renderLobby(inUse(OWN), { packs: [BUILT_IN, saved] });
    expect(picker()).toHaveDisplayValue("Scarlet's Birthday Bash · 30 clues");
    expect(screen.queryByRole("option", { name: /Old name/ })).toBeNull();
  });

  it("opens in the editor when it's the host's own, beside this tab and with a way back", () => {
    renderLobby(inUse(OWN));
    const edit = screen.getByRole("link", { name: "Edit" });
    expect(edit).toHaveAttribute("href", `/packs/${OWN.id}?room=BCDFG`);
    expect(edit).toHaveAttribute("target", "_blank");
  });

  it("has nothing to edit when it's a built-in one", () => {
    renderLobby(inUse(BUILT_IN));
    expect(screen.queryByRole("link", { name: "Edit" })).toBeNull();
  });

  it("opens the one the menu shows, also while that is still on its way", async () => {
    renderLobby(inUse(BUILT_IN));
    choose("Question pack", OWN.id);
    expect(screen.getByRole("link", { name: "Edit" })).toHaveAttribute(
      "href",
      `/packs/${OWN.id}?room=BCDFG`,
    );
    await settle();
    choose("Question pack", BUILT_IN.id);
    expect(screen.queryByRole("link", { name: "Edit" })).toBeNull();
  });
});

describe("the lobby's start bar", () => {
  it("says who is in, and that the big screen is still off", () => {
    renderLobby();
    expect(startBar()).toHaveTextContent("4 players in. No big screen yet.");
  });

  it("has nothing to add once the big screen is on", () => {
    renderLobby({}, { displays: 1 });
    expect(within(startBar()).getByText("4 players in.").parentElement).toHaveTextContent(
      /^4 players in\.$/,
    );
    expect(screen.getByText("Connected")).toBeVisible();
  });

  it("is off while the page is out of touch, and so are the ways to a big screen", () => {
    renderLobby({}, { status: "reconnecting" });
    expect(button("Start game")).toBeDisabled();
    expect(button("Open on this device")).toHaveAttribute("aria-disabled", "true");
  });

  it("says what is missing before the game can start", () => {
    const view = hostFixture("lobbyAlone");
    renderLobby(view);
    const missing = within(screen.getByRole("list", { name: "Before you can start" }));
    expect(missing.getAllByRole("listitem").map((item) => item.textContent)).toEqual(
      view.startBlockers,
    );
    expect(button("Start game")).toBeDisabled();
  });
});

describe("the players in the lobby", () => {
  it("have their phone's ping, with slow ones in words and what to do about them", () => {
    renderLobby({}, { pings: PINGS_MIXED });
    const rows = screen.getAllByRole("listitem");
    const row = (name: string) => rows.find((li) => li.textContent?.startsWith(name))!;
    expect(row("Ivvy")).toHaveTextContent("38 ms");
    expect(row("Medchu")).toHaveTextContent("measuring…");
    expect(row("Scarlet")).toHaveTextContent("312 ms · slow");
    expect(row("Maximilian")).not.toHaveTextContent(/ms|measuring/); // away: no number
    expect(screen.getByText("Slow ping? Move closer to the Wi-Fi.")).toBeVisible();
  });

  describe("removed by the host", () => {
    async function remove(name: string) {
      fireEvent.click(button(`Remove ${name}`));
      fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Remove" }));
    }

    it("are gone also when a setting was still on its way", async () => {
      const onSend = renderLobby();
      fireEvent.click(button("Settings"));
      flip("Fair buzzing");
      await remove("Medchu");
      await settle();
      expect(onSend.mock.calls.map(([cmd]) => cmd)).toEqual([
        { type: "updateSettings", patch: { fairBuzzing: false } },
        { type: "removePlayer", playerId: "p-medchu" },
      ]);
      expect(screen.queryByRole("button", { name: "Remove Medchu" })).toBeNull();
    });

    it("hold Start back while that is on its way", async () => {
      renderLobby();
      await remove("Medchu");
      expect(button("Start game")).toBeDisabled();
      await settle();
      expect(button("Start game")).toBeEnabled();
    });
  });

  it("need no advice when every phone is fine", () => {
    renderLobby({}, { pings: { "p-ivvy": 38, "p-medchu": 64, "p-scarlet": 112 } });
    expect(screen.queryByText(/Slow ping/)).toBeNull();
  });
});
