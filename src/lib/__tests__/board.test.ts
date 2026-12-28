import { describe, expect, it } from "vitest";
import {
  bbox,
  dashOf,
  eraseAlong,
  eraseAt,
  headOf,
  isClosed,
  pathOf,
  placed,
  fitBox,
  freeSpot,
  inkNear,
  inLasso,
  inPolygon,
  moveBy,
  onFrame,
  splitStroke,
  strokePath,
  transformAbout,
  visibleBox,
  withAttached,
  restack,
  zoomAt,
  camShift,
} from "../board/geometry";
import { applyChange, changeOf, isEmpty, revertChange } from "../board/history";
import { paperStyle, shownInk } from "../board/paper";
import { PdfDrawing, PdfFile, pdfPath } from "../board/pdf";
import {
  DEFAULT_TEXT,
  directionOf,
  noteHeight,
  noteWidth,
  onBoard,
  padOf,
  sideOf,
  styleOf,
} from "../board/text";
import {
  applyOps,
  boardMessage,
  diffItems,
  laserTrail,
  learnerChange,
  parseMessage,
  viewBox,
} from "../board/live";
import {
  boardDoc,
  emptyBoard,
  MAX_PAGES,
  newPage,
  storedBoard,
  learnerItem,
  noteItem,
  MAX_POINTS,
  SHAPES,
  shapeItem,
  type BoardItem,
  type Frame,
} from "../board/scene";

const frames: Frame[] = [
  { name: "a", x: 0, y: 0, w: 1000, h: 640 },
  { name: "b", x: 1680, y: 760, w: 1560, h: 1000 },
];
const near = (a: number, b: number) => expect(a).toBeCloseTo(b, 6);
const image: BoardItem = {
  id: "p",
  kind: "image",
  fileId: "00000000-0000-4000-8000-000000000000",
  x: 0,
  y: 0,
  w: 100,
  h: 50,
};
const line = (id: string, a: [number, number], b: [number, number]): BoardItem => ({
  id,
  kind: "shape",
  shape: "line",
  a,
  b,
  color: "#1b2540",
  size: 2,
});

describe("board geometry", () => {
  it("rotates a picture a quarter turn around its centre", () => {
    const b = bbox(transformAbout(image, [50, 25], 1, Math.PI / 2));
    near(b.w, 50);
    near(b.h, 100);
    near(b.x, 25);
    near(b.y, -25);
  });

  it("scales around a corner, keeping that corner still", () => {
    const b = bbox(transformAbout(image, [0, 0], 2, 0));
    near(b.x, 0);
    near(b.y, 0);
    near(b.w, 200);
    near(b.h, 100);
  });

  it("tells inside from outside the lasso", () => {
    const square: [number, number][] = [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ];
    expect(inPolygon([5, 5], square)).toBe(true);
    expect(inPolygon([15, 5], square)).toBe(false);
  });

  it("erases ink near the line only, after the item was moved and scaled", () => {
    const moved = { ...transformAbout(line("l", [0, 0], [100, 0]), [50, 0], 2, 0), tx: 0, ty: 30 };
    // Now from (-50, 30) to (150, 30).
    expect(inkNear(moved, [140, 31], 4)).toBe(true);
    expect(inkNear(moved, [50, 0], 4)).toBe(false);
    expect(inkNear(image, [0, 0], 100)).toBe(false);
  });

  it("carries ink sitting on a selected picture with it", () => {
    const onPage = line("on", [10, 10], [20, 10]);
    const offPage = line("off", [300, 300], [310, 300]);
    expect(withAttached([image, onPage, offPage], ["p"])).toEqual(["p", "on"]);
    expect(withAttached([image, onPage], ["on"])).toEqual(["on"]);
  });

  it("finds what sits on a frame by its centre", () => {
    const on = line("on", [100, 100], [200, 200]);
    const half = line("half", [700, 100], [1100, 100]);
    expect(onFrame([image, on, half, line("off", [1100, 0], [1200, 0])], frames[0])).toEqual([
      image,
      on,
      half,
    ]);
  });

  it("puts new things right of everything", () => {
    const spot = freeSpot([image], frames, 640, 820, 500);
    expect(spot).toEqual({ x: 3240 + 160, y: 90, w: 640, h: 820 });
  });

  it("fits a box and reads it back from the camera", () => {
    const cam = fitBox({ x: 100, y: 100, w: 400, h: 200 }, 800, 400, 0);
    const seen = visibleBox(cam, 800, 400);
    near(seen.x, 100);
    near(seen.w, 400);
    near(seen.y + seen.h / 2, 200);
  });

  it("keeps the point under the cursor still when zooming, within the zoom limits", () => {
    const cam = zoomAt({ x: 10, y: 20, z: 1 }, [100, 100], 2);
    near((100 - cam.x) / cam.z, 90);
    expect(zoomAt(cam, [0, 0], 100).z).toBe(4);
  });

  it("moves a drawn picture to where the new camera would draw it", () => {
    const from = { x: 10, y: -20, z: 0.5 },
      to = { x: -35, y: 70, z: 2 };
    const { x, y, k } = camShift(from, to);
    // The world point (30, 40), drawn by `from` and then moved.
    near(x + (from.x + 30 * from.z) * k, to.x + 30 * to.z);
    near(y + (from.y + 40 * from.z) * k, to.y + 40 * to.z);
  });
});

