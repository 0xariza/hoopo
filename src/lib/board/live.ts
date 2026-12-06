import { z } from "zod";
import { boardItem, boardScene, itemId, learnerItem, type BoardItem } from "./scene";

/**
 * What travels on the room's "board" text streams. The teacher sends the whole board when a
 * learner asks for it ("hello") and when the frames change; otherwise only the items that changed
 * ("ops"), numbered, so a learner who missed one asks for the whole board again. A learner, when
 * allowed, sends what they add and takes back their own last item. Anyone in the room can send
 * anything, so every message is checked, and only the teacher's boards are shown.
 */
export const boardMessage = z.discriminatedUnion("t", [
  z.object({ t: z.literal("scene"), seq: z.number().int().nonnegative(), scene: boardScene }),
  z.object({
    t: z.literal("ops"),
    seq: z.number().int().positive(),
    put: z.array(boardItem).max(4000),
    del: z.array(itemId).max(4000),
  }),
  z.object({ t: z.literal("hello") }),
  z.object({ t: z.literal("add"), item: learnerItem }),
  z.object({ t: z.literal("del"), id: itemId }),
]);
export type BoardMessage = z.infer<typeof boardMessage>;

/** The items that changed: new or changed ones (`put`) and removed ones (`del`). */
export type Ops = { put: BoardItem[]; del: string[] };

/** Removed items go, changed ones are replaced in place, new ones go on top. */
export function applyOps(items: BoardItem[], ops: Ops): BoardItem[] {
  const gone = new Set(ops.del);
  const put = new Map(ops.put.map((i) => [i.id, i]));
  const out = items.filter((i) => !gone.has(i.id)).map((i) => put.get(i.id) ?? i);
  const have = new Set(out.map((i) => i.id));
  return [...out, ...ops.put.filter((i) => !have.has(i.id))];
}

/**
 * The ops that turn `prev` into `next` (items are never changed in place, so a changed item is a
 * new object), or null when the order changed in a way ops can't say (then send the whole board).
 */
export function diffItems(prev: BoardItem[], next: BoardItem[]): Ops | null {
  const nextIds = new Set(next.map((i) => i.id));
  const prevById = new Map(prev.map((i) => [i.id, i]));
  const ops = {
    put: next.filter((i) => prevById.get(i.id) !== i),
    del: prev.filter((i) => !nextIds.has(i.id)).map((i) => i.id),
  };
  const out = applyOps(prev, ops);
  return out.length === next.length && out.every((i, k) => i.id === next[k].id) ? ops : null;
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
