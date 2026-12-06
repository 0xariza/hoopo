"use client";

import {
  BookOpen,
  Circle,
  Copy,
  Eraser,
  FileText,
  Hand,
  Highlighter,
  ImagePlus,
  Lasso,
  ListOrdered,
  Maximize,
  Minus,
  MousePointer2,
  MoveUpRight,
  Pen,
  PencilLine,
  Plus,
  Redo2,
  Shapes,
  Square,
  StickyNote,
  Trash2,
  Type,
  Undo2,
  Wand,
  type LucideIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { useBoxSize } from "@/components/classroom/hooks";
import {
  bbox,
  centerOf,
  clampZoom,
  eraseAt,
  cssTransform,
  fitBox,
  freeSpot,
  inkNear,
  inLasso,
  inPolygon,
  moveBy,
  noteHeight,
  noteWidth,
  pathOf,
  pointAbout,
  svgTransform,
  transformAbout,
  union,
  visibleBox,
  withAttached,
  zoomAt,
  type Box,
  type Camera,
} from "@/lib/board/geometry";
import { applyChange, changeOf, isEmpty, revertChange, type Change } from "@/lib/board/history";
import {
  HIGHLIGHTER,
  INKS,
  NOTE_FILLS,
  SHAPES,
  type BoardItem,
  type Point,
  type Frame,
  type Scene,
  type Shape,
} from "@/lib/board/scene";
import {
  ERASER_CURSOR,
  HIGHLIGHTER_CURSOR,
  LASSO_CURSOR,
  STICKY_CURSOR,
  penCursor,
} from "./cursors";
import { PdfDialog } from "./pdf-dialog";

type Tool =
  | "select"
  | "lasso"
  | "hand"
  | "pen"
  | "highlighter"
  | "eraser"
  | "laser"
  | Shape
  | "sticky"
  | "text";
/** all: the teacher; ink: a learner allowed to write (adds only); none: look only. */
export type BoardAccess = "all" | "ink" | "none";

type Drag =
  | { mode: "pan"; start: Point; cam0: Camera }
  | { mode: "pinch"; d0: number; mid0: Point; cam0: Camera }
  | { mode: "draw" }
  | { mode: "laser" }
  | { mode: "lasso" }
  | { mode: "erase"; before: BoardItem[] }
  | { mode: "move"; ids: string[]; start: Point; before: BoardItem[]; loop0: Point[] | null }
  /** A lesson frame dragged by its title (what sits on it comes along), or by its corner. */
  | { mode: "frame"; k: number; start: Point; ids: string[]; before: BoardItem[] }
  | { mode: "frameSize"; k: number; start: Point }
  | {
      mode: "scale" | "rotate";
      ids: string[];
      c: Point;
      r0: number;
      a0: number;
      before: BoardItem[];
      loop0: Point[] | null;
    };

const INK_NAMES = ["navy", "red", "teal", "cinnamon"] as const;
const SHAPE_ICONS: Record<Shape, LucideIcon> = {
  line: Minus,
  arrow: MoveUpRight,
  rect: Square,
  ellipse: Circle,
};
const KEYS: Record<string, Tool> = {
  v: "select",
  l: "lasso",
  h: "hand",
  p: "pen",
  e: "eraser",
  k: "laser",
  t: "text",
};
const newId = () => crypto.randomUUID();
/** How often the laser dot goes out to the class while it moves, and while it stands still. */
const LASER_SEND_MS = 66;
const LASER_KEEP_MS = 1000;
const isInk = (t: Tool) => t === "pen" || (SHAPES as readonly string[]).includes(t);

/**
 * The endless class board (design: canvas “Hoopo — Whiteboard”). Pan with a drag or the wheel,
 * zoom with a pinch or Ctrl+wheel. The teacher has every tool; a learner who may write can add
 * ink, shapes and notes; otherwise it only shows.
 */
export function Board({
  scene,
  access,
  onChange,
  onAdd,
  onRemove,
  upload,
  follow,
  onView,
  onLaser,
  laser,
  children,
  className = "",
}: {
  scene: Scene;
  access: BoardAccess;
  /** access "all": the board after each change. */
  onChange?: (scene: Scene) => void;
  /** access "ink": each item the learner adds. */
  onAdd?: (item: BoardItem) => void;
  /** access "ink": the learner takes back one of their own items. */
  onRemove?: (id: string) => void;
  /** The teacher's page upload: the stored file's id, or null when it failed. */
  upload?: (image: Blob, name: string) => Promise<string | null>;
  /** A world box to keep in view (a learner following the teacher). */
  follow?: Box | null;
  /** The world box in view, as it changes (the teacher, for followers). */
  onView?: (box: Box) => void;
  /** The teacher's laser dot as it moves ([point], or [] when it goes), never saved. */
  onLaser?: (dot: Point[]) => void;
  /** The teacher's laser dot, shown to learners. */
  laser?: Point[] | null;
  /** More controls for the top bar. */
  children?: ReactNode;
  className?: string;
}) {
  const t = useTranslations("Board");
  const viewport = useRef<HTMLDivElement | null>(null);
  const [setBox, size] = useBoxSize<HTMLDivElement>();
  const [cam, setCam] = useState<Camera>({ x: 0, y: 0, z: 0.25 });
  const [animate, setAnimate] = useState(false);
  const [tool, setTool] = useState<Tool>(access === "none" ? "hand" : "pen");
  const [color, setColor] = useState<string>(INKS[1]);
  const [sel, setSel] = useState<string[]>([]);
  const [draft, setDraft] = useState<BoardItem | null>(null);
  const [lasso, setLasso] = useState<Point[] | null>(null);
  // The lasso loop stays drawn around what it picked and travels with it, as in note apps.
  const [loop, setLoop] = useState<Point[] | null>(null);
  const [working, setWorking] = useState<BoardItem[] | null>(null);
  // Lesson frames: the one picked (by its title), the frames while one is dragged, the one renamed.
  const [frameSel, setFrameSel] = useState<number | null>(null);
  const [workingFrames, setWorkingFrames] = useState<Frame[] | null>(null);
  const [renaming, setRenaming] = useState<number | null>(null);
  // A learner's additions show at once, until the teacher's board comes back with them.
  const [mine, setMine] = useState<BoardItem[]>([]);
  // A learner's own items, newest last (their undo), and the ones they took back.
  const [own, setOwn] = useState<string[]>([]);
  const [gone, setGone] = useState<string[]>([]);
  // The teacher's own changes only, so undo never takes away what learners added since.
  const [undo, setUndo] = useState<Change[]>([]);
  const [redo, setRedo] = useState<Change[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  // A note just made: its placeholder text is selected, so typing replaces it.
  const [fresh, setFresh] = useState<string | null>(null);
  const [menu, setMenu] = useState<"shapes" | "add" | "plan" | null>(null);
  const [pdf, setPdf] = useState<File | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const drag = useRef<Drag | null>(null);
  const pointers = useRef(new Map<number, Point>());
  // The laser: one glowing dot, as in note apps, never part of the board. It goes out to the
  // class at most LASER_SEND_MS apart (the last place always arrives), and again every
  // LASER_KEEP_MS while it stands still, so learners know it is still there.
  const [dot, setDot] = useState<Point | null>(null);
  const laserLast = useRef<Point | null>(null);
  const laserSent = useRef(0);
  const laserTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const flushLaser = useCallback(() => {
    laserTimer.current = undefined;
    laserSent.current = performance.now();
    const q = laserLast.current;
    // Whole world units are plenty, and keep the message small.
    onLaser?.(q ? [[Math.round(q[0]), Math.round(q[1])]] : []);
  }, [onLaser]);
  const shareLaser = (p: Point | null) => {
    laserLast.current = p;
    if (!onLaser) return;
    if (!p) {
      clearTimeout(laserTimer.current);
      return flushLaser();
    }
    if (laserTimer.current) return;
    const wait = LASER_SEND_MS - (performance.now() - laserSent.current);
    if (wait <= 0) flushLaser();
    else laserTimer.current = setTimeout(flushLaser, wait);
  };
  const pointLaser = (w: Point) => {
    setDot(w);
    shareLaser(w);
  };
  const hideLaser = () => {
    if (!laserLast.current) return;
    setDot(null);
    shareLaser(null);
  };
  const showing = dot !== null;
  useEffect(() => {
    if (!showing || !onLaser) return;
    const id = setInterval(flushLaser, LASER_KEEP_MS);
    return () => clearInterval(id);
  }, [showing, onLaser, flushLaser]);
  useEffect(() => () => clearTimeout(laserTimer.current), []);

  const known = new Set(scene.items.map((i) => i.id));
  const pending = mine.filter((i) => !known.has(i.id));
  const shown = pending.length ? [...scene.items, ...pending] : scene.items;
  const items = working ?? (gone.length ? shown.filter((i) => !gone.includes(i.id)) : shown);
  const all = draft ? [...items, draft] : items;
  const frames = workingFrames ?? scene.frames;
  const tools: Tool[] =
    access === "all"
      ? ["select", "lasso", "hand", "pen", "highlighter", "eraser", "laser"]
      : access === "ink"
        ? ["hand", "pen", "highlighter", "eraser"]
        : [];

  const say = (text: string) => {
    setNotice(text);
    setTimeout(() => setNotice((n) => (n === text ? null : n)), 2500);
  };

  // ---- camera ----
  const moveCam = (next: Camera, anim = false) => {
    setAnimate(anim);
    setCam(next);
  };
  const toWorld = useCallback(
    (p: Point): Point => [(p[0] - cam.x) / cam.z, (p[1] - cam.y) / cam.z],
    [cam],
  );
  const goTo = (box: Box) => moveCam(fitBox(box, size.width, size.height), true);
  const fitAll = () => {
    const box = union([
      ...scene.frames.map((f) => ({ x: f.x, y: f.y - 80, w: f.w, h: f.h + 80 })),
      ...items.map(bbox),
    ]);
    if (box) goTo(box);
  };
  const ready = size.width > 0;
  // Adjusted while rendering (not in an effect): fit the board once, then follow the teacher.
  const [fitted, setFitted] = useState(false);
  const [followed, setFollowed] = useState<{ box: Box; w: number; h: number } | null>(null);
  if (ready && follow) {
    if (followed?.box !== follow || followed.w !== size.width || followed.h !== size.height) {
      setFollowed({ box: follow, w: size.width, h: size.height });
      setAnimate(true);
      setCam(fitBox(follow, size.width, size.height, 0));
    }
  } else if (ready && !fitted) {
    setFitted(true);
    const box = union([
      ...scene.frames.map((f) => ({ x: f.x, y: f.y - 80, w: f.w, h: f.h + 80 })),
      ...scene.items.map(bbox),
    ]);
    if (box) setCam(fitBox(box, size.width, size.height));
  }
  // The view goes out at most ten times a second.
  const lastView = useRef(0);
  useEffect(() => {
    if (!onView || !ready) return;
    const send = () => {
      lastView.current = Date.now();
      onView(visibleBox(cam, size.width, size.height));
    };
    const wait = 100 - (Date.now() - lastView.current);
    if (wait <= 0) return send();
    const id = setTimeout(send, wait);
    return () => clearTimeout(id);
  }, [cam, size, ready, onView]);

  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      setAnimate(false);
      if (e.ctrlKey || e.metaKey)
        setCam((c) =>
          zoomAt(c, [e.clientX - r.left, e.clientY - r.top], Math.exp(-e.deltaY * 0.01)),
        );
      else setCam((c) => ({ ...c, x: c.x - e.deltaX, y: c.y - e.deltaY }));
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);

  // ---- changes ----
  /**
   * `next` is the board made from `base` (the items when a drag began). Only that change goes on
   * the board as it is now, so a learner's line that came in meanwhile stays.
   */
  const commit = (next: BoardItem[], base: BoardItem[] = items, nextFrames?: Frame[]) => {
    if (access === "all") {
      const change: Change = changeOf(base, next);
      if (nextFrames && nextFrames !== scene.frames)
        change.frames = { before: scene.frames, after: nextFrames };
      if (isEmpty(change)) return;
      setUndo((u) => [...u.slice(-49), change]);
      setRedo([]);
      onChange?.({
        ...scene,
        frames: change.frames?.after ?? scene.frames,
        items: applyChange(scene.items, change),
      });
    } else if (access === "ink") {
      const added = next.filter((i) => !base.some((j) => j.id === i.id));
      // Only their own marks can go (the eraser checks that too).
      const removed = base
        .filter((i) => own.includes(i.id) && !next.some((j) => j.id === i.id))
        .map((i) => i.id);
      removed.forEach((id) => onRemove?.(id));
      added.forEach((i) => onAdd?.(i));
      setMine((m) => [...m.filter((i) => !known.has(i.id)), ...added]);
      setGone((g) => [...g, ...removed]);
      setOwn((o) => [
        ...o.filter((id) => !removed.includes(id)).slice(-49),
        ...added.map((i) => i.id),
      ]);
    }
  };
  const doUndo = () => {
    if (access === "ink") {
      const id = own.at(-1);
      if (!id) return;
      setOwn(own.slice(0, -1));
      setGone((g) => [...g, id]);
      onRemove?.(id);
      return;
    }
    const change = undo.at(-1);
    if (!change) return;
    setUndo(undo.slice(0, -1));
    setRedo([...redo, change]);
    setSel([]);
    setFrameSel(null);
    onChange?.({
      ...scene,
      frames: change.frames?.before ?? scene.frames,
      items: revertChange(scene.items, change),
    });
  };
  const doRedo = () => {
    const change = redo.at(-1);
    if (!change) return;
    setRedo(redo.slice(0, -1));
    setUndo([...undo, change]);
    setSel([]);
    setFrameSel(null);
    onChange?.({
      ...scene,
      frames: change.frames?.after ?? scene.frames,
      items: applyChange(scene.items, change),
    });
  };
  const removeSel = () => {
    if (!sel.length) return;
    commit(items.filter((i) => !sel.includes(i.id)));
    setSel([]);
  };
  const duplicate = () => {
    const copies = items
      .filter((i) => sel.includes(i.id))
      .map((i) => moveBy({ ...i, id: newId() }, 40 / cam.z, 40 / cam.z));
    commit([...items, ...copies]);
    setSel(copies.map((c) => c.id));
  };
  const renameFrame = (k: number, name: string) => {
    setRenaming(null);
    const clean = name.trim().slice(0, 60);
    if (!clean || clean === scene.frames[k]?.name) return;
    commit(
      items,
      items,
      scene.frames.map((f, j) => (j === k ? { ...f, name: clean } : f)),
    );
  };
  const pickTool = (next: Tool) => {
    if (next !== "laser") hideLaser();
    setTool(next);
    setFrameSel(null);
    if (next !== "select") setSel([]);
    setLoop(null);
    setMenu(null);
  };

  useEffect(() => {
    if (access === "none") return;
    const key = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey && access === "all") doRedo();
        else doUndo();
      } else if (access === "all" && (e.key === "Delete" || e.key === "Backspace") && sel.length) {
        e.preventDefault();
        removeSel();
      } else if (e.key === "Escape") {
        setSel([]);
        setMenu(null);
      } else if (!mod && !e.altKey) {
        const next = KEYS[e.key.toLowerCase()];
        if (next && (tools.includes(next) || (access === "all" && next === "text"))) pickTool(next);
      }
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  });

  // ---- pointer input ----
  const local = (e: { clientX: number; clientY: number }): Point => {
    const r = viewport.current!.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const selBox = () => union(items.filter((i) => sel.includes(i.id)).map(bbox));
  const shownLoop = tool === "lasso" && sel.length && loop ? loop : null;
  const hitAt = (target: Element, w: Point) => {
    const el = target.closest("[data-id]");
    const id = el?.getAttribute("data-id");
    // Thin ink is hard to hit exactly: anything within a finger's width counts.
    return (
      items.find((i) => i.id === id) ?? [...items].reverse().find((i) => inkNear(i, w, 10 / cam.z))
    );
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if ((e.target as Element).closest("[data-ui]") || e.button === 2) return;
    // Inside the note being typed in: leave the press to the text (caret, selecting words).
    const note = (e.target as Element).closest("[data-note]")?.getAttribute("data-id");
    if (editing && note === editing) return;
    if (document.activeElement instanceof HTMLElement && document.activeElement.isContentEditable)
      document.activeElement.blur();
    if (editing) setEditing(null);
    setMenu(null);
    pointers.current.set(e.pointerId, local(e));
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // The pointer is already gone: carry on without capture.
    }
    if (pointers.current.size === 2) {
      // Two fingers zoom and pan; they never draw.
      const [a, b] = [...pointers.current.values()];
      setDraft(null);
      setWorking(null);
      drag.current = {
        mode: "pinch",
        d0: Math.hypot(a[0] - b[0], a[1] - b[1]),
        mid0: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
        cam0: cam,
      };
      return;
    }
    const p = local(e),
      w = toWorld(p);
    // A lesson frame: its title moves it (with what sits on it), its corner resizes it.
    const frameEl = (e.target as Element).closest("[data-frame]");
    if (frameEl && access === "all") {
      const k = Number(frameEl.getAttribute("data-frame"));
      const f = scene.frames[k];
      if (!f) return;
      setSel([]);
      setLoop(null);
      setFrameSel(k);
      if (frameEl.hasAttribute("data-frame-size")) {
        drag.current = { mode: "frameSize", k, start: w };
      } else {
        const on = items
          .filter((i) => {
            const [cx, cy] = centerOf(bbox(i));
            return cx >= f.x && cx <= f.x + f.w && cy >= f.y && cy <= f.y + f.h;
          })
          .map((i) => i.id);
        drag.current = { mode: "frame", k, start: w, ids: on, before: items };
      }
      return;
    }
    setFrameSel(null);
    const handle = (e.target as Element).closest("[data-h]")?.getAttribute("data-h");
    if (handle && access === "all") {
      const ids = withAttached(items, sel);
      if (handle === "box") {
        drag.current = { mode: "move", ids, start: w, before: items, loop0: shownLoop };
      } else {
        const b = selBox()!,
          c = centerOf(b);
        const corner: Point =
          handle === "nw"
            ? [b.x, b.y]
            : handle === "ne"
              ? [b.x + b.w, b.y]
              : handle === "se"
                ? [b.x + b.w, b.y + b.h]
                : handle === "sw"
                  ? [b.x, b.y + b.h]
                  : w;
        drag.current = {
          mode: handle === "rot" ? "rotate" : "scale",
          ids,
          c,
          r0: Math.max(1, Math.hypot(corner[0] - c[0], corner[1] - c[1])),
          a0: Math.atan2(w[1] - c[1], w[0] - c[0]),
          before: items,
          loop0: shownLoop,
        };
      }
      return;
    }
    const hit = tool === "select" ? hitAt(e.target as Element, w) : undefined;
    if (e.button === 1 || tool === "hand" || (tool === "select" && !hit)) {
      drag.current = { mode: "pan", start: p, cam0: cam };
      if (tool === "select") setSel([]);
      return;
    }
    if (tool === "select" && hit) {
      const next = sel.includes(hit.id) ? sel : e.shiftKey ? [...sel, hit.id] : [hit.id];
      setSel(next);
      drag.current = {
        mode: "move",
        ids: withAttached(items, next),
        start: w,
        before: items,
        loop0: null,
      };
      return;
    }
    if (tool === "laser") {
      drag.current = { mode: "laser" };
      pointLaser(w);
      return;
    }
    if (tool === "eraser") {
      drag.current = { mode: "erase", before: items };
      erase(items, w, items);
      return;
    }
    if (tool === "lasso" && shownLoop && inPolygon(w, shownLoop)) {
      // Anywhere inside the loop picks the things up, as in note apps.
      drag.current = {
        mode: "move",
        ids: withAttached(items, sel),
        start: w,
        before: items,
        loop0: shownLoop,
      };
      return;
    }
    if (tool === "lasso") {
      // Outside the picked things: drop them and draw a new loop.
      drag.current = { mode: "lasso" };
      setSel([]);
      setLoop(null);
      setLasso([w]);
      return;
    }
    setSel([]);
    if (tool === "pen" || tool === "highlighter") {
      const hl = tool === "highlighter";
      setDraft({
        id: newId(),
        kind: "stroke",
        pts: [w],
        color: hl ? HIGHLIGHTER : color,
        size: (hl ? 22 : 4) / cam.z,
        op: hl ? 0.45 : 1,
      });
      drag.current = { mode: "draw" };
    } else if (isInk(tool)) {
      setDraft({
        id: newId(),
        kind: "shape",
        shape: tool as Shape,
        a: w,
        b: w,
        color,
        size: 4 / cam.z,
      });
      drag.current = { mode: "draw" };
    } else if (tool === "sticky" || tool === "text") {
      const sticky = tool === "sticky",
        id = newId();
      const note: BoardItem = {
        id,
        kind: "note",
        sticky,
        x: w[0] - (sticky ? 130 : 10),
        y: w[1] - (sticky ? 100 : 24),
        text: sticky ? t("newNote") : t("newText"),
        fill: NOTE_FILLS[items.length % NOTE_FILLS.length],
      };
      commit([...items, note]);
      if (access === "all") {
        setTool("select");
        setSel([id]);
        setEditing(id);
        setFresh(id);
      }
    }
  };

  /** Rubs out what is under the eraser; a learner only rubs out their own marks. */
  const erase = (from: BoardItem[], w: Point, before: BoardItem[]) => {
    let changed = false;
    const left = from.flatMap((i) => {
      if (access === "ink" && !own.includes(i.id) && before.some((j) => j.id === i.id)) return [i];
      const out = eraseAt(i, w, 14 / cam.z, newId);
      if (!out) return [i];
      changed = true;
      return out;
    });
    if (changed) setWorking(left);
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, local(e));
    const d = drag.current;
    // A mouse shows the laser without pressing; a finger or pen draws it while pressed.
    if (tool === "laser" && (d?.mode === "laser" || (!d && e.pointerType === "mouse"))) {
      pointLaser(toWorld(local(e)));
      return;
    }
    if (!d) return;
    const p = local(e),
      w = toWorld(p);
    if (d.mode === "pinch") {
      const [a, b] = [...pointers.current.values()];
      if (!b) return;
      const k = Math.hypot(a[0] - b[0], a[1] - b[1]) / d.d0;
      const mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const z = clampZoom(d.cam0.z * k);
      const wm: Point = [(d.mid0[0] - d.cam0.x) / d.cam0.z, (d.mid0[1] - d.cam0.y) / d.cam0.z];
      moveCam({ x: mid[0] - wm[0] * z, y: mid[1] - wm[1] * z, z });
    } else if (d.mode === "pan") {
      moveCam({ x: d.cam0.x + p[0] - d.start[0], y: d.cam0.y + p[1] - d.start[1], z: d.cam0.z });
    } else if (d.mode === "draw") {
      setDraft((it) =>
        !it
          ? it
          : it.kind === "shape"
            ? { ...it, b: w }
            : it.kind === "stroke"
              ? { ...it, pts: [...it.pts, w] }
              : it,
      );
    } else if (d.mode === "lasso") {
      setLasso((l) => (l ? [...l, w] : l));
    } else if (d.mode === "erase") {
      erase(working ?? d.before, w, d.before);
    } else if (d.mode === "frame" || d.mode === "frameSize") {
      const dx = w[0] - d.start[0],
        dy = w[1] - d.start[1];
      const f = scene.frames[d.k];
      const moved =
        d.mode === "frame"
          ? { ...f, x: f.x + dx, y: f.y + dy }
          : { ...f, w: Math.max(300, f.w + dx), h: Math.max(200, f.h + dy) };
      setWorkingFrames(scene.frames.map((g, j) => (j === d.k ? moved : g)));
      if (d.mode === "frame")
        setWorking(d.before.map((i) => (d.ids.includes(i.id) ? moveBy(i, dx, dy) : i)));
    } else if (d.mode === "move") {
      const dx = w[0] - d.start[0],
        dy = w[1] - d.start[1];
      setWorking(d.before.map((i) => (d.ids.includes(i.id) ? moveBy(i, dx, dy) : i)));
      if (d.loop0) setLoop(d.loop0.map((q): Point => [q[0] + dx, q[1] + dy]));
    } else if (d.mode === "scale" || d.mode === "rotate") {
      let k = 1,
        rad = 0;
      if (d.mode === "scale") k = Math.max(0.1, Math.hypot(w[0] - d.c[0], w[1] - d.c[1]) / d.r0);
      else {
        rad = Math.atan2(w[1] - d.c[1], w[0] - d.c[0]) - d.a0;
        if (e.shiftKey) rad = Math.round(rad / (Math.PI / 12)) * (Math.PI / 12);
      }
      setWorking(d.before.map((i) => (d.ids.includes(i.id) ? transformAbout(i, d.c, k, rad) : i)));
      if (d.loop0) setLoop(d.loop0.map((q) => pointAbout(q, d.c, k, rad)));
    }
  };

  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    pointers.current.delete(e.pointerId);
    const d = drag.current;
    // A finger or pen lifts the laser dot; a mouse keeps it while it is over the board.
    if (d?.mode === "laser" && e.pointerType !== "mouse") hideLaser();
    if (!d || (d.mode === "pinch" && pointers.current.size)) return;
    drag.current = null;
    if (d.mode === "draw" && draft) {
      const tiny =
        draft.kind === "shape" &&
        Math.hypot(draft.a[0] - draft.b[0], draft.a[1] - draft.b[1]) < 3 / cam.z;
      if (!tiny) commit([...items, draft]);
      setDraft(null);
    } else if (d.mode === "lasso") {
      const poly = lasso ?? [];
      const picked = poly.length < 3 ? [] : items.filter((i) => inLasso(i, poly)).map((i) => i.id);
      setLasso(null);
      setSel(picked);
      // The lasso stays the tool: drag inside the loop to move, tap outside for a new loop.
      setLoop(picked.length ? poly : null);
      if (picked.length) say(t("hint"));
    } else if (d.mode === "frame" || d.mode === "frameSize") {
      const nextFrames = workingFrames;
      setWorkingFrames(null);
      setWorking(null);
      if (nextFrames)
        commit(
          d.mode === "frame" ? (working ?? d.before) : items,
          d.mode === "frame" ? d.before : items,
          nextFrames,
        );
    } else if (
      d.mode !== "pan" &&
      d.mode !== "pinch" &&
      d.mode !== "draw" &&
      d.mode !== "laser" &&
      working
    ) {
      setWorking(null);
      commit(working, d.before);
    }
  };

  // ---- pictures ----
  const addImages = async (pages: { blob: Blob; name: string; w: number; h: number }[]) => {
    if (!upload) return;
    const ids = await Promise.all(pages.map((pg) => upload(pg.blob, pg.name)));
    if (ids.some((id) => !id)) say(t("errors.failed"));
    const gap = 60,
      width = 640;
    const placed = pages.flatMap((pg, k) => (ids[k] ? [{ ...pg, fileId: ids[k]! }] : []));
    if (!placed.length) return;
    const heights = placed.map((pg) => (width * pg.h) / Math.max(1, pg.w));
    const total = placed.length * width + (placed.length - 1) * gap;
    const centreY = toWorld([size.width / 2, size.height / 2])[1];
    const spot = freeSpot(items, scene.frames, total, Math.max(...heights), centreY);
    const added: BoardItem[] = placed.map((pg, k) => ({
      id: newId(),
      kind: "image",
      fileId: pg.fileId,
      x: spot.x + k * (width + gap),
      y: spot.y,
      w: width,
      h: heights[k],
    }));
    commit([...items, ...added]);
    setTool("select");
    setSel(added.map((a) => a.id));
    goTo(spot);
  };
  const pickImage = async (file: File | undefined) => {
    setMenu(null);
    if (!file || !file.type.startsWith("image/")) return;
    const bitmap = await createImageBitmap(file).catch(() => null);
    if (!bitmap) return say(t("errors.file_type"));
    await addImages([{ blob: file, name: file.name, w: bitmap.width, h: bitmap.height }]);
  };

  const addFrame = () => {
    const centreY = toWorld([size.width / 2, size.height / 2])[1];
    const spot = freeSpot(items, scene.frames, 1000, 640, centreY);
    commit(items, items, [
      ...scene.frames,
      { name: t("frameN", { n: scene.frames.length + 1 }), ...spot },
    ]);
    goTo(spot);
    setMenu(null);
  };

  // ---- rendering ----
  const z = cam.z;
  const centre = toWorld([size.width / 2, size.height / 2]);
  const current =
    z >= 0.3
      ? scene.frames.findIndex(
          (f) =>
            centre[0] >= f.x &&
            centre[0] <= f.x + f.w &&
            centre[1] >= f.y - 80 &&
            centre[1] <= f.y + f.h,
        )
      : -1;
  const sb = access === "all" ? selBox() : null;
  const pad = 12 / z;
  const box = sb && {
    x0: sb.x - pad,
    y0: sb.y - pad,
    x1: sb.x + sb.w + pad,
    y1: sb.y + sb.h + pad,
  };
  const cursor =
    tool === "hand"
      ? "grab"
      : tool === "select"
        ? "default"
        : tool === "pen"
          ? penCursor(color)
          : tool === "highlighter"
            ? HIGHLIGHTER_CURSOR
            : tool === "eraser"
              ? ERASER_CURSOR
              : tool === "lasso"
                ? LASSO_CURSOR
                : tool === "sticky"
                  ? STICKY_CURSOR
                  : tool === "text"
                    ? "text"
                    : tool === "laser"
                      ? "none"
                      : "crosshair";

  return (
    <div
      ref={(el) => {
        viewport.current = el;
        setBox(el);
      }}
      role="application"
      aria-label={t("label")}
      className={`relative touch-none overflow-hidden bg-page select-none ${className}`}
      style={{
        cursor,
        backgroundImage: "radial-gradient(#c3c9da 1px, transparent 1.1px)",
        backgroundSize: `${24 * z}px ${24 * z}px`,
        backgroundPosition: `${cam.x}px ${cam.y}px`,
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onPointerLeave={hideLaser}
      onDoubleClick={(e) => {
        // Pointer capture makes the board itself the target: look at what is under the pointer.
        const under = document.elementFromPoint(e.clientX, e.clientY);
        const frameTitle = under?.closest("[data-frame]:not([data-frame-size])");
        if (frameTitle && access === "all")
          return setRenaming(Number(frameTitle.getAttribute("data-frame")));
        // The selection box sits over a selected note: a double-click there opens that note.
        const target = document.elementFromPoint(e.clientX, e.clientY) ?? (e.target as Element);
        const id =
          target.closest("[data-note]")?.getAttribute("data-id") ??
          (target.closest("[data-h]") && sel.length === 1 ? sel[0] : null);
        if (id && access === "all" && items.some((i) => i.id === id && i.kind === "note"))
          setEditing(id);
      }}
    >
      {/* World coordinates are physical: the board itself is the same in both languages. */}
      <div
        dir="ltr"
        className={`absolute origin-top-left ${animate ? "transition-transform duration-500 ease-out motion-reduce:transition-none" : ""}`}
        style={{ left: 0, top: 0, transform: `translate(${cam.x}px,${cam.y}px) scale(${z})` }}
      >
        {/* Frame bodies first, so no frame hides another's title or corner. */}
        {frames.map((f, k) => (
          <div
            key={k}
            className={`absolute rounded-[22px] border-2 bg-white ${frameSel === k ? "border-teal" : "border-hairline"}`}
            style={{ left: f.x, top: f.y, width: f.w, height: f.h }}
          />
        ))}
        {frames.map((f, k) => (
          <div key={k}>
            {renaming === k ? (
              <input
                data-ui
                autoFocus
                defaultValue={f.name}
                maxLength={60}
                aria-label={t("frameName")}
                onFocus={(e) => e.currentTarget.select()}
                onBlur={(e) => renameFrame(k, e.currentTarget.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.currentTarget.blur();
                  if (e.key === "Escape") setRenaming(null);
                }}
                className="absolute rounded-lg border-teal bg-white px-2 font-sans font-bold text-navy outline-none"
                style={{
                  left: f.x,
                  top: f.y - 80,
                  fontSize: 40,
                  width: Math.max(400, f.w * 0.6),
                  borderWidth: 3,
                }}
                dir="auto"
              />
            ) : (
              <div
                data-frame={k}
                title={access === "all" ? t("frameHint") : undefined}
                className={`absolute rounded-lg px-2 font-sans font-bold whitespace-nowrap text-navy ${access === "all" ? "cursor-move hover:bg-teal-soft" : ""} ${frameSel === k ? "bg-teal-soft" : ""}`}
                style={{ left: f.x - 8, top: f.y - 76, fontSize: 40 }}
                dir="auto"
              >
                {k + 1} · {f.name}
              </div>
            )}
            {frameSel === k && access === "all" && (
              <div
                data-frame={k}
                data-frame-size
                title={t("frameResize")}
                className="absolute cursor-nwse-resize rounded-md border-teal bg-white"
                style={{
                  left: f.x + f.w - 14 / z,
                  top: f.y + f.h - 14 / z,
                  width: 28 / z,
                  height: 28 / z,
                  borderWidth: 3 / z,
                }}
              />
            )}
          </div>
        ))}
        {all.map((i) =>
          i.kind === "image" ? (
            <div
              key={i.id}
              data-id={i.id}
              className="absolute overflow-hidden rounded-md bg-white shadow-[0_6px_24px_rgba(27,37,64,.18)]"
              style={{ left: i.x, top: i.y, width: i.w, height: i.h, transform: cssTransform(i) }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- a private file, served by our own route */}
              <img
                src={`/api/files/${i.fileId}`}
                alt={t("picture")}
                draggable={false}
                className="size-full"
              />
            </div>
          ) : null,
        )}
        <svg
          className="absolute start-0 top-0 overflow-visible"
          width="1"
          height="1"
          aria-hidden="true"
        >
          {all.map((i) =>
            i.kind === "stroke" || i.kind === "shape" ? (
              <path
                key={i.id}
                data-id={i.id}
                d={pathOf(i)}
                transform={svgTransform(i)}
                fill="none"
                stroke={i.color}
                strokeWidth={i.size}
                strokeOpacity={i.kind === "stroke" ? i.op : 1}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ) : null,
          )}
          {shownLoop && (
            <path
              d={`M${shownLoop.map((q) => `${q[0].toFixed(1)} ${q[1].toFixed(1)}`).join(" L ")} Z`}
              fill="rgba(14,124,127,.08)"
              stroke="#0e7c7f"
              strokeWidth={2 / z}
              strokeDasharray={`${8 / z} ${6 / z}`}
            />
          )}
          {[dot, laser?.[0]].map((q, k) =>
            q ? (
              <circle
                key={k}
                cx={q[0]}
                cy={q[1]}
                r={5 / z}
                fill="#ff2d2d"
                stroke="#fff"
                strokeWidth={1.5 / z}
                style={{ filter: "drop-shadow(0 0 6px #ff2d2d)" }}
              />
            ) : null,
          )}
          {lasso && lasso.length > 1 && (
            <path
              d={`M${lasso.map((q) => `${q[0].toFixed(1)} ${q[1].toFixed(1)}`).join(" L ")} Z`}
              fill="rgba(14,124,127,.06)"
              stroke="#0e7c7f"
              strokeWidth={2 / z}
              strokeDasharray={`${8 / z} ${6 / z}`}
            />
          )}
        </svg>
        {all.map((i) =>
          i.kind === "note" ? (
            <Note
              key={i.id}
              item={i}
              editing={editing === i.id}
              fresh={fresh === i.id}
              onDone={(text) => {
                setEditing(null);
                setFresh(null);
                const clean = text.trim() || t("note");
                if (clean !== i.text)
                  commit(items.map((j) => (j.id === i.id ? { ...i, text: clean } : j)));
              }}
            />
          ) : null,
        )}
        {box && (
          <>
            <div
              data-h="box"
              className={`absolute cursor-move border-teal ${shownLoop ? "border-dashed opacity-60" : "bg-teal/5"}`}
              style={{
                left: box.x0,
                top: box.y0,
                width: box.x1 - box.x0,
                height: box.y1 - box.y0,
                borderWidth: 2 / z,
                borderRadius: 8 / z,
              }}
            />
            <div
              className="absolute bg-teal"
              style={{
                left: (box.x0 + box.x1) / 2 - 1 / z,
                top: box.y0 - 44 / z,
                width: 2 / z,
                height: 44 / z,
              }}
            />
            {(
              [
                ["nw", box.x0, box.y0, "nwse-resize"],
                ["ne", box.x1, box.y0, "nesw-resize"],
                ["se", box.x1, box.y1, "nwse-resize"],
                ["sw", box.x0, box.y1, "nesw-resize"],
              ] as const
            ).map(([h, x, y, c]) => (
              <div
                key={h}
                data-h={h}
                className="absolute border-teal bg-white"
                style={{
                  left: x - 8 / z,
                  top: y - 8 / z,
                  width: 16 / z,
                  height: 16 / z,
                  borderWidth: 2 / z,
                  borderRadius: 3 / z,
                  cursor: c,
                }}
              />
            ))}
            <div
              data-h="rot"
              title={t("rotate")}
              className="absolute cursor-grab rounded-full border-teal bg-white"
              style={{
                left: (box.x0 + box.x1) / 2 - 11 / z,
                top: box.y0 - 55 / z,
                width: 22 / z,
                height: 22 / z,
                borderWidth: 3 / z,
              }}
            />
          </>
        )}
      </div>

      {/* ---- controls ---- */}
      <div data-ui className="absolute start-3 top-3 z-10 flex flex-wrap items-start gap-2">
        {scene.frames.length > 0 || access === "all" ? (
          <div className="relative">
            <ToolButton
              icon={ListOrdered}
              label={t("plan")}
              pressed={menu === "plan"}
              onClick={() => setMenu(menu === "plan" ? null : "plan")}
              wide
            />
            {menu === "plan" && (
              <div className="absolute start-0 top-full mt-2 w-64 rounded-[14px] border border-hairline bg-white p-2 shadow-[0_12px_32px_rgba(27,37,64,.18)]">
                <ol className="space-y-1">
                  {scene.frames.map((f, k) => (
                    <li key={k}>
                      <button
                        type="button"
                        onClick={() => {
                          goTo({ x: f.x, y: f.y - 80, w: f.w, h: f.h + 80 });
                          setMenu(null);
                        }}
                        className={`flex min-h-touch w-full items-center gap-2 rounded-lg px-2 text-start text-sm text-navy hover:bg-surface ${k === current ? "bg-cinnamon-soft font-semibold" : ""}`}
                      >
                        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-teal-soft text-xs font-bold text-teal">
                          {k + 1}
                        </span>
                        <span className="min-w-0 flex-1 truncate" dir="auto">
                          {f.name}
                        </span>
                        {k === current && (
                          <span className="text-xs text-cinnamon-ink">{t("now")}</span>
                        )}
                      </button>
                    </li>
                  ))}
                </ol>
                {access === "all" && (
                  <button
                    type="button"
                    onClick={addFrame}
                    className="mt-1 flex min-h-touch w-full items-center gap-2 rounded-lg px-2 text-sm font-semibold text-teal hover:bg-teal-soft"
                  >
                    <Plus aria-hidden size={18} />
                    {t("addFrame")}
                  </button>
                )}
              </div>
            )}
          </div>
        ) : null}
        {children}
      </div>

      {access !== "none" && (
        <div
          data-ui
          role="toolbar"
          aria-label={t("toolbar")}
          className="absolute inset-x-0 bottom-3 z-10 mx-auto flex w-fit max-w-[calc(100%-1.5rem)] flex-wrap items-center justify-center gap-1 rounded-[18px] border border-hairline bg-white p-1.5 shadow-[0_12px_32px_rgba(27,37,64,.18)]"
        >
          {tools.map((k) => (
            <ToolButton
              key={k}
              icon={TOOL_ICONS[k]}
              label={t(`tools.${k}`)}
              pressed={tool === k}
              onClick={() => pickTool(k)}
            />
          ))}
          <div className="relative">
            <ToolButton
              icon={Shapes}
              label={t("tools.shapes")}
              pressed={SHAPES.includes(tool as Shape)}
              expanded={menu === "shapes"}
              onClick={() => {
                if (!SHAPES.includes(tool as Shape)) {
                  setTool("arrow");
                  setSel([]);
                }
                setMenu(menu === "shapes" ? null : "shapes");
              }}
            />
            {menu === "shapes" && (
              <div className="absolute bottom-full start-1/2 mb-2 flex -translate-x-1/2 gap-1 rounded-[14px] border border-hairline bg-white p-1.5 shadow-[0_12px_32px_rgba(27,37,64,.18)] rtl:translate-x-1/2">
                {SHAPES.map((s) => (
                  <ToolButton
                    key={s}
                    icon={SHAPE_ICONS[s]}
                    label={t(`tools.${s}`)}
                    pressed={tool === s}
                    onClick={() => pickTool(s)}
                  />
                ))}
              </div>
            )}
          </div>
          {access === "all" && (
            <>
              <ToolButton
                icon={StickyNote}
                label={t("tools.sticky")}
                pressed={tool === "sticky"}
                onClick={() => pickTool("sticky")}
              />
              <ToolButton
                icon={Type}
                label={t("tools.text")}
                pressed={tool === "text"}
                onClick={() => pickTool("text")}
              />
            </>
          )}
          {upload && (
            <div className="relative">
              <ToolButton
                icon={BookOpen}
                label={t("tools.add")}
                expanded={menu === "add"}
                onClick={() => setMenu(menu === "add" ? null : "add")}
              />
              {menu === "add" && (
                <div className="absolute bottom-full start-1/2 mb-2 w-56 -translate-x-1/2 rounded-[14px] border border-hairline bg-white p-1.5 shadow-[0_12px_32px_rgba(27,37,64,.18)] rtl:translate-x-1/2">
                  <FileItem
                    icon={ImagePlus}
                    label={t("tools.image")}
                    accept="image/jpeg,image/png,image/webp"
                    onFile={pickImage}
                  />
                  <FileItem
                    icon={FileText}
                    label={t("tools.pdf")}
                    accept="application/pdf"
                    onFile={(f) => {
                      setMenu(null);
                      if (f) setPdf(f);
                    }}
                  />
                </div>
              )}
            </div>
          )}
          <span aria-hidden="true" className="mx-1 h-7 w-px bg-hairline" />
          {INKS.map((c, k) => (
            <button
              key={c}
              type="button"
              aria-label={t("ink", { color: t(`colors.${INK_NAMES[k]}`) })}
              aria-pressed={isInk(tool) && color === c}
              onClick={() => {
                setColor(c);
                if (!isInk(tool)) pickTool("pen");
              }}
              className="grid size-11 place-items-center rounded-full"
            >
              <span
                className={`size-6 rounded-full ${isInk(tool) && color === c ? "ring-2 ring-offset-2" : ""}`}
                style={{ background: c, color: c }}
              />
            </button>
          ))}
          {access === "ink" && (
            <>
              <span aria-hidden="true" className="mx-1 h-7 w-px bg-hairline" />
              <ToolButton
                icon={Undo2}
                label={t("undoMine")}
                disabled={!own.length}
                onClick={doUndo}
              />
            </>
          )}
          {access === "all" && (
            <>
              <span aria-hidden="true" className="mx-1 h-7 w-px bg-hairline" />
              <ToolButton icon={Undo2} label={t("undo")} disabled={!undo.length} onClick={doUndo} />
              <ToolButton icon={Redo2} label={t("redo")} disabled={!redo.length} onClick={doRedo} />
            </>
          )}
        </div>
      )}

      <div
        data-ui
        className="absolute end-3 top-3 z-10 flex items-center gap-1 rounded-[14px] border border-hairline bg-white p-1 text-sm text-navy shadow-[0_6px_18px_rgba(27,37,64,.12)]"
      >
        <button
          type="button"
          aria-label={t("zoomOut")}
          onClick={() => moveCam(zoomAt(cam, [size.width / 2, size.height / 2], 0.8), true)}
          className="grid size-11 place-items-center rounded-lg hover:bg-surface"
        >
          <Minus aria-hidden size={18} />
        </button>
        <output aria-label={t("zoom")} className="w-12 text-center tabular-nums">
          {t("zoomValue", { value: Math.round(z * 100) / 100 })}
        </output>
        <button
          type="button"
          aria-label={t("zoomIn")}
          onClick={() => moveCam(zoomAt(cam, [size.width / 2, size.height / 2], 1.25), true)}
          className="grid size-11 place-items-center rounded-lg hover:bg-surface"
        >
          <Plus aria-hidden size={18} />
        </button>
        <button
          type="button"
          onClick={fitAll}
          className="flex min-h-11 items-center gap-1.5 rounded-lg px-2.5 font-semibold hover:bg-surface"
        >
          <Maximize aria-hidden size={16} />
          {t("fit")}
        </button>
      </div>

      {access === "all" && frameSel !== null && frames[frameSel] && renaming === null && (
        <div
          data-ui
          className="absolute z-10 flex items-center gap-1 rounded-[14px] bg-navy p-1 text-sm text-white shadow-[0_8px_24px_rgba(27,37,64,.3)]"
          style={{
            left: frames[frameSel].x * z + cam.x,
            top: Math.max(64, (frames[frameSel].y - 76) * z + cam.y - 56),
          }}
        >
          <button
            type="button"
            onClick={() => setRenaming(frameSel)}
            className="flex min-h-11 items-center gap-1.5 rounded-lg px-2.5 hover:bg-white/10"
          >
            <PencilLine aria-hidden size={16} />
            {t("rename")}
          </button>
        </div>
      )}

      {box && (
        <div
          data-ui
          className="absolute z-10 flex -translate-x-1/2 items-center gap-1 rounded-[14px] bg-navy p-1 text-sm text-white shadow-[0_8px_24px_rgba(27,37,64,.3)]"
          style={{
            left: ((box.x0 + box.x1) / 2) * z + cam.x,
            top: Math.max(64, (box.y0 - 55 / z) * z + cam.y - 60),
          }}
        >
          <span className="px-2">{t("selected", { count: sel.length })}</span>
          <button
            type="button"
            onClick={duplicate}
            className="flex min-h-11 items-center gap-1.5 rounded-lg px-2.5 hover:bg-white/10"
          >
            <Copy aria-hidden size={16} />
            {t("duplicate")}
          </button>
          <button
            type="button"
            onClick={removeSel}
            className="flex min-h-11 items-center gap-1.5 rounded-lg px-2.5 hover:bg-white/10"
          >
            <Trash2 aria-hidden size={16} />
            {t("delete")}
          </button>
        </div>
      )}

      <p
        role="status"
        className={`pointer-events-none absolute inset-x-0 top-16 z-10 mx-auto w-fit rounded-pill bg-navy px-4 py-2 text-sm text-white transition-opacity ${notice ? "opacity-100" : "opacity-0"}`}
      >
        {notice}
      </p>

      {pdf && (
        // data-ui: the board must not take the dialog's clicks for drawing.
        <div data-ui>
          <PdfDialog
            file={pdf}
            onClose={() => setPdf(null)}
            onError={() => say(t("errors.pdf"))}
            onAdd={(pages) => {
              setPdf(null);
              return addImages(pages);
            }}
          />
        </div>
      )}
    </div>
  );
}

const TOOL_ICONS: Record<Tool, LucideIcon> = {
  select: MousePointer2,
  lasso: Lasso,
  hand: Hand,
  pen: Pen,
  highlighter: Highlighter,
  eraser: Eraser,
  laser: Wand,
  line: Minus,
  arrow: MoveUpRight,
  rect: Square,
  ellipse: Circle,
  sticky: StickyNote,
  text: Type,
};

function ToolButton({
  icon: Icon,
  label,
  pressed,
  expanded,
  disabled,
  wide,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  pressed?: boolean;
  expanded?: boolean;
  disabled?: boolean;
  wide?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={wide ? undefined : label}
      title={label}
      aria-pressed={pressed}
      aria-expanded={expanded}
      disabled={disabled}
      onClick={onClick}
      className={`flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-[12px] text-navy disabled:opacity-40 ${wide ? "border border-hairline bg-white px-3 text-sm font-semibold shadow-[0_6px_18px_rgba(27,37,64,.12)]" : ""} ${pressed ? "bg-navy text-white" : "hover:bg-surface"}`}
    >
      <Icon aria-hidden size={20} />
      {wide && label}
    </button>
  );
}

function FileItem({
  icon: Icon,
  label,
  accept,
  onFile,
}: {
  icon: LucideIcon;
  label: string;
  accept: string;
  onFile: (file: File | undefined) => void;
}) {
  return (
    <label className="flex min-h-touch cursor-pointer items-center gap-2 rounded-lg px-2 text-sm text-navy hover:bg-surface focus-within:bg-surface">
      <Icon aria-hidden size={18} />
      {label}
      <input
        type="file"
        accept={accept}
        className="sr-only"
        onChange={(e) => {
          onFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </label>
  );
}

/** A sticky note or a line of text; double-click (or a new note) edits it in place. */
function Note({
  item,
  editing,
  fresh,
  onDone,
}: {
  item: Extract<BoardItem, { kind: "note" }>;
  editing: boolean;
  /** Select the whole text (a new note's placeholder); otherwise the caret goes to the end. */
  fresh: boolean;
  onDone: (text: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!editing || !el) return;
    // After the press is over: the browser moves focus on mousedown, which comes after the
    // pointerdown that made or opened this note, and would take the focus straight back.
    const id = requestAnimationFrame(() => {
      el.focus();
      const range = document.createRange();
      range.selectNodeContents(el);
      if (!fresh) range.collapse(false);
      getSelection()?.removeAllRanges();
      getSelection()?.addRange(range);
    });
    return () => cancelAnimationFrame(id);
  }, [editing, fresh]);
  return (
    <div
      ref={ref}
      data-id={item.id}
      data-note
      dir="auto"
      contentEditable={editing}
      suppressContentEditableWarning
      onBlur={(e) => editing && onDone(e.currentTarget.textContent ?? "")}
      onKeyDown={(e) => {
        if (e.key === "Escape") e.currentTarget.blur();
      }}
      className={`absolute font-sans text-navy outline-none ${
        item.sticky
          ? "rounded-md p-5 text-[26px] leading-snug shadow-[0_6px_18px_rgba(27,37,64,.16)]"
          : "text-[34px] leading-[48px] font-semibold whitespace-nowrap"
      } ${editing ? "cursor-text ring-4 ring-teal/40 select-text" : ""}`}
      style={{
        left: item.x,
        top: item.y,
        width: noteWidth(item),
        height: item.sticky ? noteHeight(item) : undefined,
        background: item.sticky ? item.fill : undefined,
        transform: cssTransform(item),
      }}
    >
      {item.text}
    </div>
  );
}