describe("what a learner sends the teacher", () => {
  const line = (id: string, x = 0) => ({
    id,
    kind: "stroke" as const,
    pts: [[x, 0] as [number, number], [x + 10, 10] as [number, number]],
    color: "#1b2540",
    size: 4,
    op: 1,
  });
  const teachers = [line("t")];

  it("adds a learner's new item and remembers who added it", () => {
    const authors = new Map<string, string>();
    const out = learnerChange(teachers, { t: "add", page: "p", item: line("a") }, "sara", authors);
    expect(out?.map((i) => i.id)).toEqual(["t", "a"]);
    expect(authors.get("a")).toBe("sara");
  });

  it("puts a learner's changed item in its old place, only when it is theirs", () => {
    const authors = new Map([["a", "sara"]]);
    const items = [line("a"), ...teachers];
    const moved = { t: "add" as const, page: "p", item: line("a", 50) };
    expect(learnerChange(items, moved, "sara", authors)).toEqual([line("a", 50), line("t")]);
    expect(learnerChange(items, moved, "ali", authors)).toBeNull();
    const teachersMoved = { t: "add" as const, page: "p", item: line("t", 50) };
    expect(learnerChange(items, teachersMoved, "sara", authors)).toBeNull();
  });

  it("takes back only the learner's own item", () => {
    const authors = new Map([["a", "sara"]]);
    const items = [...teachers, line("a")];
    expect(learnerChange(items, { t: "del", page: "p", id: "t" }, "sara", authors)).toBeNull();
    expect(learnerChange(items, { t: "del", page: "p", id: "a" }, "ali", authors)).toBeNull();
    expect(learnerChange(items, { t: "del", page: "p", id: "a" }, "sara", authors)).toEqual(
      teachers,
    );
    expect(authors.has("a")).toBe(false);
  });
});

describe("pen lines", () => {
  const stroke = (n: number) => ({
    id: "s",
    kind: "stroke" as const,
    pts: Array.from({ length: n }, (_, k): [number, number] => [k, k % 7]),
    color: "#1b2540",
    size: 4,
    op: 1,
  });

  it("splits a line too long for one board line into pieces that join up and all save", () => {
    let n = 0;
    const pieces = splitStroke(stroke(2 * MAX_POINTS + 10), () => `p${++n}`);
    expect(pieces.map((p) => p.pts.length)).toEqual([MAX_POINTS, MAX_POINTS, 12]);
    expect(pieces.map((p) => p.id)).toEqual(["s", "p1", "p2"]);
    expect(pieces[1].pts[0]).toEqual(pieces[0].pts.at(-1));
    expect(boardDoc.safeParse({ v: 2, pages: [{ ...newPage("p"), items: pieces }] }).success).toBe(
      true,
    );
  });

  it("keeps a line that fits as it is", () => {
    const s = stroke(10);
    expect(splitStroke(s, () => "x")).toEqual([s]);
  });

  it("draws a dot for one point and curves through the midpoints of more", () => {
    expect(strokePath([[1, 2]])).toBe("M1 2 L 1 2");
    expect(
      strokePath([
        [0, 0],
        [10, 0],
        [10, 10],
      ]),
    ).toBe("M0 0 Q 10 0 10 5 L 10 10");
  });
});

