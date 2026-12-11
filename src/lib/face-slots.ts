/**
 * Which faces are on screen in a busy class (design "Hoopo — Live class", 11 Dec): a fixed number
 * of places and no scrolling. Someone who talks, or raises a hand, comes into view in the place of
 * whoever has been quiet longest; nobody else moves, so the screen doesn't jump.
 */
export type Faces = {
  /** In view, in place order. */
  shown: string[];
  /** When each one in view came into it (ms). */
  at: Record<string, number>;
};

/** Talk this long to come into view: a cough or a door doesn't count. */
export const ENTER_AFTER = 1500;
/** Once in view, stay at least this long. */
export const STAY_FOR = 10_000;

export const noFaces: Faces = { shown: [], at: {} };

export function placeFaces(
  prev: Faces,
  /** Everyone, in the order free places are filled (teacher, raised hands, joining order). */
  ids: string[],
  slots: number,
  {
    keep,
    wanted,
    lastSpoke,
    now,
  }: {
    /** Always in view, first (the teacher for a learner, yourself). */
    keep: string[];
    /** Should be in view now: talking for ENTER_AFTER, or a hand up. Most wanted first. */
    wanted: string[];
    /** When each last spoke (ms); missing means never. */
    lastSpoke: Record<string, number>;
    now: number;
  },
): Faces {
  const here = new Set(ids);
  const kept = keep.filter((id) => here.has(id));
  let shown = prev.shown.filter((id) => here.has(id) && !kept.includes(id));
  const at: Record<string, number> = {};
  for (const id of shown) at[id] = prev.at[id] ?? now;
  for (const id of kept) at[id] = prev.at[id] ?? now;
  const quiet = (a: string, b: string) => (lastSpoke[a] ?? -1) - (lastSpoke[b] ?? -1);
  const room = Math.max(0, slots - kept.length);
  // Fewer places than before (a smaller window): the quietest go first.
  while (shown.length > room) {
    const out = [...shown].filter((id) => !wanted.includes(id)).sort(quiet)[0] ?? shown.at(-1)!;
    shown = shown.filter((id) => id !== out);
    delete at[out];
  }
  for (const id of ids) {
    if (shown.length >= room) break;
    if (kept.includes(id) || shown.includes(id)) continue;
    shown.push(id);
    at[id] = now;
  }
  for (const id of wanted) {
    if (!here.has(id) || kept.includes(id) || shown.includes(id)) continue;
    const out = shown.filter((v) => !wanted.includes(v) && now - at[v] >= STAY_FOR).sort(quiet)[0];
    if (!out) continue;
    shown = shown.map((v) => (v === out ? id : v));
    delete at[out];
    at[id] = now;
  }
  const next = [...kept, ...shown];
  // The same faces in the same places: the same object, so nothing re-renders.
  return next.length === prev.shown.length && next.every((id, k) => id === prev.shown[k])
    ? prev
    : { shown: next, at };
}
