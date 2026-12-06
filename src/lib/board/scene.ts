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

export const strokeItem = z.object({
  id: itemId,
  kind: z.literal("stroke"),
  pts: z.array(point).min(1).max(5000),
  color,
  size: z.number().finite().positive().max(2000),
  op: z.number().min(0.05).max(1),
  ...transform,
});

export const SHAPES = ["line", "arrow", "rect", "ellipse"] as const;
export const shapeItem = z.object({
  id: itemId,
  kind: z.literal("shape"),
  shape: z.enum(SHAPES),
  a: point,
  b: point,
  color,
  size: z.number().finite().positive().max(2000),
  ...transform,
});

export const noteItem = z.object({
  id: itemId,
  kind: z.literal("note"),
  sticky: z.boolean(),
  x: num,
  y: num,
  text: z.string().max(500),
  fill: color.optional(),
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

/** What a learner may add when the teacher lets them write: ink, shapes and notes, no pictures. */
export const learnerItem = z.discriminatedUnion("kind", [strokeItem, shapeItem, noteItem]);
export const boardItem = z.discriminatedUnion("kind", [strokeItem, shapeItem, noteItem, imageItem]);

export const frame = z.object({
  name: z.string().trim().min(1).max(60),
  x: num,
  y: num,
  w: z.number().finite().positive().max(1e5),
  h: z.number().finite().positive().max(1e5),
});

export const boardScene = z.object({
  v: z.literal(1),
  frames: z.array(frame).max(30),
  items: z.array(boardItem).max(4000),
});

export type Point = z.infer<typeof point>;
export type BoardItem = z.infer<typeof boardItem>;
export type Frame = z.infer<typeof frame>;
export type Scene = z.infer<typeof boardScene>;
export type Shape = (typeof SHAPES)[number];

/** The ink colours on the toolbar (Hoopo navy, danger red, teal, cinnamon), and the highlighter. */
export const INKS = ["#1b2540", "#b42318", "#0e7c7f", "#e27a3f"] as const;
export const HIGHLIGHTER = "#f2a541";
export const NOTE_FILLS = ["#fdf3d8", "#e9f6f6", "#fff0e6"] as const;

/**
 * "Lesson in 5 steps": warm-up, new words and grammar in a row, the two big practice frames
 * under them (room for book pages). Names come from the caller, in the teacher's language.
 */
export function lessonFrames(names: [string, string, string, string, string]): Frame[] {
  const small = { w: 1000, h: 640 };
  const big = { w: 1560, h: 1000 };
  return [
    { name: names[0], x: 0, y: 0, ...small },
    { name: names[1], x: 1120, y: 0, ...small },
    { name: names[2], x: 2240, y: 0, ...small },
    { name: names[3], x: 0, y: 760, ...big },
    { name: names[4], x: 1680, y: 760, ...big },
  ];
}

export const emptyScene = (frames: Frame[] = []): Scene => ({ v: 1, frames, items: [] });