describe("board pages", () => {
  const doc = (...pages: object[]) => ({ v: 2, pages });

  it("accepts named and unnamed pages with frames and real items", () => {
    const page = { ...newPage("p1", "Warm-up"), frames, items: [image] };
    expect(boardDoc.safeParse(doc(page, newPage("p2"))).success).toBe(true);
  });

  it("opens a board saved before pages as one page", () => {
    expect(storedBoard.parse({ v: 1, frames, items: [image] })).toEqual({
      v: 2,
      pages: [{ id: "p1", frames, items: [image] }],
    });
  });

  it("refuses broken or oversized content", () => {
    const page = newPage("p");
    expect(boardDoc.safeParse(doc({ ...page, items: [{ ...image, w: -1 }] })).success).toBe(false);
    expect(
      boardDoc.safeParse(doc({ ...page, items: [{ ...line("x", [0, 0], [1, 1]), color: "red" }] }))
        .success,
    ).toBe(false);
    expect(boardDoc.safeParse(doc()).success).toBe(false);
    expect(boardDoc.safeParse(doc(page, page)).success).toBe(false);
    expect(boardDoc.safeParse(doc({ ...page, name: " " })).success).toBe(false);
    const many = Array.from({ length: MAX_PAGES + 1 }, (_, k) => newPage(`p${k}`));
    expect(boardDoc.safeParse(doc(...many)).success).toBe(false);
    expect(boardDoc.safeParse(emptyBoard("p")).success).toBe(true);
  });

  it("lets learners add ink and notes but not pictures", () => {
    expect(learnerItem.safeParse(line("x", [0, 0], [1, 1])).success).toBe(true);
    expect(learnerItem.safeParse(image).success).toBe(false);
  });
});

