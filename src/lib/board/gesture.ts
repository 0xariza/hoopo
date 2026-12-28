import { z } from "zod";
import { eraseAlong, moveBy, transformAbout } from "./geometry";
import { frame, itemId, MAX_ITEMS, MAX_NOTE, shapeItem, strokeItem } from "./scene";
import type { BoardItem, Frame, Point, ShapeItem } from "./scene";
import { SMOOTH_PX, smoothAt } from "./smooth";

/**
 * What the teacher is doing right now, shown to learners while it happens: a line being drawn, a
 * thing being dragged, turned or sized, a text being typed. It goes over the fast, lossy channel
 * and is never saved; when the teacher lets go, the change itself goes with the board's messages
 * (live.ts) and takes its place. A lost message only makes the picture a moment late, because
 * each one says where things are now, and a line's points are sent more than once.
 */
export type Gesture =
  | { t: "ink"; color: string; size: number; op: number; z: number; pts: Point[] }
  /** The way the eraser went; r: its reach. n: how many of the points count yet (when shown). */
  | { t: "erase"; r: number; z: number; pts: Point[]; n?: number }
  | { t: "shape"; item: ShapeItem }
  /** Things moved together, maybe with lesson frame k (which may be sized, with no things). */
  | { t: "move"; ids: string[]; dx: number; dy: number; k?: number; frame?: Frame }
  | { t: "turn"; ids: string[]; c: Point; k: number; rad: number }
  /** A text box: the words so far, or its width. */
  | { t: "note"; id: string; text?: string; w?: number };

const num = z.number().finite();
const point = z.tuple([num, num]);
/** Points from number `at` on: the first in full, then whole steps of `u` from one to the next. */
const trace = {
  at: z.number().int().min(0).max(50_000),
  u: z.number().finite().positive(),
  from: point,
  steps: z.array(z.number().int()).max(20_000),
};
/** The things, by their places in the page as it was after change `seq` (ids are far longer). */
const places = {
  seq: z.number().int().nonnegative(),
  on: z.array(z.number().int().nonnegative()).max(MAX_ITEMS),
};
const base = { g: itemId, page: itemId };
export const gestureMessage = z.discriminatedUnion("t", [
  z.object({
    t: z.literal("ink"),
    ...base,
    ...trace,
    color: strokeItem.shape.color,
    size: strokeItem.shape.size,
    op: strokeItem.shape.op,
  }),
  z.object({ t: z.literal("erase"), ...base, ...trace, r: num.positive() }),
  z.object({ t: z.literal("shape"), ...base, item: shapeItem }),
  z.object({
    t: z.literal("move"),
    ...base,
    ...places,
    dx: num,
    dy: num,
    k: z.number().int().nonnegative().optional(),
    frame: frame.optional(),
  }),
  z.object({ t: z.literal("turn"), ...base, ...places, c: point, k: num.positive(), rad: num }),
  z.object({
    t: z.literal("note"),
    ...base,
    id: itemId,
    text: z.string().max(MAX_NOTE).optional(),
    w: num.positive().optional(),
  }),
  /** Let go without a change. */
  z.object({ t: z.literal("off"), ...base }),
]);
export type GestureMessage = z.infer<typeof gestureMessage>;

/** How often a gesture goes out while it changes, and while it stands still. */
export const SEND_MS = 50;
export const KEEP_MS = 1000;
/** Each point goes in this many messages in a row, so a few lost ones leave no hole. */
const REPEAT = 3;
/** The last points still change as the line is smoothed: they always go again. */
const UNSETTLED = 3;

const cents = (v: number) => Math.round(v * 100) / 100;

/** The points from number `at` on, as short as they can be said: quarters of a screen pixel. */
export function packTrace(pts: Point[], at: number, zoom: number, smooth: boolean) {
  const u = 0.25 / zoom;
  const part = pts.slice(at).map((p, k) => (smooth ? smoothAt(pts, at + k, SMOOTH_PX / zoom) : p));
  const from: Point = [cents(part[0][0]), cents(part[0][1])];
  const steps: number[] = [];
  let x = 0,
    y = 0;
  for (const p of part.slice(1)) {
    const nx = Math.round((p[0] - from[0]) / u),
      ny = Math.round((p[1] - from[1]) / u);
    steps.push(nx - x, ny - y);
    [x, y] = [nx, ny];
  }
  return { at, u, from, steps };
}

