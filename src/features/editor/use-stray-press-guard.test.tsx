// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useStrayPressGuard } from "./use-stray-press-guard";

/** Two things that can be pressed, and what of that reached them. */
function Page({ reached }: { reached: string[] }) {
  const tell = (event: { type: string; currentTarget: Element }) =>
    void reached.push(`${event.currentTarget.textContent} ${event.type}`);
  const all = { onMouseDown: tell, onMouseUp: tell, onClick: tell };
  return (
    <div {...useStrayPressGuard()}>
      <button {...all}>
        <i>Name</i>
      </button>
      <button {...all}>Remove</button>
    </div>
  );
}

const PRESS = ["mousedown", "mouseup", "click"];

function open() {
  const now = vi.spyOn(Date, "now"); // jsdom takes the time of an event from this.
  const reached: string[] = [];
  render(<Page reached={reached} />);
  /** Resolves to what reached it. Whatever didn't has to be off for the browser as well. */
  return (
    name: string,
    { at, x = 100, detail = 1 }: { at: number; x?: number; detail?: number },
  ) => {
    now.mockReturnValue(at);
    reached.length = 0;
    const isAllowed = PRESS.map((type) =>
      fireEvent(
        screen.getByText(name),
        new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: 50, detail }),
      ),
    );
    const isThrough = reached.length > 0;
    expect(reached).toEqual(isThrough ? PRESS.map((type) => `${name} ${type}`) : []);
    expect(isAllowed).toEqual(PRESS.map(() => isThrough));
    return isThrough;
  };
}

describe("a second press at the same place", () => {
  afterEach(() => vi.restoreAllMocks());

  it("does nothing when something else is there by then, until there is a pause", () => {
    const press = open();
    expect(press("Name", { at: 1000 })).toBe(true);
    expect(press("Remove", { at: 1400 })).toBe(false);
    expect(press("Remove", { at: 1800 })).toBe(false);
    expect(press("Name", { at: 2200 })).toBe(true);
    expect(press("Remove", { at: 2700 })).toBe(true);
  });

  it("counts when the same thing is there, or when it is somewhere else", () => {
    const press = open();
    for (const at of [1000, 1100, 1200]) expect(press("Name", { at })).toBe(true);
    expect(press("Remove", { at: 1300, x: 124 })).toBe(true);
    expect(press("Name", { at: 1400, x: 101 })).toBe(false);
  });

  it("does nothing in a double click that is slower, or that began on the page before", () => {
    const press = open();
    expect(press("Remove", { at: 1000, detail: 2 })).toBe(false);
    expect(press("Remove", { at: 1900, detail: 3 })).toBe(false);
    expect(press("Name", { at: 2800 })).toBe(true);
    expect(press("Remove", { at: 3700, detail: 2 })).toBe(false);
  });

  it("counts when it comes from a key or a screen reader", () => {
    const press = open();
    expect(press("Name", { at: 1000 })).toBe(true);
    expect(press("Remove", { at: 1100, detail: 0 })).toBe(true);
  });
});