describe("board messages", () => {
  it("reads the teacher's board, a hello and a learner's line", () => {
    const scene = { t: "scene", seq: 0, page: newPage("p1", "Page 1") };
    expect(parseMessage(boardMessage, JSON.stringify(scene))).toEqual(scene);
    const ops = { t: "ops", seq: 3, page: "p1", put: [line("x", [0, 0], [1, 1])], del: ["y"] };
    expect(parseMessage(boardMessage, JSON.stringify(ops))).toEqual(ops);
    expect(parseMessage(boardMessage, '{"t":"del","page":"p1","id":"x"}')).toEqual({
      t: "del",
      page: "p1",
      id: "x",
    });
    expect(parseMessage(boardMessage, '{"t":"hello"}')).toEqual({ t: "hello" });
    expect(
      parseMessage(
        boardMessage,
        JSON.stringify({ t: "add", page: "p1", item: line("x", [0, 0], [1, 1]) }),
      ),
    ).toMatchObject({ t: "add", page: "p1" });
  });

  it("reads a listening clip's cue, and drops a broken one", () => {
    const cue = { t: "cue", page: "p1", id: "a", playing: true, time: 12.5 };
    expect(parseMessage(boardMessage, JSON.stringify(cue))).toEqual(cue);
    expect(parseMessage(boardMessage, JSON.stringify({ ...cue, time: -1 }))).toBeNull();
    expect(parseMessage(boardMessage, JSON.stringify({ ...cue, playing: "yes" }))).toBeNull();
  });

  it("keeps covers and listening clips, and lets a learner send neither a clip", () => {
    const clip = {
      id: "a",
      kind: "audio",
      fileId: "00000000-0000-4000-8000-000000000001",
      name: "Unit 3 · track 2",
      x: 0,
      y: 0,
      w: 380,
      h: 112,
    };
    const cover = { ...line("c", [0, 0], [100, 40]), shape: "rect", fill: "solid", cover: "shut" };
    const page = { ...newPage("p1"), items: [clip, cover] };
    expect(boardDoc.safeParse({ v: 2, pages: [page] }).success).toBe(true);
    expect(
      boardDoc.safeParse({ v: 2, pages: [{ ...page, items: [{ ...clip, name: " " }] }] }).success,
    ).toBe(false);
    expect(learnerItem.safeParse(clip).success).toBe(false);
  });

  it("reads the teacher's laser dot, and drops a broken one", () => {
    expect(parseMessage(laserTrail, "[[1,2],[3,4]]")).toEqual([
      [1, 2],
      [3, 4],
    ]);
    expect(parseMessage(laserTrail, "[]")).toEqual([]);
    expect(parseMessage(laserTrail, '[[1,"x"]]')).toBeNull();
    expect(parseMessage(laserTrail, JSON.stringify(Array(61).fill([0, 0])))).toBeNull();
  });

  it("drops anything else", () => {
    expect(parseMessage(boardMessage, "not json")).toBeNull();
    expect(
      parseMessage(boardMessage, JSON.stringify({ t: "add", page: "p1", item: image })),
    ).toBeNull();
    expect(
      parseMessage(boardMessage, '{"t":"scene","seq":0,"scene":{"v":1,"frames":[],"items":[]}}'),
    ).toBeNull();
    // Learners' additions say which page they are for.
    expect(parseMessage(boardMessage, '{"t":"del","id":"x"}')).toBeNull();
    expect(parseMessage(boardMessage, '{"t":"del","id":"a b"}')).toBeNull();
    expect(parseMessage(viewBox, '{"x":0,"y":0,"w":0,"h":10}')).toBeNull();
    expect(parseMessage(viewBox, '{"x":0,"y":0,"w":5,"h":10}')).toEqual({
      x: 0,
      y: 0,
      w: 5,
      h: 10,
    });
  });
});

describe("layers", () => {
  const ids = (items: { id: string }[]) => items.map((i) => i.id);
  const a = line("a", [0, 0], [10, 10]),
    far = line("far", [500, 500], [510, 510]),
    b = line("b", [0, 10], [10, 0]),
    c = line("c", [5, 0], [5, 10]),
    pic = { ...image, id: "pic", x: 0, y: 0, w: 20, h: 20 };

  it("steps past the next thing it overlaps, not something elsewhere", () => {
    expect(ids(restack([a, far, b, c], ["a"], "forward"))).toEqual(["far", "b", "a", "c"]);
    expect(ids(restack([a, far, b, c], ["c"], "backward"))).toEqual(["a", "far", "c", "b"]);
    expect(ids(restack([a, far], ["a"], "forward"))).toEqual(["a", "far"]);
  });

  it("moves a group together, in its own order", () => {
    expect(ids(restack([a, b, c], ["a", "b"], "forward"))).toEqual(["c", "a", "b"]);
  });

  it("brings to the front or sends to the back", () => {
    expect(ids(restack([a, b, c], ["a"], "front"))).toEqual(["b", "c", "a"]);
    expect(ids(restack([a, b, c], ["b", "c"], "back"))).toEqual(["b", "c", "a"]);
  });

  it("lets a picture go over ink, and ink under a picture", () => {
    expect(ids(restack([pic, a], ["pic"], "forward"))).toEqual(["a", "pic"]);
    expect(ids(restack([pic, a], ["a"], "backward"))).toEqual(["a", "pic"]);
  });
});

