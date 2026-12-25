import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { CONTRAST_PAIRS, contrastRatio, readTokens } from "./contrast";

const css = readFileSync(fileURLToPath(new URL("../../app/globals.css", import.meta.url)), "utf8");
const tokens = readTokens(css);

describe("color tokens meet WCAG contrast", () => {
  it("reads the tokens from globals.css", () => {
    expect(tokens.dark).toBe("#121017");
    expect(tokens.paper).toBe("#f7f5ff");
    expect(tokens["seat-1"]).toBe("#ffbf1f");
  });

  it.each(CONTRAST_PAIRS)("$fg on $bg ($use) ≥ $min", ({ fg, bg, min }) => {
    expect(tokens[fg], `missing --${fg}`).toBeDefined();
    expect(tokens[bg], `missing --${bg}`).toBeDefined();
    expect(contrastRatio(tokens[fg], tokens[bg])).toBeGreaterThanOrEqual(min);
  });

  it("keeps the six seats apart: no two share a color", () => {
    const seats = [1, 2, 3, 4, 5, 6].map((n) => tokens[`seat-${n}`]);
    expect(new Set(seats).size).toBe(6);
  });
});
