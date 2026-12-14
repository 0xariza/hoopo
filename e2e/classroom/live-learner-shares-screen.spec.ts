// spec: specs/classroom.plan.md
// seed: e2e/seed.spec.ts
// Needs the LiveKit dev server (see the "live-room" project in playwright.config.ts).
import type { Page } from "@playwright/test";
import { ADMIN, expect, login, messages, PASSWORD, STUDENT, test } from "../fixtures";

const t = messages.en.Classroom;

/** Stands in for the screen picker: a canvas "window". */
const fakeShare = () => {
  navigator.mediaDevices.getDisplayMedia = async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 800;
    canvas.height = 600;
    const g = canvas.getContext("2d")!;
    setInterval(() => {
      g.fillStyle = "#fff";
      g.fillRect(0, 0, 800, 600);
      g.fillStyle = "#000";
      g.fillText(String(Date.now()), 100, 300);
    }, 100);
    return canvas.captureStream(15);
  };
};

async function enterRoom(page: Page, path: string) {
  await page.goto(path);
  await page.getByRole("button", { name: t.prejoin.join, exact: true }).click();
  await expect(page.getByRole("button", { name: t.controls.leave })).toBeVisible({
    timeout: 30_000,
  });
}

test.describe("Learner screen sharing", () => {
  test("Mona lets Sara share her screen, then takes it back", async ({
    browser,
    baseURL,
    seedClassroom,
  }) => {
    const { sessionId } = await seedClassroom(-5);
    const context = { baseURL, permissions: ["camera", "microphone"] };
    const mona = await (await browser.newContext(context)).newPage();
    const sara = await (await browser.newContext(context)).newPage();
    await sara.addInitScript(fakeShare);

    // 1. Both join; Sara can't share yet.
    await login(mona, ADMIN.local, PASSWORD);
    await login(sara, STUDENT.local, PASSWORD);
    await enterRoom(mona, `/en/admin/classroom/${sessionId}`);
    await enterRoom(sara, `/en/app/classroom/${sessionId}`);
    const share = sara.getByRole("button", { name: t.controls.share, exact: true });
    await expect(share).toHaveCount(0);

    // 2. Mona allows it from Sara's options in People.
    await mona.getByRole("button", { name: t.controls.more, exact: true }).click();
    await mona.getByRole("button", { name: new RegExp(`^${t.controls.people}`) }).click();
    // In the People panel: the faces have an options button of their own.
    const saraOptions = mona
      .getByRole("region", { name: new RegExp(`^${t.people.title}`) })
      .getByRole("button", { name: /^Options for / });
    await expect(saraOptions).toHaveCount(1, { timeout: 20_000 });
    await saraOptions.click();
    await mona.getByRole("button", { name: t.people.allowShare }).click();
    await expect(sara.getByText(t.notice.mayShare)).toBeVisible({ timeout: 20_000 });
    await expect(mona.getByText(t.people.canShare)).toBeVisible();

    // 3. Sara shares; Mona sees her screen.
    await share.first().click();
    const screen = mona.getByRole("figure", { name: /'s screen$/ });
    await expect(screen).toBeVisible({ timeout: 20_000 });

    // 4. Mona takes it back: the screen goes and so does Sara's button.
    await saraOptions.click();
    await mona.getByRole("button", { name: t.people.takeShare }).click();
    await expect(screen).toBeHidden({ timeout: 20_000 });
    await expect(share).toHaveCount(0);
  });
});
