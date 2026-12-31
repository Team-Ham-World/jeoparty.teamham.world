"use client";

import { useState, type KeyboardEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { MAX_ROUNDS } from "@/features/content";
import { Icon } from "@/features/ui/icons";
import { isComposing } from "./fields";
import { GrowingField } from "./growing-field";
import { isUnused, roundName, tabOf, type Sheet, type Spot, type Tab } from "./pack-draft";

const tabId = (tab: Tab) => `ed-tab-${tab}`;
export const focusTab = (tab: Tab) => document.getElementById(tabId(tab))?.focus();
const tabName = (sheet: Sheet, tab: Tab) =>
  tab === "final" ? "Final" : roundName(sheet.rounds[tab], tab);

const BOARD_ID = "ed-board";
/** What the tabs switch: the board below them. A tab that is being renamed can't name it. */
export const boardProps = (sheet: Sheet, tab: Tab) =>
  ({ id: BOARD_ID, role: "tabpanel", "aria-label": tabName(sheet, tab) }) as const;

/**
 * The parts of a pack, one at a time: its rounds and the final clues. Each says how much it still
 * needs. Pressing the round that is open already lets its author write another name for it, which
 * the big screen shows when the round begins.
 */
export function PackTabs({
  sheet,
  gaps,
  tab,
  onTab,
  onRename,
  onAddRound,
  onRemoveRound,
  children,
}: {
  sheet: Sheet;
  gaps: readonly Spot[];
  tab: Tab;
  onTab: (tab: Tab) => void;
  onRename: (round: number, title: string) => void;
  onAddRound: () => void;
  onRemoveRound: () => void;
  /** Stands on the right of the tabs, where there is room for it. */
  children: ReactNode;
}) {
  const [isRenaming, setIsRenaming] = useState(false);
  const tabs: Tab[] = [...sheet.rounds.keys(), "final"];

  function goTo(next: Tab) {
    onTab(next);
    focusTab(next);
  }

  function onKeyDown(event: KeyboardEvent) {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    goTo(tabs[(tabs.indexOf(tab) + step + tabs.length) % tabs.length]);
  }

  return (
    <div className="ed-tabs">
      <div className="ed-tabs__list" role="tablist" aria-label="Parts of the pack">
        {tabs.map((each) => {
          const isOpen = each === tab;
          const name = tabName(sheet, each);
          const count = gaps.filter((gap) => tabOf(gap, sheet) === each).length;
          if (isOpen && isRenaming && each !== "final")
            return (
              <RoundName
                key={each}
                number={each + 1}
                title={sheet.rounds[each].title}
                onTitle={(title) => onRename(each, title)}
                onDone={({ isKey }) => {
                  flushSync(() => setIsRenaming(false));
                  if (isKey) focusTab(each);
                }}
              />
            );
          return (
            <button
              key={each}
              id={tabId(each)}
              type="button"
              role="tab"
              className="ed-tab"
              aria-label={count > 0 ? `${name}, ${count} to go` : undefined}
              aria-selected={isOpen}
              aria-controls={isOpen ? BOARD_ID : undefined}
              tabIndex={isOpen ? 0 : -1}
              title={isOpen && each !== "final" ? "Rename" : undefined}
              onClick={() => {
                if (!isOpen) goTo(each);
                else if (each !== "final") setIsRenaming(true);
              }}
              onKeyDown={onKeyDown}
            >
              {name}
              {count > 0 ? <span className="ed-tab__count num">{count}</span> : null}
              {isOpen ? <span className="ed-tab__line" /> : null}
            </button>
          );
        })}
      </div>
      {sheet.rounds.length < MAX_ROUNDS ? (
        <button type="button" className="ed-tab" onClick={onAddRound}>
          <Icon name="plus" /> Round {sheet.rounds.length + 1}
        </button>
      ) : null}
      {children}
      <div className="ed-tabs__side">
        {tab === "final" ? (
          <span>{finalCount(sheet) > 1 ? "One gets picked" : "One is enough"}</span>
        ) : tab > 0 ? (
          <button type="button" onClick={onRemoveRound}>
            Remove round{"\u00a0"}
            {tab + 1}
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** How many final clues have something in them. A game plays one of them. */
function finalCount({ rounds }: Sheet): number {
  return rounds.flatMap(({ categories }) => categories).filter((c) => !isUnused(c.finalClue))
    .length;
}

/** Stands in for the tab of a round while its name is written. */
function RoundName({
  number,
  title,
  onTitle,
  onDone,
}: {
  number: number;
  title: string;
  onTitle: (title: string) => void;
  /** With a key, or by going somewhere else. */
  onDone: (by: { isKey: boolean }) => void;
}) {
  const [before] = useState(title);
  return (
    <span
      className="ed-tab ed-tab--name"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || isComposing(event)) return;
        if (title !== before) onTitle(before);
        onDone({ isKey: true });
      }}
    >
      <GrowingField
        oneLine
        autoFocus
        aria-label={`Round ${number} name`}
        placeholder={`Round ${number}`}
        maxLength={120}
        value={title}
        onValue={onTitle}
        onFocus={(event) => event.currentTarget.select()}
        onBlur={() => onDone({ isKey: false })}
        onDone={() => onDone({ isKey: true })}
      />
      <span className="ed-tab__line" />
    </span>
  );
}
