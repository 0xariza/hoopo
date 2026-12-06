import type { BoardItem, Frame, Point } from "./scene";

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

/** A text note grows with its text; a sticky note is a fixed square. */
export const noteWidth = (i: Extract<BoardItem, { kind: "note" }>) =>
  i.sticky ? 260 : Math.max(120, i.text.length * 22);
export const noteHeight = (i: Extract<BoardItem, { kind: "note" }>) => (i.sticky ? 200 : 48);

/** The item's box before its own transform. */
export function baseBox(i: BoardItem): Box {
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

/** The item's box on the board, after scaling and rotating around its centre and moving. */
export function bbox(i: BoardItem): Box {
  const b = baseBox(i),
    c = centerOf(b),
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

const f = (p: Point) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`;

/** The SVG path of an ink item, in its own (untransformed) space. */
export function pathOf(i: Extract<BoardItem, { kind: "stroke" | "shape" }>) {
  if (i.kind === "stroke") return `M${i.pts.map(f).join(" L ")}`;
  const { a, b } = i;
  if (i.shape === "line") return `M${f(a)} L ${f(b)}`;
  if (i.shape === "arrow") {
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0]),
      len = Math.max(22, i.size * 5);
    const h1: Point = [b[0] - len * Math.cos(ang - 0.5), b[1] - len * Math.sin(ang - 0.5)];
    const h2: Point = [b[0] - len * Math.cos(ang + 0.5), b[1] - len * Math.sin(ang + 0.5)];
    return `M${f(a)} L ${f(b)} M${f(h1)} L ${f(b)} L ${f(h2)}`;
  }
  const x0 = Math.min(a[0], b[0]),
    y0 = Math.min(a[1], b[1]),
    x1 = Math.max(a[0], b[0]),
    y1 = Math.max(a[1], b[1]);
  if (i.shape === "rect")
    return `M${f([x0, y0])} L ${f([x1, y0])} L ${f([x1, y1])} L ${f([x0, y1])} Z`;
  const rx = Math.max(1, (x1 - x0) / 2),
    ry = Math.max(1, (y1 - y0) / 2),
    cy = (y0 + y1) / 2;
  return `M${f([x0, cy])} A ${rx} ${ry} 0 1 0 ${f([x1, cy])} A ${rx} ${ry} 0 1 0 ${f([x0, cy])}`;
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

/** Points along an ink item, in its own space (for the eraser). */
function inkPoints(i: Extract<BoardItem, { kind: "stroke" | "shape" }>): Point[] {
  if (i.kind === "stroke") return i.pts;
  const { a, b } = i;
  if (i.shape === "line" || i.shape === "arrow") return [a, b];
  const x0 = Math.min(a[0], b[0]),
    y0 = Math.min(a[1], b[1]),
    x1 = Math.max(a[0], b[0]),
    y1 = Math.max(a[1], b[1]);
  if (i.shape === "rect")
    return [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
      [x0, y0],
    ];
  const cx = (x0 + x1) / 2,
    cy = (y0 + y1) / 2;
  return Array.from({ length: 33 }, (_, k): Point => {
    const t = (k / 32) * Math.PI * 2;
    return [cx + (Math.cos(t) * (x1 - x0)) / 2, cy + (Math.sin(t) * (y1 - y0)) / 2];
  });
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
  const pages = items.filter((i) => ids.includes(i.id) && i.kind === "image").map(bbox);
  if (!pages.length) return ids;
  const on = items.filter((i) => {
    if (ids.includes(i.id) || i.kind === "image") return false;
    const [cx, cy] = centerOf(bbox(i));
    return pages.some((p) => cx >= p.x && cx <= p.x + p.w && cy >= p.y && cy <= p.y + p.h);
  });
  return [...ids, ...on.map((i) => i.id)];
}

/** Room for something new: right of everything on the board, level with world height `y`. */
export function freeSpot(
  items: BoardItem[],
  frames: Frame[],
  w: number,
  h: number,
  y: number,
): Box {
  const right = Math.max(
    0,
    ...items.map((i) => bbox(i)).map((b) => b.x + b.w),
    ...frames.map((fr) => fr.x + fr.w),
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
  for (let k = 1; k < i.pts.length && pts.length < 5000; k++) {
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
      const piece = { ...i, id: newId(), pts: pp.slice(0, 5000) };
      const c2 = centerOf(baseBox(piece));
      // Where the piece's own centre lands under the original transform, minus where it is.
      const at = placed(i, c2);
      return { ...piece, tx: at[0] - c2[0], ty: at[1] - c2[1] };
    });
}
