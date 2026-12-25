"use client";

import {
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";

/*
  Type that fits its box, whatever the words are. CSS owns the box and the
  largest size allowed (the element's own font-size); these two only shrink
  from there.

  - `FitText`: big words. It picks line breaks and a size, then stretches every
    line toward both edges with the typeface's width axis. `natural` never
    stretches: all lines share one width, at most the letters' own. That is for
    names in lists, and for answers.
  - `FitBlock`: ordinary wrapped text, at the largest size that still fits.
  - `BigWords`: whichever of the two suits a text that could be any length.

  Answers are also drawn `asTyped`: spelling, quote marks and all.

  Without layout (the server render, tests) both show the plain text.
*/

/** Georama's width axis, in percent. From each stop to the next, a line widens evenly. */
const STOPS = [62.5, 87.5, 100, 150];
const NARROWEST = STOPS[0];
const WIDEST = STOPS[STOPS.length - 1];
/** Lines sit at least this many ems apart, so close that they read as one block. */
const LEADING = 0.8;
/** Every line counts as this high at least, so lines without tall letters sit just as far apart. */
const RISE = 0.76;
/** Letters stand this far below the middle of their line, in ems. */
const STAND = 0.37;

const INK_PX = 200;

/** The font of a box, written the way a canvas and `document.fonts` want it. */
function fontOf(box: HTMLElement): string {
  const { fontWeight, fontFamily } = getComputedStyle(box);
  return `${fontWeight} ${INK_PX}px ${fontFamily}`;
}

/**
 * Runs `refit` when the box changes size, and when its font arrives if it was
 * still on its way. A box that takes its height from the words (`hasHeight` is
 * false) also gets taller by fitting them, so there a new height only counts if
 * the largest size its CSS allows changed with it. Browsers don't tell when only
 * that size changes and the box doesn't, so no screen may do that.
 */
function watchBox(box: HTMLElement, hasHeight: boolean, refit: () => void): () => void {
  if (typeof ResizeObserver === "undefined") return () => {};
  const sizeNow = () =>
    `${box.clientWidth} ${hasHeight ? box.clientHeight : ""} ${getComputedStyle(box).fontSize}`;
  let size = sizeNow();
  let isWatching = true;
  const update = () => {
    if (!isWatching) return;
    refit();
    size = sizeNow();
  };
  const observer = new ResizeObserver(() => {
    if (sizeNow() !== size) update();
  });
  observer.observe(box);

  // Words change width when their own font takes over from the stand-in. Asking
  // `fonts.check` is no use: Safari says yes while the font is still on its way.
  const [font, words] = [fontOf(box), box.textContent];
  const widthNow = () => inkIn(font)?.measureText(words).width;
  const width = widthNow();
  const [ownFont] = font.split(",");
  document.fonts.load(ownFont, words).then(
    () => {
      if (widthNow() !== width) update();
    },
    () => {}, // it never came: the words already fit in the stand-in
  );
  return () => {
    isWatching = false;
    observer.disconnect();
  };
}

/** Firefox didn't have this before version 125. */
const segmenter = "Segmenter" in Intl ? new Intl.Segmenter() : null;
/** Whole letters: an accent stays on its letter, and a family emoji stays one emoji. */
const lettersOf = (text: string) =>
  segmenter ? Array.from(segmenter.segment(text), (part) => part.segment) : Array.from(text);

/** Marks where a word was cut in two. Invisible by itself; `drawn` turns it into a hyphen. */
export const CUT = "\u00AD";

/**
 * Where a line may break: after a space, or after ".", "_" or "-" between the
 * longer parts of a username. With `cut`, a very long word is also cut in half,
 * for places where one endless username would come out far too small. The first
 * half then ends with `cut`; apart from that, joining the pieces gives back the
 * exact text. A browser that can't tell whole letters never cuts one.
 */
export function breakPoints(text: string, cut?: string): string[] {
  const pieces = text.split(/(?<=\s)(?=\S)|(?<=[^\s._-]{3}[._-])(?=[^\s._-]{3})/);
  if (cut === undefined || !segmenter) return pieces;
  return pieces.flatMap((piece) => {
    const letters = lettersOf(piece);
    const half = Math.ceil(letters.length / 2);
    return letters.length > 20
      ? [letters.slice(0, half).join("") + cut, letters.slice(half).join("")]
      : [piece];
  });
}

/** What to draw for a line: a hyphen if it ends inside a word, and no other cut marks. */
export function drawn(line: string): string {
  return line.replace(/\u00AD$/, "-").replaceAll(CUT, "");
}

/**
 * What is drawn for a text. Line breaks become spaces: where a line ends is
 * decided here. An answer (`asTyped`) is otherwise left alone, because every
 * character of it may count. Elsewhere straight quotes look like a mistake at
 * these sizes, so apostrophes inside words are drawn curly, and so are quote
 * marks with a space on their outside. 6'2" and print("hi") stay as they are.
 */
export function tidy(text: string, asTyped = false): string {
  const line = text.replace(/\s+/g, " ");
  if (asTyped) return line;
  return line
    .replace(/(?<=[\p{L}\p{N}])'(?=\p{L})/gu, "’")
    .replace(/(?<=^| )"([^"]+)"(?=$|[ .,:!?])/g, "“$1”")
    .replace(/(?<=^| )'([^']+)'(?=$|[ .,:!?])/g, "‘$1’");
}

