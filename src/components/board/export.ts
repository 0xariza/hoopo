import {
  baseBox,
  bbox,
  centerOf,
  noteHeight,
  noteWidth,
  dashOf,
  headOf,
  isClosed,
  LIGHT_FILL,
  pathOf,
  union,
  xf,
  type Box,
} from "@/lib/board/geometry";
import { DEFAULT_PAPER, drawPaper, isDark, shownInk } from "@/lib/board/paper";
import { FONT_FAMILY, letterSpacing, lineHeight, padOf, styleOf, weightOf } from "@/lib/board/text";
import { pdfFromJpegs, type PdfPage } from "@/lib/board/pdf";
import { loadFont } from "./fonts";
import { TAPE_OPEN } from "@/lib/board/scene";
import type { AudioItem, BoardItem, Frame, NoteItem, Paper, Scene } from "@/lib/board/scene";

/** The longest side of a picture: iPad Safari refuses bigger canvases. */
const MAX_SIDE = 4096;
/** A PDF page is a JPEG this big at most: sharp on paper, a few hundred KB a page. */
const PDF_SIDE = 2400;
const NAVY = "#1b2540";
const RTL = /[\u0590-\u08ff]/;

type Pictures = (HTMLImageElement | null)[];

/** The whole board's box, frame titles included; null when the board is empty. */
const wholeBox = (scene: Scene) =>
  union([...scene.frames.map(withTitle), ...scene.items.map(bbox)]);
const withTitle = (f: Frame): Box => ({ x: f.x, y: f.y - 80, w: f.w, h: f.h + 80 });

/** The board's pictures, loaded once for every page; one that can't be loaded is left out. */
const loadPictures = async (scene: Scene): Promise<Pictures> => {
  // The text fonts it uses, too, so the download shows them.
  await Promise.all(scene.items.map((i) => i.kind === "note" && loadFont(styleOf(i).font)));
  return Promise.all(
    scene.items.map((i) => (i.kind === "image" ? load(`/api/files/${i.fileId}`) : null)),
  );
};

/** The whole board as a PNG, drawn the way the screen shows it. Null when the board is empty. */
export async function boardPicture(scene: Scene): Promise<Blob | null> {
  const box = wholeBox(scene);
  if (!box) return null;
  return blobOf(draw(scene, await loadPictures(scene), box, MAX_SIDE), "image/png");
}

/**
 * The board's pages as a PDF: for each board page in order, the whole page, then each of its
 * frames on a PDF page of its own. Empty board pages are left out; null when all are empty.
 */
export async function boardPdf(scenes: Scene[]): Promise<Blob | null> {
  const pages: PdfPage[] = [];
  for (const scene of scenes) {
    const box = wholeBox(scene);
    if (!box) continue;
    const pictures = await loadPictures(scene);
    for (const b of [box, ...scene.frames.map(withTitle)]) {
      const canvas = draw(scene, pictures, b, PDF_SIDE);
      const jpeg = await blobOf(canvas, "image/jpeg", 0.9);
      if (!jpeg) return null;
      pages.push({
        jpeg: new Uint8Array(await jpeg.arrayBuffer()),
        w: canvas.width,
        h: canvas.height,
      });
    }
  }
  if (!pages.length) return null;
  // A copy into a plain buffer: Blob wants an ArrayBuffer-backed view.
  return new Blob([pdfFromJpegs(pages).slice()], { type: "application/pdf" });
}

const blobOf = (canvas: HTMLCanvasElement, type: string, quality?: number) =>
  new Promise<Blob | null>((done) => canvas.toBlob(done, type, quality));

/** Draws the part of the board inside `box`: the paper, frames and their titles, then the items. */
function draw(scene: Scene, pictures: Pictures, box: Box, maxSide: number) {
  const pad = 40;
  const s = Math.min(2, maxSide / (box.w + 2 * pad), maxSide / (box.h + 2 * pad));
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil((box.w + 2 * pad) * s);
  canvas.height = Math.ceil((box.h + 2 * pad) * s);
  const ctx = canvas.getContext("2d")!;
  const font = getComputedStyle(document.body).fontFamily;
  const paper = scene.paper ?? DEFAULT_PAPER;
  const dark = isDark(paper);
  ctx.scale(s, s);
  ctx.translate(pad - box.x, pad - box.y);
  drawPaper(
    ctx,
    paper,
    { x: box.x - pad, y: box.y - pad, w: box.w + 2 * pad, h: box.h + 2 * pad },
    s,
  );

  // Frames are outlines, so the paper shows inside them.
  for (const f of scene.frames) {
    ctx.beginPath();
    ctx.roundRect(f.x, f.y, f.w, f.h, 22);
    ctx.lineWidth = 2;
    ctx.strokeStyle = dark ? "rgba(255,255,255,.25)" : "#d6dbe8";
    ctx.stroke();
  }
  scene.frames.forEach((f, k) => {
    ctx.font = `700 40px ${font}`;
    ctx.fillStyle = dark ? "#ffffff" : NAVY;
    ctx.textBaseline = "top";
    ctx.direction = RTL.test(f.name) ? "rtl" : "ltr";
    ctx.textAlign = "left";
    ctx.fillText(`${k + 1} · ${f.name}`, f.x, f.y - 70);
  });
  // In the list's order, as on screen: later items over earlier ones.
  scene.items.forEach((i, k) => {
    const img = pictures[k];
    if (i.kind === "image") {
      if (img) placed(ctx, i, () => ctx.drawImage(img, i.x, i.y, i.w, i.h));
      return;
    }
    if (i.kind === "note") return placed(ctx, i, () => note(ctx, i, font, paper));
    if (i.kind === "audio") return placed(ctx, i, () => clip(ctx, i, font));
    // Tape prints as it shows: solid, or see-through once opened.
    if (i.kind === "shape" && i.cover)
      return placed(ctx, i, () => {
        ctx.globalAlpha = i.cover === "open" ? TAPE_OPEN : 1;
        ctx.fillStyle = shownInk(i.color, paper);
        ctx.fill(new Path2D(pathOf(i)));
        ctx.globalAlpha = 1;
      });
    placed(ctx, i, () => {
      const color = shownInk(i.color, paper),
        path = new Path2D(pathOf(i));
      if (i.kind === "shape" && isClosed(i.shape) && i.fill && i.fill !== "none") {
        ctx.globalAlpha = i.fill === "light" ? LIGHT_FILL : 1;
        ctx.fillStyle = color;
        ctx.fill(path);
      }
      ctx.globalAlpha = i.kind === "stroke" ? i.op : 1;
      ctx.strokeStyle = color;
      ctx.lineWidth = i.size;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.setLineDash(dashOf(i) ?? []);
      ctx.stroke(path);
      ctx.setLineDash([]);
      const head = headOf(i);
      if (head) ctx.stroke(new Path2D(head));
    });
  });
  return canvas;
}

