import { describe, expect, it } from "vitest";
import {
  bbox,
  eraseAt,
  placed,
  fitBox,
  freeSpot,
  inkNear,
  inLasso,
  inPolygon,
  moveBy,
  transformAbout,
  visibleBox,
  withAttached,
  zoomAt,
} from "../board/geometry";
import { applyChange, changeOf, isEmpty, revertChange } from "../board/history";
import {
  applyOps,
  boardMessage,
  diffItems,
  laserTrail,
  parseMessage,
  viewBox,
} from "../board/live";
import { boardScene, emptyScene, learnerItem, lessonFrames, type BoardItem } from "../board/scene";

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

  it("puts new things right of everything", () => {
    const spot = freeSpot([image], lessonFrames(["a", "b", "c", "d", "e"]), 640, 820, 500);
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
});

describe("board scene", () => {
  it("accepts the lesson template and real items", () => {
    const scene = { ...emptyScene(lessonFrames(["1", "2", "3", "4", "5"])), items: [image] };
    expect(boardScene.safeParse(scene).success).toBe(true);
  });

  it("refuses broken or oversized content", () => {
    expect(boardScene.safeParse({ v: 1, frames: [], items: [{ ...image, w: -1 }] }).success).toBe(
      false,
    );
    expect(
      boardScene.safeParse({
        v: 1,
        frames: [],
        items: [{ ...line("x", [0, 0], [1, 1]), color: "red" }],
      }).success,
    ).toBe(false);
    expect(boardScene.safeParse({ v: 2, frames: [], items: [] }).success).toBe(false);
  });

  it("lets learners add ink and notes but not pictures", () => {
    expect(learnerItem.safeParse(line("x", [0, 0], [1, 1])).success).toBe(true);
    expect(learnerItem.safeParse(image).success).toBe(false);
  });
});

describe("board messages", () => {
  it("reads the teacher's board, a hello and a learner's line", () => {
    const scene = { t: "scene", seq: 0, scene: emptyScene() };
    expect(parseMessage(boardMessage, JSON.stringify(scene))).toEqual(scene);
    const ops = { t: "ops", seq: 3, put: [line("x", [0, 0], [1, 1])], del: ["y"] };
    expect(parseMessage(boardMessage, JSON.stringify(ops))).toEqual(ops);
    expect(parseMessage(boardMessage, '{"t":"del","id":"x"}')).toEqual({ t: "del", id: "x" });
    expect(parseMessage(boardMessage, '{"t":"hello"}')).toEqual({ t: "hello" });
    expect(
      parseMessage(boardMessage, JSON.stringify({ t: "add", item: line("x", [0, 0], [1, 1]) })),
    ).toMatchObject({ t: "add" });
  });

  it("reads the teacher's laser trail, and drops a broken one", () => {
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
    expect(parseMessage(boardMessage, JSON.stringify({ t: "add", item: image }))).toBeNull();
    expect(
      parseMessage(boardMessage, '{"t":"scene","scene":{"v":1,"frames":[],"items":[]}}'),
    ).toBeNull();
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
    const frames = lessonFrames(["a", "b", "c", "d", "e"]);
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