/** Splits `widths` into `count` runs so the widest run is as narrow as possible. Returns run lengths. */
export function balance(widths: readonly number[], count: number): number[] {
  if (count <= 1 || widths.length <= 1) return [widths.length];
  let best: { widest: number; runs: number[] } | null = null;
  let first = 0;
  for (let size = 1; size <= widths.length - (count - 1); size++) {
    first += widths[size - 1];
    const rest = balance(widths.slice(size), count - 1);
    let from = size;
    let widest = first;
    for (const run of rest) {
      widest = Math.max(
        widest,
        widths.slice(from, from + run).reduce((sum, width) => sum + width, 0),
      );
      from += run;
    }
    if (!best || widest < best.widest) best = { widest, runs: [size, ...rest] };
  }
  return best?.runs ?? [widths.length];
}

let ink: CanvasRenderingContext2D | null = null;

/** A canvas for looking at letters in this font, or null if the browser won't give one. */
function inkIn(font: string): CanvasRenderingContext2D | null {
  ink ??= document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  if (ink) ink.font = font;
  return ink;
}

interface Reach {
  rise: number;
  drop: number;
}

/**
 * How far a line's letters reach above and below where they stand, in ems. The
 * ink itself tells, so accents, emoji and every alphabet get the room they need.
 */
function reachOf(line: string, font: string): Reach {
  const size = inkIn(font)?.measureText(line);
  // Safari can be this far off about marks that are placed by themselves, as in Arabic.
  const spare = /\p{M}/u.test(line) ? 0.07 : 0;
  return {
    rise: Math.max(RISE, (size?.actualBoundingBoxAscent || 0) / INK_PX + spare),
    drop: Math.max(0, (size?.actualBoundingBoxDescent || 0) / INK_PX + spare),
  };
}

interface SideGaps {
  left: number;
  right: number;
}

const NO_GAPS: SideGaps = { left: 0, right: 0 };
const knownGaps = new Map<string, SideGaps>();

/**
 * The blank space a letter has at its sides, in ems. It is found by drawing
 * the letter and looking for the first and last column with ink: Safari's
 * `measureText` doesn't tell.
 */
