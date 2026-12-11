import { describe, expect, it } from "vitest";
import type { Page } from "../board/scene";
import { folderPath, freshPages, pageFiles } from "../plans";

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

  it("renews page ids and finds the uploaded files", () => {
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
        items: [
          { id: "j", kind: "image", fileId: "f1", x: 0, y: 0, w: 1, h: 1 },
          { id: "k", kind: "audio", fileId: "f2", name: "Track 1", x: 0, y: 0, w: 1, h: 1 },
        ],
      },
    ];
    const fresh = freshPages(pages, () => `new${++n}`);
    expect(fresh.map((p) => p.id)).toEqual(["new1", "new2"]);
    expect(fresh[0].items).toBe(pages[0].items);
    expect(pageFiles(pages)).toEqual(["f1", "f2"]);
  });
});
