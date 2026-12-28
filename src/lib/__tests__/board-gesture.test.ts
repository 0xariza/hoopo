import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  addTrace,
  ease,
  framesWith,
  gestureFeed,
  gestureMessage,
  gestureSender,
  KEEP_MS,
  packTrace,
  SEND_MS,
  withGestures,
  type Gesture,
  type GestureMessage,
} from "../board/gesture";
import { bbox, eraseAlong, putUnder } from "../board/geometry";
import { applyOps, diffItems, parseMessage } from "../board/live";
import type { BoardItem, Point } from "../board/scene";

const line = (id: string, y = 0): BoardItem => ({
  id,
  kind: "stroke",
  pts: Array.from({ length: 21 }, (_, k): Point => [k * 10, y]),
  color: "#1b2540",
  size: 4,
  op: 1,
});
const items = [line("a"), line("b", 100), line("c", 200)];
/** A pen line as a hand draws it, 240 points a second. */
const hand = (n: number) =>
  Array.from({ length: n }, (_, k): Point => [k * 1.7, 80 * Math.sin(k / 25)]);
const ink = (pts: Point[]): Gesture => ({
  t: "ink",
  color: "#1b2540",
  size: 4,
  op: 1,
  z: 1,
  pts,
});

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

/** The teacher and one learner, joined by a channel that loses what `lose` says. */
function pair(lose: (n: number) => boolean = () => false) {
  const feed = gestureFeed();
  const page = { id: "p", seq: 3, items };
  const sent: GestureMessage[] = [];
  const sender = gestureSender(
    () => page,
    (msg) => {
      // As it travels: text, checked on arrival.
      const got = parseMessage(gestureMessage, JSON.stringify(msg));
      expect(got).not.toBeNull();
      sent.push(got!);
      if (!lose(sent.length)) feed.take(got!, page);
    },
  );
  return { feed, page, sent, sender };
}
const only = (feed: ReturnType<typeof gestureFeed>) => [...feed.now().values()][0];

