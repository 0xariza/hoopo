import { describe, expect, it } from "vitest";
import {
  bbox,
  fitBox,
  freeSpot,
  inkNear,
  inPolygon,
  transformAbout,
  visibleBox,
  withAttached,
  zoomAt,
} from "../board/geometry";
import { boardMessage, parseMessage, viewBox } from "../board/live";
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
    expect(parseMessage(boardMessage, JSON.stringify({ t: "scene", scene: emptyScene() }))).toEqual(
      {
        t: "scene",
        scene: emptyScene(),
      },
    );
    expect(parseMessage(boardMessage, '{"t":"hello"}')).toEqual({ t: "hello" });
    expect(
      parseMessage(boardMessage, JSON.stringify({ t: "add", item: line("x", [0, 0], [1, 1]) })),
    ).toMatchObject({ t: "add" });
  });

  it("drops anything else", () => {
    expect(parseMessage(boardMessage, "not json")).toBeNull();
    expect(parseMessage(boardMessage, JSON.stringify({ t: "add", item: image }))).toBeNull();
    expect(parseMessage(viewBox, '{"x":0,"y":0,"w":0,"h":10}')).toBeNull();
    expect(parseMessage(viewBox, '{"x":0,"y":0,"w":5,"h":10}')).toEqual({
      x: 0,
      y: 0,
      w: 5,
      h: 10,
    });
  });
});