/** Puts the points of a message into the line so far (changed in place). */
export function addTrace(
  pts: Point[],
  { at, u, from, steps }: { at: number; u: number; from: Point; steps: number[] },
) {
  const more: Point[] = [from];
  let x = 0,
    y = 0;
  for (let k = 0; k + 1 < steps.length; k += 2) {
    x += steps[k];
    y += steps[k + 1];
    more.push([from[0] + x * u, from[1] + y * u]);
  }
  // An older message that came late.
  if (at + more.length <= pts.length) return;
  // Points that never came: a straight line over the hole, so later ones keep their numbers.
  const start = pts.at(-1) ?? from,
    had = pts.length;
  for (let k = had; k < at; k++) {
    const s = (k - had + 1) / (at - had + 1);
    pts.push([start[0] + (from[0] - start[0]) * s, start[1] + (from[1] - start[1]) * s]);
  }
  pts.length = at;
  pts.push(...more);
}

/**
 * The teacher's side: `show` the gesture as often as it changes, it goes out every SEND_MS at most.
 * `page` tells which page it is on, as learners last got it. `end` gives the gesture's name, for
 * the change that finishes it (see live.ts), or null when there was none.
 */
export function gestureSender(
  page: () => { id: string; seq: number; items: BoardItem[] } | null,
  send: (msg: GestureMessage) => void,
) {
  let g: string | null = null;
  let now: Gesture | null = null;
  let changed = false;
  let last = -Infinity;
  let timer: ReturnType<typeof setTimeout> | undefined;
  // Where the last few messages ended, oldest first.
  let ends: number[] = [];

  const flush = () => {
    clearTimeout(timer);
    timer = setTimeout(flush, KEEP_MS);
    changed = false;
    last = Date.now();
    const at = page();
    if (!g || !now || !at) return;
    const head = { g, page: at.id };
    if (now.t === "ink" || now.t === "erase") {
      const from = Math.max(0, Math.min(ends[0], now.pts.length) - UNSETTLED);
      const part = packTrace(now.pts, from, now.z, now.t === "ink");
      ends = [...ends.slice(1), now.pts.length];
      if (now.t === "ink") {
        const { color, size, op } = now;
        send({ t: "ink", ...head, ...part, color, size, op });
      } else send({ t: "erase", ...head, ...part, r: now.r });
    } else if (now.t === "move" || now.t === "turn") {
      const { ids, ...rest } = now;
      const picked = new Set(ids);
      const on = at.items.flatMap((i, k) => (picked.has(i.id) ? [k] : []));
      send({ ...head, ...rest, seq: at.seq, on });
    } else send({ ...head, ...now });
  };

  return {
    show(next: Gesture) {
      if (!g) {
        g = crypto.randomUUID().slice(0, 8);
        ends = Array(REPEAT).fill(0);
      }
      now = next;
      if (changed) return;
      changed = true;
      clearTimeout(timer);
      const wait = SEND_MS - (Date.now() - last);
      if (wait <= 0) flush();
      else timer = setTimeout(flush, wait);
    },
    end(): string | null {
      const done = g;
      // The last bit goes too: the change itself may take longer on a poor connection.
      if (changed) flush();
      clearTimeout(timer);
      g = now = null;
      changed = false;
      return done;
    },
  };
}

/** A gesture not heard of for this long is over: its end was lost. */
const STALE_MS = 6000;

