import { expect, test, type Page } from "@playwright/test";
import {
  LAPTOP,
  PHONE,
  SMALL_PHONE,
  TV,
  backToBoard,
  createGame,
  device,
  displayLink,
  joinAsPlayer,
  judgeCorrect,
  openDisplay,
  openSettings,
  pickClue,
  savePack,
  setTimers,
  shrinkBoard,
  signIn,
  writeClue,
} from "./helpers";

const CLUE_PICTURE = 'img[src^="/api/pictures/"]';

async function drawnPng(page: Page): Promise<Buffer> {
  const dataUrl = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 480;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#e4d5b0";
    context.fillRect(0, 0, 640, 480);
    context.fillStyle = "#f4a6b8";
    context.fillRect(80, 140, 200, 200);
    context.fillStyle = "#1d4ed8";
    context.beginPath();
    context.arc(430, 240, 130, 0, Math.PI * 2);
    context.fill();
    return canvas.toDataURL("image/png");
  });
  return Buffer.from(dataUrl.split(",")[1], "base64");
}

async function expectPicturesLoaded(page: Page, count = 1): Promise<void> {
  const pictures = page.locator(CLUE_PICTURE);
  await expect(pictures).toHaveCount(count);
  for (let i = 0; i < count; i++)
    await expect
      .poll(() => pictures.nth(i).evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0);
}

