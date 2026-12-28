// spec: specs/classroom.plan.md
// seed: e2e/seed.spec.ts
import { ADMIN, expect, login, messages, PASSWORD, test } from "../fixtures";

const b = messages.en.Board;

test("the board stays under Mona's finger, and Scribble leaves her pencil alone", async ({
  page,
  seedClassroom,
}) => {
  const { sessionId } = await seedClassroom(60);
  await login(page, ADMIN.local, PASSWORD);
  await expect(page).toHaveURL(/\/admin$/);
  await page.goto(`/en/admin/board/${sessionId}`);
  const board = page.getByRole("application", { name: b.label });
  const box = (await board.boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  const press = (type: string, pointerType: "pen" | "touch", dx: number, dy: number) =>
    board.dispatchEvent(type, {
      pointerId: pointerType === "pen" ? 9 : 1,
      pointerType,
      clientX: x + dx,
      clientY: y + dy,
    });

  // 1. She writes with the pencil: from now on a finger only moves the board.
  await press("pointerdown", "pen", 0, 0);
  await press("pointermove", "pen", 40, 30);
  await press("pointerup", "pen", 40, 30);
  const line = board.locator("g[data-id]");
  await expect(line).toHaveCount(1);
  const before = (await line.boundingBox())!;

  // 2. The line is where the finger took it before the finger lifts, and stays there after.
  const moved = async () => {
    const now = (await line.boundingBox())!;
    return [Math.round(now.x - before.x), Math.round(now.y - before.y)];
  };
  await press("pointerdown", "touch", 0, 0);
  await press("pointermove", "touch", 60, 50);
  await expect.poll(moved).toEqual([60, 50]);
  await press("pointerup", "touch", 60, 50);
  await expect(board).not.toHaveAttribute("data-moving");
  expect(await moved()).toEqual([60, 50]);

  // 3. The board claims touches on it, so Scribble can't take them.
  const claimed = await board.evaluate((el) => {
    const touch = new Event("touchmove", { bubbles: true, cancelable: true });
    el.dispatchEvent(touch);
    return touch.defaultPrevented;
  });
  expect(claimed).toBe(true);
});