describe("page paper", () => {
  it("saves a page's paper, and only the known kinds and colours", () => {
    const page = (paper: object) => ({ v: 2, pages: [{ ...newPage("p"), paper }] });
    expect(boardDoc.safeParse(page({ kind: "narrow", color: "yellow" })).success).toBe(true);
    expect(boardDoc.safeParse(page({ kind: "lined", color: "yellow" })).success).toBe(false);
    expect(boardDoc.safeParse(page({ kind: "dotted", color: "pink" })).success).toBe(false);
  });

  it("draws the pattern with the board's zoom, and fades it when it gets too fine", () => {
    const ruled = paperStyle({ kind: "wide", color: "white" }, 0.5, 10, 20);
    expect(ruled.backgroundSize).toBe("100% 40px");
    expect(ruled.backgroundPosition).toBe("10px 20px");
    expect(paperStyle({ kind: "dotted", color: "white" }, 0.2).backgroundImage).toBeUndefined();
    // Lines haze sooner than dots: at the usual zoom the dots stay, ruling far out goes.
    expect(paperStyle({ kind: "dotted", color: "white" }, 0.25).backgroundImage).toBeDefined();
    expect(paperStyle({ kind: "wide", color: "white" }, 0.1).backgroundImage).toBeUndefined();
    expect(paperStyle({ kind: "wide", color: "white" }, 0.15).backgroundImage).toBeDefined();
    expect(paperStyle({ kind: "blank", color: "black" }, 1)).toEqual({
      backgroundColor: "#1c1d22",
    });
  });

  it("shows navy ink white on black paper, and every other colour as it is", () => {
    expect(shownInk("#1b2540", { kind: "blank", color: "black" })).toBe("#ffffff");
    expect(shownInk("#1b2540", { kind: "blank", color: "yellow" })).toBe("#1b2540");
    expect(shownInk("#b42318", { kind: "blank", color: "black" })).toBe("#b42318");
  });
});

describe("sending only what changed", () => {
  const a = line("a", [0, 0], [1, 1]),
    b = line("b", [0, 0], [2, 2]),
    c = line("c", [0, 0], [3, 3]);

  it("sends new, changed and removed items, and the learner gets the same board", () => {
    const moved = transformAbout(b, [0, 0], 2, 0);
    const next = [a, moved, c].filter((i) => i.id !== "a");
    const ops = diffItems([a, b], next)!;
    expect(ops.put.map((i) => i.id)).toEqual(["b", "c"]);
    expect(ops.del).toEqual(["a"]);
    expect(applyOps([a, b], ops)).toEqual(next);
  });

  it("sends nothing for an unchanged board", () => {
    expect(diffItems([a, b], [a, b])).toEqual({ put: [], del: [] });
  });

  it("asks for the whole board when the order changed", () => {
    expect(diffItems([a, b], [b, a])).toBeNull();
  });
});

describe("undo and redo", () => {
  const a = line("a", [0, 0], [1, 1]),
    b = line("b", [0, 0], [2, 2]),
    mine = line("m", [5, 5], [6, 6]);

  it("takes back only the teacher's change, keeping a learner's ink added since", () => {
    const moved = transformAbout(a, [0, 0], 2, 0);
    const change = changeOf([a, b], [moved]);
    // A learner adds a line after the teacher's change.
    const now = [moved, mine];
    expect(revertChange(now, change)).toEqual([a, b, mine]);
    expect(applyChange([a, b, mine], change)).toEqual([moved, mine]);
  });

  it("takes back a frame move together with what moved on it", () => {
    const moved = frames.map((f, k) => (k === 0 ? { ...f, x: f.x + 50 } : f));
    const change = {
      ...changeOf([a], [moveBy(a, 50, 0)]),
      frames: { before: frames, after: moved },
    };
    expect(isEmpty(change)).toBe(false);
    expect(revertChange([moveBy(a, 50, 0)], change)).toEqual([a]);
    expect(isEmpty({ ...changeOf([a], [a]), frames: { before: frames, after: frames } })).toBe(
      false,
    );
    expect(isEmpty(changeOf([a], [a]))).toBe(true);
  });

  it("puts a deleted item back where it was", () => {
    const change = changeOf([a, b, mine], [a, mine]);
    expect(revertChange([a, mine], change).map((i) => i.id)).toEqual(["a", "b", "m"]);
  });

  it("takes back bringing forward, keeping a learner's ink added since", () => {
    const change = changeOf([a, b], restack([a, b], ["a"], "forward"));
    expect(isEmpty(change)).toBe(false);
    expect(revertChange([b, a, mine], change)).toEqual([a, b, mine]);
    expect(applyChange([a, b, mine], change)).toEqual([b, a, mine]);
  });
});

