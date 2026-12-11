import { describe, expect, it } from "vitest";
import { STAY_FOR, noFaces, placeFaces, type Faces } from "../face-slots";

const ids = ["mona", "you", "a", "b", "c", "d", "e", "kian"];
const base = { keep: ["mona", "you"], wanted: [] as string[], lastSpoke: {}, now: 0 };

describe("placeFaces", () => {
  it("fills free places in order, the kept ones first", () => {
    const f = placeFaces(noFaces, ids, 5, base);
    expect(f.shown).toEqual(["mona", "you", "a", "b", "c"]);
  });

  it("brings a talker in where the quietest was, and moves nobody else", () => {
    const before = placeFaces(noFaces, ids, 5, base);
    const after = placeFaces(before, ids, 5, {
      ...base,
      wanted: ["kian"],
      lastSpoke: { a: 5000, b: 1000, c: 8000, kian: STAY_FOR + 1 },
      now: STAY_FOR + 1,
    });
    expect(after.shown).toEqual(["mona", "you", "a", "kian", "c"]);
  });

  it("keeps a newcomer in view for a while", () => {
    const first = placeFaces(noFaces, ids, 5, base);
    const t1 = STAY_FOR;
    const withKian = placeFaces(first, ids, 5, { ...base, wanted: ["kian"], now: t1 });
    expect(withKian.shown).toContain("kian");
    // Someone else talks a moment later: Kian stays, another quiet face makes room.
    const later = placeFaces(withKian, ids, 5, {
      ...base,
      wanted: ["e"],
      lastSpoke: { kian: t1 },
      now: t1 + 1000,
    });
    expect(later.shown).toContain("kian");
    expect(later.shown).toContain("e");
  });

  it("waits when everyone in view came in too recently", () => {
    const first = placeFaces(noFaces, ids, 5, base);
    const same = placeFaces(first, ids, 5, { ...base, wanted: ["kian"], now: 100 });
    expect(same).toBe(first);
  });

  it("never replaces the teacher or yourself", () => {
    const first = placeFaces(noFaces, ids, 3, base);
    const after = placeFaces(first, ids, 3, {
      ...base,
      wanted: ["kian"],
      lastSpoke: { a: 1 },
      now: STAY_FOR,
    });
    expect(after.shown.slice(0, 2)).toEqual(["mona", "you"]);
    expect(after.shown).toContain("kian");
  });

  it("drops people who left and fills their place", () => {
    const first = placeFaces(noFaces, ids, 5, base);
    const next = placeFaces(
      first,
      ids.filter((id) => id !== "b"),
      5,
      base,
    );
    expect(next.shown).toEqual(["mona", "you", "a", "c", "d"]);
  });

  it("lets the quietest go first when places shrink", () => {
    const first = placeFaces(noFaces, ids, 5, base);
    const fewer = placeFaces(first, ids, 4, { ...base, lastSpoke: { a: 9, b: 1, c: 5 } });
    expect(fewer.shown).toEqual(["mona", "you", "a", "c"]);
  });

  it("returns the same object when nothing changes", () => {
    const first: Faces = placeFaces(noFaces, ids, 5, base);
    expect(placeFaces(first, ids, 5, { ...base, now: 50 })).toBe(first);
  });
});
