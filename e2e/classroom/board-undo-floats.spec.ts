// spec: specs/classroom.plan.md
// seed: e2e/seed.spec.ts
import { ADMIN, expect, login, messages, PASSWORD, test } from "../fixtures";

for (const locale of ["en", "fa"] as const)
  test(`undo and redo float at the board's top left (${locale})`, async ({
    page,
    seedClassroom,
  }) => {
    const b = messages[locale].Board;
    const { sessionId } = await seedClassroom(60);
    await login(page, ADMIN.local, PASSWORD);
    await expect(page).toHaveURL(/\/admin$/);
    await page.goto(`/${locale}/admin/board/${sessionId}`);
    const board = page.getByRole("application", { name: b.label });
    const undo = page.getByRole("button", { name: b.undo, exact: true });
    const redo = page.getByRole("button", { name: b.redo, exact: true });
    const lines = board.locator("g[data-id]");

    // 1. Nothing to take back yet; the buttons are at the left, whichever way the language runs.
    await expect(undo).toBeDisabled();
    const [box, u, r] = [
      (await board.boundingBox())!,
      (await undo.boundingBox())!,
      (await redo.boundingBox())!,
    ];
    expect(u.x - box.x).toBeLessThan(40);
    expect(r.x).toBeGreaterThan(u.x);

    // 2. With the pen's options open they still take a line back and put it back.
    await page.getByRole("button", { name: b.tools.pen, exact: true }).first().click();
    // Under the options, which take two rows on a phone.
    await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.75);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.85, { steps: 5 });
    await page.mouse.up();
    await expect(lines).toHaveCount(1);
    await undo.click();
    await expect(lines).toHaveCount(0);
    await redo.click();
    await expect(lines).toHaveCount(1);
  });
