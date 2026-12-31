"use client";

import { useId } from "react";
import { MAX_CATEGORIES, clueCount, type RoundSize } from "@/features/content";
import {
  MAX_WAGER_CLUES,
  type GameSettings,
  type SettingsPatch,
  type TimerSettings,
} from "@/features/engine/contract";
import { plural } from "@/features/ui/format";

const WINDOW_SECONDS = [3, 5, 8, 10, 12, 15, 20, 30, 45, 60];

/** The time limits and what to choose from, within the bounds in docs/RULES.md. */
const TIMES = [
  { key: "buzzWindowMs", label: "Time to buzz", seconds: WINDOW_SECONDS },
  { key: "answerWindowMs", label: "Time to answer", seconds: WINDOW_SECONDS },
  {
    key: "finalAnswerMs",
    label: "Final answer",
    seconds: [10, 15, 20, 30, 45, 60, 90, 120, 180],
  },
] as const satisfies readonly {
  key: keyof TimerSettings;
  label: string;
  seconds: readonly number[];
}[];

/** 0, 1, … up to and including `last`. */
function countTo(last: number): number[] {
  return Array.from({ length: last + 1 }, (_, i) => i);
}

/** The boards a game gets from the rounds of its pack: what the settings leave of them. */
function boardSizes(settings: GameSettings, pack: readonly RoundSize[]): RoundSize[] {
  return pack.slice(0, settings.rounds).map(({ categories, cluesPerCategory }) => ({
    categories: Math.min(categories, settings.categoriesPerRound),
    cluesPerCategory,
  }));
}

const maxWagerClues = (board: RoundSize) => Math.min(MAX_WAGER_CLUES, clueCount([board]));

const categoryCount = (rounds: readonly RoundSize[]) =>
  rounds.reduce((sum, { categories }) => sum + categories, 0);

/** The settings with a change to some of them, or a change with a later one. As the engine does it. */
export function withPatch<T extends SettingsPatch>(settings: T, patch: SettingsPatch): T {
  const [first = null, second = null] = settings.wagerClues ?? [];
  return {
    ...settings,
    ...patch,
    ...(patch.wagerClues && {
      wagerClues: [patch.wagerClues[0] ?? first, patch.wagerClues[1] ?? second],
    }),
    ...(patch.timers && { timers: { ...settings.timers, ...patch.timers } }),
  };
}

/**
 * What will be played, as in "2 rounds · 11 categories · 3 wager clues · Final round · Timers on".
 * When the settings leave some of the pack out, it's "10 of 11 categories".
 */
export function describeSettings(settings: GameSettings, pack: readonly RoundSize[]): string {
  const boards = boardSizes(settings, pack);
  const wagers = boards.reduce(
    (sum, board, round) => sum + Math.min(settings.wagerClues[round], maxWagerClues(board)),
    0,
  );
  const [played, all] = [categoryCount(boards), categoryCount(pack)];
  const parts = [
    plural(boards.length, "round"),
    played < all ? `${played} of ${all} categories` : plural(all, "category", "categories"),
    wagers > 0 ? plural(wagers, "wager clue") : "No wager clues",
    settings.finalRound ? "Final round" : "No final round",
    settings.timers.enabled ? "Timers on" : "Timers off",
  ];
  // The line may only break after a dot, so the spaces inside a part don't break.
  return parts.map((part) => part.replaceAll(" ", "\u00a0")).join("\u00a0· ");
}

/**
 * The game's settings. Each one applies as soon as it's changed. The counts are upper limits, so
 * they go with every pack; the menus only offer what makes a difference with this one.
 */
