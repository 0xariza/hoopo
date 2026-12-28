import type { Point } from "./scene";

/** How far smoothing may move a pen point, in screen pixels: enough for shake, never a letter. */
export const SMOOTH_PX = 1.5;
/** How many neighbours on each side count. */
const SMOOTH_REACH = 3;
/** Binomial weights from the point itself outwards, for each reach. */
const WEIGHTS = [[1], [2, 1], [6, 4, 1], [20, 15, 6, 1]];

/**
 * Point k of a pen line with the hand's shake and the screen's whole-pixel steps taken out: the
 * weighted mean of it and its neighbours on both sides, so the line does not trail the pen. It
 * moves at most `limit`, so corners and small letters keep their shape; the ends stay put.
 */
export function smoothAt(pts: Point[], k: number, limit: number): Point {
  const reach = Math.min(SMOOTH_REACH, k, pts.length - 1 - k);
  const weights = WEIGHTS[reach];
  let x = 0,
    y = 0,
    total = 0;
  for (let j = -reach; j <= reach; j++) {
    const w = weights[Math.abs(j)];
    x += pts[k + j][0] * w;
    y += pts[k + j][1] * w;
    total += w;
  }
  const dx = x / total - pts[k][0],
    dy = y / total - pts[k][1];
  const pull = limit / Math.max(limit, Math.hypot(dx, dy));
  return [pts[k][0] + dx * pull, pts[k][1] + dy * pull];
}

const round = (v: number) => Math.round(v * 100) / 100;

/** A finished pen line as it is saved: smoothed, its numbers short (a third of the size). */
export const finishLine = (pts: Point[], limit: number): Point[] =>
  pts.map((_, k) => {
    const [x, y] = smoothAt(pts, k, limit);
    return [round(x), round(y)];
  });