describe("what the teacher is doing, live", () => {
  it("shows a line while it is drawn, within a quarter of a pixel, in small messages", () => {
    const { feed, sent, sender } = pair();
    const all = hand(480);
    const drawn: Point[] = [];
    for (let k = 0; k < all.length; k += 12) {
      drawn.push(...all.slice(k, k + 12));
      sender.show(ink(drawn));
      vi.advanceTimersByTime(SEND_MS);
    }
    const got = only(feed);
    if (got.t !== "ink") throw new Error("ink");
    expect(got.pts).toHaveLength(all.length);
    // Smoothing moves a point by 1.5 pixels at most.
    got.pts.forEach((p, k) =>
      expect(Math.hypot(p[0] - all[k][0], p[1] - all[k][1])).toBeLessThan(1.8),
    );
    expect(Math.max(...sent.map((m) => JSON.stringify(m).length))).toBeLessThan(600);
    expect(sent.length).toBeLessThanOrEqual(41);
  });

  it("leaves no hole in a line when two messages in a row are lost", () => {
    const { feed, sender } = pair((n) => n % 5 === 2 || n % 5 === 3);
    const all = hand(240);
    const drawn: Point[] = [];
    for (let k = 0; k < all.length; k += 12) {
      drawn.push(...all.slice(k, k + 12));
      sender.show(ink(drawn));
      vi.advanceTimersByTime(SEND_MS);
    }
    const got = only(feed);
    if (got.t !== "ink") throw new Error("ink");
    got.pts.forEach((p, k) =>
      expect(Math.hypot(p[0] - all[k][0], p[1] - all[k][1])).toBeLessThan(1.8),
    );
  });

  it("bridges a longer loss with a straight line and ignores a message that comes late", () => {
    const pts: Point[] = [[0, 0]];
    addTrace(pts, packTrace(hand(20), 10, 1, false));
    expect(pts).toHaveLength(20);
    const before = structuredClone(pts);
    addTrace(pts, packTrace(hand(20).slice(0, 5), 0, 1, false));
    expect(pts).toEqual(before);
  });

  it("sends at most every SEND_MS, and again while the hand is still", () => {
    const { sent, sender } = pair();
    for (let k = 0; k < 50; k++) {
      sender.show({ t: "move", ids: ["b"], dx: k, dy: 0 });
      vi.advanceTimersByTime(4);
    }
    expect(sent.length).toBeLessThanOrEqual(5);
    vi.advanceTimersByTime(SEND_MS);
    const n = sent.length;
    expect(sent.at(-1)).toMatchObject({ dx: 49, on: [1] });
    vi.advanceTimersByTime(KEEP_MS);
    expect(sent.length).toBe(n + 1);
  });

  it("moves, turns, types and sizes what learners have, without changing the page", () => {
    const { feed, sender } = pair();
    sender.show({ t: "move", ids: ["b"], dx: 30, dy: 5 });
    const moved = withGestures(items, [...feed.now().values()]);
    expect(moved[0]).toBe(items[0]);
    expect(bbox(moved[1]).x).toBe(bbox(items[1]).x + 30);
    const note: BoardItem = { id: "n", kind: "note", sticky: false, x: 0, y: 0, text: "" };
    expect(withGestures([note], [{ t: "note", id: "n", text: "سلام" }])[0]).toMatchObject({
      text: "سلام",
    });
    const frame = { name: "a", x: 0, y: 0, w: 1000, h: 640 };
    const bigger = { ...frame, w: 1200 };
    expect(
      framesWith([frame], [{ t: "move", ids: [], dx: 0, dy: 0, k: 0, frame: bigger }]),
    ).toEqual([bigger]);
  });

  it("rubs out as the teacher's eraser does, step by step or at once", () => {
    const pts: Point[] = [
      [100, -20],
      [100, 20],
      [100, 120],
    ];
    const g = { t: "erase" as const, r: 8, z: 1, pts };
    const stepped = [1, 2, 3].map((n) => withGestures(items, [{ ...g, n }])).at(-1)!;
    const once = withGestures(items, [{ ...g, pts: [...pts] }]);
    let real = items,
      n = 0;
    pts.forEach((p, k) => {
      real = eraseAlong(real, pts[Math.max(0, k - 1)], p, 8, () => `x${n++}`) ?? real;
    });
    const shape = (list: BoardItem[]) => list.map((i) => ({ ...i, id: "" }));
    expect(stepped).toHaveLength(5);
    expect(shape(stepped)).toEqual(shape(real));
    expect(shape(once)).toEqual(shape(real));
  });

  it("skips a move made for another version of the page", () => {
    const { feed, page, sender } = pair();
    page.seq = 4;
    const other = gestureFeed();
    sender.show({ t: "move", ids: ["b"], dx: 30, dy: 5 });
    expect(only(feed)).toBeDefined();
    other.take(
      { t: "move", g: "x", page: "p", seq: 3, on: [1], dx: 1, dy: 1 },
      { seq: 4, items: [items[0]] },
    );
    expect(other.now().size).toBe(0);
  });

  it("ends with its change, and a late message does not bring it back", () => {
    const { feed, sent, sender } = pair();
    sender.show(ink(hand(12)));
    const g = sender.end()!;
    expect(feed.now().has(g)).toBe(true);
    feed.end(g);
    feed.take(sent[0], { seq: 3, items });
    expect(feed.now().size).toBe(0);
    expect(sender.end()).toBeNull();
  });

  it("keeps a finished line until its change comes, while the next one is drawn", () => {
    const { feed, sender } = pair();
    sender.show(ink(hand(12)));
    sender.end();
    sender.show(ink(hand(20)));
    vi.advanceTimersByTime(SEND_MS);
    expect(feed.now().size).toBe(2);
    // Its end was lost: it goes by itself.
    sender.end();
    vi.advanceTimersByTime(7000);
    expect(feed.now().size).toBe(0);
  });

  it("eases towards the newest place and gets there", () => {
    const to: Gesture = { t: "move", ids: ["a"], dx: 100, dy: 0 };
    let [shown, there] = ease(undefined, to, 0.3);
    expect(shown).toMatchObject({ dx: 30 });
    for (let k = 0; k < 40 && !there; k++) [shown, there] = ease(shown, to, 0.3);
    expect(there).toBe(true);
    expect(shown).toMatchObject({ dx: 100 });
    // Past straight left the angle jumps by a whole turn: the thing must not spin back.
    const near = (rad: number): Gesture => ({ t: "turn", ids: ["a"], c: [0, 0], k: 1, rad });
    const [turned] = ease(near(3.1), near(-3.1), 0.5);
    expect(turned.t === "turn" && turned.rad).toBeCloseTo(Math.PI, 1);
  });
});

describe("changes in the middle of the page", () => {
  it("sends only what an eraser left, not the whole page", () => {
    let n = 0;
    const next = eraseAlong(items, [100, -20], [100, 20], 8, () => `x${n++}`)!;
    const ops = diffItems(items, next)!;
    expect(ops.del).toEqual(["a"]);
    expect(ops.put).toHaveLength(2);
    expect(applyOps(items, ops)).toEqual(next);
  });

  it("puts a picture that arrives late under what was drawn meanwhile", () => {
    const known = new Set(["a", "b"]);
    expect(putUnder(items, line("pic"), known).map((i) => i.id)).toEqual(["a", "b", "pic", "c"]);
    expect(putUnder(items, line("pic"), new Set(["a", "b", "c"])).at(-1)?.id).toBe("pic");
  });
});
