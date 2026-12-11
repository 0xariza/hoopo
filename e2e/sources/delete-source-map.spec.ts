// spec: specs/sources.plan.md
// seed: e2e/seed.spec.ts
import { ADMIN, expect, login, messages, PASSWORD, test } from "../fixtures";

const t = messages.en.Admin.sources;

test.describe("Sources", () => {
  test("delete-source-map", async ({ page, seedTeaching }) => {
    // 1. Log in as Mona and create a map
    await seedTeaching();
    await login(page, ADMIN.local, PASSWORD);
    await expect(page).toHaveURL(/\/en\/admin$/);
    await page.goto("/en/admin/sources/new");
    await page.getByLabel(t.form.title).fill("Map To Delete");
    await page.getByRole("button", { name: /^A2/ }).click();
    await page.getByRole("button", { name: t.form.create }).click();
    await expect(page.getByRole("heading", { name: "Map To Delete" })).toBeVisible();

    // 2. On the list, open the card's confirm and cancel it
    await page.goto("/en/admin/sources");
    const trash = page.getByRole("button", {
      name: t.deleteMap.label.replace("{title}", "Map To Delete"),
    });
    await trash.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("Map To Delete");
    // The text button: on a phone the dialog's ✕ is named "Cancel" too.
    await dialog.getByText(t.deleteMap.keep, { exact: true }).click();
    await expect(dialog).toBeHidden();

    // 3. Delete it for real: the map is gone
    await trash.click();
    await page.getByRole("dialog").getByRole("button", { name: t.deleteMap.confirm }).click();
    await expect(page).toHaveURL(/\/en\/admin\/sources$/);
    await expect(page.getByRole("link", { name: /Map To Delete/ })).toHaveCount(0);
  });
});
