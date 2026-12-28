// spec: specs/classroom.plan.md
// seed: e2e/seed.spec.ts
import type { Page } from "@playwright/test";
import { ADMIN, expect, login, messages, PASSWORD, test } from "../fixtures";

const b = messages.en.Board;

/** Pastes a picture, as Ctrl+V does with a copied screenshot (WebKit can't fill the clipboard). */
const pastePicture = (page: Page) =>
  page.evaluate(async () => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 60, height: 40 });
    canvas.getContext("2d")!.fillRect(0, 0, 60, 40);
    const blob = await new Promise<Blob>((done) => canvas.toBlob((x) => done(x!)));
    const clipboardData = new DataTransfer();
    clipboardData.items.add(new File([blob], "image.png", { type: "image/png" }));
    const init = { clipboardData, bubbles: true, cancelable: true };
    document.body.dispatchEvent(new ClipboardEvent("paste", init));
  });

test("Mona turns pages with the keyboard and pastes a picture", async ({ page, seedClassroom }) => {
  const { sessionId } = await seedClassroom(60);
  await login(page, ADMIN.local, PASSWORD);
  await expect(page).toHaveURL(/\/admin$/);
  await page.goto(`/en/admin/board/${sessionId}`);
  const pages = page.getByRole("button", { name: /^\d · Page \d$/ });
  await expect(pages).toHaveText("1 · Page 1");

  // 1. A second page, then back and forth; past the last page nothing happens.
  await pages.click();
  await page.getByRole("button", { name: b.pages.add }).click();
  await expect(pages).toHaveText("2 · Page 2");
  await page.keyboard.press("b");
  await expect(pages).toHaveText("1 · Page 1");
  await page.keyboard.press("Control+Alt+n");
  await expect(pages).toHaveText("2 · Page 2");
  await page.keyboard.press("n");
  await expect(pages).toHaveText("2 · Page 2");
  await page.keyboard.press("PageUp");
  await expect(pages).toHaveText("1 · Page 1");

  // 2. A pasted picture goes on the page.
  await pastePicture(page);
  await expect(page.getByRole("img", { name: b.picture })).toBeVisible();
  await expect(page.getByText(b.prepare.saved, { exact: true })).toBeVisible();
});
