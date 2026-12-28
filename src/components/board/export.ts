import {
  bbox,
  baseBox,
  centerOf,
  noteHeight,
  noteWidth,
  dashOf,
  headOf,
  isClosed,
  LIGHT_FILL,
  pathOf,
  rotateAround,
  roundRectPath,
  union,
  xf,
  type Box,
} from "@/lib/board/geometry";
import { DEFAULT_PAPER, isDark, PAPER_FILL, paperMarks, shownInk } from "@/lib/board/paper";
import {
  directionOf,
  FONT_FAMILY,
  letterSpacing,
  lineHeight,
  padOf,
  sideOf,
  styleOf,
  unitOf,
  weightOf,
} from "@/lib/board/text";
import { PdfDrawing, PdfFile, type PathLook } from "@/lib/board/pdf";
import { loadFont } from "./fonts";
import { pictureUrl } from "./pictures";
import { TAPE_OPEN } from "@/lib/board/scene";
import type { BoardItem, Frame, NoteItem, Point, Scene } from "@/lib/board/scene";

/** The longest side of a picture: iPad Safari refuses bigger canvases. */
const MAX_SIDE = 4096;
/** A PDF's text is a picture with letters this tall, in pixels: sharp far beyond the page's size. */
const LETTER_PX = 128;
const PAD = 40;
const NAVY = "#1b2540";

/** A download, and how many pictures could not be loaded and are missing from it. */
export type BoardFile = { file: Blob; missing: number };

type Pictures = Map<string, HTMLImageElement | null>;
/** Text on the board: the box it fills, its colour, and how to draw it. */
type Text = {
  box: Box;
  color: string;
  size: number;
  /** Emoji bring colours of their own. */
  emoji: boolean;
  draw: (ctx: CanvasRenderingContext2D) => void;
};
/** What a board page is drawn on: a canvas (PNG) or a PDF. */
type Surface = {
  within: (matrix: number[], draw: () => Promise<void>) => Promise<void>;
  path: (d: string, look: PathLook) => void;
  picture: (img: HTMLImageElement, box: Box) => Promise<void>;
  text: (text: Text) => Promise<void>;
};

/** The whole board as a PNG, drawn the way the screen shows it. Null when the board is empty. */
export async function boardPicture(scene: Scene): Promise<BoardFile | null> {
  const [pictures] = await Promise.all([loadPictures([scene]), loadFonts([scene])]);
  const page = layOut(scene);
  if (!page) return null;
  const { x, y, w, h } = page.whole;
  const s = Math.min(2, MAX_SIDE / w, MAX_SIDE / h);
  const canvas = canvasOf(w * s, h * s);
  const ctx = canvas.getContext("2d")!;
  ctx.scale(s, s);
  ctx.translate(-x, -y);
  await draw(onCanvas(ctx), page, pictures, s);
  const file = await blobOf(canvas, "image/png");
  return file && { file, missing: missingFrom(pictures) };
}

/**
 * The board's pages as a PDF: for each board page in order, the whole page, then each of its
 * frames on a PDF page of its own. Empty board pages are left out; null when all are empty.
 */
export async function boardPdf(scenes: Scene[]): Promise<BoardFile | null> {
  const [pictures] = await Promise.all([loadPictures(scenes), loadFonts(scenes)]);
  const pages = scenes.map(layOut).filter((p) => p !== null);
  if (!pages.length) return null;
  const pdf = new PdfFile();
  // A picture shown twice is in the file once.
  const photos = new Map<HTMLImageElement, Promise<number>>();
  for (const page of pages) {
    const drawing = new PdfDrawing();
    await draw(onPdf(pdf, drawing, photos), page, pictures, 1);
    await pdf.show(drawing, [page.whole, ...page.scene.frames.map((f) => padded(withTitle(f)))]);
  }
  return {
    file: new Blob([pdf.bytes()], { type: "application/pdf" }),
    missing: missingFrom(pictures),
  };
}

const blobOf = (canvas: HTMLCanvasElement, type: string, quality?: number) =>
  new Promise<Blob | null>((done) => canvas.toBlob(done, type, quality));
