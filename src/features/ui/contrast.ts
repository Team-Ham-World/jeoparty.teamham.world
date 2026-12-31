/** WCAG 2.x relative luminance and contrast ratio for #rrggbb colors. */
export function luminance(hex: string): number {
  const value = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(value.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Reads `--name: #hex;` tokens from the first `:root { … }` block of a CSS file. */
export function readTokens(css: string): Record<string, string> {
  const root = /:root\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
  const tokens: Record<string, string> = {};
  for (const match of root.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\b/g))
    tokens[match[1]] = match[2].toLowerCase();
  return tokens;
}

interface Pair {
  fg: string;
  bg: string;
  min: number;
  use: string;
}

/** The six seat colors, by the number in `data-seat`. */
const SEATS = [1, 2, 3, 4, 5, 6];

/**
 * Every text/background pair the screens use, with the WCAG minimum it must
 * meet: 4.5 for text, 3 for very large letters and for things that aren't text
 * (input edges, switches).
 */
export const CONTRAST_PAIRS: Pair[] = [
  { fg: "paper", bg: "dark", min: 4.5, use: "text on the open floor" },
  { fg: "paper", bg: "raise", min: 4.5, use: "text on panels" },
  { fg: "paper", bg: "lift", min: 4.5, use: "buttons" },
  { fg: "paper", bg: "line", min: 4.5, use: "buttons on panels" },
  { fg: "dim", bg: "dark", min: 4.5, use: "quieter text" },
  { fg: "dim", bg: "raise", min: 4.5, use: "quieter text on panels" },
  { fg: "dim", bg: "lift", min: 4.5, use: "quieter text on sunken rows" },
  { fg: "dim", bg: "line", min: 4.5, use: "the hint in a category's name with the cursor in it" },
  { fg: "quiet", bg: "dark", min: 4.5, use: "the quietest text" },
  { fg: "quiet", bg: "raise", min: 4.5, use: "the quietest text on panels" },
  { fg: "quiet", bg: "lift", min: 4.5, use: "the quietest text on sunken rows" },
  { fg: "press", bg: "lift", min: 4.5, use: "the answers on a pack's board" },
  { fg: "press", bg: "line", min: 4.5, use: "how much is missing, on a pack's tabs" },
  { fg: "dark", bg: "edge", min: 4.5, use: "a selected number" },
  { fg: "dark", bg: "paper", min: 4.5, use: "the main button, banners" },
  { fg: "dark", bg: "press", min: 4.5, use: "the main button, pressed" },
  { fg: "paper-dim", bg: "paper", min: 4.5, use: "quieter text on paper" },
  { fg: "paper-dim", bg: "press", min: 4.5, use: "quieter text on sunken paper" },
  { fg: "paper-alert", bg: "paper", min: 4.5, use: "error text on paper" },
  { fg: "alert", bg: "dark", min: 4.5, use: "error text" },
  { fg: "alert", bg: "raise", min: 4.5, use: "error text on panels" },
  { fg: "dark", bg: "alert", min: 4.5, use: "destructive buttons, error messages" },
  { fg: "edge", bg: "dark", min: 3, use: "input edges and switches (non-text)" },
  { fg: "edge", bg: "raise", min: 3, use: "input edges on panels; the word on the unlit buzzer" },
  ...SEATS.flatMap((n): Pair[] => [
    { fg: `seat-${n}-ink`, bg: `seat-${n}`, min: 4.5, use: "text and buttons on a seat's color" },
    { fg: `seat-${n}-ink`, bg: `seat-${n}-well`, min: 4.5, use: "board values, buttons, inputs" },
    { fg: `seat-${n}-soft`, bg: `seat-${n}`, min: 4.5, use: "quieter text on a seat's color" },
    { fg: "paper", bg: `seat-${n}-low`, min: 4.5, use: "a player who is out of this clue" },
  ]),
];