export function LobbySettings({
  settings,
  pack,
  disabled,
  onChange,
}: {
  settings: GameSettings;
  /** The size of each round in the room's own copy of the pack. */
  pack: readonly RoundSize[];
  disabled: boolean;
  onChange: (patch: SettingsPatch) => void;
}) {
  const id = useId();
  const { timers } = settings;
  const boards = boardSizes(settings, pack);
  const most = Math.max(0, ...pack.slice(0, settings.rounds).map(({ categories }) => categories));
  return (
    <fieldset className="lobby-settings" disabled={disabled} aria-label="Game settings">
      <div>
        <div className="lobby-setting" role="group" aria-labelledby={`${id}-rounds`}>
          <span id={`${id}-rounds`}>Rounds</span>
          <span className="segmented">
            {([1, 2] as const).map((count) => (
              <button
                key={count}
                type="button"
                aria-pressed={boards.length === count}
                disabled={pack.length < count}
                onClick={() => {
                  // With a small pack "1" can be on without being the limit. Pressing it changes nothing.
                  if (boards.length !== count) onChange({ rounds: count });
                }}
              >
                {count}
              </button>
            ))}
          </span>
        </div>
        <Menu
          label="Categories per round"
          value={settings.categoriesPerRound < most ? settings.categoriesPerRound : MAX_CATEGORIES}
          choices={[...countTo(most - 1).slice(1), MAX_CATEGORIES]}
          describe={(count) => (count === MAX_CATEGORIES ? "All" : String(count))}
          onChange={(categoriesPerRound) => onChange({ categoriesPerRound })}
        />
        {boards.map((board, round) => (
          <Menu
            key={round}
            label={boards.length === 1 ? "Wager clues" : `Wager clues, round ${round + 1}`}
            value={Math.min(settings.wagerClues[round], maxWagerClues(board))}
            choices={countTo(maxWagerClues(board))}
            onChange={(count) =>
              onChange({ wagerClues: round === 0 ? [count, null] : [null, count] })
            }
          />
        ))}
      </div>
      <div>
        <Switch
          label="Final round"
          checked={settings.finalRound}
          onChange={(finalRound) => onChange({ finalRound })}
        />
        <Switch
          label="Fair buzzing"
          detail="Evens out phone lag"
          checked={settings.fairBuzzing}
          onChange={(fairBuzzing) => onChange({ fairBuzzing })}
        />
        <Switch
          label="False-start lockout"
          detail="¼ second for tapping early"
          checked={settings.falseStartLockout}
          onChange={(falseStartLockout) => onChange({ falseStartLockout })}
        />
      </div>
      <div>
        <Switch
          label="Timers"
          checked={timers.enabled}
          onChange={(enabled) => onChange({ timers: { enabled } })}
        />
        {timers.enabled
          ? TIMES.filter(({ key }) => key !== "finalAnswerMs" || settings.finalRound).map(
              ({ key, label, seconds }) => {
                const current = Math.round(timers[key] / 1000);
                // A game from before these menus can have any number of seconds.
                const choices = [...new Set([...seconds, current])].sort((a, b) => a - b);
                return (
                  <Menu
                    key={key}
                    label={label}
                    value={current}
                    choices={choices}
                    describe={(count) => `${count} sec`}
                    onChange={(value) => onChange({ timers: { [key]: value * 1000 } })}
                  />
                );
              },
            )
          : null}
      </div>
    </fieldset>
  );
}

function Menu({
  label,
  value,
  choices,
  describe = String,
  onChange,
}: {
  label: string;
  value: number;
  choices: readonly number[];
  /** What a choice is called, when that isn't just the number. */
  describe?: (choice: number) => string;
  onChange: (value: number) => void;
}) {
  const id = useId();
  return (
    <div className="lobby-setting">
      <label htmlFor={id}>{label}</label>
      <select
        id={id}
        className="input num"
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      >
        {choices.map((choice) => (
          <option key={choice} value={choice}>
            {describe(choice)}
          </option>
        ))}
      </select>
    </div>
  );
}

function Switch({
  label,
  detail,
  checked,
  onChange,
}: {
  label: string;
  /** What it does, in a few words. */
  detail?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <label className="check lobby-setting">
      <span>
        <span id={`${id}-name`}>{label}</span>
        {detail ? (
          <span id={`${id}-detail`} className="field__hint">
            {detail}
          </span>
        ) : null}
      </span>
      <input
        type="checkbox"
        checked={checked}
        aria-labelledby={`${id}-name`}
        aria-describedby={detail ? `${id}-detail` : undefined}
        onChange={(event) => onChange(event.target.checked)}
      />
    </label>
  );
}
