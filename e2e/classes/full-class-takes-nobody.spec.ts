// spec: specs/classes.plan.md
// seed: e2e/seed.spec.ts
import { ADMIN, dayOfWeek, expect, login, messages, PASSWORD, test } from "../fixtures";

const t = messages.en.Admin.classes;

test.describe("Classes", () => {
  test("full-class-takes-nobody", async ({ page, seedTeaching, createClass }) => {
    // 1. With a private class that has its learner, open its page and then the class list
    const { teacherId, saraId } = await seedTeaching();
    const cls = await createClass({
      teacherId,
      type: "private",
      startsOn: dayOfWeek(0, 1),
      slots: [{ weekday: 0, time: "10:30" }],
      studentIds: [saraId],
    });
    await login(page, ADMIN.local, PASSWORD);
    await expect(page).toHaveURL(/\/en\/admin$/);
    await page.goto(`/en/admin/classes/${cls.id}`);
    await page.getByRole("tab", { name: t.detail.learners }).click();
    await expect(page.getByText(t.detail.full)).toBeVisible();
    await expect(page.getByRole("combobox", { name: t.detail.addLearner })).toHaveCount(0);

    await page.goto("/en/admin/classes");
    const row = page.getByRole("listitem").filter({ hasText: "Morning A2" });
    await expect(row).toContainText(t.state.full);
    await expect(row).toContainText("1 learner");
  });
});