function inkGaps(letter: string, font: string): SideGaps {
  const ink = inkIn(font);
  if (!ink) return NO_GAPS;
  const advance = ink.measureText(letter).width;
  const width = Math.ceil(advance);
  // Accents and the invisible marks that end many emoji take no room, and a
  // canvas that is 0 px wide can't be read.
  if (width < 1) return NO_GAPS;
  ink.canvas.width = width; // also wipes the last letter and the font
  ink.canvas.height = INK_PX * 1.5;
  ink.font = font;
  ink.fillText(letter, 0, INK_PX * 1.1);
  const { data } = ink.getImageData(0, 0, width, ink.canvas.height);
  let first = width;
  let last = -1;
  for (let alpha = 3; alpha < data.length; alpha += 4) {
    if (data[alpha] < 128) continue;
    const column = ((alpha - 3) / 4) % width;
    first = Math.min(first, column);
    last = Math.max(last, column);
  }
  return last < 0 ? NO_GAPS : { left: first / INK_PX, right: (advance - last - 1) / INK_PX };
}

/**
 * `inkGaps`, remembered. The letter's width is part of the key, because the
 * same letter in the stand-in font has other gaps. It must never stop a game:
 * without it, words are only a hair off the edge.
 */
function sideGaps(letter: string, font: string): SideGaps {
  const key = `${font} ${letter} ${inkIn(font)?.measureText(letter).width}`;
  const known = knownGaps.get(key);
  if (known) return known;
  let gaps = NO_GAPS;
  try {
    gaps = inkGaps(letter, font);
  } catch (error) {
    console.error("Couldn’t look at the edges of a letter", error);
  }
  knownGaps.set(key, gaps);
  return gaps;
}

const EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20E3/u;

/**
 * That space shows at large sizes: a big "M" looks indented beside small text.
 * So the ink of a line's first and last letter lines up with the box instead.
 * The space grows a little faster than the letters do when they are stretched.
 * Emoji can't be stretched, and nearly fill their space.
 */
function sideGap(line: string, side: "left" | "right", stretch: number, font: string): number {
  const letters = lettersOf(line.trim());
  const letter = side === "left" ? letters[0] : letters[letters.length - 1];
  if (!letter || EMOJI.test(letter)) return 0;
  return sideGaps(letter, font)[side] * (stretch / 100) ** 1.4;
}

interface FittedLine {
  text: string;
  /** Font width in percent. */
  stretch: number;
  /** Letter spacing in ems. */
  track: number;
  /** How far to move the line, in ems, so its first or last letter meets the edge. */
  nudge: number;
}

interface Fitted {
  /** Share of the box's own font size. */
  scale: number;
  /** Line height, in ems. */
  leading: number;
  /** Space kept free over the first line for accents, or under the last for letters that hang. */
  above: number;
  below: number;
  lines: FittedLine[];
}

interface FitOptions {
  /** The most lines a plain string may break into. */
  lines: number;
  /** CSS gives the box a height the text must stay inside. */
  fill: boolean;
  /** Never stretch: letters stay their natural width, or get narrower to fit. */
  natural: boolean;
  /** Draw exactly what somebody typed: no curly quotes, and no hyphen where a word is cut. */
  asTyped: boolean;
  /**
   * For a column of numbers: they line up with the right edge, and their commas
   * may hang out of the box, so 1,200 is as large as the 600 below it. Needs `fill`.
   */
  end: boolean;
}

/** Lines chosen by hand keep a space between them, so the text still reads as a sentence. */
function linesOf(text: string | string[]): string[] {
  if (typeof text === "string") return [text];
  return text.map((line, index) => (index < text.length - 1 ? `${line} ` : line));
}

/** Large, so rounding to whole pixels hardly matters. */
const PROBE_PX = 400;
/**
 * A long username is better cut in half than squeezed onto one line when that
 * line is below this many px, or below this share of the largest size allowed.
 */
const TOO_SMALL_PX = 40;
const TOO_SMALL_SHARE = 0.2;
/** A line that fills less of the box than this, even in its widest letters, looks lost: a lone "is". */
const SHORT_LINE = 0.66;

