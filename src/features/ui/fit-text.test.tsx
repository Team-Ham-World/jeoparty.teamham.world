// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CUT, FitBlock, FitText, balance, breakPoints, drawn, tidy } from "./fit-text";

describe("where big words may break", () => {
  it("breaks at spaces and between the longer parts of a username", () => {
    expect(breakPoints("Who is GLaDOS?")).toEqual(["Who ", "is ", "GLaDOS?"]);
    expect(breakPoints("bartholomew.featherstonehaugh")).toEqual([
      "bartholomew.",
      "featherstonehaugh",
    ]);
  });

  it("cuts an endless word in half only where asked, and draws a hyphen there", () => {
    expect(breakPoints("bartholomewfeatherstonehaugh")).toHaveLength(1);
    const halves = breakPoints("bartholomewfeatherstonehaugh", CUT);
    expect(halves.map(drawn)).toEqual(["bartholomewfea-", "therstonehaugh"]);
    expect(drawn(halves.join(""))).toBe("bartholomewfeatherstonehaugh");
    expect(breakPoints("scarlet_the_magnificent", CUT)).toEqual(
      breakPoints("scarlet_the_magnificent"),
    );
  });

  it("can cut without a hyphen, which would look like part of an answer", () => {
    expect(breakPoints("3141592653589793238462643383", "").map(drawn)).toEqual([
      "31415926535897",
      "93238462643383",
    ]);
  });

  it("never cuts through a letter with an accent, or an emoji made of several", () => {
    expect(breakPoints("e\u0301".repeat(23), CUT).map(drawn)).toEqual([
      `${"e\u0301".repeat(12)}-`,
      "e\u0301".repeat(11),
    ]);
    expect(breakPoints("👨‍👩‍👧".repeat(21), CUT).map(drawn)).toEqual([
      `${"👨‍👩‍👧".repeat(11)}-`,
      "👨‍👩‍👧".repeat(10),
    ]);
  });

  it("never cuts a word in a browser that can't tell whole letters", async () => {
    vi.stubGlobal("Intl", {});
    vi.resetModules();
    const older = await import("./fit-text");
    vi.unstubAllGlobals();
    expect(older.breakPoints("a".repeat(21), older.CUT)).toEqual(["a".repeat(21)]);
  });

  it("leaves numbers and short bits together", () => {
    expect(breakPoints("3.14")).toEqual(["3.14"]);
    expect(breakPoints("r-dani")).toEqual(["r-dani"]);
    expect(breakPoints("santos_jr")).toEqual(["santos_jr"]);
  });

  it.each(["", " ", "Ivvy", "a  b", "maximiliana.delacruz-santos_jr", "What's 1,000 − 7?"])(
    "never changes the text %j",
    (text) => {
      expect(breakPoints(text).join("")).toBe(text);
    },
  );
});

describe("sharing words between lines", () => {
  it("keeps the longest line as short as possible", () => {
    expect(balance([5, 5, 5, 5], 2)).toEqual([2, 2]);
    expect(balance([10, 3, 3, 3], 2)).toEqual([1, 3]);
    expect(balance([4, 4, 9, 4], 3)).toEqual([2, 1, 1]);
  });

  it("puts everything on one line when asked for one", () => {
    expect(balance([1, 2, 3], 1)).toEqual([3]);
  });
});

describe("without layout", () => {
  it("shows the words as they are, and hand-picked lines still read as a sentence", () => {
    const { container } = render(<FitText text={["You're", "up!"]} />);
    expect(container.querySelectorAll(".fit__line")).toHaveLength(2);
    expect(container.textContent).toBe("You’re up!");
  });
});

describe("what is drawn for a text", () => {
  it.each([
    ["You're up!", "You’re up!"],
    ["The 1990's", "The 1990’s"],
    ["O'Brien", "O’Brien"],
    ['This play opens with "Who\'s there?"', "This play opens with “Who’s there?”"],
    ["It means 'to the tooth'.", "It means ‘to the tooth’."],
    ["She is 6'2\" and he is 5'11\"", "She is 6'2\" and he is 5'11\""],
    ['A 24" screen', 'A 24" screen'],
    ['Python prints this: print("hello")', 'Python prints this: print("hello")'],
    ['["a", "b"][0]', '["a", "b"][0]'],
  ])("draws %j as %j", (typed, shown) => {
    expect(tidy(typed)).toBe(shown);
  });

  it("leaves every mark in an answer alone", () => {
    expect(tidy('It\'s "Hamlet"', true)).toBe('It\'s "Hamlet"');
  });

  it("puts what somebody typed on several lines on one", () => {
    expect(tidy("What is\nHAL\r\n\t9000?")).toBe("What is HAL 9000?");
    const { container } = render(<FitText text={"What is\nHAL 9000?"} natural />);
    expect(container.textContent).toBe("What is HAL 9000?");
  });
});

