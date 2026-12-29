// spec: specs/classroom.plan.md
// seed: e2e/seed.spec.ts
import { ADMIN, expect, login, messages, PASSWORD, test } from "../fixtures";

const b = messages.en.Board;

// A pen tablet is used at a computer.
test.use({ viewport: { width: 1300, height: 850 }, isMobile: false });

test("Mona's pen tablet: its keys pick tools and its eraser rubs out", async ({
  page,
  seedClassroom,
}) => {
  const { sessionId } = await seedClassroom(60);
  await login(page, ADMIN.local, PASSWORD);
  await expect(page).toHaveURL(/\/admin$/);
  await page.goto(`/en/admin/board/${sessionId}`);
  const board = page.getByRole("application", { name: b.label });
  const box = (await board.boundingBox())!;
  const picked = (name: string) =>
    expect(page.getByRole("button", { name, exact: true }).first()).toHaveAttribute(
      "aria-pressed",
      "true",
    );

  // 1. Each key picks its tool, alone and with Ctrl+Alt.
  for (const mods of ["", "Control+Alt+"])
    for (const [key, name] of [
      ["m", b.tools.highlighter],
      ["e", b.tools.eraser],
      ["p", b.tools.pen],
    ]) {
      await page.keyboard.press(mods + key);
      await picked(name);
    }

  // 2. The colour picker keeps the focus, and the keys still work.
  await page.getByRole("button", { name: b.tools.pen, exact: true }).click(); // opens its colours
  await page.getByLabel(b.customColor).focus();
  await page.keyboard.press("m");
  await picked(b.tools.highlighter);
  await page.keyboard.press("p");

  // 3. The pen's tip writes; its eraser rubs that out, with the pen still picked.
  const stroke = (button: number, buttons: number) =>
    board.evaluate(
      (el, { x, y, button, buttons }) => {
        const fire = (type: string, dx: number, button: number, buttons: number) =>
          el.dispatchEvent(
            new PointerEvent(type, {
              ...{ bubbles: true, cancelable: true, isPrimary: true, pointerId: 9 },
              ...{ pointerType: "pen", clientX: x + dx, clientY: y, button, buttons },
            }),
          );
        fire("pointerdown", 0, button, buttons);
        for (let dx = 10; dx <= 200; dx += 10) fire("pointermove", dx, -1, buttons);
        fire("pointerup", 200, button, 0);
      },
      { x: box.x + box.width * 0.4, y: box.y + box.height * 0.6, button, buttons },
    );
  const lines = board.locator("g[data-id]");
  await stroke(0, 1);
  await expect(lines).toHaveCount(1);
  await stroke(5, 32);
  await expect(lines).toHaveCount(0);
  await picked(b.tools.pen);
});
