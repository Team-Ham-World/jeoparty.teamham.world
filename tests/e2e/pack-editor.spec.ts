/**
 * Packs against the real API: writing one with the keyboard, saving it half
 * done, finishing it, the question before leaving, hosting it, editing it from
 * the lobby, and exporting, importing, copying and deleting packs. The buttons
 * of a category and a row, with the mouse, with the keyboard and with a finger.
 * Two rounds of different sizes, from the editor through a whole game. And that
 * a slow server, a pack deleted in another tab, or the browser's Undo costs
 * nobody their edits.
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  LAPTOP,
  PHONE,
  TV,
  backToBoard,
  device,
  displayLink,
  joinAsPlayer,
  judgeCorrect,
  middleOf,
  openDisplay,
  openSettings,
  phoneScore,
  pickClue,
  savePack,
  shrinkBoard,
  signIn,
  writeClue,
} from "./helpers";

const SAMPLE = path.join(process.cwd(), "src/features/content/samples/sample-pack-3x3.json");

test("write a pack, save it half done, finish it, host it, and look after the others", async ({
  browser,
}, testInfo) => {
  // A fresh account per repeat or retry, so it has no packs yet on a shared server.
  const author = await device(
    browser,
    `e-author-${testInfo.repeatEachIndex}-${testInfo.retry}`,
    LAPTOP,
  );
  const P = author.page;
  const mine = P.getByRole("region", { name: "My packs" }).locator(".pack-card");
  const lab = mine.filter({ hasText: "Kitchen Lab" });
  const status = P.locator(".ed-status");
  const clue = P.locator(".ed-dialog");
  const box = (name: string | RegExp) => P.getByRole("button", { name });
  await signIn(P, author.name, "/packs");
  await expect(P.getByRole("link", { name: "New pack" })).toBeVisible();
  await expect(mine).toHaveCount(0);

  // --- Written with the keyboard alone: Enter goes on to what comes next ----
  await P.getByRole("link", { name: "New pack" }).click();
  await expect(P.getByLabel("Pack title")).toBeFocused();
  await shrinkBoard(P, { categories: 1, rows: 2 });
  const write = async (words: string) => {
    await P.keyboard.type(words);
    await P.keyboard.press("Enter");
  };
  await P.getByLabel("Pack title").focus();
  await write("Kitchen Lab");
  await write("Kitchen Science");
  await expect(box("Kitchen Science for 200, empty")).toBeFocused();
  await P.keyboard.press("Enter");
  await write("Water boils at this many degrees Celsius at sea level.");
  await write("What is 100?");
  await expect(clue).toHaveAccessibleName("Kitchen Science for 400");
  await P.keyboard.press("Escape");
  await expect(box("Kitchen Science for 400, empty")).toBeFocused();
  await expect(box("Kitchen Science for 200, What is 100?")).toBeVisible();

  // --- Saved half done: it says what's left, and can't be hosted yet --------
  await savePack(P);
  await P.getByRole("link", { name: "Back to my packs" }).click();
  await expect(lab).toContainText("2 to go");
  await expect(lab.getByRole("button", { name: "Host a game" })).toHaveCount(0);
  await P.goto("/");
  const offered = P.getByLabel("Question pack").locator("option");
  await expect(offered.filter({ hasText: "Kitchen Lab · 2 to go" })).toBeDisabled();
  await expect(offered.filter({ hasText: "Ham Snack" })).toBeEnabled();

  // --- "2 to go" opens what is missing: a clue, and then the final one ------
  await P.goto("/packs");
  await lab.getByRole("link", { name: "Edit" }).click();
  await P.getByRole("button", { name: "2 to go, show the next one" }).click();
  await expect(clue).toHaveAccessibleName("Kitchen Science for 400");
  await write("Baking soda, to a chemist.");
  await write("What is sodium bicarbonate?");
  await expect(clue).toBeHidden(); // It was the last one of its round.
  await P.getByRole("button", { name: "1 to go, show the next one" }).click();
  await expect(clue).toHaveAccessibleName("Kitchen Science, final clue");
  await write("This scale measures the heat of chili peppers.");
  await write("What is the Scoville scale?");
  await expect(P.getByRole("button", { name: "Host a game" })).toBeVisible();

  // --- Leaving asks first: stay, write another clue, then save and leave ----
  const leave = P.getByRole("dialog", { name: "Save before you leave?" });
  await expect(status).toHaveText("Unsaved changes");
  await P.getByRole("link", { name: "Back to my packs" }).click();
  await expect(leave.getByRole("button", { name: "Save and leave" })).toBeFocused();
  await leave.getByRole("button", { name: "Stay" }).click();
  await P.getByRole("tab", { name: "Round 1" }).click();
  await writeClue(P, "Kitchen Science for 400", {
    clue: "Sodium bicarbonate is better known as this.",
    answer: "What is baking soda?",
  });
  await P.getByRole("link", { name: "Back to my packs" }).click();
  await leave.getByRole("button", { name: "Save and leave" }).click();
  await P.waitForURL(/\/packs$/);
  await expect(lab).toContainText("1 round · 2 clues");
  await expect(lab).not.toContainText("to go");

  // --- Hosted from the list, with the lobby on this pack --------------------
  await lab.getByRole("button", { name: "Host a game" }).click();
  await P.waitForURL(/\/host\/[A-Z]{5}$/);
  await expect(P.locator(".host-top__pack")).toHaveText("Kitchen Lab");
  await expect(P.getByLabel("Question pack").locator("option:checked")).toHaveText(
    "Kitchen Lab · 2 clues",
  );

  // --- Edited from the lobby, which has every save at once ------------------
  const [tab] = await Promise.all([
    author.context.waitForEvent("page"),
    P.getByRole("link", { name: "Edit" }).click(),
  ]);
  await tab.getByLabel("Pack title").fill("Kitchen Lab, take two");
  await savePack(tab);
  await expect(P.locator(".host-top__pack")).toHaveText("Kitchen Lab, take two");
  await tab.getByLabel("Pack title").fill("Kitchen Lab, second try");
  const questions: string[] = []; // The browser's own, about changes that weren't saved.
  tab.on("dialog", (dialog) => {
    questions.push(dialog.type());
    void dialog.accept();
  });
  await Promise.all([
    tab.waitForEvent("close"),
    tab.getByRole("button", { name: "Back to the lobby" }).click(),
  ]);
  expect(questions).toEqual([]);
  await expect(P.locator(".host-top__pack")).toHaveText("Kitchen Lab, second try");
  await expect(P.getByLabel("Question pack").locator("option:checked")).toHaveText(
    "Kitchen Lab, second try · 2 clues",
  );

  // --- Export ---------------------------------------------------------------
  await P.goto("/packs");
  const [download] = await Promise.all([
    P.waitForEvent("download"),
    lab.getByRole("button", { name: "Export" }).click(),
  ]);
  expect(download.suggestedFilename()).toBe("kitchen-lab-second-try.json");
  const exported = JSON.parse(await readFile((await download.path())!, "utf8"));
  expect(exported).toMatchObject({
    title: "Kitchen Lab, second try",
    dimensions: [{ categories: 1, cluesPerCategory: 2 }],
  });

  // --- Import: a broken file changes nothing, a good one is a new pack ------
  const importFile = async (name: string, contents: unknown) => {
    const file = testInfo.outputPath(name);
    await writeFile(file, JSON.stringify(contents));
    const [chooser] = await Promise.all([
      P.waitForEvent("filechooser"),
      P.getByRole("button", { name: "Import JSON" }).click(),
    ]);
    await chooser.setFiles(file);
  };
  await importFile("broken.json", { title: "" });
  await expect(P.locator(".toast")).toContainText("Couldn’t import broken.json.");
  await expect(mine).toHaveCount(1);

  const sample = JSON.parse(await readFile(SAMPLE, "utf8"));
  await importFile("imported.json", { ...sample, title: "Imported Snack" });
  await expect(P.getByLabel("Pack title")).toHaveValue("Imported Snack");
  await expect(status).toHaveText("Saved");
  const written = P.locator(".ed-tile:not(.ed-tile--open)");
  await expect(written).toHaveCount(9);
  await P.getByRole("tab", { name: "Final" }).click();
  await expect(written).toHaveCount(3);

  // --- The list: copy, delete, and copy a built-in pack ---------------------
  await P.goto("/packs");
  await expect(mine).toHaveCount(2);
  await mine
    .filter({ hasText: "Imported Snack" })
    .getByRole("button", { name: "Copy", exact: true })
    .click();
  await P.waitForURL(/\/packs\/(?!new$)[^/]+$/);
  await P.goto("/packs");
  await expect(mine).toHaveCount(3);
  const copy = mine.filter({ hasText: "Imported Snack (copy)" });
  await copy.getByRole("button", { name: "Delete" }).click();
  const confirm = P.getByRole("dialog", { name: "Delete “Imported Snack (copy)”?" });
  await expect(confirm.getByRole("button", { name: "Keep it" })).toBeFocused(); // The safe choice is focused first.
  await confirm.getByRole("button", { name: "Delete pack" }).click();
  await expect(copy).toHaveCount(0);
  await expect(mine).toHaveCount(2);
  await P.locator(".pack-card", { hasText: "HAM Starter Pack" })
    .getByRole("button", { name: "Copy to my packs" })
    .click();
  await P.waitForURL(/\/packs\/(?!new$)[^/]+$/);
  await expect(P.getByLabel("Pack title")).toHaveValue("HAM Starter Pack (copy)");

  // --- One part of it at a time. All of a round fits a laptop's screen ------
  const last = box(/^Myth & Legend for 1,000/);
  await P.getByRole("tab", { name: "Final" }).click();
  await expect(written).toHaveCount(12);
  await P.getByRole("tab", { name: "Round 2" }).click();
  await expect(written).toHaveCount(30);
  await expect(last).toBeInViewport({ ratio: 1 });

  // --- On a phone it goes sideways, and the points stay where they are ------
  await P.setViewportSize(PHONE);
  await expect(last).not.toBeInViewport();
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport({ ratio: 1 });
  await expect(P.getByLabel("Points in row 5")).toBeInViewport({ ratio: 1 });
  await P.setViewportSize(LAPTOP);

  // --- Home offers the pack worked on last ----------------------------------
  await P.goto("/");
  await expect(P.getByLabel("Question pack").locator("option:checked")).toHaveText(
    "HAM Starter Pack (copy) · 60 clues",
  );

  expect(author.errors).toEqual([]);
});

/** What the tests of the buttons work with: a pack of three categories and three rows. */
async function openSnack(P: Page, author: string) {
  const names = P.getByLabel(/^Category \d+ title$/);
  await signIn(P, author, "/packs");
  await P.locator(".pack-card", { hasText: "Ham Snack" })
    .getByRole("button", { name: "Copy to my packs" })
    .click();
  await expect(names).toHaveCount(3);
  const titles = () =>
    names.evaluateAll((all) => all.map((field) => (field as HTMLTextAreaElement).value));
  return {
    names,
    titles,
    topics: await titles(),
    points: P.getByLabel(/^Points in row/),
    clues: P.locator(".ed-col").first().locator(".ed-tile"),
    clue: P.getByRole("dialog"),
    tool: (name: string) => P.getByRole("button", { name, exact: true }),
  };
}

