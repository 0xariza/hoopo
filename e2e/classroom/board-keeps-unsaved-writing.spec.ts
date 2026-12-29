// spec: specs/classroom.plan.md
// seed: e2e/seed.spec.ts
import type { BrowserContext, Page } from "@playwright/test";
import { ADMIN, expect, login, messages, PASSWORD, test } from "../fixtures";

const b = messages.en.Board;

/** The board is ready for the pen; how many lines it shows. */
const lines = (page: Page) => page.locator("g[data-id]");

/** Draws one line across the board, at this share of its height. */
async function draw(page: Page, y: number) {
  const box = (await page.getByRole("application", { name: b.label }).boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * (y + 0.05), { steps: 8 });
  await page.mouse.up();
}

/** The internet is cut for the whole browser, its service worker too (which a route misses). */
const cut = (context: BrowserContext) => context.setOffline(true);
const back = (context: BrowserContext) => context.setOffline(false);

/**
 * Closes the page while offline. Chromium's offline mode lets go of a page that closes, so its last
 * save would still arrive: the page itself must send nothing more.
 */
async function shut(page: Page) {
  await page.evaluate(() => {
    window.fetch = () => Promise.reject(new TypeError("offline"));
  });
  await page.close();
}

test("Mona's writing survives a lost connection and a closed browser", async ({
  browser,
  baseURL,
  context,
  page,
  seedClassroom,
}) => {
  test.setTimeout(90_000);
  const { sessionId } = await seedClassroom(60);
  const path = `/en/admin/board/${sessionId}`;
  await login(page, ADMIN.local, PASSWORD);
  await expect(page).toHaveURL(/\/admin$/);
  await page.goto(path);
  await draw(page, 0.4);
  await expect(page.getByText(b.prepare.saved, { exact: true })).toBeVisible();

  // 1. The connection is lost: the board says the writing is kept here.
  await cut(context);
  await draw(page, 0.55);
  await expect(page.getByText(b.prepare.kept)).toBeVisible();

  // 2. It comes back: the board saves by itself.
  await back(context);
  await expect(page.getByText(b.prepare.saved, { exact: true })).toBeVisible({ timeout: 20_000 });

  // 3. Lost again, and the browser is closed: the writing is back when the board opens.
  await cut(context);
  await draw(page, 0.7);
  await expect(page.getByText(b.prepare.kept)).toBeVisible();
  await shut(page);
  await back(context);
  const next = await context.newPage();
  await next.goto(path);
  await expect(next.getByText(b.kept.restored)).toBeVisible();
  await expect(lines(next)).toHaveCount(3);
  await expect(next.getByText(b.prepare.saved, { exact: true })).toBeVisible();
  await next.reload();
  await expect(lines(next)).toHaveCount(3);
  await expect(next.getByText(b.kept.restored)).toHaveCount(0);

  // 4. The board was changed on another device meanwhile: Mona picks which one stays.
  await cut(context);
  await draw(next, 0.3);
  await expect(next.getByText(b.prepare.kept)).toBeVisible();
  await shut(next);
  await back(context);
  const phone = await (await browser.newContext({ baseURL })).newPage();
  await login(phone, ADMIN.local, PASSWORD);
  await expect(phone).toHaveURL(/\/admin$/);
  await phone.goto(path);
  await draw(phone, 0.3);
  await draw(phone, 0.5);
  await expect(phone.getByText(b.prepare.saved, { exact: true })).toBeVisible();
  const last = await context.newPage();
  await last.goto(path);
  await expect(last.getByRole("button", { name: b.kept.useMine })).toBeVisible();
  await expect(lines(last)).toHaveCount(5);
  await last.getByRole("button", { name: b.kept.useMine }).click();
  await expect(lines(last)).toHaveCount(4);
  await expect(last.getByText(b.prepare.saved, { exact: true })).toBeVisible();
});