function canvasOf(w: number, h: number) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(w);
  canvas.height = Math.ceil(h);
  return canvas;
}

const withTitle = (f: Frame): Box => ({ x: f.x, y: f.y - 80, w: f.w, h: f.h + 80 });
const padded = (b: Box): Box => ({
  x: b.x - PAD,
  y: b.y - PAD,
  w: b.w + 2 * PAD,
  h: b.h + 2 * PAD,
});

type Page = { scene: Scene; font: string; notes: Map<string, NoteLayout>; whole: Box };

/** Where everything on a page goes, and the box around it all; null when the page is empty. */
function layOut(scene: Scene): Page | null {
  const font = getComputedStyle(document.body).fontFamily;
  const ctx = canvasOf(1, 1).getContext("2d")!;
  const notes = new Map<string, NoteLayout>();
  const boxes = scene.frames.map(withTitle);
  scene.frames.forEach((f, k) => boxes.push(frameTitle(ctx, f, k, font, NAVY).box));
  for (const i of scene.items) {
    if (i.kind !== "note") {
      boxes.push(bbox(i));
      continue;
    }
    // As wide and tall as it really is, not as estimated: nothing is cut off at the page's edge.
    const note = layOutNote(ctx, i, font);
    notes.set(i.id, note);
    const { x, y, w, h } = note.box;
    const c = centerOf(note.box),
      t = xf(i);
    for (const p of [
      [x, y],
      [x + w, y],
      [x, y + h],
      [x + w, y + h],
    ] as Point[]) {
      const q = rotateAround(
        [c[0] + (p[0] - c[0]) * t.sc, c[1] + (p[1] - c[1]) * t.sc],
        c,
        (t.rot * Math.PI) / 180,
      );
      boxes.push({ x: q[0] + t.tx, y: q[1] + t.ty, w: 0, h: 0 });
    }
  }
  const whole = union(boxes);
  return whole && { scene, font, notes, whole: padded(whole) };
}

/** Draws a page: the paper, frames and their titles, then the items. `scale`: pixels a unit. */
async function draw(
  on: Surface,
  { scene, font, notes, whole }: Page,
  pictures: Pictures,
  scale: number,
) {
  const paper = scene.paper ?? DEFAULT_PAPER;
  const dark = isDark(paper);
  const views = [whole, ...scene.frames.map((f) => padded(withTitle(f)))];
  // Under every view: a frame's margin may reach past the whole page's.
  const under = union(views)!;
  on.path(roundRectPath(under, 0), { fill: PAPER_FILL[paper.color] });
  const marks = paperMarks(paper, under, scale);
  if (marks) on.path(marks.d, { ...marks, stroke: marks.color, flat: true });

  // Frames are outlines, so the paper shows inside them.
  for (const f of scene.frames)
    on.path(
      roundRectPath(f, 22),
      dark ? { stroke: "#ffffff", width: 2, alpha: 0.25 } : { stroke: "#d6dbe8", width: 2 },
    );
  const measure = canvasOf(1, 1).getContext("2d")!;
  for (const [k, f] of scene.frames.entries())
    await on.text(frameTitle(measure, f, k, font, dark ? "#ffffff" : NAVY));

  // In the list's order, as on screen: later items over earlier ones.
  for (const i of scene.items) {
    const note = notes.get(i.id);
    await on.within(matrixOf(i, note?.box ?? baseBox(i)), async () => {
      if (i.kind === "image") {
        const img = pictures.get(i.fileId);
        if (img) await on.picture(img, i);
      } else if (i.kind === "audio") {
        // A listening clip on paper: its card and name.
        on.path(roundRectPath(i, 16), { fill: "#ffffff", stroke: "#d6dbe8" });
        await on.text(clipName(measure, i, font));
      } else if (i.kind === "note") {
        const color = i.sticky ? styleOf(i).color : shownInk(styleOf(i).color, paper);
        if (i.sticky) {
          const card = roundRectPath(note!.box, 6 * unitOf(i));
          for (const width of [9, 5, 2])
            on.path(card, { stroke: NAVY, width: width * unitOf(i), alpha: 0.05 });
          on.path(card, { fill: i.fill ?? "#fdf3d8" });
        }
        if (i.text.trim()) await on.text(noteText(i, note!, color));
      } else ink(on, i, shownInk(i.color, paper));
    });
  }
}