/** Whether a press at that place would hit it. Playwright's own presses scroll there first. */
const isAt = (target: Locator, place: [x: number, y: number]) =>
  target.evaluate((el, at) => el.contains(document.elementFromPoint(...at)), place);

/** Makes the window end right below a field. Returns a place on the last line of that. */
async function endWindowBelow(field: Locator): Promise<[x: number, y: number]> {
  const P = field.page();
  await P.evaluate(() => scrollTo(0, 0));
  const { x, y, width, height } = (await field.boundingBox())!;
  await P.setViewportSize({ ...P.viewportSize()!, height: Math.ceil(y + height + 10) });
  return [x + width / 2, y + height - 10];
}

/** Longer than between two presses that belong together. */
const PAUSE = 600;

test("move and remove a category or a row, by mouse and by keyboard", async ({
  browser,
}, testInfo) => {
  const author = await device(
    browser,
    `e-mover-${testInfo.repeatEachIndex}-${testInfo.retry}`,
    LAPTOP,
  );
  const P = author.page;
  const { names, titles, topics, points, clues, clue, tool } = await openSnack(P, author.name);
  const [earth, geography, food] = topics;
  const answers = await clues.allInnerTexts();

  // --- A press is for the clue below until the buttons are all there, and after typing --
  await P.emulateMedia({ reducedMotion: "no-preference" });
  for (const [field, remove, column, row] of [
    [names.last(), `Remove ${food}`, 2, 1],
    [points.first(), "Remove the row for 200", 1, 0],
  ] as const) {
    const below = P.locator(".ed-col").nth(column).locator(".ed-tile").nth(row);
    const place = await middleOf(below);
    await P.keyboard.press("Escape");
    await expect(tool(remove).locator("..")).toHaveCSS("opacity", "0");
    const tooEarly = await tool(remove).evaluate(
      async (el, { field, at }) => {
        const seen: number[] = [];
        const opacity = () => Number(getComputedStyle(el.parentElement!).opacity);
        (field as HTMLElement).focus();
        while (opacity() < 1) {
          if (el.contains(document.elementFromPoint(...at))) seen.push(opacity());
          await new Promise(requestAnimationFrame);
        }
        return seen;
      },
      { field: await field.elementHandle(), at: place },
    );
    expect(tooEarly).toEqual([]);
    await expect.poll(() => isAt(tool(remove), place)).toBe(true);

    await P.keyboard.press("End");
    await P.mouse.move(...place);
    await P.keyboard.type("0");
    await P.mouse.click(...place);
    await expect(clue).toBeVisible();
    await P.keyboard.press("Escape");
    await expect(below).toBeFocused();
    await expect(names).toHaveCount(3);
    await expect(points).toHaveCount(3);
  }
  await names.last().fill(food);
  await points.first().fill("200");

  // --- With the keyboard: Tab gets there, and stays on a button that moved --
  for (const reducedMotion of ["no-preference", "reduce"] as const) {
    await P.emulateMedia({ reducedMotion });
    await names.first().focus();
    for (let i = 0; i < 2; i++) await P.keyboard.press("Tab");
    for (const order of [
      [geography, earth, food],
      [geography, food, earth],
    ]) {
      await expect(tool(`Move ${earth} right`)).toBeFocused();
      await P.keyboard.press("Enter");
      expect(await titles()).toEqual(order);
    }
    await P.keyboard.press("Tab");
    await expect(tool(`Remove ${earth}`)).toBeFocused();
    await P.keyboard.press("Space");
    expect(await titles()).toEqual([geography, food]);
    await P.keyboard.press("ControlOrMeta+z");
    expect(await titles()).toEqual([geography, food, earth]);
    await names.last().focus();
    await P.keyboard.press("Tab");
    for (let i = 0; i < 2; i++) await P.keyboard.press("Enter");
    expect(await titles()).toEqual([earth, geography, food]);

    // The points stay in their row, so here the next button gets the focus.
    await points.first().focus();
    for (let i = 0; i < 2; i++) await P.keyboard.press("Tab");
    for (const worth of [200, 400]) {
      await expect(tool(`Move the clues for ${worth} down`)).toBeFocused();
      await P.keyboard.press("Enter");
    }
    await expect(tool("Move the clues for 600 down")).toBeFocused();
    expect(await clues.allInnerTexts()).toEqual([answers[1], answers[2], answers[0]]);
    await P.keyboard.press("Tab");
    await P.keyboard.press("Space");
    expect(await clues.allInnerTexts()).toEqual([answers[1], answers[2]]);
    await P.keyboard.press("ControlOrMeta+z");
    await points.last().focus();
    await P.keyboard.press("Tab");
    for (let i = 0; i < 2; i++) await P.keyboard.press("Enter");
    expect(await clues.allInnerTexts()).toEqual(answers);
  }

  // --- The buttons move along, so a second click hits what is there by then: never "Remove". The
  // second half of a double click does nothing, and a click of its own opens that clue --
  for (const [name, way, isDoubleClick, order] of [
    [food, "left", true, [earth, food, geography]],
    [earth, "right", true, [food, earth, geography]],
    [geography, "left", false, [food, geography, earth]],
    [food, "right", false, [geography, food, earth]],
  ] as const) {
    await names.nth((await titles()).indexOf(name)).click();
    const place = await middleOf(tool(`Move ${name} ${way}`));
    if (isDoubleClick) await P.mouse.dblclick(...place);
    else {
      await P.mouse.click(...place);
      await P.waitForTimeout(PAUSE);
      await P.mouse.click(...place);
    }
    expect(await titles()).toEqual(order);
    await expect(clue).toBeVisible({ visible: !isDoubleClick });
    if (!isDoubleClick) await P.keyboard.press("Escape");
  }

  // --- A double click on a box opens its clue, and leaves everything in there alone --
  for (const box of await P.locator(".ed-tile").all()) {
    const name = (await box.getAttribute("aria-label"))!;
    await P.mouse.dblclick(...(await middleOf(box)));
    await expect(clue).toHaveAccessibleName(name.split(",")[0]);
    await P.keyboard.press("Escape");
    await expect(box).toHaveAccessibleName(name);
  }

  // --- In a low window the page moves up to show the buttons of a name, and "Remove" is where that
  // was. These clicks aren't counted, as on an iPhone: for the browser each is a first one --
  const place = await endWindowBelow(names.first());
  for (let i = 0; i < 2; i++) await P.mouse.click(...place);
  expect(await isAt(tool(`Remove ${geography}`), place)).toBe(true);
  await expect(names).toHaveCount(3);
  await P.waitForTimeout(PAUSE);
  await P.mouse.click(...place);
  expect(await titles()).toEqual([food, earth]);

  // --- On the smallest board they end where "Add row" and "Add category" begin --
  await P.setViewportSize(LAPTOP);
  await shrinkBoard(P, { categories: 1, rows: 1 });
  await P.setViewportSize({ width: 320, height: 568 });
  const boxOf = async (name: string) => (await tool(name).boundingBox())!;
  await names.first().click();
  const removeCategory = await boxOf(`Remove ${(await titles())[0]}`);
  expect(removeCategory.y + removeCategory.height).toBeLessThanOrEqual((await boxOf("Add row")).y);
  await points.first().click();
  const removeRow = await boxOf("Remove the row for 200");
  expect(removeRow.x + removeRow.width).toBeLessThanOrEqual((await boxOf("Add category")).x);

  expect(author.errors).toEqual([]);
});

