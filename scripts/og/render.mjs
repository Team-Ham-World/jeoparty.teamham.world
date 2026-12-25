// Offline composition: npm run render:og. No app server or image generation needed.
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import sharp from "sharp";

const root = fileURLToPath(new URL("../../", import.meta.url));
const output = path.resolve(process.argv[2] || path.join(root, "public/og"));
const template = await readFile(path.join(root, "design/og/card.html"), "utf8");
// Read the actual identity asset each time so the composition cannot drift.
const wordmarkSource = await readFile(path.join(root, "src/features/ui/ham-wordmark.tsx"), "utf8");
const wordmarkPath = wordmarkSource.match(/<path d="([^"]+)"/);
assert.ok(wordmarkPath, "Expected the traced HAM wordmark path");
const ham = `<svg viewBox="-4 -4 1008 454" fill="currentColor" fill-rule="evenodd" role="img" aria-label="HAM"><path d="${wordmarkPath[1]}" /></svg>`;
const fontFile = path.join(
  root,
  "node_modules/@fontsource-variable/georama/files/georama-latin-standard-normal.woff2",
);
const font = `data:font/woff2;base64,${(await readFile(fontFile)).toString("base64")}`;

// The seat colors and the text on them, from src/app/globals.css.
const SEATS = [
  ["#ffbf1f", "#2a1600"],
  ["#3730ff", "#f7f5ff"],
  ["#ff9acb", "#3a0020"],
  ["#ff4f22", "#2a0700"],
  ["#00b57f", "#001f14"],
  ["#cdb8ff", "#1d0b45"],
];
const CARDS = {
  home: {
    lines: ["Beat your friends", "to the buzzer."],
    note: "A party quiz for 2–6 players",
    first: 1,
    firstWord: "First!",
  },
  invite: {
    lines: ["You’re", "invited."],
    note: "Join the game from your phone",
    first: 3,
    firstWord: "You",
  },
};

const cache = path.join(
  process.env.PLAYWRIGHT_BROWSERS_PATH || path.join(homedir(), ".cache/ms-playwright"),
);
const cachedShell = existsSync(cache)
  ? readdirSync(cache)
      .filter((dir) => dir.startsWith("chromium_headless_shell-"))
      .sort()
      .reverse()
      .flatMap((dir) =>
        readdirSync(path.join(cache, dir)).map((sub) =>
          path.join(cache, dir, sub, "chrome-headless-shell"),
        ),
      )
      .find((file) => existsSync(file))
  : undefined;
const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || cachedShell,
  args: ["--no-sandbox"],
});
await mkdir(output, { recursive: true });
try {
  const page = await browser.newPage({
    viewport: { width: 1200, height: 630 },
    deviceScaleFactor: 1,
  });
  for (const [kind, card] of Object.entries(CARDS)) {
    const values = {
      font,
      ham,
      kind,
      note: card.note,
      lines: card.lines.map((line) => `<span>${line}</span>`).join(" "),
      seats: SEATS.map(([field, ink], index) =>
        index + 1 === card.first
          ? `<li class="first">${card.firstWord}</li>`
          : `<li style="background:${field};color:${ink}">Buzz</li>`,
      ).join("\n      "),
    };
    const html = template.replace(/\{\{(\w+)\}\}/g, (_, key) => {
      assert.ok(key in values, `Missing template value: ${key}`);
      return values[key];
    });
    await page.setContent(html);
    // Asked for by name: `fonts.ready` alone can resolve before the font is even requested.
    await page.evaluate(() => document.fonts.load("900 100px Georama"));
    await page.evaluate(() => window.fitLines());
    const screenshot = await page.screenshot();
    await sharp(screenshot)
      .png({ palette: true, quality: 90, colours: 128, dither: 0, compressionLevel: 9 })
      .toFile(path.join(output, `${kind}.png`));
    if (process.argv[2]) {
      await sharp(screenshot)
        .resize(400, 210)
        .png()
        .toFile(path.join(output, `${kind}-small.png`));
      await writeFile(path.join(output, `${kind}.html`), html);
    }
    const { width, height } = await sharp(path.join(output, `${kind}.png`)).metadata();
    const { size } = await stat(path.join(output, `${kind}.png`));
    assert.equal(width, 1200);
    assert.equal(height, 630);
    assert.ok(size <= 300_000, `${kind} exceeds 300 KB`);
    console.log(`${kind}.png: ${width}×${height}, ${size} bytes`);
  }
} finally {
  await browser.close();
}
