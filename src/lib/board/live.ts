import { z } from "zod";
import { boardItem, boardPage, itemId, learnerItem, MAX_ITEMS, type BoardItem } from "./scene";

/**
 * What travels on the room's "board" text streams. Learners see the page the teacher is on: the
 * teacher sends that whole page when a learner asks for it ("hello"), when they turn to another
 * page and when its frames or name change; otherwise only the items that changed ("ops"),
 * numbered, so a learner who missed one asks for the whole page again. A change that finishes what
 * learners saw happening names it (`ends`, see gesture.ts). A learner, when allowed,
 * sends what they add to the page they see and takes back their own last item. Anyone in the
 * room can send anything, so every message is checked, and only the teacher's pages are shown.
 */
export const boardMessage = z.discriminatedUnion("t", [
  z.object({
    t: z.literal("scene"),
    seq: z.number().int().nonnegative(),
    page: boardPage,
    /** The next page's pictures, so they are there when the teacher turns to it. */
    next: z.array(z.uuid()).max(MAX_ITEMS).optional(),
    ends: itemId.optional(),
  }),
  z.object({
    t: z.literal("ops"),
    seq: z.number().int().positive(),
    page: itemId,
    put: z.array(boardItem).max(MAX_ITEMS),
    del: z.array(itemId).max(MAX_ITEMS),
    at: z.array(z.number().int().nonnegative()).max(MAX_ITEMS).optional(),
    ends: itemId.optional(),
  }),
  z.object({ t: z.literal("hello") }),
  z.object({ t: z.literal("add"), page: itemId, item: learnerItem }),
  z.object({ t: z.literal("del"), page: itemId, id: itemId }),
  // The teacher plays, pauses or moves a listening clip: everyone's copy does the same.
  z.object({
    t: z.literal("cue"),
    page: itemId,
    id: itemId,
    playing: z.boolean(),
    time: z.number().finite().min(0).max(86_400),
  }),
]);
export type BoardMessage = z.infer<typeof boardMessage>;
/** Where a listening clip is, and whether it plays. */
export type Cue = { id: string; playing: boolean; time: number };

/**
 * The items that changed: new or changed ones (`put`) and removed ones (`del`). `at`: the place of
 * each `put` item on the page, when the new ones don't all go on top (what an eraser left).
 */
export type Ops = { put: BoardItem[]; del: string[]; at?: number[] };

/** Removed items go, changed ones are replaced in place, new ones go on top or to their place. */
export function applyOps(items: BoardItem[], ops: Ops): BoardItem[] {
  const gone = new Set(ops.del);
  const put = new Map(ops.put.map((i) => [i.id, i]));
  const out = items.filter((i) => !gone.has(i.id)).map((i) => put.get(i.id) ?? i);
  const have = new Set(out.map((i) => i.id));
  if (!ops.at) return [...out, ...ops.put.filter((i) => !have.has(i.id))];
  ops.put.forEach((i, k) => {
    if (!have.has(i.id)) out.splice(ops.at![k] ?? out.length, 0, i);
  });
  return out;
}

/**
 * The ops that turn `prev` into `next` (items are never changed in place, so a changed item is a
 * new object), or null when the order changed in a way ops can't say (then send the whole board).
 */
export function diffItems(prev: BoardItem[], next: BoardItem[]): Ops | null {
  const nextIds = new Set(next.map((i) => i.id));
  const prevById = new Map(prev.map((i) => [i.id, i]));
  const ops: Ops = {
    put: next.filter((i) => prevById.get(i.id) !== i),
    del: prev.filter((i) => !nextIds.has(i.id)).map((i) => i.id),
  };
  const right = (o: Ops) => {
    const out = applyOps(prev, o);
    return out.length === next.length && out.every((i, k) => i.id === next[k].id);
  };
  if (right(ops)) return ops;
  const placed = {
    ...ops,
    at: next.flatMap((i, k) => (prevById.get(i.id) !== i ? [k] : [])),
  };
  return right(placed) ? placed : null;
}

/**
 * A learner's message, as the teacher takes it: the page's items after it, or null when it
 * changes nothing. A learner adds new items, and changes or takes back only their own
 * (`authors`: who added each item, kept up to date here).
 */
export function learnerChange(
  items: BoardItem[],
  msg: Extract<BoardMessage, { t: "add" | "del" }>,
  from: string,
  authors: Map<string, string>,
): BoardItem[] | null {
  const id = msg.t === "add" ? msg.item.id : msg.id;
  const theirs = authors.get(id) === from;
  const known = items.some((i) => i.id === id);
  if (msg.t === "del") {
    if (!theirs) return null;
    authors.delete(id);
    return items.filter((i) => i.id !== id);
  }
  // Moved, resized or retyped: it takes the old one's place.
  if (known) return theirs ? items.map((i) => (i.id === id ? msg.item : i)) : null;
  if (items.length >= MAX_ITEMS) return null;
  authors.set(id, from);
  return [...items, msg.item];
}

/** The world box the teacher sees, for learners who follow the teacher's view. */
export const viewBox = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  w: z.number().finite().positive(),
  h: z.number().finite().positive(),
});

/** The teacher's laser dot: one world point, or none when it went away (a short list for later). */
export const laserTrail = z.array(z.tuple([z.number().finite(), z.number().finite()])).max(60);

/** The message, or null when it isn't JSON of that shape. */
export function parseMessage<T>(schema: z.ZodType<T>, text: string): T | null {
  try {
    const parsed = schema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