test("move and remove with a finger, on tablets and a small phone", async ({
  browser,
}, testInfo) => {
  const author = await device(
    browser,
    `e-finger-${testInfo.repeatEachIndex}-${testInfo.retry}`,
    { width: 1024, height: 768 },
    { isTouch: true },
  );
  const P = author.page;
  const { names, titles, topics, points, clues, clue, tool } = await openSnack(P, author.name);
  const [earth, geography, food] = topics;
  /** Goes by the place, whatever is there. */
  const tapAt = async (place: [x: number, y: number], pause = PAUSE) => {
    await P.waitForTimeout(pause);
    await P.touchscreen.tap(...place);
  };
  const tap = async (target: Locator) => tapAt(await middleOf(target));
  const tapTwice = async (target: Locator) => {
    const place = await middleOf(target);
    for (let i = 0; i < 2; i++) await tapAt(place);
  };

  // --- On a tablet the second tap is for the clue that is there by then -----
  for (const [width, name, way, order] of [
    [1024, food, "left", [earth, food, geography]],
    [768, earth, "right", [food, earth, geography]],
    [768, geography, "left", [food, geography, earth]],
  ] as const) {
    await P.setViewportSize({ width, height: 768 });
    await names.nth((await titles()).indexOf(name)).tap();
    await tapTwice(tool(`Move ${name} ${way}`));
    expect(await titles()).toEqual(order);
    await expect(clue).toBeVisible();
    await P.keyboard.press("Escape");
  }

  // --- On a phone the board goes along, so it moves twice. Nothing is under the points --
  await P.setViewportSize({ width: 320, height: 568 });
  const addRow = await tool("Add row").boundingBox();
  await P.locator(".ed-scroll").evaluate((board) => (board.scrollLeft = board.scrollWidth));
  expect(await tool("Add row").boundingBox()).toEqual(addRow); // It stays below the points.
  await names.last().tap();
  await tapTwice(tool(`Move ${earth} left`));
  expect(await titles()).toEqual([earth, food, geography]);
  await tapTwice(tool(`Move ${earth} right`));
  expect(await titles()).toEqual([food, geography, earth]);
  await points.nth(1).tap();
  await tap(tool("Move the clues for 400 up"));
  await expect(points.first()).toBeFocused();
  await tap(tool("Remove the row for 200"));
  await expect(points).toHaveCount(2);

  // --- The page moves up to show the buttons, also after typing. The second tap is too soon to be
  // for "Remove", which is there by then --
  const remove = P.locator(".ed-tools").first().locator("button").last();
  await names
    .first()
    .fill("The smallest independent countries in Europe, the Caribbean and Oceania");
  const lastLine = await endWindowBelow(names.first());
  for (const pause of [PAUSE, 250]) await tapAt(lastLine, pause);
  expect(await isAt(remove, lastLine)).toBe(true);
  await expect(names).toHaveCount(3);
  await P.setViewportSize({ width: 320, height: 568 });

  // --- What was removed lies at the bottom: clear of the next buttons, and of the last clue --
  for (let rows = 2; rows < 5; rows++) await tool("Add row").tap(); // Taller than the phone.
  for (const left of [2, 1]) {
    // The box that makes room for "Remove" is at the very bottom, where the notice comes up.
    await clues
      .nth(1)
      .evaluate((box) => scrollBy(0, box.getBoundingClientRect().bottom - innerHeight));
    await names.first().tap();
    await tap(remove);
    await expect(names).toHaveCount(left);
    await expect(P.getByRole("button", { name: "Undo" })).toBeVisible();
  }
  await P.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  await tap(clues.last());
  await expect(clue).toBeVisible();

  expect(author.errors).toEqual([]);
});

