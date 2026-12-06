import type { BoardItem, Frame } from "./scene";

type Entry = { item: BoardItem; at: number };

/**
 * One change to the board's items: the old versions of what was changed or removed, and the new
 * versions of what was changed or added, each with its place in the list. Undo and redo swap
 * only these items, so what others added since (a learner's ink) stays.
 */
export type Change = {
  before: Entry[];
  after: Entry[];
  /** The lesson frames before and after, when the change moved, resized or renamed them. */
  frames?: { before: Frame[]; after: Frame[] };
};

export function changeOf(prev: BoardItem[], next: BoardItem[]): Change {
  const prevById = new Map(prev.map((i) => [i.id, i]));
  const nextById = new Map(next.map((i) => [i.id, i]));
  return {
    before: prev.flatMap((item, at) => (nextById.get(item.id) === item ? [] : [{ item, at }])),
    after: next.flatMap((item, at) => (prevById.get(item.id) === item ? [] : [{ item, at }])),
  };
}

export const isEmpty = (c: Change) => !c.before.length && !c.after.length && !c.frames;

/** Puts the `to` side in place of the `from` side, on top of the items as they are now. */
function swap(items: BoardItem[], from: Entry[], to: Entry[]) {
  const toById = new Map(to.map((e) => [e.item.id, e.item]));
  const drop = new Set(from.map((e) => e.item.id).filter((id) => !toById.has(id)));
  const out = items.filter((i) => !drop.has(i.id)).map((i) => toById.get(i.id) ?? i);
  const have = new Set(out.map((i) => i.id));
  for (const e of [...to].sort((a, b) => a.at - b.at))
    if (!have.has(e.item.id)) out.splice(Math.min(e.at, out.length), 0, e.item);
  return out;
}

export const applyChange = (items: BoardItem[], c: Change) => swap(items, c.before, c.after);
export const revertChange = (items: BoardItem[], c: Change) => swap(items, c.after, c.before);