function fitLines(
  box: HTMLElement,
  text: string | string[],
  { lines: maxLines, fill, natural, asTyped, end }: FitOptions,
): Fitted | null {
  const style = getComputedStyle(box);
  const width = box.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  const height = box.clientHeight;
  const largest = parseFloat(style.fontSize);
  const font = fontOf(box);
  if (width <= 0 || !largest) return null;

  const probe = document.createElement("span");
  probe.className = "fit__probe";
  probe.style.fontSize = `${PROBE_PX}px`;
  box.append(probe);
  const track = parseFloat(getComputedStyle(probe).letterSpacing) / PROBE_PX || 0;
  /**
   * Letter spacing in ems. The narrowest letters have hardly any space between
   * them, so none is taken away; `--track` counts in full from their natural
   * width up.
   */
  const trackAt = (stretch: number) =>
    track * Math.min(1, (stretch - NARROWEST) / (100 - NARROWEST));
  const measured = new Map<string, number>();
  /** Width in ems, from the ink of the first letter to the ink of the last. */
  const measure = (line: string, stretch: number) => {
    const key = `${stretch} ${line}`;
    const known = measured.get(key);
    if (known !== undefined) return known;
    const words = drawn(line).trimEnd();
    probe.style.fontStretch = `${stretch}%`;
    probe.style.letterSpacing = `${trackAt(stretch)}em`;
    probe.textContent = words;
    const ems =
      probe.offsetWidth / PROBE_PX -
      trackAt(stretch) - // it is also added after the last letter, where nobody sees it
      sideGap(words, "left", stretch, font) -
      sideGap(words, "right", stretch, font);
    measured.set(key, ems);
    return ems;
  };

  const reaches = new Map<string, Reach>();
  const reach = (line: string) => {
    const words = end ? line.replaceAll(",", "") : drawn(line);
    const known = reaches.get(line) ?? reachOf(words, font);
    reaches.set(line, known);
    return known;
  };
  /** Letters that hang may come a hair closer to the next line: they seldom hang over a tall one. */
  const leadingOf = (lines: string[]) =>
    lines
      .slice(1)
      .reduce(
        (most, line, before) => Math.max(most, reach(lines[before]).drop + reach(line).rise - 0.04),
        LEADING,
      );
  /** The largest size, in px, at which these lines fit the box. */
  const sizeOf = (lines: string[], stretch: number) => {
    const longest = Math.max(0.1, ...lines.map((line) => measure(line, stretch)));
    const tall =
      reach(lines[0]).rise +
      (lines.length - 1) * leadingOf(lines) +
      reach(lines[lines.length - 1]).drop;
    return Math.min(largest, width / longest, fill ? height / tall : Infinity);
  };

  let lines = linesOf(text);
  if (typeof text === "string") {
    // Compared a little wider than the narrowest setting, so an extra line wins
    // over squeezing everything onto one.
    let size = sizeOf(lines, 72);
    const isTooSmall = size < Math.max(TOO_SMALL_PX, largest * TOO_SMALL_SHARE);
    const pieces = breakPoints(text, isTooSmall ? (asTyped ? "" : CUT) : undefined);
    const widths = pieces.map((piece) => measure(piece, 100));
    for (let count = 2; count <= Math.min(maxLines, pieces.length); count++) {
      let from = 0;
      const candidate = balance(widths, count).map((run) => {
        from += run;
        return pieces.slice(from - run, from).join("");
      });
      const candidateSize = sizeOf(candidate, 72);
      const hasShortLine = candidate.some(
        (line) => measure(line, WIDEST) * candidateSize < width * SHORT_LINE,
      );
      // An extra line is worth it if the words get bigger; much bigger if one is left on its own.
      if (candidateSize > size * (hasShortLine ? 1.5 : 1.08)) {
        lines = candidate;
        size = candidateSize;
      }
    }
  }

  const size = sizeOf(lines, NARROWEST);
  const widest = natural ? 100 : WIDEST;
  /** The widest letters, in percent, at which this line still fits. */
  const stretchOf = (line: string) => {
    const widthAt = (stretch: number) => measure(line, stretch) * size;
    if (widthAt(widest) <= width) return widest;
    const tooWide = STOPS.findIndex((stop) => widthAt(stop) > width);
    if (tooWide < 1) return NARROWEST;
    const [low, high] = [STOPS[tooWide - 1], STOPS[tooWide]];
    // A hair short of the edge, so rounding never puts it over.
    const share = (0.999 * width - widthAt(low)) / (widthAt(high) - widthAt(low));
    return low + Math.max(0, share) * (high - low);
  };
  const stretches = lines.map(stretchOf);
  // Natural lines share one width, so a name still looks like one name.
  const shared = natural ? Math.min(...stretches) : null;
  const fitted = lines.map((line, index): FittedLine => {
    const stretch = shared ?? stretches[index];
    const nudge = end
      ? sideGap(line, "right", stretch, font) + trackAt(stretch)
      : sideGap(line, "left", stretch, font);
    return { text: drawn(line), stretch, track: trackAt(stretch), nudge };
  });
  probe.remove();

  // Lines are centered in the box; an accent may need them a little lower, a hanging letter higher.
  const leading = leadingOf(lines);
  const free = fill ? height / size - lines.length * leading : Infinity;
  const over = reach(lines[0]).rise - STAND - leading / 2;
  const under = reach(lines[lines.length - 1]).drop + STAND - leading / 2;
  return {
    scale: size / largest,
    leading,
    above: Math.max(0, 2 * over - free),
    below: Math.max(0, 2 * under - free),
    lines: fitted,
  };
}

