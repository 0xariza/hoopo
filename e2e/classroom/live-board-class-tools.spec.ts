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

test("Mona's timer, tape and listening clip reach the class", async ({
  browser,
  baseURL,
  seedClassroom,
}) => {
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

  // 1. Mona starts a 2-minute timer: both boards count down.
  await mona.getByRole("button", { name: b.tools.timer }).click();
  await mona.getByRole("button", { name: b.timer.minutes.replace("{n}", "2") }).click();
  await expect(sara.getByRole("timer")).toHaveText(/^[12]:\d\d$/, { timeout: 20_000 });
  await expect(mona.getByRole("timer")).toHaveText(/^[12]:\d\d$/);

  // 2. Mona writes an answer and tapes over it: Sara sees solid tape.
  await mona.getByRole("button", { name: b.tools.text }).click();
  const [nx, ny] = await at(mona, 0.5, 0.5);
  await mona.mouse.click(nx, ny);
  await expect(mona.locator("[data-note]:focus")).toBeVisible();
  await mona.keyboard.type("went");
  await mona.keyboard.press("Escape");
  await expect(sara.locator("[data-note]", { hasText: "went" })).toBeVisible({ timeout: 20_000 });
  // Tape sits with the pens: one press on the pen opens its row.
  await mona.getByRole("button", { name: b.tools.pen }).first().click();
  await mona.getByRole("button", { name: b.tools.cover, exact: true }).click();
  const [x0, y0] = await at(mona, 0.42, 0.52);
  const [x1, y1] = await at(mona, 0.7, 0.52);
  await mona.mouse.move(x0, y0);
  await mona.mouse.down();
  await mona.mouse.move(x1, y1, { steps: 8 });
  await mona.mouse.up();
  const tape = (page: Page, opacity: string) =>
    page.locator(`path[data-id][fill-opacity="${opacity}"]`);
  await expect(tape(sara, "1")).toBeVisible({ timeout: 20_000 });

  // 3. Mona taps the tape: it turns see-through for Sara too.
  await mona.getByRole("button", { name: b.tools.select }).click();
  await mona.mouse.click((x0 + x1) / 2, (y0 + y1) / 2);
  await expect(mona.getByRole("button", { name: b.hide })).toBeVisible();
  await expect(tape(sara, "0.3")).toBeVisible({ timeout: 20_000 });
  await expect(tape(sara, "1")).toHaveCount(0);

  // 4. Mona adds a listening clip: Sara gets its card and player.
  await mona.keyboard.press("Escape");
  const picking = mona.waitForEvent("filechooser");
  await mona.getByRole("button", { name: b.tools.addAudio }).click();
  await (
    await picking
  ).setFiles({
    name: "Unit 3 track 2.webm",
    mimeType: "audio/webm",
    buffer: Buffer.from("not really audio"),
  });
  await expect(sara.getByLabel("Unit 3 track 2.webm")).toBeVisible({ timeout: 20_000 });

  // 5. Mona stops the timer: it goes from Sara's board.
  await mona.getByRole("button", { name: b.tools.timer }).click();
  await mona.getByRole("button", { name: b.timer.stop }).click();
  await expect(sara.getByRole("timer")).toHaveCount(0, { timeout: 20_000 });

  // 6. Mona goes back to video: the board goes from Sara's screen too.
  const boardOf = (page: Page) => page.getByRole("application", { name: b.label });
  await mona.getByRole("button", { name: t.controls.viewClass }).click();
  await expect(boardOf(mona)).toHaveCount(0);
  await expect(boardOf(sara)).toHaveCount(0, { timeout: 20_000 });

  // 7. She shows the board again: both have it, with what was on it.
  await mona.getByRole("button", { name: t.controls.viewBoard }).click();
  for (const page of [mona, sara])
    await expect(page.locator("[data-note]", { hasText: "went" })).toBeVisible({ timeout: 20_000 });
});
