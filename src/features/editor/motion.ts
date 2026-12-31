/**
 * Small movements that show where something on the board went. None of them holds anything up:
 * whatever changed is there at once, and only looks as if it is still on its way. People who prefer
 * less motion don't see them, and neither do the tests, because jsdom can't animate.
 */
import { flushSync } from "react-dom";

const EASE = "cubic-bezier(0.16, 1, 0.3, 1)"; // --ease in globals.css
const OURS = "ed-motion";

function play(
  element: Element,
  keyframes: Keyframe[],
  options: KeyframeAnimationOptions,
): Animation | null {
  const isCalm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  if (isCalm || typeof element.animate !== "function") return null;
  return element.animate(keyframes, { id: OURS, easing: EASE, ...options });
}

/** Ends a movement that is still going on, so that the element is measured where it belongs. */
function settle(element: Element): void {
  for (const animation of element.getAnimations?.() ?? [])
    if (animation.id === OURS) animation.cancel();
}

const AT_HOME: Keyframe = { transform: "none", transformOrigin: "0 0" };

/** How to draw an element so that it covers another place. */
function covering(element: Element, place: DOMRect): Keyframe {
  settle(element);
  const own = element.getBoundingClientRect();
  const [x, y] = [place.left - own.left, place.top - own.top];
  const [wide, high] = [place.width / own.width, place.height / own.height];
  return { transform: `translate(${x}px, ${y}px) scale(${wide}, ${high})`, transformOrigin: "0 0" };
}

/** An element comes out of another place: a clue out of its box on the board. */
export function growFrom(element: Element, place: DOMRect): void {
  play(element, [covering(element, place), AT_HOME], { duration: 400 });
}

/**
 * And goes back into one, which shows through at the end. Only its shape does, on a veil over the
 * page (`.ed-leaving` in editor.css): the element itself can go right away, so that nobody has to
 * wait before pressing the next thing.
 */
export function shrinkInto(element: Element, place: DOMRect): void {
  settle(element);
  const { left, top, width, height } = element.getBoundingClientRect();
  const veil = document.createElement("div");
  const shape = document.createElement("div");
  veil.className = "ed-leaving";
  Object.assign(shape.style, {
    left: `${left}px`,
    top: `${top}px`,
    width: `${width}px`,
    height: `${height}px`,
  });
  veil.append(shape);
  document.body.append(veil);
  const way = play(
    shape,
    [
      { ...AT_HOME, opacity: 1 },
      { opacity: 1, offset: 0.9 },
      { ...covering(shape, place), opacity: 0 },
    ],
    { duration: 280, fill: "forwards" },
  );
  if (way) way.onfinish = () => veil.remove();
  else veil.remove();
}

/** Everything on the board that can move: names and clues, each with an id that goes with it. */
const parts = () => [...document.querySelectorAll<HTMLElement>("[data-part]")];

/** Changes the board. What was already there glides to its new place, and what is new fades in. */
export function rearrange(change: () => void): void {
  const before = new Map(parts().map((part) => [part.dataset.part, part.getBoundingClientRect()]));
  flushSync(change);
  const all = parts();
  all.forEach(settle);
  const moves = all.map((part) => {
    const [from, to] = [before.get(part.dataset.part), part.getBoundingClientRect()];
    return { part, isNew: !from, x: (from ?? to).left - to.left, y: (from ?? to).top - to.top };
  });
  for (const { part, isNew, x, y } of moves) {
    if (isNew)
      play(
        part,
        [
          { opacity: 0, transform: "scale(0.94)" },
          { opacity: 1, transform: "none" },
        ],
        {
          duration: 360,
        },
      );
    else if (Math.abs(x) + Math.abs(y) > 1)
      play(part, [{ transform: `translate(${x}px, ${y}px)` }, { transform: "none" }], {
        duration: 420,
      });
  }
}
