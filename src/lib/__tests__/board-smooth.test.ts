import { describe, expect, it } from "vitest";
import { finishLine, SMOOTH_PX } from "../board/smooth";
import type { Point } from "../board/scene";

const gap = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
/** How sharply a line turns from point to point, on average: a shaky line turns all the time. */
const wobble = (pts: Point[]) => {
  let sum = 0;
  for (let k = 1; k < pts.length - 1; k++)
    sum += Math.hypot(
      pts[k - 1][0] - 2 * pts[k][0] + pts[k + 1][0],
      pts[k - 1][1] - 2 * pts[k][1] + pts[k + 1][1],
    );
  return sum / (pts.length - 2);
};

describe("a finished pen line", () => {
  it("takes the whole-pixel steps out of a slow curve", () => {
    const raw = Array.from({ length: 80 }, (_, k): Point => [
      Math.round(k * 1.4),
      Math.round(20 * Math.sin(k / 14)),
    ]);
    expect(wobble(finishLine(raw, SMOOTH_PX))).toBeLessThan(wobble(raw) / 4);
  });

  it("starts and ends where the pen did, and moves no point further than the limit", () => {
    const raw: Point[] = [
      [0, 0],
      [20, 0],
      [40, 0],
      [40, 20],
      [40, 40],
    ];
    const out = finishLine(raw, SMOOTH_PX);
    expect(out[0]).toEqual(raw[0]);
    expect(out.at(-1)).toEqual(raw.at(-1));
    out.forEach((p, k) => expect(gap(p, raw[k])).toBeLessThanOrEqual(SMOOTH_PX + 0.01));
  });

  it("keeps a dot, and saves short numbers", () => {
    expect(finishLine([[1 / 3, 2 / 3]], SMOOTH_PX)).toEqual([[0.33, 0.67]]);
  });
});