describe("the lasso", () => {
  const square: [number, number][] = [
    [0, 0],
    [10, 0],
    [10, 10],
    [0, 10],
  ];

  it("picks ink when most of its line is inside the loop", () => {
    expect(inLasso(line("in", [2, 2], [8, 8]), square)).toBe(true);
    expect(inLasso(line("half", [5, 5], [30, 5]), square)).toBe(false);
    expect(inLasso(line("out", [20, 20], [30, 30]), square)).toBe(false);
  });

  it("follows a moved item", () => {
    const outside = line("x", [20, 20], [28, 28]);
    expect(inLasso({ ...outside, tx: -18, ty: -18 }, square)).toBe(true);
  });

  it("picks a picture by its centre", () => {
    expect(inLasso({ ...image, w: 8, h: 8, x: 1, y: 1 }, square)).toBe(true);
    expect(inLasso(image, square)).toBe(false);
  });
});

describe("the eraser", () => {
  const pen = (pts: [number, number][]): BoardItem => ({
    id: "s",
    kind: "stroke",
    pts,
    color: "#1b2540",
    size: 2,
    op: 1,
  });
  let n = 0;
  const id = () => `n${++n}`;

  it("cuts a line in two where it passes", () => {
    const pieces = eraseAt(
      pen([
        [0, 0],
        [100, 0],
      ]),
      [50, 0],
      5,
      id,
    )!;
    expect(pieces).toHaveLength(2);
    const ends = pieces.map((piece) => (piece.kind === "stroke" ? piece.pts : []));
    expect(ends[0][0]).toEqual([0, 0]);
    expect(ends[1].at(-1)).toEqual([100, 0]);
  });

  it("leaves a line alone away from it, and takes a shape whole", () => {
    expect(
      eraseAt(
        pen([
          [0, 0],
          [100, 0],
        ]),
        [50, 40],
        5,
        id,
      ),
    ).toBeNull();
    expect(eraseAt(line("x", [0, 0], [100, 0]), [50, 0], 5, id)).toEqual([]);
  });

  it("keeps the pieces of a moved, scaled and turned line where they were", () => {
    const s = transformAbout(
      moveBy(
        pen([
          [0, 0],
          [100, 0],
          [100, 60],
        ]),
        30,
        20,
      ),
      [0, 0],
      2,
      0.7,
    );
    const hit = placed(s, [50, 0]);
    const pieces = eraseAt(s, hit, 4, id)!;
    expect(pieces).toHaveLength(2);
    const last = pieces[1];
    if (last.kind !== "stroke") throw new Error("stroke");
    const end = placed(last, last.pts.at(-1)!);
    const want = placed(s, [100, 60]);
    near(end[0], want[0]);
    near(end[1], want[1]);
  });
});