test("give each round its own size, and play them", async ({ browser }, testInfo) => {
  const run = `${testInfo.repeatEachIndex}-${testInfo.retry}`;
  const author = await device(browser, `e-builder-${run}`, LAPTOP);
  const tv = await device(browser, "tv", TV);
  const ada = await device(browser, `e-ada-${run}`, PHONE);
  const bo = await device(browser, `e-bo-${run}`, PHONE);
  const P = author.page;
  const names = P.getByLabel(/^Category \d+ title$/);
  const points = P.getByLabel(/^Points in row/);
  await signIn(P, author.name, "/packs/new");
  await P.getByLabel("Pack title").fill("Two Sizes");
  await shrinkBoard(P, { categories: 2, rows: 1 });
  await names.first().fill("Hams");
  await names.last().fill("Cheeses");

  // --- Round 2 starts like round 1, and pays double -------------------------
  await P.getByRole("button", { name: "Round 2" }).click();
  await expect(names).toHaveCount(2);
  await expect(names.first()).toBeFocused();
  await expect(points).toHaveValue("400");

  // --- What was removed can come back, and then the round gets its own size --
  await names.first().fill("Breads");
  await shrinkBoard(P, { categories: 1, rows: 1 });
  await P.getByRole("button", { name: "Undo" }).click();
  await expect(names).toHaveCount(2);
  await shrinkBoard(P, { categories: 1, rows: 1 });
  await P.getByRole("button", { name: "Add row" }).click();
  await expect(P.getByRole("button", { name: "Breads for 800, empty" })).toBeFocused();
  await P.getByRole("tab", { name: "Round 2" }).click();
  await P.keyboard.type("The Bakery");
  await P.keyboard.press("Enter");
  await expect(P.getByRole("tab", { name: "The Bakery, 2 to go" })).toBeFocused();

  for (const [tab, clues] of [
    ["The Bakery", ["Breads for 400", "Breads for 800"]],
    ["Round 1", ["Hams for 200", "Cheeses for 200"]],
    ["Final", ["Hams, final clue", "Cheeses, final clue"]],
  ] as const) {
    await P.getByRole("tab", { name: tab }).click();
    for (const clue of clues) await writeClue(P, clue, { clue: `${clue}?`, answer: `${clue}!` });
  }

  // --- The game has both boards the way they were written, up to its limits --
  await P.getByRole("button", { name: "Host a game" }).click();
  await P.waitForURL(/\/host\/[A-Z]{5}$/);
  await expect(P.getByRole("main")).toContainText("2 rounds · 3 categories");
  await openSettings(P);
  await P.getByLabel("Categories per round").selectOption("1"); // So there are no cheeses.
  await P.getByLabel("Wager clues, round 1").selectOption("0");
  await P.getByLabel("Wager clues, round 2").selectOption("1");
  await expect(P.getByRole("main")).toContainText("2 rounds · 2 of 3 categories · 1 wager clue");
  await openDisplay(tv.page, await displayLink(P));
  for (const guest of [ada, bo]) await joinAsPlayer(guest, P.url().split("/").pop()!);
  await P.getByRole("button", { name: "Start game" }).click();
  const showBoard = async (round: string, category: string, values: string[]) => {
    for (const { page } of [author, tv])
      await expect(page.getByRole("heading", { name: round, exact: true })).toBeVisible();
    await P.getByRole("button", { name: "Show the board" }).click();
    for (const board of [P.locator(".board--host"), tv.page.locator(".board--stage")]) {
      await expect(board).toContainText(category);
      await expect(board.locator(".board__value")).toHaveText(values);
    }
  };
  const answerFirst = async (player: typeof ada, answer: string) => {
    await pickClue(P, "standard");
    await P.getByRole("button", { name: /^Open buzzers/ }).click();
    await player.page.getByRole("button", { name: "Buzz!" }).click();
    await judgeCorrect(P);
    await expect(tv.page.getByRole("heading", { name: answer })).toBeVisible();
    await backToBoard(P);
  };
  await showBoard("Round 1", "Hams", ["200"]);
  await answerFirst(ada, "Hams for 200!");
  await showBoard("The Bakery", "Breads", ["400", "800"]);
  await answerFirst(bo, "Breads for 400!");

  // --- A wager can be as high as the best clue of this round ----------------
  await pickClue(P, "wager");
  await bo.page.getByRole("button", { name: "All in 800" }).click();
  await bo.page.getByRole("button", { name: "Lock in wager" }).click();
  await expect(tv.page.getByText("Breads for 800?")).toBeVisible();
  await judgeCorrect(P);
  await backToBoard(P);
  await expect(phoneScore(ada.page)).toHaveText("200");
  await expect(phoneScore(bo.page)).toHaveText("1,200");

  // --- The final clue comes from the category that nobody has seen ----------
  await expect(tv.page.getByRole("heading", { name: "Cheeses" })).toBeVisible();
  await expect(P.locator(".host-prompt__text")).toHaveText("Cheeses, final clue?");
  for (const [{ page }, most] of [
    [ada, "200"],
    [bo, "1,200"],
  ] as const) {
    await page.getByRole("button", { name: `All in ${most}` }).click();
    await page.getByRole("button", { name: "Save wager" }).click();
    await expect(page.getByText("Wager saved")).toBeVisible();
  }
  await expect(tv.page.getByText("Cheeses, final clue?")).toHaveCount(0);
  await P.getByRole("button", { name: "Show final clue" }).click();
  await expect(tv.page.getByText("Cheeses, final clue?")).toBeVisible();
  for (const { page } of [ada, bo]) {
    await page.getByLabel("Your answer").fill("What is a cheese?");
    await page.getByRole("button", { name: "Submit answer" }).click();
    await expect(page.getByText("Submitted")).toBeVisible();
  }
  await P.getByRole("button", { name: "Lock answers" }).click();
  for (const [player, verdict] of [
    [ada, /^Correct/],
    [bo, /^Incorrect/],
  ] as const) {
    await P.getByRole("button", { name: `Reveal ${player.name}’s response` }).click();
    await P.getByRole("button", { name: verdict }).click();
  }
  await P.getByRole("button", { name: "Show results" }).click();
  await expect(tv.page.locator(".tv-results")).toContainText(`${ada.name}`);
  await expect(P.locator("#host-results-title")).toHaveText(`${ada.name} wins!`);
  await expect(phoneScore(ada.page)).toHaveText("400");
  await expect(phoneScore(bo.page)).toHaveText("0");

  for (const person of [author, tv, ada, bo]) expect(person.errors).toEqual([]);
});

