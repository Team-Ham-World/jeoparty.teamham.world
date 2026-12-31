/**
 * Shared steps for the HAM Quiz end-to-end tests. Every "person" is a
 * separate browser context (own cookies), like a separate device.
 */
import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test";

export const PHONE = { width: 390, height: 844 };
export const SMALL_PHONE = { width: 360, height: 740 };
export const LAPTOP = { width: 1366, height: 768 };
export const TV = { width: 1920, height: 1080 };

export interface Person {
  name: string;
  context: BrowserContext;
  page: Page;
}

function baseURL(): string {
  const url = test.info().project.use.baseURL;
  if (!url) throw new Error("baseURL is not configured");
  return url;
}

/** A new device. Console errors from the page are collected for assertions. */
export async function device(
  browser: Browser,
  name: string,
  viewport = PHONE,
  /** For `touchscreen.tap`, and whatever the page does differently for fingers. */
  { isTouch = false } = {},
): Promise<Person & { errors: string[] }> {
  const context = await browser.newContext({
    baseURL: baseURL(),
    viewport,
    hasTouch: isTouch,
    isMobile: isTouch,
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(`${name}: ${error.message}`));
  return { name, context, page, errors };
}

/**
 * Signs in through the local HAM fixture's consent page with a custom test
 * username, then lands back on `returnTo`. Usernames are lowercase.
 */
export async function signIn(page: Page, username: string, returnTo = "/"): Promise<void> {
  await page.goto(`/api/auth/login?return_to=${encodeURIComponent(returnTo)}`);
  await expect(page.getByText("This is not HAM")).toBeVisible();
  await page.locator("#custom").fill(username);
  await page.getByRole("button", { name: "Continue with custom name" }).click();
  await page.waitForURL((url) => url.pathname === returnTo);
}

/** Signs in on the home page and creates a game with the pack whose title starts with `packTitle`. Returns the room code. */
export async function createGame(host: Page, username: string, packTitle: string): Promise<string> {
  await signIn(host, username, "/");
  const select = host.getByLabel("Question pack");
  await expect(select.locator("option", { hasText: packTitle }).first()).toBeAttached();
  const label = (await select.locator("option").allInnerTexts()).find((text) =>
    text.startsWith(packTitle),
  );
  if (!label) throw new Error(`No pack starting with ${packTitle}`);
  await select.selectOption({ label });
  await host.getByRole("button", { name: "Create game" }).click();
  await host.waitForURL(/\/host\/[A-Z]{5}$/);
  await expect(host.getByRole("heading", { name: "Set up the game" })).toBeVisible();
  return host.url().split("/").pop()!;
}

/** Host lobby: the link that opens the big screen on another device. */
export async function displayLink(host: Page): Promise<string> {
  const show = host.getByRole("button", { name: "Open on another device" });
  if (await show.isVisible()) await show.click();
  const field = host.getByRole("textbox", { name: "Big screen link" });
  await expect(field).toHaveValue(/\/display\/[A-Z]{5}#key=/);
  return field.inputValue();
}

/** Opens that link on a TV: the screen claims the key, strips it from the address bar, then connects. */
export async function openDisplay(tv: Page, link: string): Promise<void> {
  await tv.goto(link);
  await expect(tv.locator(".tv-head")).toBeVisible();
  expect(new URL(tv.url()).hash).toBe("");
}

/** A player signs in from the room link and joins. */
export async function joinAsPlayer(
  player: Person,
  code: string,
  { nextGame = false } = {},
): Promise<void> {
  await signIn(player.page, player.name, `/r/${code}`);
  await player.page
    .getByRole("button", { name: nextGame ? "Join the next game" : "Join game" })
    .click();
  await expect(
    player.page.getByRole("heading", {
      name: nextGame ? "You’re in for the next game" : "You’re in!",
    }),
  ).toBeVisible();
}

/** Host lobby: shows the game's settings. Each one applies as soon as it's changed. */
export async function openSettings(host: Page): Promise<void> {
  await host.getByRole("button", { name: "Settings" }).click();
  await expect(host.getByRole("group", { name: "Game settings" })).toBeVisible();
}

/** Only the seconds the menus offer (lobby-settings.tsx). */
export async function setTimers(
  host: Page,
  seconds: { buzz?: number; answer?: number; final?: number },
): Promise<void> {
  if (seconds.buzz) await host.getByLabel("Time to buzz").selectOption(String(seconds.buzz));
  if (seconds.answer) await host.getByLabel("Time to answer").selectOption(String(seconds.answer));
  if (seconds.final) await host.getByLabel("Final answer").selectOption(String(seconds.final));
}

/** Pack editor: a new pack starts as a full board. This takes away what the test doesn't need. */
export async function shrinkBoard(
  author: Page,
  { categories, rows }: { categories: number; rows: number },
): Promise<void> {
  for (const [fields, remove, wanted] of [
    [author.getByLabel(/^Category \d+ title$/), /^Remove (?!round|the row)/, categories],
    [author.getByLabel(/^Points in row/), /^Remove the row/, rows],
  ] as const) {
    for (let count = await fields.count(); count > wanted; count--) {
      await fields.last().click(); // The buttons only show while the cursor is there.
      await author.getByRole("button", { name: remove }).last().click();
      await expect(fields).toHaveCount(count - 1);
    }
  }
}

/** The middle of something on the screen, whatever may be in front of it there. */
export async function middleOf(target: Locator): Promise<[x: number, y: number]> {
  const box = (await target.boundingBox())!;
  return [box.x + box.width / 2, box.y + box.height / 2];
}

/** Pack editor: opens a clue by the start of its box's name, writes it, and goes back to the board. */
export async function writeClue(
  author: Page,
  box: string,
  { clue, answer }: { clue: string; answer: string },
): Promise<void> {
  await author.getByRole("button", { name: new RegExp(`^${box},`) }).click();
  const dialog = author.getByRole("dialog");
  await dialog.getByLabel("Clue", { exact: true }).fill(clue);
  await dialog.getByLabel("Answer", { exact: true }).fill(answer);
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(dialog).toBeHidden();
}

/** Pack editor: saves, and waits until the server has it. A new pack gets its own address. */
export async function savePack(author: Page): Promise<void> {
  await author.getByRole("button", { name: "Save", exact: true }).click();
  await expect(author.locator(".ed-status")).toHaveText("Saved");
  await author.waitForURL(/\/packs\/(?!new$)[^/]+$/);
}

/** Available host board cells, optionally only wager or only standard ones. */
export function boardCells(host: Page, kind: "any" | "wager" | "standard" = "any"): Locator {
  const cells = host.locator(".board--host button.board__cell");
  if (kind === "wager") return cells.filter({ has: host.locator(".board__hot") });
  if (kind === "standard") return cells.filter({ hasNot: host.locator(".board__hot") });
  return cells;
}

/** The host's panel for the current board clue (not the final round). */
export function hostCluePanel(host: Page): Locator {
  return host.locator('section[aria-labelledby="host-clue-title"]');
}

/** Host picks a clue; resolves once the clue panel shows. */
export async function pickClue(host: Page, kind: "wager" | "standard"): Promise<void> {
  await boardCells(host, kind).first().click();
  await expect(hostCluePanel(host)).toBeVisible();
}

/** Host leaves a clue whose answer is out, for the board or whatever comes after the last clue. */
export async function backToBoard(host: Page): Promise<void> {
  await host.getByRole("button", { name: /^(Back to board|Continue)/ }).click();
  await expect(hostCluePanel(host)).toBeHidden();
}

/** Host judges the answer right, which also puts the answer on every screen. */
export async function judgeCorrect(host: Page): Promise<void> {
  await host.getByRole("button", { name: /^Correct/ }).click();
  await expect(host.getByText("Now on the big screen")).toBeVisible();
}

/** A clue nobody got: the host reveals the answer first. */
export async function revealAndReturn(host: Page): Promise<void> {
  await host.getByRole("button", { name: /^Reveal answer/ }).click();
  await backToBoard(host);
}

/** Name of the player the host's screen says picks next. */
export async function controllerName(host: Page): Promise<string> {
  return (await host.locator(".host-picker strong.name").innerText()).trim();
}

/** What a phone shows when its player has the floor. Big words draw a curly apostrophe. */
export function yourTurn(page: Page): Locator {
  return page.getByRole("region", { name: "You’re up!" });
}

/** The phone's own score as shown in its header. */
export function phoneScore(page: Page): Locator {
  return page.locator(".pl-me__score .score");
}

export function byName<T extends { name: string }>(people: readonly T[], name: string): T {
  const person = people.find((p) => p.name === name);
  if (!person) throw new Error(`No person named ${name}`);
  return person;
}