/** A listening clip on paper: its card and name. */
function clip(ctx: CanvasRenderingContext2D, i: AudioItem, font: string) {
  ctx.beginPath();
  ctx.roundRect(i.x, i.y, i.w, i.h, 16);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = "#d6dbe8";
  ctx.stroke();
  ctx.font = `600 18px ${font}`;
  ctx.fillStyle = NAVY;
  ctx.textBaseline = "middle";
  ctx.direction = RTL.test(i.name) ? "rtl" : "ltr";
  ctx.textAlign = "left";
  ctx.fillText(`\u266A ${i.name}`, i.x + 16, i.y + i.h / 2, i.w - 32);
}

/** Draws with the item's own move, rotation and scale around the centre of its box. */
function placed(ctx: CanvasRenderingContext2D, i: BoardItem, draw: () => void) {
  const t = xf(i),
    c = centerOf(baseBox(i));
  ctx.save();
  ctx.translate(c[0] + t.tx, c[1] + t.ty);
  ctx.rotate((t.rot * Math.PI) / 180);
  ctx.scale(t.sc, t.sc);
  ctx.translate(-c[0], -c[1]);
  draw();
  ctx.restore();
}

function note(ctx: CanvasRenderingContext2D, i: NoteItem, font: string, paper: Paper) {
  const s = styleOf(i),
    w = noteWidth(i),
    pad = padOf(i),
    rtl = RTL.test(i.text);
  if (i.sticky) {
    ctx.save();
    ctx.shadowColor = "rgba(27,37,64,.16)";
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 6;
    ctx.fillStyle = i.fill ?? "#fdf3d8";
    ctx.beginPath();
    ctx.roundRect(i.x, i.y, w, noteHeight(i), 6);
    ctx.fill();
    ctx.restore();
  }
  // As on screen: plain text on black paper shows navy as white; a sticky note keeps its colour.
  ctx.fillStyle = ctx.strokeStyle = i.sticky ? s.color : shownInk(s.color, paper);
  ctx.font = `${s.italic ? "italic " : ""}${weightOf(i)} ${s.size}px ${FONT_FAMILY[s.font] ?? font}`;
  ctx.letterSpacing = `${letterSpacing(s)}px`;
  ctx.textBaseline = "top";
  ctx.direction = rtl ? "rtl" : "ltr";
  ctx.textAlign = s.align;
  // A box without a width is as wide as its longest line, as on screen.
  const inner =
    i.sticky || i.w || !i.style
      ? w - 2 * pad
      : Math.max(...i.text.split("\n").map((l) => ctx.measureText(l).width));
  // Wrapped the way the screen wraps it: at spaces, inside a sticky note or a set width.
  const lines = i.text.split("\n").flatMap((para) => {
    if (!i.sticky && !i.w) return [para];
    const out: string[] = [];
    let line = "";
    for (const word of para.split(" ")) {
      const next = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(next).width > inner) {
        out.push(line);
        line = word;
      } else line = next;
    }
    return [...out, line];
  });
  const lh = lineHeight(s),
    left = i.x + pad;
  // textAlign start and end follow the text's direction, as CSS does.
  const x =
    s.align === "center" ? left + inner / 2 : (s.align === "start") !== rtl ? left : left + inner;
  lines.forEach((line, k) => {
    const y = i.y + pad + k * lh + (lh - s.size) / 2;
    ctx.fillText(line, x, y);
    if (!s.underline && !s.strike) return;
    const tw = ctx.measureText(line).width;
    const x0 = ctx.textAlign === "center" ? x - tw / 2 : (s.align === "start") !== rtl ? x : x - tw;
    ctx.lineWidth = Math.max(1.5, s.size / 16);
    for (const dy of [s.underline && s.size * 1.02, s.strike && s.size * 0.55])
      if (dy) {
        ctx.beginPath();
        ctx.moveTo(x0, y + dy);
        ctx.lineTo(x0 + tw, y + dy);
        ctx.stroke();
      }
  });
}

function load(src: string) {
  return new Promise<HTMLImageElement | null>((done) => {
    const img = new Image();
    img.onload = () => done(img);
    img.onerror = () => done(null);
    img.src = src;
  });
}