test("pictures from the editor show with their clues on the TV and host, and on phones without a buzzer", async ({
  browser,
}, testInfo) => {
  const run = `${testInfo.repeatEachIndex}-${testInfo.retry}`;
  const host = await device(browser, `pic-host-${run}`, LAPTOP);
  const tv = await device(browser, "pic-tv", TV);
  const alice = await device(browser, `pic-alice-${run}`, PHONE);
  const bystander = await device(browser, `pic-bea-${run}`, SMALL_PHONE);
  const phones = [alice, bystander];
  const H = host.page;

  await signIn(H, host.name, "/packs/new");
  await H.getByLabel("Pack title").fill("Picture Night");
  await shrinkBoard(H, { categories: 1, rows: 2 });
  await H.getByLabel("Category 1 title").fill("Shape Up"); // Its buttons make way for the box below.
  const png = await drawnPng(H);
  const done = H.getByRole("button", { name: "Done" });
  for (const [tab, box, clue, answer] of [
    ["Round 1", "Shape Up for 200", "The blue shape in this picture is this.", "What is a circle?"],
    ["Round 1", "Shape Up for 400", "The pink shape in this picture is this.", "What is a square?"],
    ["Final", "Shape Up, final clue", "This many shapes are in the picture.", "What is two?"],
  ]) {
    if (tab === "Final") await H.getByRole("tab", { name: tab }).click();
    await writeClue(H, box, { clue, answer });
    await H.getByRole("button", { name: `${box}, ${answer}` }).click();
    const [chooser] = await Promise.all([
      H.waitForEvent("filechooser"),
      H.getByRole("button", { name: "Add picture" }).click(),
    ]);
    await chooser.setFiles({ name: "shapes.png", mimeType: "image/png", buffer: png });
    await expect(H.getByRole("button", { name: "Replace picture" })).toBeVisible();
    await expectPicturesLoaded(H);
    await done.click();
  }

  // --- Leaving during an upload: "Stay" has the focus, and keeps it after ---
  const { promise: uploading, resolve: finishUpload } = Promise.withResolvers<void>();
  await H.route("**/api/pictures", async (route) => {
    await uploading;
    await route.continue();
  });
  await H.getByRole("button", { name: /^Shape Up, final clue/ }).click();
  const [again] = await Promise.all([
    H.waitForEvent("filechooser"),
    H.getByRole("button", { name: "Replace picture" }).click(),
  ]);
  await again.setFiles({ name: "shapes.png", mimeType: "image/png", buffer: png });
  await done.click();
  await H.getByRole("link", { name: "Back to my packs" }).click();
  const leave = H.getByRole("dialog", { name: "Save before you leave?" });
  const stay = leave.getByRole("button", { name: "Stay" });
  const saveAndLeave = leave.getByRole("button", { name: "Save and leave" });
  await expect(stay).toBeFocused();
  await expect(saveAndLeave).toHaveCount(0); // The picture would be missing.
  finishUpload();
  await expect(saveAndLeave).toBeVisible();
  await expect(stay).toBeFocused();
  await H.keyboard.press("Enter");
  await expect(leave).toBeHidden();

  const first = H.getByRole("button", {
    name: "Shape Up for 200, What is a circle?, with a picture",
  });
  await H.getByRole("tab", { name: "Round 1" }).click();
  await first.click();
  await H.getByLabel("Picture description").fill("A pink square beside a blue circle");
  await done.click();
  await savePack(H);
  await H.reload();
  await first.click();
  await expectPicturesLoaded(H);
  await expect(H.getByLabel("Picture description")).toHaveValue(
    "A pink square beside a blue circle",
  );

  const code = await createGame(H, host.name, "Picture Night");
  await openSettings(H);
  await setTimers(H, { buzz: 60, answer: 60, final: 180 });
  await openDisplay(tv.page, await displayLink(H));
  for (const phone of phones) await joinAsPlayer(phone, code);
  await H.getByRole("button", { name: "Start game" }).click();
  await H.getByRole("button", { name: "Show the board" }).click();
  await expect(tv.page.locator(".board--stage")).toBeVisible();
  await expect(tv.page.locator(CLUE_PICTURE)).toHaveCount(0);

  await pickClue(H, "standard");
  await expect(tv.page.getByText("The blue shape in this picture is this.")).toBeVisible();
  await expectPicturesLoaded(tv.page);
  await expectPicturesLoaded(H);
  await expect(tv.page.locator(CLUE_PICTURE)).toHaveAttribute(
    "alt",
    "A pink square beside a blue circle",
  );
  await expect(tv.page.getByText("A pink square beside a blue circle")).toHaveCount(0);
  for (const phone of phones) {
    await expect(phone.page.getByRole("button", { name: "Wait" })).toBeVisible();
    await expect(phone.page.locator("img")).toHaveCount(0);
  }
  await H.getByRole("button", { name: /^Open buzzers/ }).click();
  await alice.page.getByRole("button", { name: "Buzz!" }).click();
  await judgeCorrect(H);
  await backToBoard(H);

  await pickClue(H, "wager");
  await expect(tv.page.getByText(`${alice.name} is placing a wager`)).toBeVisible();
  await expectPicturesLoaded(H);
  await expect(tv.page.locator(CLUE_PICTURE)).toHaveCount(0);
  for (const phone of phones) await expect(phone.page.locator(CLUE_PICTURE)).toHaveCount(0);
  await alice.page.getByRole("button", { name: /^Min/ }).click();
  await alice.page.getByRole("button", { name: "Lock in wager" }).click();
  await expect(tv.page.getByText("The pink shape in this picture is this.")).toBeVisible();
  await expectPicturesLoaded(tv.page);
  for (const phone of phones) await expectPicturesLoaded(phone.page);
  await judgeCorrect(H);
  await backToBoard(H);

  await expect(H.locator(".host-final")).toBeVisible();
  await expect(tv.page.getByText("Players are wagering.")).toBeVisible();
  await expectPicturesLoaded(H);
  await expect(tv.page.locator(CLUE_PICTURE)).toHaveCount(0);
  for (const phone of phones) await expect(phone.page.locator(CLUE_PICTURE)).toHaveCount(0);
  await alice.page.getByRole("button", { name: /^Half/ }).click();
  await alice.page.getByRole("button", { name: "Save wager" }).click();
  await expect(alice.page.getByText("Wager saved")).toBeVisible();
  await H.getByRole("button", { name: "Show final clue" }).click();
  await expect(tv.page.getByText("This many shapes are in the picture.")).toBeVisible();
  await expectPicturesLoaded(tv.page);
  await expectPicturesLoaded(alice.page);
  await expectPicturesLoaded(bystander.page);

  // --- Somebody else imports the pack's file, and has the pictures too ------
  await H.goto("/packs");
  const [download] = await Promise.all([
    H.waitForEvent("download"),
    H.getByRole("button", { name: "Export" }).click(),
  ]);
  await alice.page.goto("/packs");
  const [chooser] = await Promise.all([
    alice.page.waitForEvent("filechooser"),
    alice.page.getByRole("button", { name: "Import JSON" }).click(),
  ]);
  await chooser.setFiles((await download.path())!);
  await expect(alice.page.getByLabel("Pack title")).toHaveValue("Picture Night");
  await alice.page.getByRole("button", { name: /^Shape Up for 200/ }).click();
  await expectPicturesLoaded(alice.page);

  for (const person of [host, tv, ...phones]) expect(person.errors).toEqual([]);
});