describe("with layout", () => {
  /** How wide a letter is, and the two things a browser would notice by itself. */
  const layout = { letter: 100, resize: () => {}, fontArrives: async () => {} };

  /** jsdom has neither layout nor a canvas, so both are stand-ins: every letter is as wide as the next. */
  function pretendToHaveLayout({
    canvas = "works",
    width = 800,
    height = 400,
  }: { canvas?: "works" | "blocked"; width?: number; height?: number } = {}) {
    layout.letter = 100;
    const style = document.createElement("style");
    style.textContent = ".fit { font-size: 200px; padding: 0px; }";
    document.head.append(style);
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          layout.resize = () => act(() => callback());
        }
        observe() {}
        disconnect() {}
      },
    );
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(width);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(height);
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.textContent.length * layout.letter;
    });
    const font = new Promise<void>((done) => {
      layout.fontArrives = () => act(async () => done());
    });
    // Safari says that a font is there while it is still on its way.
    const fonts = { check: () => true, load: () => font };
    Object.defineProperty(document, "fonts", { configurable: true, value: fonts });
    // Like a browser: marks have no width, and reading 0 columns of pixels throws.
    const isMark = (letter: string) => /^[\u200D\u20E3\uFE0F\u0301]$/.test(letter);
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      canvas: document.createElement("canvas"),
      measureText: (text: string) => ({
        width: isMark(text) ? 0 : text.length * layout.letter,
        actualBoundingBoxAscent: /[Å🎉]/u.test(text) ? 190 : 150,
        actualBoundingBoxDescent: text.includes(",") ? 40 : 0,
      }),
      fillText() {},
      getImageData(_x: number, _y: number, width: number, height: number) {
        if (canvas === "blocked") throw new DOMException("no reading", "SecurityError");
        if (width < 1) throw new DOMException("0 wide", "IndexSizeError");
        return { data: new Uint8ClampedArray(width * height * 4).fill(255) };
      },
    } as unknown as CanvasRenderingContext2D);
  }

  const lineOf = (container: HTMLElement) => container.querySelector<HTMLElement>(".fit__line")!;
  const sizeOf = (container: HTMLElement) => lineOf(container).style.getPropertyValue("--fit");
  const isFitted = (container: HTMLElement) => sizeOf(container) !== "";

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    Reflect.deleteProperty(document, "fonts");
    document.head.replaceChildren();
  });

  it.each(["I ❤️ NY", "❤️", "1️⃣", "👨‍👩‍👧", "cafe\u0301", "😀 is a grin", " "])(
    "fits %j, whatever its last letter is made of",
    (text) => {
      pretendToHaveLayout();
      const { container } = render(<FitText text={text} lines={3} fill />);
      expect(isFitted(container)).toBe(true);
      expect(container.textContent).toBe(text);
      expect(container.querySelector(".fit__probe")).toBeNull();
    },
  );

  it.each([
    ["HA", 0.76],
    ["Å", 0.95],
    ["🎉", 0.95],
    ["ال\u0652", 0.82], // Safari is a little off about such marks, so they get spare room
  ])("keeps all of %j inside a low box", (text, rise) => {
    pretendToHaveLayout({ height: 150 });
    const { container } = render(<FitText text={text} fill />);
    const { marginTop, marginBottom } = lineOf(container).style;
    const size = parseFloat(sizeOf(container)) * 200;
    const [above, below] = [marginTop, marginBottom].map((ems) => (parseFloat(ems) || 0) * size);
    // The line is centered in the box, and letters stand 0.37 em below the middle of a line.
    const middle = (150 + above - below) / 2;
    expect(middle + (0.37 - rise) * size).toBeGreaterThan(-0.5);
    expect(rise * size).toBeGreaterThan(130); // and it is no smaller than it has to be
  });

  it("makes the numbers of a column the same size, with or without a comma", () => {
    pretendToHaveLayout({ height: 150 });
    const score = (text: string) => render(<FitText text={text} natural fill end />).container;
    expect(sizeOf(score("1,200"))).toBe(sizeOf(score("600")));
    const answer = render(<FitText text="1,200" natural fill />).container;
    expect(parseFloat(sizeOf(answer))).toBeLessThan(parseFloat(sizeOf(score("600"))));
  });

  it("draws an answer exactly as it was typed, also when a word must be cut", () => {
    pretendToHaveLayout({ width: 200 });
    const digits = "3141592653589793238462643383";
    const answer = render(<FitText text={digits} lines={3} natural asTyped fill />).container;
    expect(answer.querySelectorAll(".fit__line")).toHaveLength(2);
    expect(answer.textContent).toBe(digits);
    const name = render(<FitText text="bartholomewfeatherstonehaugh" lines={3} natural fill />);
    expect(name.container.textContent).toBe("bartholomewfea-therstonehaugh");
    const quoted = render(<FitText text={'L\'autre "Tosca"'} lines={3} natural asTyped fill />);
    expect(quoted.container.textContent).toBe('L\'autre "Tosca"');
  });

  it("fits again when the box only gets another height, because its CSS allows another size", () => {
    pretendToHaveLayout();
    const { container } = render(<FitText text="featherstonehaugh" />);
    expect(parseFloat(sizeOf(container))).toBeLessThan(1);
    document.head.querySelector("style")!.textContent = ".fit { font-size: 100px; padding: 0px; }";
    layout.resize();
    expect(parseFloat(sizeOf(container))).toBe(1);
  });

  it("fits again when its font arrives late, as its letters have another width", async () => {
    pretendToHaveLayout();
    const { container } = render(<FitText text="featherstonehaugh" />);
    const before = parseFloat(sizeOf(container));
    layout.letter = 200;
    await layout.fontArrives();
    expect(parseFloat(sizeOf(container))).toBeCloseTo(before / 2);
  });

  it("leaves words alone if the font was there, or if they are gone when it arrives", async () => {
    const onFit = vi.fn();
    pretendToHaveLayout();
    render(<FitText text="in time" onFit={onFit} />);
    await layout.fontArrives();
    expect(onFit).toHaveBeenCalledTimes(1);

    pretendToHaveLayout();
    const { unmount } = render(<FitText text="too late" onFit={onFit} />);
    unmount();
    layout.letter = 200;
    await layout.fontArrives();
    expect(onFit).toHaveBeenCalledTimes(2);
  });

  describe("a long text in a box", () => {
    /** A text that is `height` px high at its largest, and less when it gets smaller. */
    function pretendToBeLong(height: number) {
      pretendToHaveLayout({ height: 400 });
      vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (
        this: HTMLElement,
      ) {
        return height * parseFloat(this.style.fontSize);
      });
    }
    const show = (least: number) =>
      render(
        <FitBlock refit="" least={least}>
          A long question
        </FitBlock>,
      ).container;
    const textSize = (container: HTMLElement) =>
      parseFloat(container.querySelector<HTMLElement>(".fit-block__body")!.style.fontSize);
    const hasMore = (container: HTMLElement) =>
      container.querySelector<HTMLElement>(".fit-block")!.dataset.more !== undefined;

    it("is as large as it can be", () => {
      pretendToBeLong(800);
      const container = show(0.1);
      expect(textSize(container)).toBeCloseTo(0.5, 2);
      expect(hasMore(container)).toBe(false);
    });

    it("never gets smaller than allowed: then there is more to scroll to", () => {
      pretendToBeLong(800);
      const container = show(0.6);
      expect(textSize(container)).toBe(0.6);
      expect(hasMore(container)).toBe(true);
    });
  });

  it("still fits when a browser won't let the page read a canvas", async () => {
    // A new copy of the module: it remembers its canvas and the letters it has looked at.
    vi.resetModules();
    const { FitText } = await import("./fit-text");
    pretendToHaveLayout({ canvas: "blocked" });
    const complain = vi.spyOn(console, "error").mockImplementation(() => {});
    const { container } = render(<FitText text="Zoë" fill />);
    expect(isFitted(container)).toBe(true);
    expect(complain).toHaveBeenCalledWith(
      "Couldn’t look at the edges of a letter",
      expect.objectContaining({ name: "SecurityError" }),
    );
  });
});
