/**
 * Packs against the real API: writing one with the keyboard, saving it half
 * done, finishing it, the question before leaving, hosting it, editing it from
 * the lobby, and exporting, importing, copying and deleting packs. And that a
 * slow server, a pack deleted in another tab, or the browser's Undo costs
 * nobody their edits.
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { LAPTOP, device, savePack, signIn, writeClue } from "./helpers";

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
  const status = P.locator(".ed-bar__status");
  await signIn(P, author.name, "/packs");
  await expect(P.getByRole("link", { name: "New pack" })).toBeVisible();
  await expect(mine).toHaveCount(0);

  // --- Written with the keyboard alone: Enter goes on to what comes next ----
  await P.getByRole("link", { name: "New pack" }).click();
  await P.getByLabel("Pack title").focus();
  for (const words of [
    "Kitchen Lab",
    "Kitchen Science",
    "Water boils at this many degrees Celsius at sea level.",
  ]) {
    await P.keyboard.type(words);
    await P.keyboard.press("Enter");
  }
  await P.keyboard.type("What is 100?");
  await expect(
    P.getByRole("button", { name: "Kitchen Science for 200, What is 100?" }),
  ).toBeVisible();

  // --- Saved half done: it says what's left, and can't be hosted yet --------
  await savePack(P);
  await P.getByRole("link", { name: "Back to my packs" }).click();
  await expect(lab).toContainText("1 to go");
  await expect(lab.getByRole("button", { name: "Host a game" })).toHaveCount(0);
  await P.goto("/");
  const offered = P.getByLabel("Question pack").locator("option");
  await expect(offered.filter({ hasText: "Kitchen Lab · 1 to go" })).toBeDisabled();
  await expect(offered.filter({ hasText: "Ham Snack" })).toBeEnabled();

  // --- "1 to go" opens what is missing: the final clue ----------------------
  await P.goto("/packs");
  await lab.getByRole("link", { name: "Edit" }).click();
  await P.getByRole("button", { name: "1 to go, show the next one" }).click();
  await expect(P.getByLabel("Clue", { exact: true })).toBeFocused();
  await P.keyboard.type("This scale measures the heat of chili peppers.");
  await P.keyboard.press("Enter");
  await P.keyboard.type("What is the Scoville scale?");
  await expect(P.getByRole("button", { name: "Host a game" })).toBeVisible();

  // --- Leaving asks first: stay, write another clue, then save and leave ----
  const leave = P.getByRole("dialog", { name: "Save before you leave?" });
  await expect(status).toHaveText("Unsaved changes");
  await P.getByRole("link", { name: "Back to my packs" }).click();
  await expect(leave.getByRole("button", { name: "Save and leave" })).toBeFocused();
  await leave.getByRole("button", { name: "Stay" }).click();
  await writeClue(P, "Kitchen Science for 400", {
    clue: "Sodium bicarbonate is better known as this.",
    answer: "What is baking soda?",
  });
  await P.getByRole("link", { name: "Back to my packs" }).click();
  await leave.getByRole("button", { name: "Save and leave" }).click();
  await P.waitForURL(/\/packs$/);
  await expect(lab).toContainText("1 category × 2 clues");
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
    dimensions: { categories: 1, cluesPerCategory: 2 },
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
  await expect(P.locator(".ed-cell--written")).toHaveCount(12); // 9 clues and 3 final ones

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
  await P.locator(".pack-card", { hasText: "Ham Snack" })
    .getByRole("button", { name: "Copy to my packs" })
    .click();
  await P.waitForURL(/\/packs\/(?!new$)[^/]+$/);
  await expect(P.getByLabel("Pack title")).toHaveValue("Ham Snack (copy)");

  // --- Home offers the pack worked on last ----------------------------------
  await P.goto("/");
  await expect(P.getByLabel("Question pack").locator("option:checked")).toHaveText(
    "Ham Snack (copy) · 9 clues",
  );

  expect(author.errors).toEqual([]);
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
  await expect(P.locator(".ed-bar__status")).toHaveText("Saving…");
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
  await expect(P.locator(".ed-bar__status")).toHaveText("Saved");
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
  await P.getByLabel("Answer", { exact: true }).focus();
  await P.keyboard.type(written.answer);
  await P.keyboard.press("Enter");
  await expect(P.getByRole("heading", { level: 2 })).toHaveText("Category 1 for 400");
  await P.getByLabel("Answer", { exact: true }).focus();
  await P.keyboard.press("ControlOrMeta+z");
  for (const value of [200, 400])
    await expect(
      P.getByRole("button", { name: `Category 1 for ${value}, ${written.answer}` }),
    ).toBeVisible();

  expect(author.errors).toEqual([]);
});
