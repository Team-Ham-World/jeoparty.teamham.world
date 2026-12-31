"use client";

import { useRef, type MouseEvent } from "react";

const SOON = 500; // Milliseconds: the usual time for a double click.
const NEAR = 24; // Pixels: how far apart two quick taps of a finger can be.

interface Press {
  /** What it was for. Undefined for a double click that began on the page before this one. */
  on: Element | undefined;
  x: number;
  y: number;
  at: number;
}

/**
 * Whoever presses twice at one place means what was there the first time. Something else can be
 * there by then: a clue has opened over its box, or the page has moved to show the buttons of a
 * category, and "Remove" is where its name was. So that second press does nothing. The same thing
 * can be pressed as fast as anybody likes. Goes on an element, for everything in it.
 */
export function useStrayPressGuard() {
  const last = useRef<Press | null>(null);
  const isStray = useRef(false);

  function guard(event: MouseEvent) {
    if (event.detail === 0) return; // From a key, or a screen reader.
    if (event.type === "mousedown") {
      const { clientX: x, clientY: y, timeStamp: at } = event;
      const target = event.target as Element;
      const on = target.closest("button, a, input, textarea") ?? target;
      const before = last.current;
      // A computer counts the clicks of its mouse, at the speed that is set there. A phone doesn't.
      const isAgain =
        event.detail > 1 ||
        (before && at - before.at < SOON && Math.hypot(x - before.x, y - before.y) < NEAR);
      const meant = isAgain ? before?.on : on;
      last.current = { on: meant, x, y, at };
      isStray.current = on !== meant;
    }
    if (!isStray.current) return;
    event.preventDefault();
    event.stopPropagation();
  }

  return { onMouseDownCapture: guard, onMouseUpCapture: guard, onClickCapture: guard };
}
