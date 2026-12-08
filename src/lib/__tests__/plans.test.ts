import { describe, expect, it } from "vitest";
import type { Page } from "../board/scene";
import { folderPath, freshPages, imageFiles } from "../plans";

describe("lesson plans", () => {
  const f = (id: string, parentId: string | null) => ({ id, parentId });

  it("gives a folder's path from the top", () => {
    const all = [f("a", null), f("b", "a"), f("c", "b"), f("x", null)];
    expect(folderPath(all, null)).toEqual([]);
    expect(folderPath(all, "c").map((p) => p.id)).toEqual(["a", "b", "c"]);
    expect(folderPath(all, "gone")).toEqual([]);
    // A broken loop ends instead of hanging.
    expect(folderPath([f("a", "b"), f("b", "a")], "a").map((p) => p.id)).toEqual(["b", "a"]);
  });

  it("renews page ids and finds the images", () => {
    let n = 0;
    const pages: Page[] = [
      {
        id: "p",
        frames: [],
        items: [{ id: "i", kind: "image", fileId: "f1", x: 0, y: 0, w: 1, h: 1 }],
      },
      {
        id: "q",
        frames: [],
        items: [{ id: "j", kind: "image", fileId: "f1", x: 0, y: 0, w: 1, h: 1 }],
      },
    ];
    const fresh = freshPages(pages, () => `new${++n}`);
    expect(fresh.map((p) => p.id)).toEqual(["new1", "new2"]);
    expect(fresh[0].items).toBe(pages[0].items);
    expect(imageFiles(pages)).toEqual(["f1"]);
  });
});