/**
 * Big words, edge to edge. Pass an array to choose the line breaks yourself.
 * `spread` lets the words widen into place when they first appear, `after`
 * hangs something small off the end of the last line, and `onFit` hears how
 * large the words came out, in px.
 */
export function FitText({
  text,
  lines = 1,
  fill = false,
  natural = false,
  asTyped = false,
  end = false,
  spread = false,
  after,
  onFit,
  className = "",
}: {
  text: string | string[];
  spread?: boolean;
  after?: ReactNode;
  onFit?: (size: number) => void;
  className?: string;
} & Partial<FitOptions>) {
  const words =
    typeof text === "string" ? tidy(text, asTyped) : text.map((line) => tidy(line, asTyped));
  // New words are a new element, so they are measured and animated afresh.
  const key = linesOf(words).join("\n");
  const classes = ["fit", fill && "fit--fill", spread && "fit--spread", className];
  return (
    <FitLines
      key={key}
      text={words}
      lines={lines}
      fill={fill}
      natural={natural}
      asTyped={asTyped}
      end={end}
      after={after}
      onFit={onFit}
      className={classes.filter(Boolean).join(" ")}
    />
  );
}

function FitLines({
  text,
  lines,
  fill,
  natural,
  asTyped,
  end,
  after,
  onFit,
  className,
}: {
  text: string | string[];
  after?: ReactNode;
  onFit?: (size: number) => void;
  className: string;
} & FitOptions) {
  const box = useRef<HTMLSpanElement>(null);
  const [fitted, setFitted] = useState<Fitted | null>(null);
  const [words] = useState(text);
  const tell = useEffectEvent((size: number) => onFit?.(size));

  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    // Both run before the browser paints, so nobody sees the unfitted size.
    const fit = () => {
      const next = fitLines(element, words, { lines, fill, natural, asTyped, end });
      setFitted(next);
      if (next) tell(next.scale * parseFloat(getComputedStyle(element).fontSize));
    };
    fit();
    return watchBox(element, fill, () => flushSync(fit));
  }, [words, lines, fill, natural, asTyped, end]);

  const shown =
    fitted?.lines ??
    linesOf(words).map((line): FittedLine => ({ text: line, stretch: 100, track: 0, nudge: 0 }));
  return (
    <span ref={box} className={className}>
      {shown.map((line, index) => {
        const isLast = index === shown.length - 1;
        return (
          <span
            key={index}
            className="fit__line"
            style={
              fitted
                ? ({
                    "--fit": `${fitted.scale}em`,
                    fontStretch: `${line.stretch}%`,
                    letterSpacing: `${line.track}em`,
                    lineHeight: fitted.leading,
                    justifySelf: end ? "end" : undefined,
                    [end ? "marginRight" : "marginLeft"]: `${-line.nudge}em`,
                    marginTop: index === 0 && fitted.above > 0 ? `${fitted.above}em` : undefined,
                    marginBottom: isLast && fitted.below > 0 ? `${fitted.below}em` : undefined,
                  } as CSSProperties)
                : undefined
            }
          >
            {line.text}
            {isLast && after ? <span className="fit__after">{after}</span> : null}
          </span>
        );
      })}
    </span>
  );
}