function ink(on: Surface, i: Extract<BoardItem, { kind: "stroke" | "shape" }>, color: string) {
  // Tape prints as it shows: solid, or see-through once opened.
  if (i.kind === "shape" && i.cover)
    return on.path(pathOf(i), { fill: color, alpha: i.cover === "open" ? TAPE_OPEN : 1 });
  const alpha = i.kind === "stroke" ? i.op : 1;
  const { x, y, w, h } = baseBox(i);
  // A tap of the pen (the dots of Persian letters): a line with no length, which a canvas and some
  // PDF readers leave out, so it is drawn as the round spot it is.
  if (i.kind === "stroke" && w - i.size < 0.01 && h - i.size < 0.01)
    return on.path(roundRectPath({ x, y, w, h }, i.size / 2), { fill: color, alpha });
  const path = pathOf(i);
  if (i.kind === "shape" && isClosed(i.shape) && i.fill && i.fill !== "none")
    on.path(path, { fill: color, alpha: i.fill === "light" ? LIGHT_FILL : 1 });
  // Dots are dashes with no length: the same goes for them.
  const dash = dashOf(i)?.map((n) => n || 0.01);
  on.path(path, { stroke: color, width: i.size, dash, alpha });
  const head = headOf(i);
  if (head) on.path(head, { stroke: color, width: i.size });
}

/** The item's own move, turn and scale around the centre of its box, as a canvas matrix. */
function matrixOf(i: BoardItem, box: Box) {
  const t = xf(i),
    c = centerOf(box),
    cos = Math.cos((t.rot * Math.PI) / 180) * t.sc,
    sin = Math.sin((t.rot * Math.PI) / 180) * t.sc;
  return [
    cos,
    sin,
    -sin,
    cos,
    c[0] + t.tx - cos * c[0] + sin * c[1],
    c[1] + t.ty - sin * c[0] - cos * c[1],
  ];
}

// ---- surfaces ----

function onCanvas(ctx: CanvasRenderingContext2D): Surface {
  return {
    async within(matrix, draw) {
      ctx.save();
      ctx.transform(...(matrix as [number, number, number, number, number, number]));
      await draw();
      ctx.restore();
    },
    path(d, { fill, stroke, width = 1, dash, flat, alpha = 1 }) {
      const path = new Path2D(d);
      ctx.globalAlpha = alpha;
      if (fill) {
        ctx.fillStyle = fill;
        ctx.fill(path);
      }
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = width;
        ctx.lineCap = flat ? "butt" : "round";
        ctx.lineJoin = "round";
        ctx.setLineDash(dash ?? []);
        ctx.stroke(path);
        ctx.setLineDash([]);
      }
      ctx.globalAlpha = 1;
    },
    async picture(img, { x, y, w, h }) {
      ctx.drawImage(img, x, y, w, h);
    },
    async text({ color, draw }) {
      ctx.save();
      ctx.fillStyle = ctx.strokeStyle = color;
      draw(ctx);
      ctx.restore();
    },
  };
}

