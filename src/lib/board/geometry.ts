import { MAX_POINTS, type BoardItem, type Point, type Shape, type ShapeItem } from "./scene";
import { noteHeight, noteWidth } from "./text";

export { noteHeight, noteWidth };

/** An axis-aligned box in world units. */
export type Box = { x: number; y: number; w: number; h: number };
/** The view: world point (x, y) is drawn at screen (x * z + cam.x, y * z + cam.y). */
export type Camera = { x: number; y: number; z: number };

export const MIN_ZOOM = 0.08;
export const MAX_ZOOM = 4;
export const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

export const xf = (i: BoardItem) => ({
  tx: i.tx ?? 0,
  ty: i.ty ?? 0,
  sc: i.sc ?? 1,
  rot: i.rot ?? 0,
});

// An item is never changed in place, so the box of a long pen line is worked out once.
const boxes = new WeakMap<BoardItem, Box>();

/** The item's box before its own transform. */
export function baseBox(i: BoardItem): Box {
  let b = boxes.get(i);
  if (!b) boxes.set(i, (b = measure(i)));
  return b;
}

function measure(i: BoardItem): Box {
  if (i.kind === "stroke" || i.kind === "shape") {
    const pts = i.kind === "stroke" ? i.pts : [i.a, i.b];
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity;
    for (const [x, y] of pts) {
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
    const pad = i.size / 2;
    return { x: x0 - pad, y: y0 - pad, w: x1 - x0 + 2 * pad, h: y1 - y0 + 2 * pad };
  }
  if (i.kind === "note") return { x: i.x, y: i.y, w: noteWidth(i), h: noteHeight(i) };
  return { x: i.x, y: i.y, w: i.w, h: i.h };
}

export const centerOf = (b: Box): Point => [b.x + b.w / 2, b.y + b.h / 2];

export function rotateAround(p: Point, c: Point, rad: number): Point {
  const dx = p[0] - c[0],
    dy = p[1] - c[1],
    cs = Math.cos(rad),
    sn = Math.sin(rad);
  return [c[0] + dx * cs - dy * sn, c[1] + dx * sn + dy * cs];
}

/**
 * The item's box on the board, after scaling and rotating around its centre and moving. `b`: its
 * box before that, when known better than estimated (a text box measured on screen).
 */
export function bbox(i: BoardItem, b = baseBox(i)): Box {
  const c = centerOf(b),
    t = xf(i),
    rad = (t.rot * Math.PI) / 180;
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  const corners: Point[] = [
    [b.x, b.y],
    [b.x + b.w, b.y],
    [b.x + b.w, b.y + b.h],
    [b.x, b.y + b.h],
  ];
  for (const p of corners) {
    const q = rotateAround([c[0] + (p[0] - c[0]) * t.sc, c[1] + (p[1] - c[1]) * t.sc], c, rad);
    x0 = Math.min(x0, q[0] + t.tx);
    y0 = Math.min(y0, q[1] + t.ty);
    x1 = Math.max(x1, q[0] + t.tx);
    y1 = Math.max(y1, q[1] + t.ty);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** The smallest box around all the boxes, or null when there are none. */
export function union(boxes: Box[]): Box | null {
  if (!boxes.length) return null;
  const x0 = Math.min(...boxes.map((b) => b.x)),
    y0 = Math.min(...boxes.map((b) => b.y)),
    x1 = Math.max(...boxes.map((b) => b.x + b.w)),
    y1 = Math.max(...boxes.map((b) => b.y + b.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Scales the item by k and rotates it by rad around world point c (a group's centre). */
export function transformAbout<T extends BoardItem>(i: T, c: Point, k: number, rad: number): T {
  const t = xf(i),
    bc = centerOf(baseBox(i));
  const moved = rotateAround(
    [c[0] + (bc[0] + t.tx - c[0]) * k, c[1] + (bc[1] + t.ty - c[1]) * k],
    c,
    rad,
  );
  return {
    ...i,
    tx: moved[0] - bc[0],
    ty: moved[1] - bc[1],
    sc: t.sc * k,
    rot: t.rot + (rad * 180) / Math.PI,
  };
}

export const moveBy = <T extends BoardItem>(i: T, dx: number, dy: number): T => ({
  ...i,
  tx: (i.tx ?? 0) + dx,
  ty: (i.ty ?? 0) + dy,
});

/** Ray casting: whether p lies inside the polygon (the lasso). */
export function inPolygon(p: Point, poly: Point[]) {
  let inside = false;
  for (let a = 0, b = poly.length - 1; a < poly.length; b = a++) {
    const [xa, ya] = poly[a],
      [xb, yb] = poly[b];
    if (ya > p[1] !== yb > p[1] && p[0] < ((xb - xa) * (p[1] - ya)) / (yb - ya) + xa)
      inside = !inside;
  }
  return inside;
}

// Two decimals: with one, a line written while zoomed in shows steps.
const f = (p: Point) => `${+p[0].toFixed(2)} ${+p[1].toFixed(2)}`;

/**
 * A pen line through its points, smoothed: each point bends the line towards it and the line
 * passes through the midpoints between them, so it shows no corners. One point is a dot.
 */
export function strokePath(pts: Point[]) {
  if (pts.length < 3) return `M${f(pts[0])} L ${f(pts.at(-1)!)}`;
  let d = `M${f(pts[0])}`;
  for (let k = 1; k < pts.length - 1; k++) {
    const [a, b] = [pts[k], pts[k + 1]];
    d += ` Q ${f(a)} ${f([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2])}`;
  }
  return `${d} L ${f(pts.at(-1)!)}`;
}

/** A pen line longer than a board line may be goes in pieces that meet end to start. */
export function splitStroke(
  i: Extract<BoardItem, { kind: "stroke" }>,
  newId: () => string,
): Extract<BoardItem, { kind: "stroke" }>[] {
  if (i.pts.length <= MAX_POINTS) return [i];
  const pieces = [];
  for (let k = 0; k < i.pts.length - 1; k += MAX_POINTS - 1)
    pieces.push({ ...i, id: k ? newId() : i.id, pts: i.pts.slice(k, k + MAX_POINTS) });
  return pieces;
}

/** The SVG path of a rectangle with round corners (r 0: plain ones). */
export function roundRectPath({ x, y, w, h }: Box, r: number) {
  const [x1, y1] = [x + w, y + h];
  if (!r) return `M${x} ${y} H ${x1} V ${y1} H ${x} Z`;
  return `M${f([x + r, y])} H ${x1 - r} A ${r} ${r} 0 0 1 ${x1} ${y + r} V ${y1 - r} A ${r} ${r} 0 0 1 ${x1 - r} ${y1} H ${x + r} A ${r} ${r} 0 0 1 ${x} ${y1 - r} V ${y + r} A ${r} ${r} 0 0 1 ${x + r} ${y} Z`;
}

/** The SVG path of an ink item, in its own (untransformed) space; an arrow's heads: `headOf`. */
export function pathOf(i: Extract<BoardItem, { kind: "stroke" | "shape" }>) {
  if (i.kind === "stroke") return strokePath(i.pts);
  if (i.cover) return tapePath(i.a, i.b, i.size);
  const { a, b } = i;
  if (!isClosed(i.shape)) return `M${f(a)} L ${f(b)}`;
  const { x0, y0, x1, y1 } = corners(i);
  if (i.shape === "ellipse") {
    const rx = Math.max(1, (x1 - x0) / 2),
      ry = Math.max(1, (y1 - y0) / 2),
      cy = (y0 + y1) / 2;
    return `M${f([x0, cy])} A ${rx} ${ry} 0 1 0 ${f([x1, cy])} A ${rx} ${ry} 0 1 0 ${f([x0, cy])}`;
  }
  if (i.shape === "round") {
    const [w, h] = [x1 - x0, y1 - y0];
    return roundRectPath({ x: x0, y: y0, w, h }, roundness(w, h));
  }
  return `M${outline(i).map(f).join(" L ")} Z`;
}

/** A strip of tape from a to b, `w` wide, its ends torn in small teeth. */
export function tapePath(a: Point, b: Point, w: number) {
  const len = Math.max(1e-6, Math.hypot(b[0] - a[0], b[1] - a[1]));
  const u: Point = [(b[0] - a[0]) / len, (b[1] - a[1]) / len],
    n: Point = [-u[1], u[0]];
  const at = (p: Point, along: number, across: number): Point => [
    p[0] + u[0] * along + n[0] * across,
    p[1] + u[1] * along + n[1] * across,
  ];
  const teeth = 6,
    depth = w * 0.08;
  // Across one end, from one long side to the other, in and out like torn tape.
  const end = (p: Point, from: number, out: number) =>
    Array.from({ length: teeth + 1 }, (_, k) =>
      at(p, k % 2 ? out * depth : 0, from * (w / 2 - (k * w) / teeth)),
    );
  const pts = [...end(b, 1, -1), ...end(a, -1, 1)];
  return `M${pts.map(f).join(" L ")} Z`;
}

/** An arrow's head (both, for a double arrow), drawn solid even on a dashed arrow; else "". */
export function headOf(i: BoardItem) {
  if (i.kind !== "shape" || (i.shape !== "arrow" && i.shape !== "arrows")) return "";
  const head = (from: Point, to: Point) => {
    const ang = Math.atan2(to[1] - from[1], to[0] - from[0]),
      len = Math.max(22, i.size * 5);
    const h1: Point = [to[0] - len * Math.cos(ang - 0.5), to[1] - len * Math.sin(ang - 0.5)];
    const h2: Point = [to[0] - len * Math.cos(ang + 0.5), to[1] - len * Math.sin(ang + 0.5)];
    return `M${f(h1)} L ${f(to)} L ${f(h2)}`;
  };
  return i.shape === "arrows" ? `${head(i.a, i.b)} ${head(i.b, i.a)}` : head(i.a, i.b);
}

const CLOSED = new Set<Shape>([
  "rect",
  "round",
  "ellipse",
  "triangle",
  "diamond",
  "star",
  "bubble",
]);
/** Whether the shape has an inside, which may be filled. */
export const isClosed = (s: Shape) => CLOSED.has(s);

/** A filled shape's see-through inside, as an opacity of its colour. */
export const LIGHT_FILL = 0.18;

/** The dash pattern of a shape's line, in world units (none: solid); dots need round ends. */
export function dashOf(i: BoardItem): number[] | null {
  if (i.kind !== "shape" || !i.dash || i.dash === "solid") return null;
  return i.dash === "dashed" ? [i.size * 3, i.size * 2.5] : [0, i.size * 2.2];
}

function corners(i: ShapeItem) {
  const { a, b } = i;
  return {
    x0: Math.min(a[0], b[0]),
    y0: Math.min(a[1], b[1]),
    x1: Math.max(a[0], b[0]),
    y1: Math.max(a[1], b[1]),
  };
}

const roundness = (w: number, h: number) => Math.min(w, h) * 0.2;

/** A closed shape's corners, in order (curves sampled), without repeating the first. */
function outline(i: ShapeItem): Point[] {
  const { x0, y0, x1, y1 } = corners(i),
    w = x1 - x0,
    h = y1 - y0,
    cx = (x0 + x1) / 2,
    cy = (y0 + y1) / 2;
  // n + 1 points along an arc of `sweep` radians from angle `from`.
  const arc = (
    ox: number,
    oy: number,
    rx: number,
    ry: number,
    from: number,
    sweep: number,
    n: number,
  ) =>
    Array.from({ length: n + 1 }, (_, k): Point => {
      const t = from + (k / n) * sweep;
      return [ox + Math.cos(t) * rx, oy + Math.sin(t) * ry];
    });
  const q = Math.PI / 2;
  switch (i.shape) {
    case "triangle":
      return [
        [cx, y0],
        [x1, y1],
        [x0, y1],
      ];
    case "diamond":
      return [
        [cx, y0],
        [x1, cy],
        [cx, y1],
        [x0, cy],
      ];
    case "star":
      // Five points, the first straight up; the inner corners at 40% of the way out.
      return Array.from({ length: 10 }, (_, k): Point => {
        const t = -Math.PI / 2 + (k * Math.PI) / 5,
          r = k % 2 ? 0.4 : 1;
        return [cx + (Math.cos(t) * r * w) / 2, cy + (Math.sin(t) * r * h) / 2];
      });
    case "bubble": {
      // A speech bubble: a box over the bottom fifth, with its tail at the bottom left.
      const yb = y0 + h * 0.8;
      return [
        [x0, y0],
        [x1, y0],
        [x1, yb],
        [x0 + w * 0.42, yb],
        [x0 + w * 0.18, y1],
        [x0 + w * 0.22, yb],
        [x0, yb],
      ];
    }
    case "ellipse":
      return arc(cx, cy, w / 2, h / 2, 0, 4 * q, 32).slice(0, -1);
    case "round": {
      const r = roundness(w, h);
      return [
        ...arc(x1 - r, y0 + r, r, r, -q, q, 3),
        ...arc(x1 - r, y1 - r, r, r, 0, q, 3),
        ...arc(x0 + r, y1 - r, r, r, q, q, 3),
        ...arc(x0 + r, y0 + r, r, r, 2 * q, q, 3),
      ];
    }
    default:
      return [
        [x0, y0],
        [x1, y0],
        [x1, y1],
        [x0, y1],
      ];
  }
}

/** SVG transform for ink: move, then scale and rotate around the item's own centre. */
export function svgTransform(i: BoardItem) {
  const t = xf(i),
    c = centerOf(baseBox(i));
  return `translate(${t.tx} ${t.ty}) translate(${c[0]} ${c[1]}) rotate(${t.rot}) scale(${t.sc}) translate(${-c[0]} ${-c[1]})`;
}

/** CSS transform for boxes (notes, pictures); `transform-origin` is the element's centre. */
export function cssTransform(i: BoardItem) {
  const t = xf(i);
  return `translate(${t.tx}px,${t.ty}px) rotate(${t.rot}deg) scale(${t.sc})`;
}

/** Points along an ink item, in its own space (for the eraser): closed shapes come back round. */
function inkPoints(i: Extract<BoardItem, { kind: "stroke" | "shape" }>): Point[] {
  if (i.kind === "stroke") return i.pts;
  if (!isClosed(i.shape)) return [i.a, i.b];
  const pts = outline(i);
  return [...pts, pts[0]];
}

function segmentDistance(p: Point, a: Point, b: Point) {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

/** Whether world point w lies within `reach` world units of the ink item's line. */
export function inkNear(i: BoardItem, w: Point, reach: number) {
  if (i.kind !== "stroke" && i.kind !== "shape") return false;
  const t = xf(i),
    c = centerOf(baseBox(i));
  // Into the item's own space: undo the move, the rotation and the scale.
  const q = rotateAround([w[0] - t.tx, w[1] - t.ty], c, (-t.rot * Math.PI) / 180);
  const p: Point = [c[0] + (q[0] - c[0]) / t.sc, c[1] + (q[1] - c[1]) / t.sc];
  const r = reach / t.sc + i.size / 2,
    pts = inkPoints(i);
  if (pts.length === 1) return Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]) <= r;
  for (let k = 1; k < pts.length; k++) if (segmentDistance(p, pts[k - 1], pts[k]) <= r) return true;
  return false;
}

/** Ink and notes sitting on one of the selected pictures travel with it, like writing on paper. */
export function withAttached(items: BoardItem[], ids: string[]) {
  const pages = items.filter((i) => ids.includes(i.id) && i.kind === "image").map((i) => bbox(i));
  if (!pages.length) return ids;
  const on = items.filter((i) => {
    if (ids.includes(i.id) || i.kind === "image") return false;
    const [cx, cy] = centerOf(bbox(i));
    return pages.some((p) => cx >= p.x && cx <= p.x + p.w && cy >= p.y && cy <= p.y + p.h);
  });
  return [...ids, ...on.map((i) => i.id)];
}

export type Restack = "front" | "back" | "forward" | "backward";

const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * The selected items brought forward or sent back: all the way, or one step, which passes the
 * next thing they overlap (passing something elsewhere on the board would change nothing seen).
 */
export function restack(items: BoardItem[], ids: string[], how: Restack): BoardItem[] {
  const picked = new Set(ids);
  const on = items.filter((i) => picked.has(i.id));
  if (how === "front" || how === "back") {
    const off = items.filter((i) => !picked.has(i.id));
    return how === "front" ? [...off, ...on] : [...on, ...off];
  }
  const up = how === "forward";
  const out = [...items];
  // The one nearest the move goes first, so a group keeps its own order.
  for (const i of up ? on.reverse() : on) {
    const from = out.indexOf(i);
    const box = bbox(i);
    let to = -1;
    for (let k = from + (up ? 1 : -1); k >= 0 && k < out.length; k += up ? 1 : -1)
      if (!picked.has(out[k].id) && overlaps(box, bbox(out[k]))) {
        to = k;
        break;
      }
    if (to < 0) continue;
    out.splice(from, 1);
    out.splice(to, 0, i);
  }
  return out;
}

/** What sits on a lesson frame (its centre inside it): it moves, is cut and copied with it. */
export const onFrame = (items: BoardItem[], f: Box) =>
  items.filter((i) => {
    const [cx, cy] = centerOf(bbox(i));
    return cx >= f.x && cx <= f.x + f.w && cy >= f.y && cy <= f.y + f.h;
  });

/** A picture that took a while to arrive goes under what was drawn since (`known`: before it). */
export function putUnder(items: BoardItem[], item: BoardItem, known: ReadonlySet<string>) {
  const at = items.findIndex((i) => !known.has(i.id));
  return at < 0 ? [...items, item] : [...items.slice(0, at), item, ...items.slice(at)];
}

/** Room for something new: right of everything on the board, level with world height `y`. */
export function freeSpot(items: BoardItem[], taken: Box[], w: number, h: number, y: number): Box {
  const right = Math.max(
    0,
    ...items.map((i) => bbox(i)).map((b) => b.x + b.w),
    ...taken.map((b) => b.x + b.w),
  );
  return { x: right + 160, y: y - h / 2, w, h };
}

/** The camera that shows `box` whole and centred in a viewport of `vw` × `vh` pixels. */
export function fitBox(box: Box, vw: number, vh: number, margin = 60): Camera {
  const z = clampZoom(Math.min((vw - 2 * margin) / box.w, (vh - 2 * margin) / box.h));
  return { x: (vw - box.w * z) / 2 - box.x * z, y: (vh - box.h * z) / 2 - box.y * z, z };
}

/** The world box a camera shows in a viewport of `vw` × `vh` pixels. */
export const visibleBox = (cam: Camera, vw: number, vh: number): Box => ({
  x: -cam.x / cam.z,
  y: -cam.y / cam.z,
  w: vw / cam.z,
  h: vh / cam.z,
});

/** Zooms by factor k keeping screen point p still. */
export function zoomAt(cam: Camera, p: Point, k: number): Camera {
  const z = clampZoom(cam.z * k);
  return { x: p[0] - ((p[0] - cam.x) * z) / cam.z, y: p[1] - ((p[1] - cam.y) * z) / cam.z, z };
}

/** How a picture drawn for `from` is moved (x, y) and scaled (k, from its top left) to show `to`. */
export function camShift(from: Camera, to: Camera) {
  const k = to.z / from.z;
  return { x: to.x - from.x * k, y: to.y - from.y * k, k };
}

/** Where a point of the item's own space lands on the board, after the item's transform. */
export function placed(i: BoardItem, p: Point): Point {
  const t = xf(i),
    c = centerOf(baseBox(i));
  const q = rotateAround(
    [c[0] + (p[0] - c[0]) * t.sc, c[1] + (p[1] - c[1]) * t.sc],
    c,
    (t.rot * Math.PI) / 180,
  );
  return [q[0] + t.tx, q[1] + t.ty];
}

/** Scales by k and rotates by rad around c: how a lasso loop follows the things it holds. */
export const pointAbout = (p: Point, c: Point, k: number, rad: number): Point =>
  rotateAround([c[0] + (p[0] - c[0]) * k, c[1] + (p[1] - c[1]) * k], c, rad);

/**
 * Whether the lasso loop holds the item, as in a note-taking app: ink counts when most of its
 * line is inside the loop, anything else when its centre is.
 */
export function inLasso(i: BoardItem, poly: Point[]) {
  if (i.kind !== "stroke" && i.kind !== "shape") return inPolygon(centerOf(bbox(i)), poly);
  let pts = inkPoints(i);
  // A straight line has only its two ends: check points along it too.
  if (pts.length === 2) {
    const [a, b] = pts;
    pts = Array.from({ length: 9 }, (_, k): Point => [
      a[0] + ((b[0] - a[0]) * k) / 8,
      a[1] + ((b[1] - a[1]) * k) / 8,
    ]);
  }
  const inside = pts.filter((p) => inPolygon(placed(i, p), poly)).length;
  return inside * 2 >= pts.length && inside > 0;
}

/**
 * The eraser at world point w, as in note apps: a pen or highlighter line loses only the part
 * under the eraser and may fall into pieces (new ids from `newId`); a shape goes whole; anything
 * else stays. Null when the item is untouched.
 */
export function eraseAt(
  i: BoardItem,
  w: Point,
  reach: number,
  newId: () => string,
): BoardItem[] | null {
  if (!inkNear(i, w, reach)) return null;
  if (i.kind !== "stroke") return [];
  const t = xf(i),
    c = centerOf(baseBox(i));
  // Into the line's own space, where its points are.
  const q = rotateAround([w[0] - t.tx, w[1] - t.ty], c, (-t.rot * Math.PI) / 180);
  const p: Point = [c[0] + (q[0] - c[0]) / t.sc, c[1] + (q[1] - c[1]) / t.sc];
  const r = reach / t.sc + i.size / 2;
  // Points close enough together that the eraser can't slip between two of them.
  const step = Math.max(r / 2, 0.5);
  const pts: Point[] = [i.pts[0]];
  for (let k = 1; k < i.pts.length && pts.length < MAX_POINTS; k++) {
    const [a, b] = [i.pts[k - 1], i.pts[k]];
    const n = Math.min(50, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
    for (let j = 1; j <= n; j++)
      pts.push([a[0] + ((b[0] - a[0]) * j) / n, a[1] + ((b[1] - a[1]) * j) / n]);
  }
  const pieces: Point[][] = [[]];
  for (const pt of pts) {
    if (Math.hypot(pt[0] - p[0], pt[1] - p[1]) <= r) {
      if (pieces.at(-1)!.length) pieces.push([]);
    } else pieces.at(-1)!.push(pt);
  }
  // Each piece keeps the line's look and its transform, so it stays exactly where it was. The
  // transform turns around the centre of the item's own box, so a piece carries a corrected move.
  return pieces
    .filter((pp) => pp.length > 1)
    .map((pp) => {
      const piece = { ...i, id: newId(), pts: pp.slice(0, MAX_POINTS) };
      const c2 = centerOf(baseBox(piece));
      // Where the piece's own centre lands under the original transform, minus where it is.
      const at = placed(i, c2);
      return { ...piece, tx: at[0] - c2[0], ty: at[1] - c2[1] };
    });
}

/**
 * The eraser drawn from one world point to the next: what is left of the items, or null when it
 * touched none of them. A quick stroke skips far between two points, so it rubs all the way along.
 */
export function eraseAlong(
  items: BoardItem[],
  from: Point,
  to: Point,
  reach: number,
  newId: () => string,
  mayErase: (i: BoardItem) => boolean = () => true,
): BoardItem[] | null {
  const steps = Math.max(1, Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / (reach / 2)));
  const swept: Box = {
    x: Math.min(from[0], to[0]) - reach,
    y: Math.min(from[1], to[1]) - reach,
    w: Math.abs(to[0] - from[0]) + 2 * reach,
    h: Math.abs(to[1] - from[1]) + 2 * reach,
  };
  let changed = false;
  const left = items.flatMap((i) => {
    if (!overlaps(bbox(i), swept) || !mayErase(i)) return [i];
    let pieces = [i];
    for (let k = 1; k <= steps; k++) {
      const w: Point = [
        from[0] + ((to[0] - from[0]) * k) / steps,
        from[1] + ((to[1] - from[1]) * k) / steps,
      ];
      pieces = pieces.flatMap((piece) => {
        const out = eraseAt(piece, w, reach, newId);
        if (out) changed = true;
        return out ?? [piece];
      });
    }
    return pieces;
  });
  return changed ? left : null;
}