/**
 * The main thing on a screen, filling its box: stretched edge to edge, or
 * wrapped (`<className>--long`) once it is a long sentence. An answer
 * (`isAnswer`) keeps its natural letters and is drawn exactly as typed.
 */
export function BigWords({
  text,
  least,
  lines = 3,
  isAnswer = false,
  className,
}: {
  text: string;
  /** How small a long sentence may get (see FitBlock). */
  least: number;
  lines?: number;
  isAnswer?: boolean;
  className: string;
}) {
  return text.length <= 60 ? (
    <FitText
      className={className}
      text={text}
      lines={lines}
      natural={isAnswer}
      asTyped={isAnswer}
      fill
      spread
    />
  ) : (
    <FitBlock
      className={`${className} ${className}--long`}
      refit={text}
      least={least}
      asTyped={isAnswer}
    >
      {text}
    </FitBlock>
  );
}

/**
 * Wrapped text at the largest size that fits its box, which needs a height of
 * its own. `refit` is anything that changes when the content does. Text never
 * gets smaller than `least` of the box's own size. Past that the box is marked
 * `data-more` and fades out at the bottom, so its CSS must let it scroll or
 * grow; `--lines` is how many whole lines of it can be seen. Nobody can scroll
 * a TV, so there `least` is so low that everything fits. `asTyped`: see `tidy`.
 */
export function FitBlock({
  children,
  refit,
  least,
  asTyped = false,
  className = "",
}: {
  children: ReactNode;
  refit: string;
  least: number;
  asTyped?: boolean;
  className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const frame = box.current;
    const content = body.current;
    if (!frame || !content) return;
    const fits = (scale: number) => {
      content.style.fontSize = `${scale}em`;
      return (
        content.offsetHeight <= frame.clientHeight && content.scrollWidth <= frame.clientWidth + 1
      );
    };
    const fit = () => {
      delete frame.dataset.more;
      if (!frame.clientHeight || fits(1)) return;
      if (!fits(least)) {
        frame.dataset.more = "";
        const lineHeight = parseFloat(getComputedStyle(content).lineHeight);
        frame.style.setProperty("--lines", `${Math.floor(frame.clientHeight / lineHeight)}`);
        return;
      }
      let low = least;
      let high = 1;
      for (let step = 0; step < 8; step++) {
        const middle = (low + high) / 2;
        if (fits(middle)) low = middle;
        else high = middle;
      }
      fits(low);
    };
    fit();
    return watchBox(frame, true, fit);
  }, [refit, least]);

  return (
    <div ref={box} className={`fit-block ${className}`}>
      <span ref={body} className="fit-block__body">
        {typeof children === "string" ? tidy(children, asTyped) : children}
      </span>
    </div>
  );
}
