// spec: specs/classroom.plan.md
// seed: e2e/seed.spec.ts
// Needs the LiveKit dev server (see the "live-room" project in playwright.config.ts).
import type { Page } from "@playwright/test";
import { ADMIN, expect, login, messages, PASSWORD, STUDENT, test } from "../fixtures";

const t = messages.en.Classroom;
const b = messages.en.Board;

async function enterRoom(page: Page, path: string) {
  await page.goto(path);
  await page.getByRole("button", { name: t.prejoin.join, exact: true }).click();
  await expect(page.getByRole("button", { name: t.controls.leave })).toBeVisible({
    timeout: 30_000,
  });
}

/** A point of the board, as its share of width and height. */
async function at(page: Page, x: number, y: number) {
  const box = (await page.getByRole("application", { name: b.label }).boundingBox())!;
  return [box.x + box.width * x, box.y + box.height * y] as const;
}

test("Sara sees what Mona does while she does it", async ({ browser, baseURL, seedClassroom }) => {
  test.setTimeout(120_000);
  const { sessionId } = await seedClassroom(-5);
  const options = { baseURL, permissions: ["camera", "microphone"] as "camera"[] };
  const mona = await (await browser.newContext(options)).newPage();
  const sara = await (await browser.newContext(options)).newPage();
  await login(mona, ADMIN.local, PASSWORD);
  await login(sara, STUDENT.local, PASSWORD);
  await enterRoom(mona, `/en/admin/classroom/${sessionId}`);
  await enterRoom(sara, `/en/app/classroom/${sessionId}`);
  await mona.getByRole("button", { name: t.controls.viewBoard }).click();
  await expect(sara.getByRole("application", { name: b.label })).toBeVisible({ timeout: 20_000 });
  const saved = sara.locator("g[data-id]");
  // The lines being drawn have no id yet.
  const drawing = sara.locator("svg path[stroke-opacity]:not([data-id])");

  // 1. Mona draws a line and keeps the pen down: Sara sees it already.
  await mona.getByRole("button", { name: b.tools.pen }).first().click();
  await mona.mouse.move(...(await at(mona, 0.3, 0.4)));
  await mona.mouse.down();
  await mona.mouse.move(...(await at(mona, 0.5, 0.5)), { steps: 20 });
  await expect(drawing).toHaveCount(1);
  await expect(saved).toHaveCount(0);
  await mona.mouse.up();
  await expect(saved).toHaveCount(1);
  await expect(drawing).toHaveCount(0);

  // 2. She drags it down, without letting go: it moves on Sara's board.
  await mona.getByRole("button", { name: b.tools.select }).click();
  await mona.mouse.click(...(await at(mona, 0.4, 0.45)));
  const before = (await saved.boundingBox())!;
  await mona.mouse.move(...(await at(mona, 0.4, 0.45)));
  await mona.mouse.down();
  await mona.mouse.move(...(await at(mona, 0.4, 0.65)), { steps: 10 });
  await expect.poll(async () => (await saved.boundingBox())!.y - before.y).toBeGreaterThan(50);
  await mona.mouse.up();

  // 3. She types: Sara reads the words before the text box is left.
  await mona.getByRole("button", { name: b.tools.text }).click();
  await mona.mouse.click(...(await at(mona, 0.6, 0.3)));
  await expect(mona.locator("[data-note]:focus")).toBeVisible();
  await mona.keyboard.type("have you ever");
  await expect(sara.locator("[data-note]", { hasText: "have you ever" })).toBeVisible();
  await expect(mona.locator("[data-note]:focus")).toBeVisible();
  await mona.keyboard.press("Escape");

  // 4. She adds a picture: it is on her board at once, on its way; its first piece gets lost and
  // goes again by itself, then both have it.
  let pieces = 0;
  await mona.route("**/api/board-files?**", async (route) => {
    await new Promise((done) => setTimeout(done, 1000));
    if (++pieces === 1) await route.abort();
    else await route.continue();
  });
  await mona.getByRole("button", { name: b.tools.add }).click();
  await mona.locator('input[type="file"][accept*="image"]').setInputFiles({
    name: "page.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
      "base64",
    ),
  });
  await expect(mona.getByRole("progressbar", { name: b.upload.label })).toBeVisible();
  await expect(mona.getByRole("img", { name: b.picture })).toBeVisible();
  await expect(sara.getByRole("img", { name: b.picture })).toBeVisible({ timeout: 20_000 });
  await expect(mona.getByRole("progressbar", { name: b.upload.label })).toHaveCount(0);
});