function onPdf(
  pdf: PdfFile,
  drawing: PdfDrawing,
  photos: Map<HTMLImageElement, Promise<number>>,
): Surface {
  const photo = async (img: HTMLImageElement) => {
    // All the pixels it has, so a book page's small print can be zoomed into.
    const s = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = canvasOf(img.naturalWidth * s, img.naturalHeight * s);
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const jpeg = await blobOf(canvas, "image/jpeg", 0.92);
    if (!jpeg) throw new Error("picture");
    return pdf.jpeg(new Uint8Array(await jpeg.arrayBuffer()), canvas.width, canvas.height);
  };
  return {
    within: (matrix, draw) => drawing.within(matrix, draw),
    path: (d, look) => drawing.path(d, look),
    async picture(img, box) {
      let id = photos.get(img);
      if (!id) photos.set(img, (id = photo(img)));
      drawing.image(await id, box);
    },
    async text({ box, color, size, emoji, draw }) {
      // Letters reach past their line: tails, Persian marks, a slanted last letter.
      const over = size * 0.6;
      const x = box.x - over,
        y = box.y - over,
        w = box.w + 2 * over,
        h = box.h + 2 * over;
      const s = LETTER_PX / size;
      // In tiles a canvas can hold; an empty one is left out.
      for (let ty = 0; ty < h * s; ty += MAX_SIDE)
        for (let tx = 0; tx < w * s; tx += MAX_SIDE) {
          const canvas = canvasOf(Math.min(MAX_SIDE, w * s - tx), Math.min(MAX_SIDE, h * s - ty));
          const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
          ctx.translate(-tx, -ty);
          ctx.scale(s, s);
          ctx.translate(-x, -y);
          ctx.fillStyle = ctx.strokeStyle = color;
          draw(ctx);
          const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
          if (!data.some((v, k) => k % 4 === 3 && v)) continue;
          const id = await pdf.pixels(data, canvas.width, canvas.height, emoji ? null : color);
          drawing.image(id, {
            x: x + tx / s,
            y: y + ty / s,
            w: canvas.width / s,
            h: canvas.height / s,
          });
        }
    },
  };
}

// ---- text ----

const EMOJI = /\p{Extended_Pictographic}/u;

/** One line of the app's own font: a frame's title, a clip's name. */
function line(
  measure: CanvasRenderingContext2D,
  text: string,
  {
    x,
    y,
    size,
    weight,
    font,
    color,
  }: {
    x: number;
    y: number;
    size: number;
    weight: number;
    font: string;
    color: string;
  },
  most = Infinity,
): Text {
  const set = (ctx: CanvasRenderingContext2D) => {
    ctx.font = `${weight} ${size}px ${font}`;
    ctx.textBaseline = "top";
    ctx.direction = directionOf(text) === "rtl" ? "rtl" : "ltr";
    ctx.textAlign = "left";
  };
  set(measure);
  return {
    box: { x, y, w: Math.min(most, measure.measureText(text).width), h: size },
    color,
    size,
    emoji: EMOJI.test(text),
    draw: (ctx) => {
      set(ctx);
      ctx.fillText(text, x, y, most === Infinity ? undefined : most);
    },
  };
}

const frameTitle = (
  measure: CanvasRenderingContext2D,
  f: Frame,
  k: number,
  font: string,
  color: string,
) =>
  line(measure, `${k + 1} · ${f.name}`, {
    x: f.x,
    y: f.y - 70,
    size: 40,
    weight: 700,
    font,
    color,
  });

const clipName = (
  measure: CanvasRenderingContext2D,
  i: Extract<BoardItem, { kind: "audio" }>,
  font: string,
) =>
  line(
    measure,
    `\u266A ${i.name}`,
    { x: i.x + 16, y: i.y + i.h / 2 - 9, size: 18, weight: 600, font, color: NAVY },
    i.w - 32,
  );

type NoteLayout = {
  /** The box it really has on screen; it turns and scales around this box's centre. */
  box: Box;
  lines: string[];
  /** The width its lines are aligned in. */
  inner: number;
  rtl: boolean;
  set: (ctx: CanvasRenderingContext2D) => void;
};

