// spec: specs/classroom.plan.md
// seed: e2e/seed.spec.ts
import { expect, login, messages, PASSWORD, STUDENT, test } from "../fixtures";

const t = messages.en.Classroom;

test.describe("Getting into the room", () => {
  test("learner-joins-from-the-dashboard", async ({ page, seedClassroom }) => {
    // 1. A make-up that started 10 minutes ago; Sara's dashboard says "Live now" and offers "Join class"
    const { sessionId } = await seedClassroom(-10);
    await login(page, STUDENT.local, PASSWORD);
    await expect(page).toHaveURL(/\/en\/app$/);
    await expect(
      page.getByRole("region", { name: messages.en.Student.home.nextTitle }),
    ).toContainText(messages.en.Student.home.liveNow);

    // 2. Follow it: the pre-join screen opens in its own window, for that session
    const opened = page.waitForEvent("popup");
    await page.getByRole("link", { name: t.join }).click();
    const room = await opened;
    await expect(room).toHaveURL(new RegExp(`/en/app/classroom/${sessionId}$`));
    await expect(room.getByRole("heading", { level: 1 })).toHaveText(t.prejoin.heading);
    await expect(room.getByText("Morning A2 · A2", { exact: true })).toBeVisible();
    await expect(room.getByRole("button", { name: t.prejoin.join })).toBeVisible();
    await expect(room.getByRole("button", { name: t.prejoin.joinAudio })).toBeVisible();

    // 3. "Back" returns to the dashboard
    await room.getByRole("link", { name: t.prejoin.back }).click();
    await expect(room).toHaveURL(/\/en\/app$/);
  });
});