/** The learner's side: the gestures under way, by name. `on` is told when any comes or goes. */
export function gestureFeed() {
  const live = new Map<string, Gesture>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const listeners = new Set<() => void>();
  // The ones just ended: a message of theirs that comes late must not bring them back.
  let ended: string[] = [];
  const tell = () => listeners.forEach((l) => l());
  const drop = (g: string) => {
    clearTimeout(timers.get(g));
    timers.delete(g);
    ended = [...ended.slice(-49), g];
    return live.delete(g);
  };
  const end = (g: string) => {
    if (drop(g)) tell();
  };
  const read = (msg: GestureMessage, page: { seq: number; items: BoardItem[] }) => {
    switch (msg.t) {
      case "ink":
      case "erase": {
        const was = live.get(msg.g);
        const pts = was?.t === msg.t ? was.pts : [];
        addTrace(pts, msg);
        const look = { z: 0.25 / msg.u, pts };
        return msg.t === "ink"
          ? { t: msg.t, ...look, color: msg.color, size: msg.size, op: msg.op }
          : { t: msg.t, ...look, r: msg.r };
      }
      case "move":
      case "turn": {
        // Another version of the page: its places may be other things. The next message fits.
        if (msg.seq !== page.seq) return null;
        const ids = msg.on.flatMap((k) => page.items[k]?.id ?? []);
        return msg.t === "move"
          ? { t: msg.t, ids, dx: msg.dx, dy: msg.dy, k: msg.k, frame: msg.frame }
          : { t: msg.t, ids, c: msg.c, k: msg.k, rad: msg.rad };
      }
      case "shape":
        return { t: msg.t, item: msg.item };
      case "note":
        return { t: msg.t, id: msg.id, text: msg.text, w: msg.w };
    }
    return null;
  };
  return {
    now: (): ReadonlyMap<string, Gesture> => live,
    take(msg: GestureMessage, page: { seq: number; items: BoardItem[] }) {
      if (msg.t === "off") return end(msg.g);
      if (ended.includes(msg.g)) return;
      const next = read(msg, page);
      if (!next) return;
      live.set(msg.g, next);
      clearTimeout(timers.get(msg.g));
      timers.set(
        msg.g,
        setTimeout(() => end(msg.g), STALE_MS),
      );
      tell();
    },
    end,
    /** Shows none of them; one still going on comes back with its next message. */
    clear() {
      timers.forEach(clearTimeout);
      timers.clear();
      live.clear();
      tell();
    },
    on(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
export type GestureFeed = ReturnType<typeof gestureFeed>;

/** Closer than this (world units) is there: the rest can't be seen. */
const NEAR = 0.05;

/**
 * One step of a shown gesture towards where it is now (`f`: how much of the way, 0 to 1), so
 * twenty messages a second look like one smooth move. Second: whether it got there.
 */
export function ease(shown: Gesture | undefined, to: Gesture, f: number): [Gesture, boolean] {
  let there = true;
  const go = (a: number, b: number, near = NEAR) => {
    if (Math.abs(b - a) <= near) return b;
    there = false;
    return a + (b - a) * f;
  };
  let next = to;
  if (to.t === "erase") {
    const n = Math.ceil(go(shown?.t === "erase" ? (shown.n ?? 0) : 0, to.pts.length, 0));
    next = { ...to, n };
    there = n >= to.pts.length;
  } else if (to.t === "shape" && shown?.t === "shape") {
    const [a, b] = [shown.item.b, to.item.b];
    next = { ...to, item: { ...to.item, b: [go(a[0], b[0]), go(a[1], b[1])] } };
  } else if (to.t === "move") {
    // From where the things are saved, when it is new.
    const was = shown?.t === "move" ? shown : { dx: 0, dy: 0, frame: undefined };
    next = { ...to, dx: go(was.dx, to.dx), dy: go(was.dy, to.dy) };
    if (to.frame && was.frame) {
      const [p, q] = [was.frame, to.frame];
      next.frame = { ...q, x: go(p.x, q.x), y: go(p.y, q.y), w: go(p.w, q.w), h: go(p.h, q.h) };
    }
  } else if (to.t === "turn") {
    const was = shown?.t === "turn" ? shown : { k: 1, rad: 0 };
    // The angle the short way round: it jumps by a whole turn when dragged past straight left.
    const turn = 2 * Math.PI;
    const rad = to.rad + turn * Math.round((was.rad - to.rad) / turn);
    next = { ...to, k: go(was.k, to.k, 0.001), rad: go(was.rad, rad, 0.001) };
  }
  return [next, there];
}

// What a gesture's eraser has left so far, so each step rubs out only the new part of its way.
const rubbed = new WeakMap<Point[], { from: BoardItem[]; n: number; left: BoardItem[] }>();

function rub(items: BoardItem[], { pts, r, n = pts.length }: Extract<Gesture, { t: "erase" }>) {
  const was = rubbed.get(pts);
  let left = items,
    k = 0;
  if (was && was.from === items && was.n <= n) ({ left, n: k } = was);
  for (; k < n; k++) {
    let piece = 0;
    left =
      eraseAlong(left, pts[Math.max(0, k - 1)], pts[k], r, () => `rub-${k}-${piece++}`) ?? left;
  }
  rubbed.set(pts, { from: items, n, left });
  return left;
}

/** The page's items as they look with the gestures under way (a line being drawn: `RemoteInk`). */
export function withGestures(items: BoardItem[], gestures: Gesture[]): BoardItem[] {
  let out = items;
  for (const g of gestures) {
    if (g.t === "erase") out = rub(out, g);
    else if (g.t === "shape") out = [...out.filter((i) => i.id !== g.item.id), g.item];
    else if (g.t === "note")
      out = out.map((i) =>
        i.id === g.id && i.kind === "note" ? { ...i, text: g.text ?? i.text, w: g.w ?? i.w } : i,
      );
    else if ((g.t === "move" || g.t === "turn") && g.ids.length) {
      const ids = new Set(g.ids);
      out = out.map((i) =>
        !ids.has(i.id)
          ? i
          : g.t === "move"
            ? moveBy(i, g.dx, g.dy)
            : transformAbout(i, g.c, g.k, g.rad),
      );
    }
  }
  return out;
}

/** The lesson frames as they look with the gestures under way. */
export function framesWith(frames: Frame[], gestures: Gesture[]): Frame[] {
  let out = frames;
  for (const g of gestures)
    if (g.t === "move" && g.frame) {
      const { k, frame: moved } = g;
      out = out.map((f, j) => (j === k ? moved : f));
    }
  return out;
}