function layOutNote(ctx: CanvasRenderingContext2D, i: NoteItem, font: string): NoteLayout {
  const s = styleOf(i),
    pad = padOf(i),
    rtl = directionOf(i.text) === "rtl";
  const set = (c: CanvasRenderingContext2D) => {
    c.font = `${s.italic ? "italic " : ""}${weightOf(i)} ${s.size}px ${FONT_FAMILY[s.font] ?? font}`;
    c.letterSpacing = `${letterSpacing(s)}px`;
    c.textBaseline = "top";
    c.direction = rtl ? "rtl" : "ltr";
    c.textAlign = sideOf(s, rtl);
  };
  set(ctx);
  const wide = (text: string) => ctx.measureText(text).width;
  const paras = i.text.split("\n");
  const wraps = i.sticky || !!i.w;
  // A box without a width is as wide as its longest line.
  const inner = wraps
    ? noteWidth(i) - 2 * pad
    : Math.max(...paras.map(wide), i.style ? 0 : noteWidth(i));
  const lines = wraps ? paras.flatMap((p) => wrap(p, inner, wide)) : paras;
  const h = lines.length * lineHeight(s) + 2 * pad;
  return {
    box: {
      x: i.x,
      y: i.y,
      w: inner + 2 * pad,
      h: i.sticky ? Math.max(noteHeight(i), h) : h,
    },
    lines,
    inner,
    rtl,
    set,
  };
}

/** Wrapped the way the screen wraps it: at spaces, and inside a word too long for a line. */
function wrap(para: string, inner: number, wide: (text: string) => number) {
  const out: string[] = [];
  let line = "";
  for (let word of para.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (wide(next) <= inner) {
      line = next;
      continue;
    }
    if (line) out.push(line);
    while (wide(word) > inner) {
      const letters = [...word];
      let n = letters.length - 1;
      while (n > 1 && wide(letters.slice(0, n).join("")) > inner) n--;
      if (n < 1) break;
      out.push(letters.slice(0, n).join(""));
      word = letters.slice(n).join("");
    }
    line = word;
  }
  return [...out, line];
}

function noteText(i: NoteItem, { box, lines, inner, rtl, set }: NoteLayout, color: string): Text {
  const s = styleOf(i),
    pad = padOf(i),
    lh = lineHeight(s),
    left = i.x + pad;
  const side = sideOf(s, rtl);
  const x = { left, center: left + inner / 2, right: left + inner }[side];
  return {
    box,
    color,
    size: s.size,
    emoji: EMOJI.test(i.text),
    draw: (ctx) => {
      set(ctx);
      lines.forEach((line, k) => {
        const y = i.y + pad + k * lh + (lh - s.size) / 2;
        ctx.fillText(line, x, y);
        if (!s.underline && !s.strike) return;
        const tw = ctx.measureText(line).width;
        const x0 = { left: x, center: x - tw / 2, right: x - tw }[side];
        ctx.lineWidth = Math.max(1.5, s.size / 16);
        for (const dy of [s.underline && s.size * 1.02, s.strike && s.size * 0.55])
          if (dy) {
            ctx.beginPath();
            ctx.moveTo(x0, y + dy);
            ctx.lineTo(x0 + tw, y + dy);
            ctx.stroke();
          }
      });
    },
  };
}

// ---- loading ----

/** The text fonts the pages use, so the download shows them. */
const loadFonts = (scenes: Scene[]) =>
  Promise.all(
    scenes.flatMap((s) => s.items.map((i) => i.kind === "note" && loadFont(styleOf(i).font))),
  );

/** The pages' pictures by file id, each loaded once; null for one that can't be loaded. */
async function loadPictures(scenes: Scene[]): Promise<Pictures> {
  const ids = new Set(
    scenes.flatMap((s) => s.items.flatMap((i) => (i.kind === "image" ? [i.fileId] : []))),
  );
  return new Map(
    await Promise.all([...ids].map(async (id) => [id, await load(pictureUrl(id))] as const)),
  );
}
const missingFrom = (pictures: Pictures) => [...pictures.values()].filter((p) => !p).length;

/** Tries again after a lost connection, and the wait before each. */
const TRIES = 2;
const RETRY_MS = 1000;

async function load(src: string): Promise<HTMLImageElement | null> {
  for (let k = 0; ; k++) {
    const img = await new Promise<HTMLImageElement | null>((done) => {
      const el = new Image();
      el.onload = () => done(el);
      el.onerror = () => done(null);
      el.src = src;
    });
    if (img || k === TRIES) return img;
    await new Promise((next) => setTimeout(next, RETRY_MS * (k + 1)));
  }
}
