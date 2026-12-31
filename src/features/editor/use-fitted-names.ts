"use client";

import { useLayoutEffect, type RefObject } from "react";

/**
 * The names on a board all have letters of the same width: the widest at which every word still
 * fits its column whole. If even narrow letters are too wide, they also get a tenth smaller.
 * CSS can't work that out, so this measures the longest words and tells it the result.
 */
export function useFittedNames(board: RefObject<HTMLElement | null>, names: readonly string[]) {
  const words = [...new Set(names.flatMap((name) => name.split(/\s+/)))].join(" ");
  const count = names.length;
  useLayoutEffect(() => {
    const element = board.current;
    if (!element || typeof ResizeObserver === "undefined") return; // jsdom has no layout.
    let isOpen = true;
    const fit = () => {
      if (isOpen) fitNames(element, words.split(" "));
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    // The letters can still be those of the stand-in font.
    void document.fonts.ready.then(fit);
    return () => {
      isOpen = false;
      observer.disconnect();
    };
  }, [board, words, count]);
}

/** Georama's widths in percent. From each one to the next, a word widens evenly. */
const STOPS = [62.5, 87.5, 100];
const [NARROWEST] = STOPS;
const USUAL = 96;

function fitNames(board: HTMLElement, words: string[]) {
  const name = board.querySelector<HTMLElement>(".ed-name > :first-child");
  if (!name || name.clientWidth === 0) return;
  board.style.removeProperty("--name-size"); // Measured at full size.
  const widths = longestAt(name, words);
  const room = name.clientWidth - 1;

  let [size, width] = [1, USUAL];
  while (width > NARROWEST && widthAt(width, widths) * size > room) {
    width = Math.max(NARROWEST, width - 2);
    if (width < 78 && size === 1) [size, width] = [0.9, 87.5];
  }
  board.style.setProperty("--name-size", `calc(var(--name) * ${size})`);
  board.style.setProperty("--name-width", `${width}%`);
  board.style.setProperty("--head-now", `${name.parentElement!.offsetHeight}px`);
}

/** How wide the longest of the words is at each of the stops, in pixels. */
function longestAt(name: HTMLElement, words: string[]): number[] {
  const probe = document.createElement("span");
  probe.className = "ed-probe";
  probe.append(
    ...words.map((word) => {
      const box = document.createElement("span");
      box.textContent = word;
      return box;
    }),
  );
  name.append(probe);
  const boxes = [...probe.children];
  const longest = STOPS.map((stop) => {
    probe.style.fontStretch = `${stop}%`;
    return Math.max(...boxes.map((box) => box.getBoundingClientRect().width));
  });
  probe.remove();
  return longest;
}

function widthAt(percent: number, widths: number[]): number {
  const i = percent > STOPS[1] ? 1 : 0;
  const share = (percent - STOPS[i]) / (STOPS[i + 1] - STOPS[i]);
  return widths[i] + share * (widths[i + 1] - widths[i]);
}
