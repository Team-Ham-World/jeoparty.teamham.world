"use client";

import { useId } from "react";
import type { QuestionPack } from "@/features/content";
import type { GameSettings, SettingsPatch, TimerSettings } from "@/features/engine/contract";
import { plural } from "@/features/ui/format";

/** The board shape of the room's own copy of the pack, which later edits to the pack don't change. */
type PackSize = QuestionPack["dimensions"] | null;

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

function maxCategoriesPerRound(rounds: number, pack: PackSize): number {
  return Math.max(1, Math.min(6, pack ? Math.floor(pack.categories / rounds) : 6));
}

function maxWagerClues(categoriesPerRound: number, pack: PackSize): number {
  return Math.min(3, pack ? categoriesPerRound * pack.cluesPerCategory : 3);
}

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
 * A change, with the counts of categories and wager clues that no longer fit the board after it.
 * It leaves out everything else, because that can be changed in another tab at the same time.
 */
function fitted(settings: GameSettings, patch: SettingsPatch, pack: PackSize): SettingsPatch {
  const { rounds, ...next } = withPatch(settings, patch);
  const perRound = Math.min(next.categoriesPerRound, maxCategoriesPerRound(rounds, pack));
  const most = maxWagerClues(perRound, pack);
  const [first, second] = next.wagerClues;
  return {
    ...patch,
    ...(perRound < next.categoriesPerRound && { categoriesPerRound: perRound }),
    ...((first > most || second > most) && {
      wagerClues: [Math.min(first, most), Math.min(second, most)] as const,
    }),
  };
}

/**
 * "2 rounds · 6 categories each · 3 wager clues · Final round · Timers on", or
 * "1 round · 6 of 7 categories · …" when that leaves some of the pack out.
 */
export function describeSettings(settings: GameSettings, pack: PackSize): string {
  const { rounds, categoriesPerRound, wagerClues, finalRound, timers } = settings;
  const wagers = wagerClues[0] + (rounds > 1 ? wagerClues[1] : 0);
  const all = pack?.categories ?? categoriesPerRound;
  const parts = [
    plural(rounds, "round"),
    rounds > 1
      ? `${plural(categoriesPerRound, "category", "categories")} each`
      : categoriesPerRound < all
        ? `${categoriesPerRound} of ${all} categories`
        : plural(categoriesPerRound, "category", "categories"),
    wagers > 0 ? plural(wagers, "wager clue") : "No wager clues",
    finalRound ? "Final round" : "No final round",
    timers.enabled ? "Timers on" : "Timers off",
  ];
  // The line may only break after a dot, so the spaces inside a part don't break.
  return parts.map((part) => part.replaceAll(" ", "\u00a0")).join("\u00a0· ");
}

/**
 * The game's settings. Each one applies as soon as it's changed. Only what the
 * pack can hold is offered; the server checks every change and says why it
 * refuses one.
 */
export function LobbySettings({
  settings,
  pack,
  disabled,
  onChange,
}: {
  settings: GameSettings;
  pack: PackSize;
  disabled: boolean;
  onChange: (patch: SettingsPatch) => void;
}) {
  const id = useId();
  const { rounds, categoriesPerRound, wagerClues, timers } = settings;
  const change = (patch: SettingsPatch) => onChange(fitted(settings, patch, pack));
  /** A board that is as full as it can be stays that way: three in each of two rounds, six in one. */
  const changeRounds = (count: 1 | 2) => {
    const most = maxCategoriesPerRound(count, pack);
    const isFull = categoriesPerRound === maxCategoriesPerRound(rounds, pack);
    change({
      rounds: count,
      ...(isFull && categoriesPerRound < most && { categoriesPerRound: most }),
    });
  };
  const wagerChoices = countTo(maxWagerClues(categoriesPerRound, pack));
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
                aria-pressed={rounds === count}
                disabled={count === 2 && pack !== null && pack.categories < 2}
                onClick={() => changeRounds(count)}
              >
                {count}
              </button>
            ))}
          </span>
        </div>
        <Menu
          label="Categories per round"
          value={categoriesPerRound}
          choices={countTo(maxCategoriesPerRound(rounds, pack)).slice(1)}
          onChange={(count) => change({ categoriesPerRound: count })}
        />
        <Menu
          label={rounds === 1 ? "Wager clues" : "Wager clues, round 1"}
          value={wagerClues[0]}
          choices={wagerChoices}
          onChange={(count) => change({ wagerClues: [count, null] })}
        />
        {rounds === 2 ? (
          <Menu
            label="Wager clues, round 2"
            value={wagerClues[1]}
            choices={wagerChoices}
            onChange={(count) => change({ wagerClues: [null, count] })}
          />
        ) : null}
      </div>
      <div>
        <Switch
          label="Final round"
          checked={settings.finalRound}
          onChange={(finalRound) => change({ finalRound })}
        />
        <Switch
          label="Fair buzzing"
          detail="Evens out phone lag"
          checked={settings.fairBuzzing}
          onChange={(fairBuzzing) => change({ fairBuzzing })}
        />
        <Switch
          label="False-start lockout"
          detail="¼ second for tapping early"
          checked={settings.falseStartLockout}
          onChange={(falseStartLockout) => change({ falseStartLockout })}
        />
      </div>
      <div>
        <Switch
          label="Timers"
          checked={timers.enabled}
          onChange={(enabled) => change({ timers: { enabled } })}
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
                    unit="sec"
                    onChange={(value) => change({ timers: { [key]: value * 1000 } })}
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
  unit,
  onChange,
}: {
  label: string;
  value: number;
  choices: readonly number[];
  unit?: string;
  onChange: (value: number) => void;
}) {
  const id = useId();
  return (
    <div className="lobby-setting">
      <label htmlFor={id}>{label}</label>
      <select
        id={id}
        className="input num"
        data-unit={unit}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      >
        {choices.map((choice) => (
          <option key={choice} value={choice}>
            {unit ? `${choice} ${unit}` : choice}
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