describe("board PDF", () => {
  it("shows one drawing on a page for each view, with a table that finds every object", async () => {
    const pdf = new PdfFile();
    const drawing = new PdfDrawing();
    drawing.path("M0 0 L 10 10", { stroke: "#ff0000", width: 2, alpha: 0.4 });
    drawing.image(pdf.jpeg(new Uint8Array([0xff, 0xd8, 0x00, 0xff, 0xd9]), 4, 3), {
      x: 0,
      y: 0,
      w: 4,
      h: 3,
    });
    await pdf.show(drawing, [
      { x: 0, y: 0, w: 400, h: 300 },
      { x: 0, y: 0, w: 4000, h: 1000 },
      { x: 0, y: 0, w: 100_000, h: 10 },
    ]);
    const text = new TextDecoder("latin1").decode(pdf.bytes());
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text.endsWith("%%EOF\n")).toBe(true);
    expect(text).toContain("/Count 3");
    expect(text).toContain("/ca 0.4");
    // A small board fills an A4 page; a big one gets a bigger page, up to what readers open.
    expect(text).toContain("/MediaBox [0 0 842 631.5]");
    expect(text).toContain("/MediaBox [0 0 2000 500]");
    expect(text).toContain("/MediaBox [0 0 14400 1.44]");
    const xref = Number(/startxref\n(\d+)/.exec(text)![1]);
    const rows = text.slice(xref).split("\n").slice(3, -6);
    expect(rows.length).toBe(Number(/\/Size (\d+)/.exec(text)![1]) - 1);
    rows.forEach((row, k) => {
      const at = Number(row.slice(0, 10));
      expect(text.slice(at, at + `${k + 1} 0 obj`.length)).toBe(`${k + 1} 0 obj`);
    });
  });

  it("turns the board's paths into PDF lines and curves", () => {
    expect(pdfPath("M0 0 H 10 V -5 L 1.5 2 Z")).toBe("0 0 m 10 0 l 10 -5 l 1.5 2 l h");
    expect(pdfPath("M0 0 Q 3 3 6 0")).toBe("0 0 m 2 2 4 2 6 0 c");
    // A half circle over the top: two quarter curves, through its highest point.
    const half = pdfPath("M0 0 A 10 10 0 0 1 20 0").split(" c").slice(0, 2);
    expect(half[0].endsWith(" 10 -10")).toBe(true);
    expect(half[1].endsWith(" 20 0")).toBe(true);
  });
});

describe("text styles", () => {
  const plain = { id: "t", kind: "note" as const, sticky: false, x: 0, y: 0, text: "Hello" };
  const styled = { ...plain, style: DEFAULT_TEXT };

  it("keeps the old look of a note made before styles", () => {
    expect(noteWidth(plain)).toBe(120);
    expect(noteHeight(plain)).toBe(48);
    expect(noteHeight({ ...plain, sticky: true })).toBe(200);
    expect(styleOf(plain)).toEqual(DEFAULT_TEXT);
  });

  it("makes new text and sticky notes the same size on screen at any zoom", () => {
    for (const zoom of [0.08, 0.25, 1, 4]) {
      const style = onBoard(DEFAULT_TEXT, zoom);
      expect(style.size * zoom).toBeCloseTo(34);
      const sticky = { ...plain, sticky: true, unit: 1 / zoom, style };
      expect(noteItem.safeParse(sticky).success).toBe(true);
      expect(noteWidth(sticky) * zoom).toBeCloseTo(260);
      expect(noteHeight(sticky) * zoom).toBeCloseTo(200);
      expect(padOf(sticky) * zoom).toBeCloseTo(20);
    }
  });

  it("runs text the way its first letter does", () => {
    expect(directionOf("سلام hello")).toBe("rtl");
    expect(directionOf("1. hello سلام")).toBe("ltr");
    expect(directionOf("12 ?")).toBeNull();
  });

  it("puts left, middle and right where they say, and an unset text by its language", () => {
    const side = (align: (typeof DEFAULT_TEXT)["align"], rtl: boolean) =>
      sideOf({ ...DEFAULT_TEXT, align }, rtl);
    for (const rtl of [true, false]) {
      expect(side("left", rtl)).toBe("left");
      expect(side("center", rtl)).toBe("center");
      expect(side("right", rtl)).toBe("right");
    }
    expect([side("start", true), side("start", false)]).toEqual(["right", "left"]);
    expect([side("end", true), side("end", false)]).toEqual(["left", "right"]);
  });

  it("grows a styled box with its longest line, one line height per line", () => {
    const two = { ...styled, text: "Hi\nHello there" };
    expect(noteWidth(two)).toBeGreaterThan(noteWidth({ ...styled, text: "Hello" }));
    expect(noteHeight(two)).toBeCloseTo(2 * 34 * 1.4);
  });

  it("wraps inside a set width", () => {
    const long = { ...styled, text: "word ".repeat(40).trim(), w: 300 };
    expect(noteWidth(long)).toBe(300);
    expect(noteHeight(long)).toBeGreaterThan(3 * 34 * 1.4);
  });

  it("accepts a style and refuses a size out of range", () => {
    expect(noteItem.safeParse(styled).success).toBe(true);
    expect(noteItem.safeParse({ ...styled, style: { ...DEFAULT_TEXT, size: 5000 } }).success).toBe(
      false,
    );
    expect(
      noteItem.safeParse({ ...styled, style: { ...DEFAULT_TEXT, font: "comic" } }).success,
    ).toBe(false);
  });
});

