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
const lineColor = (p: Paper) => (isDark(p) ? "rgba(255,255,255,.2)" : "rgba(27,37,64,.17)");
const dotColor = (p: Paper) => (isDark(p) ? "rgba(255,255,255,.3)" : "rgba(27,37,64,.3)");

/** The colour ink shows in: navy would vanish on black paper, so it shows white there. */
export const shownInk = (color: string, p: Paper) =>
  isDark(p) && color.toLowerCase() === INKS[0] ? "#ffffff" : color;

/** The paper as CSS background, at zoom z with the world's origin at (x, y) on screen. */
export function paperStyle(p: Paper, z: number, x = 0, y = 0) {
  const step = STEP[p.kind] * z;
  const style: Record<string, string> = { backgroundColor: PAPER_FILL[p.color] };
  if (!step || step < MIN_SCREEN_STEP(p)) return style;
  const line = lineColor(p);
  const r = Math.max(0.8, 1.2 * Math.min(z, 1.5));
  style.backgroundImage =
    p.kind === "dotted"
      ? `radial-gradient(${dotColor(p)} ${r}px, transparent ${r + 0.4}px)`
      : p.kind === "squared"
        ? `linear-gradient(${line} 1px, transparent 1px), linear-gradient(90deg, ${line} 1px, transparent 1px)`
        : `linear-gradient(transparent ${step - 1}px, ${line} ${step - 1}px)`;
  style.backgroundSize =
    p.kind === "squared" || p.kind === "dotted" ? `${step}px ${step}px` : `100% ${step}px`;
  style.backgroundPosition = `${x}px ${y}px`;
  return style;
}

/** Draws the paper over the world box (x, y, w, h) of a canvas drawn at `scale` pixels a unit. */
export function drawPaper(
  ctx: CanvasRenderingContext2D,
  p: Paper,
  box: { x: number; y: number; w: number; h: number },
  scale: number,
) {
  ctx.fillStyle = PAPER_FILL[p.color];
  ctx.fillRect(box.x, box.y, box.w, box.h);
  const step = STEP[p.kind];
  if (!step || step * scale < MIN_SCREEN_STEP(p)) return;
  const x0 = Math.floor(box.x / step) * step,
    y0 = Math.floor(box.y / step) * step;
  const x1 = box.x + box.w,
    y1 = box.y + box.h;
  if (p.kind === "dotted") {
    ctx.fillStyle = dotColor(p);
    // In the middle of each square, as on screen.
    for (let y = y0 + step / 2; y <= y1; y += step)
      for (let x = x0 + step / 2; x <= x1; x += step) ctx.fillRect(x - 1.2, y - 1.2, 2.4, 2.4);
    return;
  }
  ctx.strokeStyle = lineColor(p);
  ctx.lineWidth = 1 / scale;
  ctx.beginPath();
  for (let y = y0; y <= y1; y += step) {
    ctx.moveTo(box.x, y);
    ctx.lineTo(x1, y);
  }
  if (p.kind === "squared")
    for (let x = x0; x <= x1; x += step) {
      ctx.moveTo(x, box.y);
      ctx.lineTo(x, y1);
    }
  ctx.stroke();
}
