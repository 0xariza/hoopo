import { z } from "zod";

/**
 * A class board's content (PLAN M13): items on an endless plane plus the lesson's frames. World
 * coordinates are plain numbers; every item may carry a move/scale/rotate transform around the
 * centre of its own box (see geometry.ts). Checked on every save and on every learner's addition.
 */

const num = z.number().finite().min(-1e7).max(1e7);
const point = z.tuple([num, num]);
const color = z.string().regex(/^#[0-9a-f]{6}$/i);
const transform = {
  tx: num.optional(),
  ty: num.optional(),
  sc: z.number().finite().min(0.01).max(1000).optional(),
  rot: num.optional(),
};
export const itemId = z.string().regex(/^[\w-]{1,40}$/);

/** What one board may hold; the editor keeps within these, so a save is never refused. */
export const MAX_POINTS = 5000;
export const MAX_ITEMS = 4000;
export const MAX_FRAMES = 30;
export const MAX_NOTE = 500;
export const MAX_PAGES = 20;

export const strokeItem = z.object({
  id: itemId,
  kind: z.literal("stroke"),
  pts: z.array(point).min(1).max(MAX_POINTS),
  color,
  size: z.number().finite().positive().max(2000),
  op: z.number().min(0.05).max(1),
  ...transform,
});

/** In the menu's order; arrows: an arrow with a head at both ends, round: a rounded rectangle. */
export const SHAPES = [
  "line",
  "arrow",
  "arrows",
  "rect",
  "round",
  "ellipse",
  "triangle",
  "diamond",
  "star",
  "bubble",
] as const;
/** A shape's inside (closed shapes only) and its line (2026-12-07); none means the first. */
export const FILLS = ["none", "light", "solid"] as const;
export const DASHES = ["solid", "dashed", "dotted"] as const;
export const shapeItem = z.object({
  id: itemId,
  kind: z.literal("shape"),
  shape: z.enum(SHAPES),
  a: point,
  b: point,
  color,
  size: z.number().finite().positive().max(2000),
  fill: z.enum(FILLS).optional(),
  dash: z.enum(DASHES).optional(),
  /**
   * Tape (a line only, its size the strip's width): hides what is under it; a tap makes it see-
   * through, as in note apps (2026-12-11).
   */
  cover: z.enum(["shut", "open"]).optional(),
  ...transform,
});

/** A text box's look (2026-12-07), for the whole box; see text.ts. */
export const FONTS = ["sans", "serif", "display", "hand"] as const;
/** left, center and right are what the teacher picks; start (a new text) follows its language. */
export const ALIGNS = ["start", "center", "end", "left", "right"] as const;
export const SPACINGS = ["tight", "normal", "wide"] as const;
/** Text sizes are kept in board units: a size on screen, divided by the zoom it was picked at. */
export const MIN_TEXT = 1;
export const MAX_TEXT = 4000;
export const textStyle = z.object({
  font: z.enum(FONTS),
  size: z.number().finite().min(MIN_TEXT).max(MAX_TEXT),
  color,
  bold: z.boolean(),
  italic: z.boolean(),
  underline: z.boolean(),
  strike: z.boolean(),
  align: z.enum(ALIGNS),
  /** Line spacing, and letter spacing. */
  lead: z.enum(SPACINGS),
  track: z.enum(SPACINGS),
});

export const noteItem = z.object({
  id: itemId,
  kind: z.literal("note"),
  sticky: z.boolean(),
  x: num,
  y: num,
  text: z.string().max(MAX_NOTE),
  fill: color.optional(),
  /** None: the look notes had before text styles. */
  style: textStyle.optional(),
  /** The box's width, when the teacher set one: the text wraps inside it. */
  w: z.number().finite().min(1).max(1e5).optional(),
  /** A sticky note's size against the usual one, for the zoom it was made at. */
  unit: z.number().finite().min(0.01).max(100).optional(),
  ...transform,
});

/** A photo or a PDF page, uploaded to this session's board files. */
export const imageItem = z.object({
  id: itemId,
  kind: z.literal("image"),
  fileId: z.uuid(),
  x: num,
  y: num,
  w: z.number().finite().positive().max(1e5),
  h: z.number().finite().positive().max(1e5),
  ...transform,
});

/** A listening clip, uploaded to this session's board files; the teacher plays it for the class. */
export const audioItem = z.object({
  id: itemId,
  kind: z.literal("audio"),
  fileId: z.uuid(),
  name: z.string().trim().min(1).max(120),
  x: num,
  y: num,
  w: z.number().finite().positive().max(1e5),
  h: z.number().finite().positive().max(1e5),
  ...transform,
});

/** What a learner may add when the teacher lets them write: ink, shapes and notes, no files. */
export const learnerItem = z.discriminatedUnion("kind", [strokeItem, shapeItem, noteItem]);
export const boardItem = z.discriminatedUnion("kind", [
  strokeItem,
  shapeItem,
  noteItem,
  imageItem,
  audioItem,
]);

export const frame = z.object({
  name: z.string().trim().min(1).max(60),
  x: num,
  y: num,
  w: z.number().finite().positive().max(1e5),
  h: z.number().finite().positive().max(1e5),
});

const sceneShape = {
  frames: z.array(frame).max(MAX_FRAMES),
  items: z.array(boardItem).max(MAX_ITEMS),
};

/** A page's paper (see paper.ts); none is dotted white, the board's look before paper. */
export const PATTERNS = ["blank", "dotted", "squared", "narrow", "wide"] as const;
export const PAPER_COLORS = ["white", "yellow", "black"] as const;
export const paper = z.object({ kind: z.enum(PATTERNS), color: z.enum(PAPER_COLORS) });

/** One page of a board: its own endless plane with its own frames. No name: "Page N". */
export const boardPage = z.object({
  id: itemId,
  name: z.string().trim().min(1).max(60).optional(),
  paper: paper.optional(),
  ...sceneShape,
});

/** A session's board: its pages, in the lesson's order, like a notebook (2026-12-07). */
export const boardDoc = z
  .object({
    v: z.literal(2),
    /** Which version this is, new with every change (see draft.ts). */
    rev: itemId.optional(),
    pages: z.array(boardPage).min(1).max(MAX_PAGES),
  })
  .refine((b) => new Set(b.pages.map((p) => p.id)).size === b.pages.length, "page ids repeat");

/** A board as stored: one saved before pages existed opens as a single page. */
export const storedBoard = z.union([
  boardDoc,
  z.object({ v: z.literal(1), ...sceneShape }).transform((s): BoardDoc => ({
    v: 2,
    pages: [{ id: "p1", frames: s.frames, items: s.items }],
  })),
]);

export type Point = z.infer<typeof point>;
export type BoardItem = z.infer<typeof boardItem>;
export type Frame = z.infer<typeof frame>;
export type Page = z.infer<typeof boardPage>;
export type BoardDoc = z.infer<typeof boardDoc>;
/** What one board view draws and edits: a page's frames and items. */
export type Scene = Pick<Page, "frames" | "items" | "paper">;
export type Paper = z.infer<typeof paper>;
export type Shape = (typeof SHAPES)[number];
export type ShapeItem = z.infer<typeof shapeItem>;
export type ShapeFill = (typeof FILLS)[number];
export type ShapeDash = (typeof DASHES)[number];
export type TextStyle = z.infer<typeof textStyle>;
export type NoteItem = z.infer<typeof noteItem>;
export type AudioItem = z.infer<typeof audioItem>;
export type ImageItem = z.infer<typeof imageItem>;

/** Tape: its colours (green, yellow, pink, blue), widths on screen, and how much shows when open. */
export const TAPE_COLORS = ["#3fbf7f", "#f2b544", "#f07ca8", "#5b9ef0"] as const;
export const TAPE_WIDTHS = [24, 40, 64] as const;
export const TAPE_OPEN = 0.3;

/** The ink colours on the toolbar (Hoopo navy, danger red, teal, cinnamon), and the highlighter. */
export const INKS = ["#1b2540", "#b42318", "#0e7c7f", "#e27a3f"] as const;
export const HIGHLIGHTER = "#f2a541";
/** Sticky note papers, light enough for navy text: cream, yellow, orange, pink, purple, blue, green. */
export const NOTE_FILLS = [
  "#fdf3d8",
  "#fde68a",
  "#fed7aa",
  "#fbcfe8",
  "#ddd6fe",
  "#bfdbfe",
  "#bbf7d0",
] as const;
/** Pen widths on the toolbar, in screen pixels at the zoom the line is drawn. */
export const PEN_WIDTHS = [2, 4, 8] as const;
/** The eraser's sizes: how far it reaches from the pointer, in screen pixels. */
export const ERASER_SIZES = [8, 16, 32] as const;

export const newPage = (id: string, name?: string): Page => ({ id, name, frames: [], items: [] });
export const emptyBoard = (pageId: string): BoardDoc => ({ v: 2, pages: [newPage(pageId)] });