describe("shapes", () => {
  const shape = (kind: (typeof SHAPES)[number], extra = {}) =>
    ({
      id: kind,
      kind: "shape",
      shape: kind,
      a: [0, 0],
      b: [100, 60],
      color: "#1b2540",
      size: 4,
      ...extra,
    }) as Extract<BoardItem, { kind: "shape" }>;

  it("every shape is a path, and its line can be erased and picked", () => {
    for (const k of SHAPES) {
      const s = shape(k);
      expect(pathOf(s)).toMatch(/^M/);
      // The top-left corner area is on the line of the boxes, never of the star or the diamond.
      expect(inkNear(s, [0, 0], 3)).toBe(
        k === "rect" || k === "line" || k === "arrow" || k === "arrows" || k === "bubble",
      );
      expect(
        inLasso(s, [
          [-10, -10],
          [110, -10],
          [110, 70],
          [-10, 70],
        ]),
      ).toBe(true);
    }
  });

  it("closes the shapes that have an inside", () => {
    expect(SHAPES.filter(isClosed)).toEqual([
      "rect",
      "round",
      "ellipse",
      "triangle",
      "diamond",
      "star",
      "bubble",
    ]);
    expect(pathOf(shape("star"))).toMatch(/Z$/);
  });

  it("draws an arrow's heads apart, one for an arrow and two for a double arrow", () => {
    expect(headOf(shape("line"))).toBe("");
    expect(headOf(shape("arrow")).match(/M/g)).toHaveLength(1);
    expect(headOf(shape("arrows")).match(/M/g)).toHaveLength(2);
    expect(pathOf(shape("arrow"))).not.toContain(headOf(shape("arrow")));
  });

  it("dashes grow with the line's width; solid has none", () => {
    expect(dashOf(shape("rect"))).toBeNull();
    expect(dashOf(shape("rect", { dash: "solid" }))).toBeNull();
    expect(dashOf(shape("rect", { dash: "dashed" }))).toEqual([12, 10]);
    expect(dashOf(shape("rect", { dash: "dotted" }))?.[0]).toBe(0);
  });

  it("keeps shapes saved before fills and dashes, and refuses unknown looks", () => {
    expect(shapeItem.safeParse(shape("rect")).success).toBe(true);
    expect(shapeItem.safeParse(shape("star", { fill: "light", dash: "dotted" })).success).toBe(
      true,
    );
    expect(shapeItem.safeParse(shape("rect", { fill: "striped" })).success).toBe(false);
    expect(learnerItem.safeParse(shape("bubble", { fill: "solid" })).success).toBe(true);
  });
});

describe("the eraser between two points", () => {
  let n = 0;
  const id = () => `n${n++}`;
  const ink = (key: string, y: number): BoardItem => ({
    id: key,
    kind: "stroke",
    pts: Array.from({ length: 21 }, (_, k): [number, number] => [k * 10, y]),
    color: "#1b2540",
    size: 2,
    op: 1,
  });

  it("rubs out every line a quick stroke crosses, and keeps the rest as they were", () => {
    const rows = [0, 50, 100, 400].map((y) => ink(`r${y}`, y));
    const left = eraseAlong(rows, [100, -30], [100, 130], 8, id)!;
    expect(left.filter((i) => i.id.startsWith("n"))).toHaveLength(6);
    expect(left.at(-1)).toBe(rows[3]);
  });

  it("is null when nothing was touched or may be touched", () => {
    const row = ink("r", 0);
    expect(eraseAlong([row], [100, 40], [200, 40], 8, id)).toBeNull();
    expect(eraseAlong([row], [100, -10], [100, 10], 8, id, () => false)).toBeNull();
  });
});
