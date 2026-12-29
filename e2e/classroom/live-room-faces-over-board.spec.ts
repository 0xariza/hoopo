// spec: specs/classroom.plan.md
// seed: e2e/seed.spec.ts
import type { Page } from "@playwright/test";
import { ADMIN, expect, login, messages, PASSWORD, STUDENT, test } from "../fixtures";

const t = messages.en.Classroom;

/** Stands in for a camera of this shape: a circle, and a band at each edge that shows any crop. */
const fakeCamera = ([width, height]: [number, number]) => {
  const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = async (constraints) => {
    if (!constraints?.video) return real(constraints);
    const canvas = Object.assign(document.createElement("canvas"), { width, height });
    const g = canvas.getContext("2d")!;
    setInterval(() => {
      g.fillStyle = "#d9822b";
      g.fillRect(0, 0, width, height);
      g.fillStyle = "#7fb7a4";
      g.fillRect(20, 20, width - 40, height - 40);
      g.fillStyle = "#1b2540";
      g.beginPath();
      g.arc(width / 2, height / 2, Math.min(width, height) / 4, 0, 7);
      g.fill();
    }, 100);
    const stream = canvas.captureStream(15);
    if (constraints.audio)
      for (const track of (await real({ audio: constraints.audio })).getAudioTracks())
        stream.addTrack(track);
    return stream;
  };
};

async function enterRoom(page: Page, path: string) {
  await page.goto(path);
  await page.getByRole("button", { name: t.prejoin.join, exact: true }).click();
  await expect(page.getByRole("button", { name: t.controls.leave })).toBeVisible({
    timeout: 30_000,
  });
}

test("faces over the board have one size whatever the camera", async ({
  browser,
  baseURL,
  seedClassroom,
}) => {
  const { sessionId } = await seedClassroom(-5);
  const options = { baseURL, permissions: ["camera", "microphone"] };
  const teacher = await (await browser.newContext(options)).newPage();
  const learner = await (await browser.newContext(options)).newPage();
  await teacher.addInitScript(fakeCamera, [1280, 720] as [number, number]);
  await learner.addInitScript(fakeCamera, [720, 1280] as [number, number]); // an upright phone
  await login(teacher, ADMIN.local, PASSWORD);
  await login(learner, STUDENT.local, PASSWORD);
  await enterRoom(teacher, `/en/admin/classroom/${sessionId}`);
  await enterRoom(learner, `/en/app/classroom/${sessionId}`);
  await teacher.getByRole("button", { name: messages.en.Board.live.open, exact: true }).click();

  const videos = teacher.locator("main figure video");
  await expect(videos).toHaveCount(2);
  const seen = () =>
    videos.evaluateAll((all) =>
      (all as HTMLVideoElement[]).map((v) => {
        const box = v.closest("figure")!.getBoundingClientRect();
        return {
          upright: v.videoHeight > v.videoWidth,
          fit: getComputedStyle(v).objectFit,
          size: `${Math.round(box.width)}x${Math.round(box.height)}`,
          left: Math.round(box.left),
        };
      }),
    );
  // The wide camera fills its frame; the upright one shows whole in the same frame.
  await expect
    .poll(async () => (await seen()).map((v) => `${v.upright} ${v.fit}`).sort())
    .toEqual(["false cover", "true contain"]);
  const [a, b] = await seen();
  expect(a.size).toBe("173x130");
  expect([b.size, b.left]).toEqual([a.size, a.left]);
});
