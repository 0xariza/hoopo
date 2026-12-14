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

/** Writes `text` with the Text tool at a point of the board (its share of width and height). */
async function write(page: Page, text: string, at: [number, number]) {
  await page.getByRole("button", { name: b.tools.text }).click();
  const box = (await page.getByRole("application", { name: b.label }).boundingBox())!;
  await page.mouse.click(box.x + box.width * at[0], box.y + box.height * at[1]);
  // The new box takes the keyboard a frame after it appears.
  await expect(page.locator("[data-note]:focus")).toBeVisible();
  await page.keyboard.type(text);
  await page.keyboard.press("Escape");
}

const note = (page: Page, text: string) => page.locator("[data-note]", { hasText: text });

test("a learner's board tools unlock when Mona lets them write", async ({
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

  // 1. Mona shows the board: Sara's tools are there, greyed and locked.
  await mona.getByRole("button", { name: t.controls.viewBoard }).click();
  const locked = sara.locator('[role="toolbar"][inert]');
  await expect(locked).toBeVisible({ timeout: 20_000 });
  await expect(locked).toHaveAttribute("title", b.live.locked);
  await expect(locked.locator(`[aria-label="${b.tools.text}"]`)).toBeVisible();

  // 1b. Sara steps back to the class view: nothing of the board there, a dot says it is open.
  const saraView = sara;
  await saraView.getByRole("button", { name: t.controls.viewClass }).click();
  await expect(sara.getByRole("toolbar", { name: b.toolbar })).toHaveCount(0);
  await saraView.getByRole("button", { name: t.controls.boardOpen }).click();
  await expect(locked).toBeVisible();

  // 2. Mona writes; Sara sees it.
  await write(mona, "Mona's word", [0.5, 0.5]);
  await expect(note(sara, "Mona's word")).toBeVisible({ timeout: 20_000 });

  // 3. Mona lets Sara write (People is in the ⋮ menu; Sara's own options menu has it): her tools unlock.
  await mona.getByRole("button", { name: t.controls.more, exact: true }).click();
  await mona.getByRole("button", { name: new RegExp(`^${t.controls.people}`) }).click();
  await mona
    .getByRole("region", { name: new RegExp(`^${t.people.title}`) })
    .getByRole("button", { name: /^Options for / })
    .click();
  await mona.getByRole("button", { name: t.people.allowWrite }).click();
  await expect(sara.getByText(b.live.youCanWrite)).toBeVisible({ timeout: 20_000 });
  await expect(locked).toHaveCount(0);

  // 4. Sara writes; Mona sees it.
  await write(sara, "Sara's word", [0.25, 0.75]);
  await expect(note(mona, "Sara's word")).toBeVisible({ timeout: 20_000 });

  // 5. Sara can pick only what she added.
  await sara.getByRole("button", { name: b.tools.select }).click();
  await expect(sara.getByRole("button", { name: b.tools.select })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await sara.keyboard.press("Escape"); // lets go of her own text, still picked after typing
  await note(sara, "Mona's word").click();
  await expect(sara.getByText("1 selected")).toBeHidden();
  const mine = note(sara, "Sara's word");
  await mine.click();
  await expect(sara.getByText("1 selected")).toBeVisible();

  // 6. She drags it to the right; it moves on Mona's board too.
  const before = (await note(mona, "Sara's word").boundingBox())!.x;
  const from = (await mine.boundingBox())!;
  await sara.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await sara.mouse.down();
  await sara.mouse.move(from.x + from.width / 2 + 200, from.y + from.height / 2, { steps: 8 });
  await sara.mouse.up();
  await expect
    .poll(async () => (await note(mona, "Sara's word").boundingBox())!.x, { timeout: 20_000 })
    .toBeGreaterThan(before + 50);

  // 7. Sara points with the laser; Mona sees the dot.
  await sara.getByRole("button", { name: b.tools.laser }).click();
  const board = (await sara.getByRole("application", { name: b.label }).boundingBox())!;
  for (const dx of [0.4, 0.45, 0.5]) {
    await sara.mouse.move(board.x + board.width * dx, board.y + board.height * 0.4);
    await sara.waitForTimeout(100);
  }
  await expect(mona.locator('circle[fill="#ff2d2d"]')).toBeVisible({ timeout: 20_000 });
});
