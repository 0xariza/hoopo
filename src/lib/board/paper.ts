import { INKS, type Paper } from "./scene";

/**
 * A page's paper (design: canvas “Hoopo — Whiteboard”, “Page paper”): its colour and a pattern
 * of very light grey dots or lines that moves and zooms with the board, like real paper.
 */
export const DEFAULT_PAPER: Paper = { kind: "dotted", color: "white" };

export const PAPER_FILL = { white: "#ffffff", yellow: "#fdf6dc", black: "#1c1d22" } as const;

/** World units between dots or lines. */
// Dotted keeps the board's look from before paper; a typed line is 48 units tall, so narrow
// ruling fits one line of text and wide ruling a line of handwriting.
const STEP = { blank: 0, dotted: 24, squared: 48, narrow: 56, wide: 80 } as const;
/**
 * Closer than this on screen (px), the pattern would be a grey haze: it fades out. Lines haze
 * sooner than dots, which keep the board's look from before paper at the usual zoom.
 */
const MIN_SCREEN_STEP = (p: Paper) => (p.kind === "dotted" ? 5 : 10);

export const isDark = (p: Paper) => p.color === "black";
const markColor = (p: Paper) => (isDark(p) ? "#ffffff" : INKS[0]);
const markAlpha = (p: Paper) => (p.kind === "dotted" ? 0.3 : isDark(p) ? 0.2 : 0.17);

/** The colour ink shows in: navy would vanish on black paper, so it shows white there. */
export const shownInk = (color: string, p: Paper) =>
  isDark(p) && color.toLowerCase() === INKS[0] ? "#ffffff" : color;

/** The paper as CSS background, at zoom z with the world's origin at (x, y) on screen. */
export function paperStyle(p: Paper, z: number, x = 0, y = 0) {
  const step = STEP[p.kind] * z;
  const style: Record<string, string> = { backgroundColor: PAPER_FILL[p.color] };
  if (!step || step < MIN_SCREEN_STEP(p)) return style;
  const line = `${markColor(p)}${Math.round(markAlpha(p) * 255)
    .toString(16)
    .padStart(2, "0")}`;
  const r = Math.max(0.8, 1.2 * Math.min(z, 1.5));
  style.backgroundImage =
    p.kind === "dotted"
      ? `radial-gradient(${line} ${r}px, transparent ${r + 0.4}px)`
      : p.kind === "squared"
        ? `linear-gradient(${line} 1px, transparent 1px), linear-gradient(90deg, ${line} 1px, transparent 1px)`
        : `linear-gradient(transparent ${step - 1}px, ${line} ${step - 1}px)`;
  style.backgroundSize =
    p.kind === "squared" || p.kind === "dotted" ? `${step}px ${step}px` : `100% ${step}px`;
  style.backgroundPosition = `${x}px ${y}px`;
  return style;
}

/**
 * The paper's dots or lines over a world box, as one path to stroke; null when it has none, or
 * when they would be a haze at `scale` pixels a unit. A row of dots is one dashed line.
 */
export function paperMarks(
  p: Paper,
  box: { x: number; y: number; w: number; h: number },
  scale: number,
) {
  const step = STEP[p.kind];
  if (!step || step * scale < MIN_SCREEN_STEP(p)) return null;
  const look = { color: markColor(p), alpha: markAlpha(p) };
  const x0 = Math.floor(box.x / step) * step,
    y0 = Math.floor(box.y / step) * step;
  const x1 = box.x + box.w,
    y1 = box.y + box.h;
  let d = "";
  if (p.kind === "dotted") {
    const dot = 2.4;
    // In the middle of each square, as on screen.
    for (let y = y0 + step / 2; y <= y1; y += step) d += `M${x0 + (step - dot) / 2} ${y} H ${x1} `;
    return { ...look, d, width: dot, dash: [dot, step - dot] };
  }
  for (let y = y0; y <= y1; y += step) d += `M${box.x} ${y} H ${x1} `;
  if (p.kind === "squared") for (let x = x0; x <= x1; x += step) d += `M${x} ${box.y} V ${y1} `;
  return { ...look, d, width: 1 / scale };
}