test("keep edits through Back during a slow save, and after the pack is deleted elsewhere", async ({
  browser,
}, testInfo) => {
  const author = await device(
    browser,
    `e-keeper-${testInfo.repeatEachIndex}-${testInfo.retry}`,
    LAPTOP,
  );
  const P = author.page;
  const title = P.getByLabel("Pack title");
  const offer = P.getByRole("dialog", { name: "Restore your unsaved edits?" });
  await signIn(P, author.name, "/packs");

  // --- The server has the new pack, but its answer takes a while ------------
  const { promise: answering, resolve: answer } = Promise.withResolvers<void>();
  await P.route("**/api/packs", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    const response = await route.fetch();
    await answering;
    await route.fulfill({ response });
  });
  await P.getByRole("link", { name: "New pack" }).click();
  await title.fill("Slow Lab");
  await P.getByRole("button", { name: "Save", exact: true }).click();
  await expect(P.locator(".ed-status")).toHaveText("Saving…");
  await title.fill("Slow Lab, take two");
  await P.goBack();
  await expect(P.getByText("Loading packs")).toBeVisible(); // Until it's known which pack that is.
  answer();

  // --- Then the pack is in the list, and offers what was typed since --------
  const card = P.locator(".pack-card", { hasText: "Slow Lab" });
  await expect(card).toBeVisible();
  await expect(P).toHaveURL(/\/packs$/);
  await card.getByRole("link", { name: "Edit" }).click();
  await expect(offer.getByRole("button", { name: "Restore" })).toBeFocused();
  await P.keyboard.press("Enter");
  await expect(title).toHaveValue("Slow Lab, take two");
  await savePack(P);

  // --- Deleted in another tab: the edits can become a new pack --------------
  const other = await author.context.newPage();
  await other.goto("/packs");
  await other.getByRole("button", { name: "Delete" }).click();
  await other.getByRole("button", { name: "Delete pack" }).click();
  await expect(other.locator(".pack-card", { hasText: "Slow Lab" })).toHaveCount(0);
  await title.fill("Slow Lab, take three");
  await P.getByRole("button", { name: "Save", exact: true }).click();
  await expect(P.locator("#ed-trouble")).toBeFocused();
  await expect(P.locator("#ed-trouble")).toContainText("This pack has been deleted.");
  await P.getByRole("button", { name: "Save as a new pack" }).click();
  await expect(P.locator(".ed-status")).toHaveText("Saved");
  await other.reload();
  await expect(other.locator(".pack-card", { hasText: "Slow Lab, take three" })).toBeVisible();

  // --- The next new pack starts empty ---------------------------------------
  await P.goto("/packs/new");
  await expect(title).toHaveValue("");
  await expect(offer).toHaveCount(0);

  // --- Undo doesn't reach from one clue into the next, not even for the same answer --
  const written = { clue: "A dry-cured ham from Parma.", answer: "What is prosciutto?" };
  await writeClue(P, "Category 1 for 400", written);
  await writeClue(P, "Category 1 for 200", { ...written, answer: "" });
  await P.getByRole("button", {
    name: `Category 1 for 200, ${written.clue}, No answer`,
    exact: true,
  }).click();
  await expect(P.getByLabel("Answer", { exact: true })).toBeFocused();
  await P.keyboard.type(written.answer);
  await P.keyboard.press("Enter");
  await expect(P.getByRole("dialog")).toHaveAccessibleName("Category 1 for 400");
  await P.getByLabel("Answer", { exact: true }).focus();
  await P.keyboard.press("ControlOrMeta+z");
  await P.getByRole("button", { name: "Done" }).click();
  for (const value of [200, 400])
    await expect(
      P.getByRole("button", { name: `Category 1 for ${value}, ${written.answer}` }),
    ).toBeVisible();

  expect(author.errors).toEqual([]);
});
