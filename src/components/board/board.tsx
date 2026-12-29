"use client";

import {
  ArrowLeft,
  ArrowRight,
  Headphones,
  ChevronLeft,
  ChevronRight,
  Files,
  Circle,
  ClipboardPaste,
  BringToFront,
  Copy,
  SendToBack,
  Paperclip,
  FileDown,
  Eraser,
  FileText,
  Hand,
  Highlighter,
  ImageDown,
  ImagePlus,
  ListOrdered,
  Maximize,
  Minus,
  NotebookText,
  Palette,
  MousePointer2,
  MessageSquare,
  MoveDiagonal,
  MoveUpRight,
  Pen,
  PencilLine,
  Plus,
  Redo2,
  Scissors,
  Shapes,
  Square,
  Squircle,
  Star,
  Eye,
  EyeOff,
  Bandage,
  Share,
  Timer,
  Triangle,
  Diamond,
  StickyNote,
  Trash2,
  Type,
  Undo2,
  Wand,
  createLucideIcon,
  type LucideIcon,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import {
  Fragment,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
  type ReactNode,
  type Ref,
} from "react";
import { createPortal } from "react-dom";
import { useBoxSize } from "@/components/classroom/hooks";
import { IconTip } from "@/components/ui/icon-tip";
import {
  baseBox,
  bbox,
  camShift,
  centerOf,
  clampZoom,
  eraseAlong,
  fitBox,
  freeSpot,
  inkNear,
  inLasso,
  inPolygon,
  isClosed,
  moveBy,
  onFrame,
  pointAbout,
  putUnder,
  splitStroke,
  transformAbout,
  union,
  visibleBox,
  withAttached,
  xf,
  restack,
  type Restack,
  zoomAt,
  type Box,
  type Camera,
} from "@/lib/board/geometry";
import { framesWith, withGestures, type Gesture, type GestureFeed } from "@/lib/board/gesture";
import { applyChange, changeOf, isEmpty, revertChange, type Change } from "@/lib/board/history";
import {
  HIGHLIGHTER,
  INKS,
  MAX_FRAMES,
  MAX_ITEMS,
  MAX_NOTE,
  NOTE_FILLS,
  TAPE_COLORS,
  TAPE_WIDTHS,
  PAPER_COLORS,
  PATTERNS,
  PEN_WIDTHS,
  ERASER_SIZES,
  SHAPES,
  type BoardItem,
  type AudioItem,
  type NoteItem,
  type Paper,
  type TextStyle,
  type Point,
  type Frame,
  type Scene,
  type Shape,
  type ShapeDash,
  type ShapeFill,
  type ShapeItem,
} from "@/lib/board/scene";
import {
  eraserCursor,
  HIGHLIGHTER_CURSOR,
  LASSO_CURSOR,
  tapeCursor,
  STICKY_CURSOR,
  penCursor,
} from "./cursors";
import { finishLine, SMOOTH_PX } from "@/lib/board/smooth";
import { DEFAULT_PAPER, isDark, PAPER_FILL, paperStyle, shownInk } from "@/lib/board/paper";
import { boardPdf, boardPicture } from "./export";
import { InkOptions } from "./ink-options";
import { GLASS, OptionRow, ROW_KEY, RowButton, RowGroup } from "./option-row";
import { LiveInk, type LiveInkHandle } from "./live-ink";
import { RemoteInk, useGestures } from "./live-view";
import { Clips, FileItem, Ink, InkPath, Note, Pictures, ToolButton, TOP_BAR } from "./parts";
import { PdfDialog, type PdfPick } from "./pdf-dialog";
import { readyPicture } from "./pictures";
import { TextBar } from "./text-bar";
import { ClassTimer } from "./class-timer";
import { UploadCard, type NewFile, type Upload } from "./uploads";
import { MAX_FILE_BYTES } from "@/server/files/limits";
import type { Cue } from "@/lib/board/live";
import {
  DEFAULT_STICKY,
  DEFAULT_TEXT,
  directionOf,
  newTextWidth,
  onBoard,
  sideOf,
  styleOf,
} from "@/lib/board/text";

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
  | "text"
  /** Tape: drag over what to hide; a tap makes it see-through (2026-12-11). */
  | "cover";
/** all: the teacher; ink: a learner allowed to write (adds only); none: look only. */
export type BoardAccess = "all" | "ink" | "none";
export type BoardHandle = {
  /** Puts an uploaded file on the board, under what was drawn since (`known`: before it). */
  insert: (item: BoardItem, known: ReadonlySet<string>) => void;
};

type Drag =
  | { mode: "pan"; start: Point; cam0: Camera }
  | { mode: "pinch"; d0: number; mid0: Point; cam0: Camera }
  /** A shape being dragged out; "ink" is a pen or highlighter line, drawn outside React. */
  | { mode: "draw" }
  | { mode: "ink"; item: Extract<BoardItem, { kind: "stroke" }> }
  | { mode: "laser" }
  | { mode: "lasso" }
  /** now: what is left so far; way: where the eraser went. */
  | { mode: "erase"; before: BoardItem[]; now: BoardItem[]; way: Point[] }
  /** tap: a picked text box, opened for typing if the press ends where it began (at, on screen). */
  | {
      mode: "move";
      ids: string[];
      start: Point;
      before: BoardItem[];
      loop0: Point[] | null;
      tap?: string;
      at?: Point;
    }
  /** A lesson frame dragged by its title (what sits on it comes along), or by its corner. */
  | { mode: "frame"; k: number; start: Point; ids: string[]; before: BoardItem[] }
  | { mode: "frameSize"; k: number; start: Point }
  /** A text box's width, dragged by its side handle (x0: its left edge, sc: its scale). */
  | { mode: "width"; id: string; x0: number; sc: number; before: BoardItem[] }
  | {
      mode: "scale" | "rotate";
      ids: string[];
      c: Point;
      r0: number;
      a0: number;
      before: BoardItem[];
      loop0: Point[] | null;
    };

/** What a line looks like, without its points. */
const look = ({ color, size, op }: { color: string; size: number; op: number }) => ({
  color,
  size,
  op,
});
/** A new pen point closer than this (screen pixels) to the last adds nothing but weight. */
const MIN_STEP = 0.75;
/** How far ahead of the pen the line is drawn, in ms: about a frame. More overshoots at corners. */
const AHEAD_MS = 10;
/** The floating pills over the board (zoom, the picked things' actions): frosted glass, round. */
export const GLASS_BAR = `rounded-full ${GLASS} [&_button:hover]:bg-navy/10 [&_button.size-11]:w-9 [&_button]:h-9 [&_button]:min-h-9 [&_button]:min-w-9 [&_button]:rounded-full [&_button]:text-navy`;
/** The room undo and redo take at the top left of the board (pixels). */
export const UNDO_ROOM = 54;
/** The room one bar over a picked thing takes, with the gap to the next (pixels). */
const BAR_ROOM = 56;
const SHAPE_ICONS: Record<Shape, LucideIcon> = {
  line: Minus,
  arrow: MoveUpRight,
  arrows: MoveDiagonal,
  rect: Square,
  round: Squircle,
  ellipse: Circle,
  triangle: Triangle,
  diamond: Diamond,
  star: Star,
  bubble: MessageSquare,
};
const KEYS: Record<string, Tool> = {
  v: "select",
  l: "lasso",
  h: "hand",
  p: "pen",
  e: "eraser",
  k: "laser",
  t: "text",
  m: "highlighter",
};
const ZOOM_KEYS: Record<string, number> = {
  Equal: 1.25,
  NumpadAdd: 1.25,
  Minus: 0.8,
  NumpadSubtract: 0.8,
};
/** Next and back; Page Down and Page Up too, for a keyboard that has them. */
const PAGE_KEYS: Record<string, -1 | 1> = { KeyN: 1, PageDown: 1, KeyB: -1, PageUp: -1 };
const newId = () => crypto.randomUUID();
/** How often the view goes out to the class while it moves. */
const VIEW_MS = 100;
/** How often the laser dot goes out to the class while it moves, and while it stands still. */
const LASER_SEND_MS = 66;
const LASER_KEEP_MS = 1000;
const TIMER_MINUTES = [1, 2, 3, 5, 10];
/** The left edge of a new text box, so that its text starts at the press (world x). */
const textX = (at: number, w: number, side: "left" | "center" | "right", inset: number) =>
  ({ left: at - inset, center: at - w / 2, right: at - w + inset })[side];
const isCover = (i: BoardItem | undefined) => i?.kind === "shape" && !!i.cover;
const isInk = (t: Tool) => t === "pen" || (SHAPES as readonly string[]).includes(t);

/** The options row a tool has under the bar, if any. */
const rowOf = (t: Tool) =>
  t === "eraser" || t === "text"
    ? t
    : isInk(t) || t === "highlighter" || t === "cover"
      ? "ink"
      : null;

/**
 * Holds the bar's open menus in <body>, as a zero-height strip under the bar (so each menu keeps
 * its "top-full" place), above everything else on the page. `low`: a row that stays open while
 * the teacher writes goes under the bar's hover labels, but still over the faces.
 */
function MenuLayer({
  at,
  low,
  drop = 0,
  children,
}: {
  at: HTMLElement | null;
  low?: boolean;
  /** How far under the bar (pixels). */
  drop?: number;
  children: ReactNode;
}) {
  const [rect, setRect] = useState<DOMRect | null>(null);
  useLayoutEffect(() => {
    if (!at) return;
    const read = () => setRect(at.getBoundingClientRect());
    read();
    const watch = new ResizeObserver(read);
    watch.observe(at);
    addEventListener("resize", read);
    addEventListener("scroll", read, true);
    return () => {
      watch.disconnect();
      removeEventListener("resize", read);
      removeEventListener("scroll", read, true);
    };
  }, [at]);
  if (!rect) return null;
  return createPortal(
    <div
      data-ui
      className={`fixed ${low ? "z-15" : "z-[60]"}`}
      style={{ left: rect.left, top: rect.bottom + drop, width: rect.width, height: 0 }}
    >
      {children}
    </div>,
    document.body,
  );
}

/** What a board hands to the next one in its place. */
export type Kept = Map<string, unknown>;

/** State that the next board starts with; `instead`: start with this whatever was kept. */
function useKept<T>(kept: Kept | undefined, key: string, first: T, instead?: T) {
  const [value, setValue] = useState<T>(
    () => instead ?? (kept?.has(key) ? (kept.get(key) as T) : first),
  );
  useEffect(() => void kept?.set(key, value), [kept, key, value]);
  return [value, setValue] as const;
}

/**
 * The endless class board (design: canvas “Hoopo — Whiteboard”). Pan with a drag or the wheel,
 * zoom with a pinch or Ctrl+wheel. The teacher has every tool; a learner who may write can add
 * ink, shapes and notes; otherwise it only shows.
 */
export function Board({
  ref,
  scene,
  access,
  onChange,
  onAdd,
  onRemove,
  uploads,
  kept,
  follow,
  onView,
  onGesture,
  gestures,
  onLaser,
  laser,
  locked = false,
  timer,
  onTimer,
  onSavePlan,
  noExport,
  cue,
  onCue,
  allPages,
  lead,
  pageMenu,
  onStep,
  trail,
  barTo,
  children,
  className = "",
}: {
  ref?: Ref<BoardHandle>;
  scene: Scene;
  access: BoardAccess;
  /** access "all": the board after each change. */
  onChange?: (scene: Scene) => void;
  /** access "ink": each item the learner adds. */
  onAdd?: (item: BoardItem) => void;
  /** access "ink": the learner takes back one of their own items. */
  onRemove?: (id: string) => void;
  /** The teacher's files on their way to this page (pictures, book pages, listening clips). */
  uploads?: {
    list: Upload[];
    add: (files: NewFile[], release?: () => void) => void;
    retry: (id: string) => void;
    cancel: (id: string) => void;
  };
  /** The tool and its options, kept while the pages turn (each page is a board of its own). */
  kept?: Kept;
  /** When the class timer ends (ms since 1970), shown to everyone; null: no timer. */
  timer?: number | null;
  /** The teacher starts the class timer, or stops it (null). */
  onTimer?: (end: number | null) => void;
  /** The teacher's "save to lesson plan", shown in the download menu. */
  onSavePlan?: () => void;
  /** No download button: a learner in class has it in the room's ⋮ menu. */
  noExport?: boolean;
  /** What the teacher's listening clip does, for a learner's copy to follow. */
  cue?: Cue | null;
  /** The teacher plays, pauses or moves a listening clip. */
  onCue?: (cue: Cue) => void;
  /** A world box to keep in view (a learner following the teacher). */
  follow?: Box | null;
  /** The world box in view, as it changes (the teacher, for followers). */
  onView?: (box: Box) => void;
  /** What the teacher is doing, as it changes; null just before the change that finishes it. */
  onGesture?: (gesture: Gesture | null) => void;
  /** What the teacher is doing right now, for a learner's copy to show. */
  gestures?: GestureFeed;
  /** The teacher's laser dot as it moves ([point], or [] when it goes), never saved. */
  onLaser?: (dot: Point[]) => void;
  /** The other laser dots in the room (the teacher's, and learners' who may write). */
  laser?: Point[] | null;
  /** A learner who may not write yet: their tools show, greyed, until the teacher allows it. */
  locked?: boolean;
  /** Every page of the board, for the PDF download (default: this page). */
  allPages?: Scene[];
  /** The first control of the top bar (the pages button). */
  lead?: ReactNode;
  /**
   * The page button opens a menu here instead (the live class): the pages, then Paper and
   * Lesson steps, which then leave the bar.
   */
  pageMenu?: {
    label: string;
    list: ReactNode;
    index: number;
    count: number;
  };
  /** Turns to the page before or after, if there is one. */
  onStep?: (by: -1 | 1) => void;
  /** Controls at the end of the top bar (the live room's own: microphone, people, leave). */
  trail?: ReactNode;
  /** Why a learner's tools are locked, shown beside them (on a phone, instead of them). */
  /**
   * The top bar goes into this element instead of over the board (the live room's own top bar,
   * full width); null while that element isn't there yet.
   */
  barTo?: HTMLElement | null;
  /** More controls for the top bar. */
  children?: ReactNode;
  className?: string;
}) {
  const t = useTranslations("Board");
  const rtl = useLocale() === "fa";
  const viewport = useRef<HTMLDivElement | null>(null);
  const audioInput = useRef<HTMLInputElement>(null);
  // While fingers move the board, its finished picture is moved, once a frame and without a React
  // render or drawing the ink again; `cam` gets the new place when they let go.
  const sheet = useRef<HTMLDivElement | null>(null);
  const moving = useRef<Camera | null>(null);
  const movePaint = useRef(0);
  const drawnCam = useRef<Camera | null>(null);
  const [setBox, size] = useBoxSize<HTMLDivElement>();
  // The top bar's height: what floats on the board (the selection's toolbar, notices) stays below it.
  const [setBar, bar] = useBoxSize<HTMLDivElement>();
  const [barEl, setBarEl] = useState<HTMLDivElement | null>(null);
  const [dlEl, setDlEl] = useState<HTMLElement | null>(null);
  const [setSelBar, selBar] = useBoxSize<HTMLDivElement>();
  const [setTextBarBox, textBarBox] = useBoxSize<HTMLDivElement>();
  // A bar that lives elsewhere takes no room on the board.
  const barH = barTo !== undefined ? 0 : bar.height || 56;
  const [cam, setCam] = useState<Camera>({ x: 0, y: 0, z: 0.25 });
  // How the view gets to a new place: at once, gliding there, or keeping up with the teacher's.
  const [animate, setAnimate] = useState<"glide" | "follow" | null>(null);
  const [tool, setTool] = useKept<Tool>(
    kept,
    "tool",
    "pen",
    access === "none" ? "hand" : undefined,
  );
  // The tools' options show under the bar: from the first press on a tool, for each tool after it.
  const [row, setRow] = useKept(kept, "row", false);
  // Each group's last tool, shown on its button.
  const [lastPen, setLastPen] = useKept<Tool>(kept, "lastPen", "pen");
  // The style of the next text box (tap the Text tool again to change it).
  const [textStyle, setTextStyle] = useKept<TextStyle>(kept, "textStyle", DEFAULT_TEXT);
  const [color, setColor] = useKept<string>(kept, "color", INKS[1]);
  const [width, setWidth] = useKept<number>(kept, "width", PEN_WIDTHS[1]);
  const [reach, setReach] = useKept<number>(kept, "reach", ERASER_SIZES[1]);
  // The colour of the next sticky note: the last one picked.
  const [tape, setTape] = useKept<{ color: string; width: number }>(kept, "tape", {
    color: TAPE_COLORS[0],
    width: TAPE_WIDTHS[1],
  });
  const [noteFill, setNoteFill] = useKept<string>(kept, "noteFill", NOTE_FILLS[0]);
  // Where a finger or pencil is rubbing out (a mouse has the ring as its pointer).
  const [rub, setRub] = useState<Point | null>(null);
  const [shapeFill, setShapeFill] = useKept<ShapeFill>(kept, "shapeFill", "none");
  const [shapeDash, setShapeDash] = useKept<ShapeDash>(kept, "shapeDash", "solid");
  const [sel, setSel] = useState<string[]>([]);
  const [draft, setDraft] = useState<ShapeItem | null>(null);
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
  // A learner's changes to their own items, each with the teacher's copy it replaces: shown
  // until the teacher's board comes back with a newer copy.
  const [edits, setEdits] = useState<[BoardItem, BoardItem][]>([]);
  // Where the press that opened the text box was (on screen): the caret goes there.
  const [caret, setCaret] = useState<Point | null>(null);
  // A text box just made.
  const [fresh, setFresh] = useState<string | null>(null);
  // Where the new text was asked for (world x), and which way the text being typed runs.
  const [freshX, setFreshX] = useState(0);
  const [typedRtl, setTypedRtl] = useState(false);
  // The picked text box as it really is on screen (world units): its text decides its height.
  const [noteSize, setNoteSize] = useState<{ id: string; w: number; h: number } | null>(null);
  const [menu, setMenu] = useState<
    "timer" | "style" | "add" | "plan" | "export" | "paper" | "pages" | "zoom" | null
  >(null);
  const [pdf, setPdf] = useState<File | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const drag = useRef<Drag | null>(null);
  const pointers = useRef(new Map<number, Point>());
  // The pen line being drawn: its points and its canvas, updated once a frame without a React
  // render, so a pen's 240 points a second keep up with the hand.
  const live = useRef<Point[]>([]);
  const liveInk = useRef<LiveInkHandle | null>(null);
  const liveFrame = useRef(0);
  // While a pointer is down: the board's box (read once, not on every one of a pencil's ~240
  // events a second) and the points the browser predicts ahead of the pen (drawn, never saved).
  const box0 = useRef<DOMRect | null>(null);
  const ahead = useRef<Point[]>([]);
  // Where the pointer is over the board (on screen): the zoom keys zoom there.
  const hover = useRef<{ clientX: number; clientY: number } | null>(null);
  const inkByPen = useRef(false);
  // Once a stylus has touched the board, fingers only move and zoom it (a resting palm never
  // draws), and while the stylus is down other touches are ignored.
  const stylus = useRef(false);
  const stylusDown = useRef<number | null>(null);
  // What was cut or copied (with its frame, when a frame was), for Paste.
  const [clip, setClip] = useState<{ items: BoardItem[]; frame?: Frame } | null>(null);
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

  // Kept the same array while nothing changes, so the ink and pictures aren't drawn again.
  const doing = useGestures(gestures);
  const items = useMemo(() => {
    if (working) return working;
    const known = new Set(scene.items.map((i) => i.id));
    const pending = mine.filter((i) => !known.has(i.id));
    const base = edits.length
      ? scene.items.map((i) => edits.find(([b]) => b === i)?.[1] ?? i)
      : scene.items;
    const shown = pending.length ? [...base, ...pending] : base;
    return withGestures(gone.length ? shown.filter((i) => !gone.includes(i.id)) : shown, doing);
  }, [working, scene.items, mine, gone, edits, doing]);
  // The items in runs of one kind of layer (ink, pictures, notes), drawn in the list's order. A
  // picture on its way is among them already, so the teacher can write on it at once.
  const waiting = uploads?.list.length ? uploads.list : null;
  const runs = useMemo(() => {
    const layer = (i: BoardItem) => (i.kind === "shape" ? "stroke" : i.kind);
    const out: BoardItem[][] = [];
    const pictures = (waiting ?? []).filter(
      (u) => u.preview && u.item.kind === "image" && !items.some((i) => i.id === u.item.id),
    );
    for (const i of pictures.reduce((all, u) => putUnder(all, u.item, u.known), items)) {
      const last = out.at(-1);
      if (last && layer(last[0]) === layer(i)) last.push(i);
      else out.push([i]);
    }
    return out;
  }, [items, waiting]);
  const frames = workingFrames ?? framesWith(scene.frames, doing);
  const paper = scene.paper ?? DEFAULT_PAPER;
  const dark = isDark(paper);
  const setPaper = (next: Paper) => onChange?.({ ...scene, paper: next });
  // A learner who may write, or soon may (their tools show, locked).
  const learner = access === "ink" || (access === "none" && locked);
  const tools: Tool[] =
    access === "all"
      ? ["select", "lasso", "hand", "pen", "highlighter", "cover", "eraser", "laser"]
      : learner
        ? ["select", "hand", "pen", "highlighter", "eraser", "laser"]
        : [];
  /** The teacher changes anything; a learner only what they added. */
  const canEdit = (id: string) => access === "all" || (access === "ink" && own.includes(id));
  // Moving about (select, lasso, hand, laser) has a button each, always in reach. Writing (pen,
  // highlighter) shares one button that shows the last of them; tapping it again opens it.
  const navTools = tools.filter(
    (k) => k !== "pen" && k !== "highlighter" && k !== "cover" && k !== "eraser",
  );
  const penTools: Tool[] = tools.filter((k) => k === "pen" || k === "highlighter" || k === "cover");
  const penOn = penTools.includes(tool);
  const shapeOn = SHAPES.includes(tool as Shape);
  const penShown = penOn ? tool : lastPen;

  const say = (text: string) => {
    setNotice(text);
    setTimeout(() => setNotice((n) => (n === text ? null : n)), 2500);
  };

  // ---- camera ----
  const moveCam = (next: Camera, anim = false) => {
    setAnimate(anim ? "glide" : null);
    setCam(next);
  };
  const toWorld = useCallback(
    (p: Point, at = cam): Point => [(p[0] - at.x) / at.z, (p[1] - at.y) / at.z],
    [cam],
  );
  /** Shows the board at `to` by moving the picture drawn for `drawnCam`. */
  const paint = useCallback(
    (to: Camera) => {
      const el = viewport.current,
        from = drawnCam.current;
      if (!el || !sheet.current || !from) return;
      const { x, y, k } = camShift(from, to);
      sheet.current.style.transform = to === from ? "" : `translate(${x}px,${y}px) scale(${k})`;
      el.toggleAttribute("data-moving", to !== from);
      // Zoomed far out the paper has no pattern, so the last one is taken off first.
      Object.assign(el.style, { backgroundImage: "" }, paperStyle(paper, to.z, to.x, to.y));
    },
    [paper],
  );
  useLayoutEffect(() => {
    drawnCam.current = cam;
    paint(moving.current ?? cam);
  }, [cam, paint]);
  useEffect(() => () => cancelAnimationFrame(movePaint.current), []);
  /** Ends a move by hand: the board is drawn where it was left. */
  const settle = (): Camera => {
    const at = moving.current;
    if (!at) return cam;
    moving.current = null;
    cancelAnimationFrame(movePaint.current);
    movePaint.current = 0;
    setCam(at);
    return at;
  };
  /** A pointer's place on the board's own screen. */
  const local = (e: { clientX: number; clientY: number }): Point => {
    const r = box0.current ?? viewport.current!.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  // The board in view is the part under the top bar.
  const fit = (box: Box, margin?: number): Camera => {
    const c = fitBox(box, size.width, size.height - barH, margin);
    return { ...c, y: c.y + barH };
  };
  const goTo = (box: Box) => moveCam(fit(box), true);
  const fitAll = () => {
    const box = union([
      ...scene.frames.map((f) => ({ x: f.x, y: f.y - 80, w: f.w, h: f.h + 80 })),
      ...items.map((i) => bbox(i)),
    ]);
    if (box) goTo(box);
  };
  const centreOfView: Point = [size.width / 2, size.height / 2];
  const ready = size.width > 0;
  // Adjusted while rendering (not in an effect): fit the board once, then follow the teacher.
  const [fitted, setFitted] = useState(false);
  const [seenSize, setSeenSize] = useState({ w: 0, h: 0 });
  const [followed, setFollowed] = useState<{ box: Box; w: number; h: number } | null>(null);
  if (ready && follow) {
    if (followed?.box !== follow || followed.w !== size.width || followed.h !== size.height) {
      setFollowed({ box: follow, w: size.width, h: size.height });
      const next = fit(follow, 0);
      // Far off, the teacher went somewhere else: glide there. Near, they are moving the board.
      const far =
        Math.hypot(next.x - cam.x, next.y - cam.y) > Math.min(size.width, size.height) / 2 ||
        Math.abs(Math.log(next.z / cam.z)) > 0.5;
      setAnimate(far ? "glide" : "follow");
      setCam(next);
    }
  } else if (ready && fitted && (seenSize.w !== size.width || seenSize.h !== size.height)) {
    // The board got narrower or wider (a side panel opened): what was in the middle stays there.
    setSeenSize({ w: size.width, h: size.height });
    if (seenSize.w)
      setCam({
        ...cam,
        x: cam.x + (size.width - seenSize.w) / 2,
        y: cam.y + (size.height - seenSize.h) / 2,
      });
  } else if (ready && !fitted) {
    setFitted(true);
    setSeenSize({ w: size.width, h: size.height });
    const box = union([
      ...scene.frames.map((f) => ({ x: f.x, y: f.y - 80, w: f.w, h: f.h + 80 })),
      ...scene.items.map((i) => bbox(i)),
    ]);
    if (box) setCam(fit(box));
  }
  // The view goes out at most ten times a second.
  const lastView = useRef(0);
  const viewWait = () => VIEW_MS - (Date.now() - lastView.current);
  const sendView = useCallback(
    (at: Camera) => {
      lastView.current = Date.now();
      onView?.(visibleBox({ ...at, y: at.y - barH }, size.width, size.height - barH));
    },
    [size, onView, barH],
  );
  useEffect(() => {
    if (!ready) return;
    const wait = viewWait();
    if (wait <= 0) return sendView(cam);
    const id = setTimeout(() => sendView(cam), wait);
    return () => clearTimeout(id);
  }, [cam, ready, sendView]);
  /** Fingers move the board: shown on the next frame, drawn anew by `settle`. */
  const moveLive = (to: Camera) => {
    moving.current = to;
    movePaint.current ||= requestAnimationFrame(() => {
      movePaint.current = 0;
      const at = moving.current;
      if (!at) return;
      paint(at);
      if (viewWait() <= 0) sendView(at);
    });
  };

  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      setAnimate(null);
      if (e.ctrlKey || e.metaKey)
        setCam((c) =>
          zoomAt(c, [e.clientX - r.left, e.clientY - r.top], Math.exp(-e.deltaY * 0.01)),
        );
      else setCam((c) => ({ ...c, x: c.x - e.deltaX, y: c.y - e.deltaY }));
    };
    // iPadOS Scribble takes quick Apple Pencil strokes for handwriting and swallows their pointer
    // events, unless the page claims the touch. Text being typed and the controls keep theirs.
    const claim = (e: TouchEvent) => {
      const on = e.target as HTMLElement;
      if (e.cancelable && !on.isContentEditable && !on.closest("[data-ui]")) e.preventDefault();
    };
    el.addEventListener("wheel", wheel, { passive: false });
    el.addEventListener("touchmove", claim, { passive: false });
    return () => {
      el.removeEventListener("wheel", wheel);
      el.removeEventListener("touchmove", claim);
    };
  }, []);

  // ---- changes ----
  /**
   * `next` is the board made from `base` (the items when a drag began). Only that change goes on
   * the board as it is now, so a learner's line that came in meanwhile stays.
   */
  const commit = (next: BoardItem[], base: BoardItem[] = items, nextFrames?: Frame[]) => {
    if (next.length > MAX_ITEMS && next.length > base.length) return say(t("errors.full"));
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
      // Only their own marks can go or change (the eraser and the selection check that too).
      const removed = base
        .filter((i) => own.includes(i.id) && !next.some((j) => j.id === i.id))
        .map((i) => i.id);
      const changed = new Map(
        next
          .filter((i) => own.includes(i.id) && base.some((j) => j.id === i.id && j !== i))
          .map((i) => [i.id, i]),
      );
      removed.forEach((id) => onRemove?.(id));
      // A changed item goes again under its own id: the teacher puts it in place of the old one.
      [...added, ...changed.values()].forEach((i) => onAdd?.(i));
      const known = new Set(scene.items.map((i) => i.id));
      setMine((m) => [
        ...m.filter((i) => !known.has(i.id)).map((i) => changed.get(i.id) ?? i),
        ...added,
      ]);
      setEdits((e) => [
        ...e.filter(([b]) => scene.items.includes(b) && !changed.has(b.id)),
        ...scene.items.flatMap((i): [BoardItem, BoardItem][] =>
          changed.has(i.id) ? [[i, changed.get(i.id)!]] : [],
        ),
      ]);
      setGone((g) => [...g, ...removed]);
      setOwn((o) => [
        ...o.filter((id) => !removed.includes(id)).slice(-49),
        ...added.map((i) => i.id),
      ]);
    }
  };
  useImperativeHandle(ref, () => ({
    insert: (item, known) => commit(putUnder(items, item, known)),
  }));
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
  /**
   * Copies of `from` and of their `frame`, picked: a little below and right of the originals
   * when those are in view, otherwise in the middle of the view (they were cut, or you moved on).
   */
  const place = (from: BoardItem[], frame?: Frame) => {
    const box = frame ?? union(from.map((i) => bbox(i)));
    if (!box) return null;
    if (items.length + from.length > MAX_ITEMS || (frame && scene.frames.length >= MAX_FRAMES)) {
      say(t("errors.full"));
      return null;
    }
    const view = visibleBox(cam, size.width, size.height);
    const [cx, cy] = centerOf(box),
      [vx, vy] = centerOf(view);
    const seen = cx > view.x && cx < view.x + view.w && cy > view.y && cy < view.y + view.h;
    const [dx, dy] = seen ? [40 / cam.z, 40 / cam.z] : [vx - cx, vy - cy];
    const copies = from.map((i) => moveBy({ ...i, id: newId() }, dx, dy));
    const copy = frame && { ...frame, x: frame.x + dx, y: frame.y + dy };
    commit([...items, ...copies], items, copy ? [...scene.frames, copy] : undefined);
    setLoop(null);
    if (copy) {
      setSel([]);
      setFrameSel(scene.frames.length);
    } else {
      setTool("select");
      setSel(copies.map((c) => c.id));
    }
    return { items: copies, frame: copy };
  };
  const picked = () => items.filter((i) => sel.includes(i.id));
  const duplicate = () => place(picked());
  const layer = (how: Restack) => {
    const next = restack(items, sel, how);
    if (next.some((i, k) => i !== items[k])) commit(next);
  };
  // The next paste lands below this one, not on top of it.
  const paste = () => clip && setClip(place(clip.items, clip.frame) ?? clip);
  /** A frame and what sits on it, as the clipboard holds them. */
  const frameClip = (k: number) => ({
    items: onFrame(items, scene.frames[k]),
    frame: scene.frames[k],
  });
  /** The computer's clipboard gives up what it had: this copy is the one to paste next. */
  const takeClipboard = () => void navigator.clipboard?.writeText("Hoopo").catch(() => {});
  const copySel = () => {
    takeClipboard();
    if (sel.length) setClip({ items: picked() });
    else if (frameSel !== null) setClip(frameClip(frameSel));
  };
  const cut = () => {
    takeClipboard();
    if (sel.length) {
      setClip({ items: picked() });
      removeSel();
    } else if (frameSel !== null) {
      const taken = frameClip(frameSel);
      setClip(taken);
      commit(
        items.filter((i) => !taken.items.includes(i)),
        items,
        scene.frames.filter((_, j) => j !== frameSel),
      );
      setFrameSel(null);
    }
  };
  const deleteFrame = (k: number) =>
    setFrames(
      scene.frames.filter((_, j) => j !== k),
      null,
    );
  const nudge = (dx: number, dy: number) => {
    const ids = withAttached(items, sel);
    commit(items.map((i) => (ids.includes(i.id) ? moveBy(i, dx, dy) : i)));
    setLoop((l) => l && l.map((q): Point => [q[0] + dx, q[1] + dy]));
  };
  const setFrames = (next: Frame[], pick: number | null) => {
    commit(items, items, next);
    setFrameSel(pick);
  };
  const moveFrame = (k: number, by: -1 | 1) => {
    const next = [...scene.frames];
    [next[k], next[k + by]] = [next[k + by], next[k]];
    setFrames(next, k + by);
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
    if (next === "pen" || next === "highlighter" || next === "cover") setLastPen(next);
    setFrameSel(null);
    if (next !== "select") setSel([]);
    setLoop(null);
    setMenu(null);
  };
  /** A press on a tool's button: picks it, with its options, which stay until another tool. */
  const pressTool = (next: Tool, on: boolean) => {
    setRow(true);
    if (on) setMenu(null);
    else pickTool(next);
  };
  // The timer's own row and these menus take the same place while they are open.
  const covered = menu === "timer" || menu === "add" || menu === "plan" || menu === "paper";
  const shownRow = row && access !== "none" && !covered ? rowOf(tool) : null;
  // On a narrower board a row reaches undo and redo at the top left: it goes under them.
  const rowDrop = size.width < 1024 ? UNDO_ROOM : 0;

  useEffect(() => {
    if (access === "none") return;
    const key = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      // The colour picker keeps the focus after a pick, but nothing is typed in it.
      const inText =
        target.isContentEditable ||
        (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) && !target.matches("[type=color]"));
      // With Ctrl+Alt a shortcut works even while typing (a text box, the chat), so a pen
      // tablet's keys always do their job. AltGr looks the same on Windows, but types letters
      // (a Mac has no AltGr: there Firefox calls every Option press that).
      const altGr = e.getModifierState("AltGraph") && !/Mac/.test(navigator.platform);
      const pad = e.ctrlKey && e.altKey && !e.metaKey && !altGr;
      if (inText && !pad) return;
      const mod = (e.ctrlKey || e.metaKey) && !pad;
      // The key's place, not its letter: the shortcuts work on a Persian keyboard too.
      const letter = e.code.startsWith("Key") ? e.code.slice(3).toLowerCase() : "";
      const teacher = access === "all";
      const tool = KEYS[letter];
      const zoom = ZOOM_KEYS[e.code];
      const turn = PAGE_KEYS[e.code];
      if (pad) {
        if (letter !== "z" && !tool && !zoom && !turn) return;
        e.preventDefault();
        if (inText) target.blur();
        // Leaving a text box on the board is a change of its own: the next press undoes it.
        if (letter === "z" && editing) return;
      }
      if (zoom && (pad || !e.altKey)) {
        // Ctrl + and Ctrl - too: the browser's own zoom would only make the toolbar bigger.
        e.preventDefault();
        const at = hover.current ? local(hover.current) : centreOfView;
        moveCam(zoomAt(cam, at, zoom), !e.repeat);
      } else if (turn && teacher && (pad || (!mod && !e.altKey))) {
        e.preventDefault();
        // Not in the middle of a line, and one page for one press.
        if (!drag.current && !e.repeat) onStep?.(turn);
      } else if ((mod || pad) && letter === "z") {
        e.preventDefault();
        if (e.shiftKey && teacher) doRedo();
        else doUndo();
      } else if ((e.key === "Delete" || e.key === "Backspace") && sel.length) {
        e.preventDefault();
        removeSel();
      } else if (teacher && (e.key === "Delete" || e.key === "Backspace") && frameSel !== null) {
        e.preventDefault();
        deleteFrame(frameSel);
      } else if (teacher && mod && letter === "a") {
        e.preventDefault();
        pickTool("select");
        setSel(items.map((i) => i.id));
      } else if (teacher && mod && (letter === "c" || letter === "x")) {
        if (!sel.length && frameSel === null) return;
        e.preventDefault();
        if (letter === "c") copySel();
        else cut();
      } else if (teacher && mod && sel.length && /^Bracket(Left|Right)$/.test(e.code)) {
        // Ctrl ] / Ctrl [ one step, with Shift all the way (as in drawing apps).
        e.preventDefault();
        const up = e.code === "BracketRight";
        layer(e.shiftKey ? (up ? "front" : "back") : up ? "forward" : "backward");
      } else if (mod && letter === "d" && sel.length) {
        e.preventDefault();
        duplicate();
      } else if (sel.length && e.key.startsWith("Arrow")) {
        e.preventDefault();
        const step = (e.shiftKey ? 10 : 1) / cam.z;
        const [dx, dy] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1] }[e.key] ?? [
          0, 1,
        ];
        nudge(dx * step, dy * step);
      } else if (e.key === "Escape") {
        setSel([]);
        setMenu(null);
      } else if (pad || (!mod && !e.altKey)) {
        if (tool && (tools.includes(tool) || tool === "text")) pickTool(tool);
      }
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  });

  // ---- pointer input ----
  const selBox = () => union(items.filter((i) => sel.includes(i.id)).map((i) => bbox(i)));
  const shownLoop = tool === "lasso" && sel.length && loop ? loop : null;
  const hitAt = (target: Element, w: Point) => {
    const el = target.closest("[data-id]");
    const id = el?.getAttribute("data-id");
    // Thin ink is hard to hit exactly: anything within a finger's width counts.
    return (
      items.find((i) => i.id === id) ?? [...items].reverse().find((i) => inkNear(i, w, 10 / cam.z))
    );
  };

  /** Lets go of whatever was being drawn, erased or picked, keeping the board as it was. */
  /** Saves the line being drawn (a pen's end, or a new press finding the last line never ended). */
  const finishInk = (item: Extract<BoardItem, { kind: "stroke" }>) => {
    cancelAnimationFrame(liveFrame.current);
    liveFrame.current = 0;
    const pts = finishLine(live.current, SMOOTH_PX / cam.z);
    onGesture?.(null);
    commit([...items, ...splitStroke({ ...item, pts }, newId)]);
    live.current = [];
    liveInk.current?.clear();
  };
  const dropDrawing = () => {
    onGesture?.(null);
    cancelAnimationFrame(liveFrame.current);
    liveFrame.current = 0;
    live.current = [];
    liveInk.current?.clear();
    setDraft(null);
    setWorking(null);
    setLasso(null);
    setRub(null);
  };

  /** A sticky note that still says "New note" (they were made with it before): it opens empty. */
  const isUntouched = (i: NoteItem) => i.sticky && i.text === t("newNote");
  /** One tap writes in it; other text is picked by the first tap and opened by the next. */
  const isBlank = (i: BoardItem) => i.kind === "note" && i.sticky && (!i.text || isUntouched(i));
  /** Opens a text box for typing, the caret where it was pressed (as in note apps). */
  const typeIn = (id: string, at: Point | null) => {
    const note = items.find((i) => i.id === id);
    if (note) reveal(note);
    setSel([id]);
    setCaret(at);
    setFresh(null);
    const words = note?.kind === "note" && !isUntouched(note) ? note.text : "";
    setTypedRtl((directionOf(words) ?? (rtl ? "rtl" : "ltr")) === "rtl");
    setEditing(id);
  };
  /** How wide a text box gets to be: a line of text, but not wider than the view. */
  const textRoom = (style: TextStyle, zoom: number) =>
    Math.min(newTextWidth(style), (size.width / zoom) * 0.8);
  /** Moves a text box down when there is no room over it for the text bar. */
  const reveal = (note: BoardItem) => {
    const top = bbox(note).y * cam.z + cam.y,
      clear = barH + 24 + BAR_ROOM;
    if (top < clear) moveCam({ ...cam, y: cam.y + clear - top }, true);
  };
  const tapCover = (id: string) =>
    access === "all" && isCover(items.find((i) => i.id === id)) ? id : undefined;
  /** Opens the shut covers among these, or shuts them all when every one is open. */
  const flipCovers = (ids: string[]) => {
    const covers = items.filter((i) => ids.includes(i.id) && isCover(i));
    const to = covers.some((i) => i.kind === "shape" && i.cover === "shut") ? "open" : "shut";
    commit(items.map((i) => (covers.includes(i) ? { ...i, cover: to } : i)));
  };
  const tapNote = (id: string | undefined) =>
    id && canEdit(id) && items.some((i) => i.id === id && i.kind === "note") ? id : undefined;

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    // The room's own menus open over the board from its bar: a press there is not on the board.
    if (!e.currentTarget.contains(e.target as Element)) return;
    // A right click is no stroke; a pen's side button (reported as button 2) still writes.
    if ((e.target as Element).closest("[data-ui]") || (e.button === 2 && e.pointerType !== "pen"))
      return;
    // Inside the note being typed in: leave the press to the text (caret, selecting words).
    const note = (e.target as Element).closest("[data-note]")?.getAttribute("data-id");
    if (editing && note === editing) return;
    const pen = e.pointerType === "pen";
    // A palm resting on the screen while the stylus writes.
    if (!pen && stylusDown.current !== null) return;
    if (pen) {
      stylus.current = true;
      stylusDown.current = e.pointerId;
      // The last pen line never got its "up" (a lost event): keep it, as note apps do, not drop it.
      const stale = drag.current;
      if (stale?.mode === "ink" && inkByPen.current && live.current.length > 1)
        finishInk(stale.item);
      // A palm that landed first lets go of the board.
      if (pointers.current.size) {
        pointers.current.clear();
        drag.current = null;
        dropDrawing();
      }
    }
    if (document.activeElement instanceof HTMLElement && document.activeElement.isContentEditable)
      document.activeElement.blur();
    if (editing) {
      setEditing(null);
      // With the Text tool a press outside only finishes the text, as in note apps.
      if (tool === "text") return setSel([]);
    }
    setMenu(null);
    // A zoom still gliding goes to its end, so the pen lands where it points.
    setAnimate(null);
    // A finger may still be moving the board: the press counts from where it is now.
    const cam = settle();
    box0.current = viewport.current!.getBoundingClientRect();
    pointers.current.set(e.pointerId, local(e));
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // The pointer is already gone: carry on without capture.
    }
    if (pointers.current.size === 2) {
      // Two fingers zoom and pan; they never draw.
      const [a, b] = [...pointers.current.values()];
      dropDrawing();
      drag.current = {
        mode: "pinch",
        d0: Math.hypot(a[0] - b[0], a[1] - b[1]),
        mid0: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
        cam0: cam,
      };
      return;
    }
    const p = local(e),
      w = toWorld(p, cam);
    const startErase = () => {
      drag.current = { mode: "erase", before: items, now: items, way: [w] };
      if (e.pointerType !== "mouse") setRub(w);
      erase(drag.current, w);
    };
    // The pen's eraser (its other end, or a side button set to it) rubs out with any tool picked.
    if (pen && e.buttons & 32 && access !== "none") {
      setSel([]);
      setLoop(null);
      return startErase();
    }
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
        const ids = onFrame(items, f).map((i) => i.id);
        drag.current = { mode: "frame", k, start: w, ids, before: items };
      }
      return;
    }
    setFrameSel(null);
    const handle = (e.target as Element).closest("[data-h]")?.getAttribute("data-h");
    if (handle && access !== "none") {
      const ids = withAttached(items, sel);
      if (handle === "box") {
        drag.current = {
          mode: "move",
          ids,
          start: w,
          before: items,
          loop0: shownLoop,
          tap: sel.length === 1 ? (tapNote(sel[0]) ?? tapCover(sel[0])) : undefined,
          at: [e.clientX, e.clientY],
        };
      } else if (handle === "width") {
        const note = items.find((i) => i.id === sel[0])!;
        drag.current = {
          mode: "width",
          id: note.id,
          x0: bbox(note).x,
          sc: xf(note).sc,
          before: items,
        };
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
    const under = tool === "select" ? hitAt(e.target as Element, w) : undefined;
    // A learner picks only what they added; a press on anything else moves the board.
    const hit = under && canEdit(under.id) ? under : undefined;
    const finger = stylus.current && e.pointerType === "touch" && tool !== "select";
    if (e.button === 1 || tool === "hand" || finger || (tool === "select" && !hit)) {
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
        // A second press on the picked text box types in it; a press on a cover opens or shuts it.
        tap:
          ((sel.length === 1 && sel[0] === hit.id) || isBlank(hit) ? tapNote(hit.id) : undefined) ??
          tapCover(hit.id),
        at: [e.clientX, e.clientY],
      };
      return;
    }
    if (tool === "laser") {
      drag.current = { mode: "laser" };
      pointLaser(w);
      return;
    }
    if (tool === "eraser") return startErase();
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
    // Nothing picked: left alone, so a new pen line starts without drawing the page again.
    if (sel.length) setSel([]);
    if (tool === "pen" || tool === "highlighter") {
      const hl = tool === "highlighter";
      const item = {
        id: newId(),
        kind: "stroke" as const,
        pts: [w],
        color: hl ? HIGHLIGHTER : color,
        size: (hl ? 22 : width) / cam.z,
        op: hl ? 0.45 : 1,
      };
      live.current = [w];
      inkByPen.current = e.pointerType === "pen";
      drag.current = { mode: "ink", item };
      liveInk.current?.start({ ...item, color: shownInk(item.color, paper) });
      liveInk.current?.draw(live.current, []);
      onGesture?.({ t: "ink", ...look(item), z: cam.z, pts: live.current });
    } else if (tool === "cover") {
      setDraft({
        id: newId(),
        kind: "shape",
        shape: "line",
        a: w,
        b: w,
        color: tape.color,
        size: tape.width / cam.z,
        cover: "shut",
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
        size: width / cam.z,
        // Left out when plain, so a plain shape is saved as before fills and dashes.
        ...(shapeFill !== "none" && isClosed(tool as Shape) && { fill: shapeFill }),
        ...(shapeDash !== "solid" && { dash: shapeDash }),
      });
      drag.current = { mode: "draw" };
    } else if (tool === "text" && tapNote(note ?? undefined)) {
      // The Text tool on a text box types in it, rather than stacking a new one.
      typeIn(note!, [e.clientX, e.clientY]);
    } else if (tool === "sticky" || tool === "text") {
      const sticky = tool === "sticky",
        id = newId();
      // The box has a width, so its lines stand left, in the middle or right in it.
      const style = onBoard(sticky ? DEFAULT_STICKY : textStyle, cam.z);
      const wide = textRoom(style, cam.z),
        unit = 1 / cam.z;
      const note: BoardItem = {
        id,
        kind: "note",
        sticky,
        ...(sticky ? { unit } : { w: wide }),
        x: sticky ? w[0] - 130 * unit : textX(w[0], wide, sideOf(style, rtl), 10 * unit),
        y: w[1] - (sticky ? 100 : 24) * unit,
        text: "",
        fill: noteFill,
        style,
      };
      commit([...items, note]);
      if (access !== "none") {
        reveal(note);
        // The Text tool stays: tap again for the next text; a sticky note goes back to picking.
        if (sticky) setTool("select");
        setSel([id]);
        setEditing(id);
        setFresh(id);
        setCaret(null);
        setFreshX(w[0]);
        setTypedRtl(rtl);
      }
    }
  };

  /** Rubs out what is under the eraser; a learner only rubs out their own marks. */
  const erase = (d: Extract<Drag, { mode: "erase" }>, w: Point) => {
    const from = d.way.at(-1)!;
    d.way.push(w);
    if (access === "all") onGesture?.({ t: "erase", r: reach / cam.z, z: cam.z, pts: d.way });
    const left = eraseAlong(
      d.now,
      from,
      w,
      reach / cam.z,
      newId,
      (i) => access === "all" || own.includes(i.id) || !d.before.some((j) => j.id === i.id),
    );
    if (!left) return;
    d.now = left;
    setWorking(left);
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    hover.current = { clientX: e.clientX, clientY: e.clientY };
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, local(e));
    const d = drag.current;
    // A mouse shows the laser without pressing; a finger or pen draws it while pressed.
    if (tool === "laser" && (d?.mode === "laser" || (!d && e.pointerType === "mouse"))) {
      pointLaser(toWorld(local(e)));
      return;
    }
    if (!d || !pointers.current.has(e.pointerId)) return;
    if (d.mode === "ink") {
      // Every point the stylus reported since the last event, not only the last one.
      const pts = live.current;
      const events = e.nativeEvent.getCoalescedEvents?.() ?? [];
      ahead.current = (e.nativeEvent.getPredictedEvents?.() ?? [])
        .filter((ev) => ev.timeStamp - e.timeStamp <= AHEAD_MS)
        .map((ev) => toWorld(local(ev)));
      for (const ev of events.length ? events : [e.nativeEvent]) {
        const q = toWorld(local(ev));
        const last = pts[pts.length - 1];
        if (Math.hypot(q[0] - last[0], q[1] - last[1]) * cam.z >= MIN_STEP) pts.push(q);
      }
      liveFrame.current ||= requestAnimationFrame(() => {
        liveFrame.current = 0;
        liveInk.current?.draw(live.current, ahead.current);
      });
      onGesture?.({ t: "ink", ...look(d.item), z: cam.z, pts });
      return;
    }
    const p = local(e),
      w = toWorld(p);
    if (d.mode === "pinch") {
      const [a, b] = [...pointers.current.values()];
      if (!b) return;
      const k = Math.hypot(a[0] - b[0], a[1] - b[1]) / d.d0;
      const mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const z = clampZoom(d.cam0.z * k);
      const wm: Point = [(d.mid0[0] - d.cam0.x) / d.cam0.z, (d.mid0[1] - d.cam0.y) / d.cam0.z];
      moveLive({ x: mid[0] - wm[0] * z, y: mid[1] - wm[1] * z, z });
    } else if (d.mode === "pan") {
      moveLive({ x: d.cam0.x + p[0] - d.start[0], y: d.cam0.y + p[1] - d.start[1], z: d.cam0.z });
    } else if (d.mode === "draw") {
      setDraft((it) => (it?.kind === "shape" ? { ...it, b: w } : it));
      if (draft) onGesture?.({ t: "shape", item: { ...draft, b: w } });
    } else if (d.mode === "lasso") {
      setLasso((l) => (l ? [...l, w] : l));
    } else if (d.mode === "erase") {
      if (e.pointerType !== "mouse") setRub(w);
      erase(d, w);
    } else if (d.mode === "frame" || d.mode === "frameSize") {
      const dx = w[0] - d.start[0],
        dy = w[1] - d.start[1];
      const f = scene.frames[d.k];
      const moved =
        d.mode === "frame"
          ? { ...f, x: f.x + dx, y: f.y + dy }
          : { ...f, w: Math.max(300, f.w + dx), h: Math.max(200, f.h + dy) };
      setWorkingFrames(scene.frames.map((g, j) => (j === d.k ? moved : g)));
      onGesture?.({
        t: "move",
        ids: d.mode === "frame" ? d.ids : [],
        dx,
        dy,
        k: d.k,
        frame: moved,
      });
      if (d.mode === "frame")
        setWorking(d.before.map((i) => (d.ids.includes(i.id) ? moveBy(i, dx, dy) : i)));
    } else if (d.mode === "move") {
      const dx = w[0] - d.start[0],
        dy = w[1] - d.start[1];
      setWorking(d.before.map((i) => (d.ids.includes(i.id) ? moveBy(i, dx, dy) : i)));
      onGesture?.({ t: "move", ids: d.ids, dx, dy });
      if (d.loop0) setLoop(d.loop0.map((q): Point => [q[0] + dx, q[1] + dy]));
    } else if (d.mode === "width") {
      const w0 = Math.max(48 / (cam.z * d.sc), (w[0] - d.x0) / d.sc);
      setWorking(d.before.map((i) => (i.id === d.id && i.kind === "note" ? { ...i, w: w0 } : i)));
      onGesture?.({ t: "note", id: d.id, w: w0 });
    } else if (d.mode === "scale" || d.mode === "rotate") {
      let k = 1,
        rad = 0;
      if (d.mode === "scale") k = Math.max(0.1, Math.hypot(w[0] - d.c[0], w[1] - d.c[1]) / d.r0);
      else {
        rad = Math.atan2(w[1] - d.c[1], w[0] - d.c[0]) - d.a0;
        if (e.shiftKey) rad = Math.round(rad / (Math.PI / 12)) * (Math.PI / 12);
      }
      setWorking(d.before.map((i) => (d.ids.includes(i.id) ? transformAbout(i, d.c, k, rad) : i)));
      onGesture?.({ t: "turn", ids: d.ids, c: d.c, k, rad });
      if (d.loop0) setLoop(d.loop0.map((q) => pointAbout(q, d.c, k, rad)));
    }
  };

  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (stylusDown.current === e.pointerId) stylusDown.current = null;
    // A press the board never took (a palm, a click on the controls) ends nothing.
    const ours = pointers.current.delete(e.pointerId);
    if (!pointers.current.size) box0.current = null;
    ahead.current = [];
    const d = drag.current;
    // A finger or pen lifts the laser dot; a mouse keeps it while it is over the board.
    if (d?.mode === "laser" && e.pointerType !== "mouse") hideLaser();
    if (d?.mode === "erase") setRub(null);
    if (!ours || !d || (d.mode === "pinch" && pointers.current.size)) return;
    drag.current = null;
    settle();
    onGesture?.(null);
    if (d.mode === "ink") {
      finishInk(d.item);
    } else if (d.mode === "erase") {
      setWorking(null);
      commit(d.now, d.before);
    } else if (d.mode === "draw" && draft) {
      const tiny =
        draft.kind === "shape" &&
        Math.hypot(draft.a[0] - draft.b[0], draft.a[1] - draft.b[1]) < 3 / cam.z;
      if (!tiny) commit([...items, draft]);
      if (!tiny && isCover(draft)) say(t("coverHint"));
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
      d.mode === "move" &&
      d.tap &&
      d.at &&
      Math.hypot(e.clientX - d.at[0], e.clientY - d.at[1]) < 6
    ) {
      setWorking(null);
      if (isCover(items.find((i) => i.id === d.tap))) flipCovers([d.tap]);
      else typeIn(d.tap, d.at);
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
  /** Pictures side by side, where there is room: each shows its progress there until it is up. */
  const addPictures = (pictures: PdfPick[], release?: () => void) => {
    const coming = uploads?.list.map((u) => bbox(u.item)) ?? [];
    if (!uploads || items.length + coming.length + pictures.length > MAX_ITEMS) {
      release?.();
      return say(t("errors.full"));
    }
    const gap = 60,
      width = 640;
    const heights = pictures.map((p) => (width * p.h) / Math.max(1, p.w));
    const total = pictures.length * width + (pictures.length - 1) * gap;
    const centreY = toWorld([size.width / 2, size.height / 2])[1];
    const taken = [...scene.frames, ...coming];
    const spot = freeSpot(items, taken, total, Math.max(...heights), centreY);
    uploads.add(
      pictures.map(({ name, preview, make }, k) => ({
        name,
        preview,
        make,
        item: {
          id: newId(),
          kind: "image",
          fileId: "",
          x: spot.x + k * (width + gap),
          y: spot.y,
          w: width,
          h: heights[k],
        },
      })),
      release,
    );
    goTo(spot);
  };
  /** A listening clip, as a card in the middle of the view, the same size at any zoom. */
  const pickAudio = (file: File | undefined) => {
    setMenu(null);
    if (!file || !uploads) return;
    if (!file.type.startsWith("audio/")) return say(t("errors.file_type"));
    if (file.size > MAX_FILE_BYTES) return say(t("errors.file_size"));
    const [cx, cy] = toWorld([size.width / 2, size.height / 2]),
      w = 380,
      h = 112;
    const item: AudioItem = {
      id: newId(),
      kind: "audio",
      fileId: "",
      name: file.name.trim().slice(0, 120) || t("tools.clip"),
      x: cx - w / 2,
      y: cy - h / 2,
      w,
      h,
      sc: Math.min(1000, Math.max(0.01, 1 / cam.z)),
    };
    uploads.add([{ name: file.name, item, make: async () => file }]);
  };
  const pickImages = async (files: File[]) => {
    setMenu(null);
    const opened = await Promise.all(
      files.map(async (file) => {
        const bitmap = await createImageBitmap(file).catch(() => null);
        return bitmap && { file, bitmap, preview: URL.createObjectURL(file) };
      }),
    );
    const good = opened.filter((o) => o !== null);
    if (good.length < files.length) say(t("errors.file_type"));
    if (!good.length) return;
    addPictures(
      good.map(({ file, bitmap, preview }) => ({
        name: file.name,
        w: bitmap.width,
        h: bitmap.height,
        preview,
        make: () => readyPicture(file, bitmap),
      })),
      () =>
        good.forEach(({ bitmap, preview }) => {
          bitmap.close();
          URL.revokeObjectURL(preview);
        }),
    );
  };
  useEffect(() => {
    // Ctrl+V or Cmd+V: a picture copied anywhere (a screenshot, a web page, a file), or what was
    // copied on the board. Copying on the board empties the clipboard, so a picture is newer.
    const pasted = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement;
      if (access !== "all" || document.querySelector("dialog[open]")) return;
      if (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      const pictures = [...(e.clipboardData?.files ?? [])].filter((f) =>
        f.type.startsWith("image/"),
      );
      if (!pictures.length && !clip) return;
      e.preventDefault();
      if (pictures.length) void pickImages(pictures);
      else paste();
    };
    addEventListener("paste", pasted);
    return () => removeEventListener("paste", pasted);
  });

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

  /** Downloads the board as a picture or a PDF (a page for the whole board, then each frame). */
  const download = async (kind: "png" | "pdf") => {
    setMenu(null);
    say(t("exporting"));
    const made = await (kind === "pdf" ? boardPdf(allPages ?? [scene]) : boardPicture(scene)).catch(
      () => null,
    );
    if (!made) return say(t("errors.export"));
    if (made.missing) say(t("errors.exportMissing", { count: made.missing }));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(made.file);
    a.download = `board.${kind}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
  };

  // ---- rendering ----
  const z = cam.z;
  const centre = toWorld(centreOfView);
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
  // One text box picked: the text bar over it (docked under the top bar on phones).
  const noteSel =
    access !== "none" && sel.length === 1
      ? items.find((i): i is NoteItem => i.id === sel[0] && i.kind === "note")
      : undefined;
  const noteId = noteSel?.id;
  useLayoutEffect(() => {
    const el =
      noteId && viewport.current?.querySelector<HTMLElement>(`[data-note][data-id="${noteId}"]`);
    if (!el) return;
    const read = () => setNoteSize({ id: noteId, w: el.offsetWidth, h: el.offsetHeight });
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
    // Typing swaps the element for a fresh one.
  }, [noteId, editing]);
  const realBox =
    noteSel && noteSize?.id === noteSel.id
      ? { x: noteSel.x, y: noteSel.y, w: noteSize.w, h: noteSize.h }
      : undefined;
  const sb = access === "none" ? null : realBox ? bbox(noteSel!, realBox) : selBox();
  const pad = 12 / z;
  const box = sb && {
    x0: sb.x - pad,
    y0: sb.y - pad,
    x1: sb.x + sb.w + pad,
    y1: sb.y + sb.h + pad,
  };
  const editNote = (patch: Partial<NoteItem>) =>
    noteSel && commit(items.map((j) => (j.id === noteSel.id ? { ...noteSel, ...patch } : j)));
  // The size a text has on screen now, which is what the bar shows and changes.
  const noteZoom = z * (noteSel?.sc ?? 1);
  const barStyle = noteSel
    ? { ...styleOf(noteSel), size: Math.round(styleOf(noteSel).size * noteZoom) }
    : textStyle;
  const restyleNote = (picked: TextStyle) => {
    if (!noteSel) return setTextStyle(picked);
    const style =
      picked.size === barStyle.size
        ? { ...picked, size: styleOf(noteSel).size }
        : onBoard(picked, noteZoom);
    // An older text box is only as wide as its words: a side to stand on needs a width, and the
    // box keeps its left edge.
    if (noteSel.sticky || noteSel.w || style.align === styleOf(noteSel).align)
      return editNote({ style });
    const { tx = 0, sc = 1 } = noteSel;
    const from = realBox?.w ?? baseBox(noteSel).w,
      w = Math.max(from, textRoom(style, z * sc));
    editNote({ style, w, tx: tx - ((w - from) / 2) * (1 - sc) });
  };
  // Beside the picked things, so the change shows as it is made; under its button if no room.
  const styleSpot = (b: NonNullable<typeof box>) => {
    const W = 320,
      right = b.x1 * z + cam.x + 16,
      left = b.x0 * z + cam.x - 16 - W,
      top = Math.max(barH + 8, b.y0 * z + cam.y);
    if (right + W < size.width) return { left: right, top };
    if (left > 0) return { left, top };
    return {
      left: Math.min(Math.max(size.width / 2 - W / 2, 8), size.width - W - 8),
      top: selTop + 56,
    };
  };
  // The picked shapes: the Style button restyles them all at once.
  const shapeSel = box
    ? items.filter((i): i is ShapeItem => sel.includes(i.id) && i.kind === "shape" && !i.cover)
    : [];
  const coverSel = box ? items.filter((i): i is ShapeItem => sel.includes(i.id) && isCover(i)) : [];
  const coverShut = coverSel.some((i) => i.cover === "shut");
  const restyle = (patch: Partial<ShapeItem>) =>
    commit(
      items.map((i) => {
        if (i.kind !== "shape" || !sel.includes(i.id)) return i;
        const { fill, dash, ...rest } = { ...i, ...patch };
        // Plain is left out, as on a new shape; only a closed shape has an inside.
        return {
          ...rest,
          ...(fill && fill !== "none" && isClosed(i.shape) && { fill }),
          ...(dash && dash !== "solid" && { dash }),
        };
      }),
    );
  const narrow = size.width < 768;
  // While typing only the text bar shows: no handles or selection bar in the way of the words.
  const typing = !!noteSel && editing === noteSel.id;
  // The rows over the picked things (the text bar on wide boards, then the selection bar) go
  // above them, clear of the turning handle; below them when there is no room; and at the top of
  // the board when there is none there either.
  const textRow = !!noteSel && !narrow;
  const rows = (typing ? 0 : 1) + (textRow ? 1 : 0);
  const minTop = barH + 8 + (noteSel && narrow ? BAR_ROOM : 0);
  const above = box ? box.y0 * z + cam.y - (typing ? -8 : 55) - BAR_ROOM * rows : 0;
  const below = box ? box.y1 * z + cam.y + 16 : 0;
  const rowsTop =
    above >= minTop
      ? above
      : below + BAR_ROOM * rows < size.height
        ? Math.max(minTop, below)
        : minTop;
  const selTop = rowsTop + (textRow ? BAR_ROOM : 0);
  const textBar = noteSel
    ? { x: box ? ((box.x0 + box.x1) / 2) * z + cam.x : 0, y: rowsTop }
    : shownRow === "text"
      ? { x: size.width / 2, y: barH + 8 + rowDrop }
      : null;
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
              ? eraserCursor(reach)
              : tool === "cover"
                ? tapeCursor(tape.color)
                : tool === "lasso"
                  ? LASSO_CURSOR
                  : tool === "sticky"
                    ? STICKY_CURSOR
                    : tool === "text"
                      ? "text"
                      : tool === "laser"
                        ? "none"
                        : "crosshair";

  // The board's own place and size on screen; the teacher's lines on a learner's board share it.
  // A duration alone animates too (CSS transitions "all"), so without a glide there is none: the
  // board would trail the fingers.
  const worldClass = `absolute origin-top-left ${animate ? `transition-transform motion-reduce:transition-none ${animate === "glide" ? "duration-500 ease-out" : "duration-150 ease-linear"}` : ""}`;
  const worldStyle = {
    left: 0,
    top: 0,
    transform: `translate(${cam.x}px,${cam.y}px) scale(${z})`,
  };
  // Lesson frames, paper and paste: after the tools, or alone for someone who has none.
  const pageKeys = (
    <>
      {(scene.frames.length > 0 || access === "all") && (
        <ToolButton
          icon={ListOrdered}
          label={t("plan")}
          pressed={menu === "plan"}
          expanded={menu === "plan"}
          onClick={() => setMenu(menu === "plan" ? null : "plan")}
        />
      )}
      {access === "all" && onChange && (
        <ToolButton
          icon={NotebookText}
          label={t("paper.title")}
          pressed={menu === "paper"}
          expanded={menu === "paper"}
          onClick={() => setMenu(menu === "paper" ? null : "paper")}
        />
      )}
      {access === "all" && clip && (
        <ToolButton icon={ClipboardPaste} label={t("paste")} onClick={paste} />
      )}
    </>
  );
  const inBar = (bar: ReactElement) =>
    barTo === undefined ? bar : barTo ? createPortal(bar, barTo) : null;

  return (
    <div
      ref={(el) => {
        viewport.current = el;
        setBox(el);
      }}
      role="application"
      aria-label={t("label")}
      // clip, not hidden: nothing (a focused button, a hover label) can scroll the board sideways.
      className={`relative touch-none overflow-clip select-none [-webkit-touch-callout:none] ${className}`}
      style={{ cursor, ...paperStyle(paper, z, cam.x, cam.y) }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      // A pen that lost its grip without lifting (a system gesture) still ends its stroke.
      onLostPointerCapture={onPointerUp}
      onPointerLeave={() => {
        hover.current = null;
        hideLaser();
      }}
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
        if (tapNote(id ?? undefined)) typeIn(id!, [e.clientX, e.clientY]);
      }}
    >
      <div ref={sheet} className="absolute inset-0 origin-top-left will-change-transform">
        {/* World coordinates are physical: the board itself is the same in both languages. */}
        <div dir="ltr" className={worldClass} style={worldStyle}>
          {/* Frame bodies first, so no frame hides another's title or corner. */}
          {frames.map((f, k) => (
            <div
              key={k}
              className={`absolute rounded-[22px] border-2 ${frameSel === k ? "border-teal" : dark ? "border-white/25" : "border-hairline"}`}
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
                  className={`absolute rounded-lg px-2 font-sans font-bold whitespace-nowrap ${dark && frameSel !== k ? "text-white hover:text-navy" : "text-navy"} ${access === "all" ? "cursor-move hover:bg-teal-soft" : ""} ${frameSel === k ? "bg-teal-soft" : ""}`}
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
          {/* Everything in the list's order, later over earlier: ink drawn together in one
            picture while nothing else comes between. */}
          {runs.map((run, k) => {
            const head = run[0];
            if (head.kind === "image")
              // Pages that arrive change places: the key doesn't, or all would load again.
              return (
                <Pictures key={run.map((i) => i.id).sort()[0]} items={run} alt={t("picture")} />
              );
            if (head.kind === "audio")
              return <Clips key={head.id} items={run} cue={cue} onCue={onCue} />;
            if (head.kind !== "note")
              return (
                <svg
                  // By place, not by its first line: rubbing that out must not draw the rest again.
                  key={`ink${k}`}
                  className="absolute start-0 top-0 overflow-visible"
                  width="1"
                  height="1"
                  aria-hidden="true"
                >
                  <Ink items={run} paper={paper} />
                </svg>
              );
            return (
              <Fragment key={head.id}>
                {run.map((i) =>
                  i.kind === "note" ? (
                    <Note
                      // A fresh element for each edit: typing leaves the DOM unlike React's copy.
                      key={`${i.id}:${editing === i.id}`}
                      item={i}
                      editing={editing === i.id}
                      blank={isUntouched(i)}
                      rtl={typedRtl}
                      zoom={z}
                      at={editing === i.id ? caret : null}
                      paper={paper}
                      onType={(text) => {
                        onGesture?.({ t: "note", id: i.id, text: text.slice(0, MAX_NOTE) });
                        const dir = directionOf(text);
                        if (!dir) return;
                        setTypedRtl(dir === "rtl");
                        // A new text starts where it was asked for: Persian runs left from there,
                        // English right.
                        if (fresh !== i.id || !i.w || styleOf(i).align !== "start") return;
                        const x = textX(freshX, i.w, dir === "rtl" ? "right" : "left", 10 / z);
                        if (x !== i.x) commit(items.map((j) => (j.id === i.id ? { ...i, x } : j)));
                      }}
                      onDone={(text) => {
                        onGesture?.(null);
                        setEditing(null);
                        setFresh(null);
                        const typed = text.trim().slice(0, MAX_NOTE);
                        // A text box left empty goes (as in note apps); an empty sticky note stays.
                        if (!i.sticky && !typed) {
                          setSel((s) => s.filter((id) => id !== i.id));
                          return commit(items.filter((j) => j.id !== i.id));
                        }
                        if (typed !== i.text)
                          commit(items.map((j) => (j.id === i.id ? { ...i, text: typed } : j)));
                      }}
                    />
                  ) : null,
                )}
              </Fragment>
            );
          })}
          {uploads?.list.map((u) => (
            <UploadCard
              key={u.item.id}
              upload={u}
              zoom={z}
              onRetry={() => uploads.retry(u.item.id)}
              onCancel={() => uploads.cancel(u.item.id)}
            />
          ))}
          <svg
            className="absolute start-0 top-0 overflow-visible"
            width="1"
            height="1"
            aria-hidden="true"
          >
            {draft?.kind === "shape" && <InkPath item={draft} paper={paper} />}
            {shownLoop && (
              <path
                d={`M${shownLoop.map((q) => `${q[0].toFixed(1)} ${q[1].toFixed(1)}`).join(" L ")} Z`}
                fill="rgba(14,124,127,.08)"
                stroke="#0e7c7f"
                strokeWidth={2 / z}
                strokeDasharray={`${8 / z} ${6 / z}`}
              />
            )}
            {rub && (
              <circle
                cx={rub[0]}
                cy={rub[1]}
                r={reach / z}
                fill="rgba(255,255,255,.4)"
                stroke="#1b2540"
                strokeWidth={1.2 / z}
              />
            )}
            {[dot, ...(laser ?? [])].map((q, k) =>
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
                // Open while drawn, like a pencil line round the things (as in note apps); it
                // closes itself only to pick them.
                d={`M${lasso.map((q) => `${q[0].toFixed(1)} ${q[1].toFixed(1)}`).join(" L ")}`}
                fill="none"
                stroke="#0e7c7f"
                strokeWidth={2 / z}
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray={`${8 / z} ${6 / z}`}
              />
            )}
          </svg>
          {box && !typing && (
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
              {noteSel && !noteSel.rot && (
                <div
                  data-h="width"
                  title={t("text.width")}
                  className="absolute cursor-ew-resize rounded-full border-teal bg-white"
                  style={{
                    left: box.x1 - 6 / z,
                    top: (box.y0 + box.y1) / 2 - 18 / z,
                    width: 12 / z,
                    height: 36 / z,
                    borderWidth: 3 / z,
                  }}
                />
              )}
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

        {gestures && (
          <RemoteInk feed={gestures} paper={paper} className={worldClass} style={worldStyle} />
        )}
      </div>
      <LiveInk ref={liveInk} cam={cam} />

      {/* ---- controls: one navy bar along the top, so the board below is free (as in GoodNotes).
           One row when it fits; on narrower boards the tools take a row of their own. ---- */}
      {inBar(
        <div
          ref={(el) => {
            setBar(el);
            setBarEl(el);
          }}
          data-ui
          className={`@container z-20 ${barTo === undefined ? "absolute inset-x-0 top-0" : "relative"}`}
        >
          <div className={`flex flex-wrap gap-1 shadow-[0_6px_18px_rgba(27,37,64,.18)] ${TOP_BAR}`}>
            <div className="flex min-w-0 items-center gap-1">
              {lead}
              {access === "none" && pageKeys}
            </div>

            {tools.length > 0 && (
              <div
                role="toolbar"
                aria-label={t("toolbar")}
                // Until the teacher allows it, a learner's tools show but do nothing.
                inert={locked && access === "none"}
                title={locked && access === "none" ? t("live.locked") : undefined}
                className={`${locked && access === "none" ? "opacity-40 @max-[40rem]:hidden" : ""} ${lead || trail ? "@max-[40rem]:order-last @max-[40rem]:basis-full" : ""} flex min-w-0 flex-1 items-center justify-center-safe gap-1 overflow-x-auto md:gap-1.5 md:pointer-coarse:gap-1 [scrollbar-width:none] @min-[40rem]:order-last @min-[40rem]:w-full @min-[40rem]:flex-none @min-[40rem]:flex-wrap @min-[40rem]:overflow-visible @min-[40rem]:border-t @min-[40rem]:border-white/10 @min-[40rem]:pt-1 @min-[60rem]:order-none @min-[60rem]:w-auto @min-[60rem]:flex-1 @min-[60rem]:border-0 @min-[60rem]:pt-0`}
              >
                {navTools.map((k) => (
                  <ToolButton
                    key={k}
                    icon={TOOL_ICONS[k]}
                    label={t(`tools.${k}`)}
                    pressed={tool === k}
                    onClick={() => pickTool(k)}
                  />
                ))}
                {penTools.length > 0 && (
                  <ToolButton
                    icon={TOOL_ICONS[penShown]}
                    label={t(`tools.${penShown}`)}
                    dot={penShown === "pen" ? color : penShown === "cover" ? tape.color : undefined}
                    pressed={penOn}
                    expanded={penOn ? shownRow === "ink" : undefined}
                    onClick={() => pressTool(penShown, penOn)}
                  />
                )}
                {tools.includes("eraser") && (
                  <ToolButton
                    icon={Eraser}
                    label={t("tools.eraser")}
                    pressed={tool === "eraser"}
                    expanded={tool === "eraser" ? shownRow === "eraser" : undefined}
                    onClick={() => pressTool("eraser", tool === "eraser")}
                  />
                )}
                <ToolButton
                  icon={shapeOn ? SHAPE_ICONS[tool as Shape] : Shapes}
                  label={t("tools.shapes")}
                  dot={color}
                  pressed={shapeOn}
                  expanded={shapeOn && shownRow === "ink"}
                  onClick={() => pressTool("arrow", shapeOn)}
                />
                {tools.length > 0 && (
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
                      expanded={tool === "text" ? shownRow === "text" : undefined}
                      onClick={() => pressTool("text", tool === "text")}
                    />
                  </>
                )}
                {onTimer && (
                  <ToolButton
                    icon={Timer}
                    label={t("tools.timer")}
                    pressed={menu === "timer"}
                    expanded={menu === "timer"}
                    onClick={() => setMenu(menu === "timer" ? null : "timer")}
                  />
                )}
                {uploads && (
                  <>
                    <input
                      ref={audioInput}
                      type="file"
                      hidden
                      accept="audio/mpeg,audio/mp4,audio/x-m4a,audio/webm,audio/ogg"
                      onChange={(e) => {
                        pickAudio(e.target.files?.[0]);
                        e.target.value = "";
                      }}
                    />
                    <ToolButton
                      icon={Headphones}
                      label={t("tools.addAudio")}
                      onClick={() => audioInput.current?.click()}
                    />
                    <ToolButton
                      icon={Paperclip}
                      label={t("tools.add")}
                      pressed={menu === "add"}
                      expanded={menu === "add"}
                      onClick={() => setMenu(menu === "add" ? null : "add")}
                    />
                  </>
                )}
                <span aria-hidden="true" className="mx-1 h-7 w-px bg-white/20 md:h-5" />
                {access !== "none" && pageKeys}
              </div>
            )}

            <div className="ms-auto flex items-center gap-1 text-sm">
              {!noExport && (
                <span ref={setDlEl} className="inline-flex">
                  <ToolButton
                    icon={Share}
                    label={t("export")}
                    pressed={menu === "export"}
                    expanded={menu === "export"}
                    onClick={() => setMenu(menu === "export" ? null : "export")}
                  />
                </span>
              )}
              {trail}
            </div>
          </div>

          {/* The chosen tool's options: one row, open until another tool is picked. */}
          <MenuLayer at={barEl} low drop={rowDrop}>
            {shownRow === "eraser" && (
              <OptionRow label={t("eraserSize")}>
                {ERASER_SIZES.map((r, k) => (
                  <RowButton
                    key={r}
                    label={t(`eraserSizes.${(["small", "medium", "large"] as const)[k]}`)}
                    pressed={reach === r}
                    onClick={() => setReach(r)}
                  >
                    <span
                      className="rounded-full border-2 border-navy"
                      style={{ width: 8 + 5 * k, height: 8 + 5 * k }}
                    />
                  </RowButton>
                ))}
              </OptionRow>
            )}
            {shownRow === "ink" && (
              <OptionRow>
                {(shapeOn || penTools.length > 1) && (
                  <RowGroup label={t(shapeOn ? "tools.shapes" : "tools.pens")} first>
                    {(shapeOn ? SHAPES : penTools).map((s) => {
                      const Icon = TOOL_ICONS[s];
                      return (
                        <RowButton
                          key={s}
                          label={t(`tools.${s}`)}
                          pressed={tool === s}
                          tool
                          onClick={() => pickTool(s)}
                        >
                          <Icon aria-hidden size={18} />
                        </RowButton>
                      );
                    })}
                  </RowGroup>
                )}
                {/* Tape: its colour and width. */}
                {tool === "cover" && (
                  <>
                    <RowGroup label={t("tapeWidth")}>
                      {TAPE_WIDTHS.map((px, k) => (
                        <RowButton
                          key={px}
                          label={t(`tapeWidths.${(["thin", "medium", "thick"] as const)[k]}`)}
                          pressed={tape.width === px}
                          onClick={() => setTape({ ...tape, width: px })}
                        >
                          <span className="w-5 rounded-[2px] bg-navy" style={{ height: px / 5 }} />
                        </RowButton>
                      ))}
                    </RowGroup>
                    <RowGroup label={t("tapeColor")}>
                      {TAPE_COLORS.map((c, k) => (
                        <RowButton
                          key={c}
                          label={t(
                            `tapeColors.${(["green", "yellow", "pink", "blue"] as const)[k]}`,
                          )}
                          pressed={tape.color === c}
                          onClick={() => setTape({ ...tape, color: c })}
                        >
                          <span
                            className="h-2.5 w-5 -rotate-12 rounded-[2px]"
                            style={{ background: c }}
                          />
                        </RowButton>
                      ))}
                    </RowGroup>
                  </>
                )}
                {/* The highlighter keeps its own colour and size. */}
                {isInk(tool) && (
                  <InkOptions
                    first={!shapeOn && penTools.length < 2}
                    color={color}
                    onColor={setColor}
                    width={width}
                    onWidth={setWidth}
                    paper={paper}
                    shape={
                      shapeOn
                        ? {
                            fill: shapeFill,
                            onFill: setShapeFill,
                            dash: shapeDash,
                            onDash: setShapeDash,
                            closed: isClosed(tool as Shape),
                          }
                        : undefined
                    }
                  />
                )}
              </OptionRow>
            )}
          </MenuLayer>
          {/* The bar's menus open under it, in <body>, so no face or video can cover them. */}
          <MenuLayer at={barEl}>
            {menu === "timer" && onTimer && (
              <OptionRow label={t("tools.timer")}>
                {TIMER_MINUTES.map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => {
                      onTimer(Date.now() + n * 60_000);
                      setMenu(null);
                    }}
                    className={`px-2 hover:bg-surface ${ROW_KEY}`}
                  >
                    {t("timer.minutes", { n })}
                  </button>
                ))}
                {timer && (
                  <button
                    type="button"
                    onClick={() => {
                      onTimer(null);
                      setMenu(null);
                    }}
                    className={`px-2 text-red-700 hover:bg-red-50 ${ROW_KEY}`}
                  >
                    {t("timer.stop")}
                  </button>
                )}
              </OptionRow>
            )}
            {menu === "add" && (
              <div
                role="group"
                aria-label={t("tools.add")}
                className="absolute inset-x-0 top-full mx-auto mt-2 w-56 rounded-[14px] border border-hairline bg-white p-1.5 shadow-[0_12px_32px_rgba(27,37,64,.18)]"
              >
                <FileItem
                  icon={ImagePlus}
                  label={t("tools.image")}
                  accept="image/jpeg,image/png,image/webp"
                  onFile={(f) => f?.type.startsWith("image/") && void pickImages([f])}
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
            {menu === "plan" && (
              <div className="absolute inset-x-0 top-full mx-auto mt-2 w-64 max-w-[calc(100%-1rem)] rounded-[14px] border border-hairline bg-white p-2 shadow-[0_12px_32px_rgba(27,37,64,.18)]">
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
                {access === "all" && scene.frames.length < MAX_FRAMES && (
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
            {menu === "paper" && (
              // A popover under the bar; a sheet from the bottom on phones.
              <div className="absolute inset-x-0 top-full mx-auto mt-2 w-[30rem] max-w-[calc(100%-1rem)] rounded-[18px] border border-hairline bg-white p-4 shadow-[0_16px_40px_rgba(27,37,64,.2)] max-md:fixed max-md:inset-x-0 max-md:top-auto max-md:bottom-0 max-md:w-auto max-md:max-w-none max-md:rounded-b-none max-md:pb-6">
                <h2 className="mb-3 font-sans text-base font-bold tracking-normal text-navy normal-case">
                  {t("paper.title")}
                </h2>
                <div className="flex gap-3 overflow-x-auto p-1">
                  {PATTERNS.map((kind) => (
                    <button
                      key={kind}
                      type="button"
                      aria-pressed={paper.kind === kind}
                      onClick={() => setPaper({ ...paper, kind })}
                      className={`flex shrink-0 flex-col items-center gap-1.5 text-xs text-navy ${paper.kind === kind ? "font-semibold" : ""}`}
                    >
                      <span
                        className={`h-24 w-[4.5rem] rounded-[10px] max-md:h-[4.75rem] max-md:w-[3.75rem] ${paper.kind === kind ? "ring-3 ring-teal" : "ring-1 ring-hairline"}`}
                        style={paperStyle({ ...paper, kind }, 0.6)}
                      />
                      {t(`paper.kinds.${kind}`)}
                    </button>
                  ))}
                </div>
                <h3 className="mt-4 mb-2 text-sm font-semibold text-navy-muted">
                  {t("paper.color")}
                </h3>
                <div className="flex flex-wrap gap-2">
                  {PAPER_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      aria-pressed={paper.color === c}
                      onClick={() => setPaper({ ...paper, color: c })}
                      className={`flex min-h-11 items-center gap-2 rounded-[12px] border ps-1.5 pe-3 text-sm text-navy ${paper.color === c ? "border-teal bg-teal-soft font-semibold" : "border-hairline hover:bg-surface"}`}
                    >
                      <span
                        className="size-6 rounded-full shadow-[inset_0_0_0_1px_rgba(27,37,64,.25)]"
                        style={{ background: PAPER_FILL[c] }}
                      />
                      {t(`paper.colors.${c}`)}
                    </button>
                  ))}
                </div>
                <p className="mt-4 border-t border-hairline pt-3 text-xs text-navy-muted">
                  {t("paper.hint")}
                </p>
              </div>
            )}
          </MenuLayer>
          {/* The download menu opens right under its own button. */}
          <MenuLayer at={dlEl}>
            {menu === "export" && (
              <div className="absolute start-1/2 top-full mt-3 w-60 -translate-x-1/2 rtl:translate-x-1/2 rounded-[14px] border border-hairline bg-white p-1.5 shadow-[0_12px_32px_rgba(27,37,64,.18)]">
                {(
                  [
                    ["png", ImageDown, t("exportPng")],
                    ["pdf", FileDown, t("exportPdf")],
                  ] as const
                ).map(([kind, Icon, label]) => (
                  <button
                    key={kind}
                    type="button"
                    onClick={() => void download(kind)}
                    className="flex min-h-touch w-full items-center gap-2 rounded-lg px-2 text-start text-sm text-navy hover:bg-surface"
                  >
                    <Icon aria-hidden size={18} />
                    {label}
                  </button>
                ))}
                {onSavePlan && (
                  <div className="mt-1 border-t border-hairline pt-1">
                    <MenuRow
                      icon={NotebookText}
                      label={t("exportPlan")}
                      onClick={() => {
                        setMenu(null);
                        onSavePlan();
                      }}
                    />
                  </div>
                )}
              </div>
            )}
          </MenuLayer>
        </div>,
      )}

      {/* Undo and redo float at the top left, as zoom does at the bottom left. Over the faces, so
          they are always in reach. */}
      {access !== "none" && (
        <div
          data-ui
          dir="ltr"
          className={`absolute start-3 z-20 flex items-center gap-0.5 p-0.5 ${GLASS_BAR}`}
          style={{ top: barH + 12 + (textBar && narrow ? BAR_ROOM : 0) }}
        >
          {learner ? (
            <ToolButton
              icon={Undo2}
              label={t("undoMine")}
              disabled={!own.length}
              onClick={doUndo}
            />
          ) : (
            <>
              <ToolButton icon={Undo2} label={t("undo")} disabled={!undo.length} onClick={doUndo} />
              <ToolButton icon={Redo2} label={t("redo")} disabled={!redo.length} onClick={doRedo} />
            </>
          )}
        </div>
      )}

      {/* Zoom floats at the board's bottom corner, off the crowded bar; a phone pinches instead. */}
      <div
        data-ui
        className={`absolute bottom-3 z-10 ltr:start-3 rtl:end-3 flex items-center gap-0.5 p-0.5 max-md:hidden [@media(max-height:500px)]:hidden ${GLASS_BAR}`}
      >
        <ToolButton
          icon={Minus}
          label={t("zoomOut")}
          onClick={() => moveCam(zoomAt(cam, centreOfView, 0.8), true)}
        />
        <ToolButton
          icon={Maximize}
          label={t("zoomValue", { value: Math.round(z * 100) / 100 })}
          tip={t("fit")}
          onClick={fitAll}
          wide
        />
        <ToolButton
          icon={Plus}
          label={t("zoomIn")}
          onClick={() => moveCam(zoomAt(cam, centreOfView, 1.25), true)}
        />
      </div>

      {/* The pages: step with the arrows, open the list from the counter (the teacher's board). */}
      {pageMenu && (
        <div
          data-ui
          className={`absolute bottom-3 start-1/2 z-10 flex -translate-x-1/2 items-center gap-0.5 p-0.5 rtl:translate-x-1/2 rtl:[&_svg]:-scale-x-100 ${GLASS_BAR}`}
        >
          {menu === "pages" && pageMenu && (
            <div className="absolute bottom-full start-1/2 mb-2 max-h-[60vh] w-72 max-w-[calc(100vw-1rem)] -translate-x-1/2 rtl:translate-x-1/2 overflow-y-auto rounded-[14px] border border-hairline bg-white p-2 text-navy shadow-[0_12px_32px_rgba(27,37,64,.18)]">
              {pageMenu.list}
            </div>
          )}
          <ToolButton
            icon={ChevronLeft}
            label={t("pagePrev")}
            disabled={pageMenu.index === 0}
            onClick={() => onStep?.(-1)}
          />
          <ToolButton
            icon={Files}
            label={pageMenu.label}
            pressed={menu === "pages"}
            expanded={menu === "pages"}
            onClick={() => setMenu(menu === "pages" ? null : "pages")}
            wide
          />
          <ToolButton
            icon={ChevronRight}
            label={t("pageNext")}
            disabled={pageMenu.index === pageMenu.count - 1}
            onClick={() => onStep?.(1)}
          />
        </div>
      )}

      {/* The page's own controls (live class switches, the page's name) float under the bar. */}
      {children && (
        <div
          data-ui
          className="absolute start-3 z-10 flex flex-wrap items-start gap-2 ltr:start-28"
          style={{ top: barH + 12 }}
        >
          {children}
        </div>
      )}

      {access === "all" && frameSel !== null && frames[frameSel] && renaming === null && (
        <div
          data-ui
          className={`absolute z-10 flex items-center gap-0.5 p-0.5 text-sm in-data-moving:invisible ${GLASS_BAR}`}
          style={{
            left: frames[frameSel].x * z + cam.x,
            top: Math.max(barH + 8, (frames[frameSel].y - 76) * z + cam.y - 56),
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
          <button
            type="button"
            aria-label={t("frameEarlier")}
            disabled={frameSel === 0}
            onClick={() => moveFrame(frameSel, -1)}
            className="group relative grid size-11 place-items-center rounded-lg hover:bg-white/10 disabled:opacity-40"
          >
            <ArrowLeft aria-hidden size={16} className="rtl:rotate-180" />
            <IconTip text={t("frameEarlier")} hidden />
          </button>
          <button
            type="button"
            aria-label={t("frameLater")}
            disabled={frameSel === frames.length - 1}
            onClick={() => moveFrame(frameSel, 1)}
            className="group relative grid size-11 place-items-center rounded-lg hover:bg-white/10 disabled:opacity-40"
          >
            <ArrowRight aria-hidden size={16} className="rtl:rotate-180" />
            <IconTip text={t("frameLater")} hidden />
          </button>
          <button
            type="button"
            onClick={cut}
            className="flex min-h-11 items-center gap-1.5 rounded-lg px-2.5 hover:bg-white/10"
          >
            <Scissors aria-hidden size={16} />
            {t("cut")}
          </button>
          <button
            type="button"
            onClick={() => deleteFrame(frameSel)}
            className="flex min-h-11 items-center gap-1.5 rounded-lg px-2.5 hover:bg-white/10"
          >
            <Trash2 aria-hidden size={16} />
            {t("deleteFrame")}
          </button>
        </div>
      )}

      {timer && <ClassTimer key={timer} end={timer} top={barH + 8} />}

      {textBar && (
        <div
          ref={setTextBarBox}
          data-ui
          className={`absolute z-20 in-data-moving:invisible ${
            narrow
              ? "inset-x-0 overflow-x-auto border-b border-hairline bg-white px-2 py-1.5 shadow-[0_6px_18px_rgba(27,37,64,.12)] [scrollbar-width:none]"
              : `-translate-x-1/2 rounded-full p-1.5 ${GLASS}`
          }`}
          style={
            narrow
              ? { top: barH }
              : {
                  // Over the text, but whole on the board even at its edge.
                  left: Math.min(
                    Math.max(textBar.x, textBarBox.width / 2 + 16),
                    size.width - textBarBox.width / 2 - 16,
                  ),
                  top: textBar.y,
                }
          }
        >
          <TextBar
            style={barStyle}
            onStyle={restyleNote}
            fill={noteSel?.sticky ? noteSel.fill : undefined}
            onFill={
              noteSel?.sticky
                ? (fill) => {
                    setNoteFill(fill);
                    editNote({ fill });
                  }
                : undefined
            }
            paper={paper}
            rtl={rtl}
            textRtl={!noteSel ? rtl : typing ? typedRtl : directionOf(noteSel.text) === "rtl"}
            // Under the text there is nothing to stay off.
            room={textBar.y > above ? 0 : textBar.y}
            sheet={narrow}
          />
        </div>
      )}

      {box && !typing && (
        <div
          ref={setSelBar}
          data-ui
          className={`absolute z-10 flex -translate-x-1/2 items-center gap-0.5 p-0.5 text-sm whitespace-nowrap in-data-moving:invisible ${GLASS_BAR}`}
          style={{
            // Over the picked things, but whole on the board even at its edge.
            left: Math.min(
              Math.max(((box.x0 + box.x1) / 2) * z + cam.x, selBar.width / 2 + 8),
              size.width - selBar.width / 2 - 8,
            ),
            top: selTop,
          }}
        >
          <span className="px-2">{t("selected", { count: sel.length })}</span>
          {access === "all" && coverSel.length > 0 && (
            <button
              type="button"
              onClick={() => flipCovers(sel)}
              className="flex min-h-11 items-center gap-1.5 rounded-lg px-2.5 hover:bg-white/10"
            >
              {coverShut ? <Eye aria-hidden size={16} /> : <EyeOff aria-hidden size={16} />}
              {coverShut ? t("reveal") : t("hide")}
            </button>
          )}
          {shapeSel.length > 0 && (
            <button
              type="button"
              aria-expanded={menu === "style"}
              onClick={() => setMenu(menu === "style" ? null : "style")}
              className={`flex min-h-11 items-center gap-1.5 rounded-lg px-2.5 ${menu === "style" ? "bg-white text-navy" : "hover:bg-white/10"}`}
            >
              <Palette aria-hidden size={16} />
              {t("shapeStyle")}
            </button>
          )}
          {access === "all" && (
            <button
              type="button"
              onClick={cut}
              className="flex min-h-11 items-center gap-1.5 rounded-lg px-2.5 hover:bg-white/10"
            >
              <Scissors aria-hidden size={16} />
              {t("cut")}
            </button>
          )}
          <button
            type="button"
            onClick={duplicate}
            className="flex min-h-11 items-center gap-1.5 rounded-lg px-2.5 hover:bg-white/10"
          >
            <Copy aria-hidden size={16} />
            {t("duplicate")}
          </button>
          {access === "all" && (
            <>
              <button
                type="button"
                aria-label={t("forward")}
                onClick={() => layer("forward")}
                className="group relative grid size-11 place-items-center rounded-lg hover:bg-white/10"
              >
                <BringToFront aria-hidden size={16} />
                <IconTip text={t("forward")} hidden />
              </button>
              <button
                type="button"
                aria-label={t("backward")}
                onClick={() => layer("backward")}
                className="group relative grid size-11 place-items-center rounded-lg hover:bg-white/10"
              >
                <SendToBack aria-hidden size={16} />
                <IconTip text={t("backward")} hidden />
              </button>
            </>
          )}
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

      {box && menu === "style" && shapeSel.length > 0 && (
        <div
          data-ui
          role="dialog"
          aria-label={t("shapeStyle")}
          className={`absolute z-20 flex flex-wrap items-center justify-center gap-1 rounded-[22px] p-1.5 ${GLASS} ${
            narrow ? "inset-x-0 bottom-0 rounded-b-none pb-6" : "w-80"
          }`}
          style={narrow ? undefined : styleSpot(box)}
        >
          <InkOptions
            first
            color={shapeSel[0].color}
            onColor={(c) => restyle({ color: c })}
            width={PEN_WIDTHS.find((px) => Math.abs(shapeSel[0].size * z - px) < 0.5)}
            onWidth={(px) => restyle({ size: px / z })}
            paper={paper}
            shape={{
              fill: shapeSel.find((i) => isClosed(i.shape))?.fill ?? "none",
              onFill: (fill) => restyle({ fill }),
              dash: shapeSel[0].dash ?? "solid",
              onDash: (dash) => restyle({ dash }),
              closed: shapeSel.some((i) => isClosed(i.shape)),
            }}
          />
        </div>
      )}

      <p
        role="status"
        style={{ top: barH + 12 }}
        className={`pointer-events-none absolute inset-x-0 z-20 mx-auto w-fit rounded-pill bg-navy px-4 py-2 text-sm text-white transition-opacity ${notice ? "opacity-100" : "opacity-0"}`}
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
            onAdd={(pages, release) => {
              setPdf(null);
              addPictures(pages, release);
            }}
          />
        </div>
      )}
    </div>
  );
}

/** The lasso as note apps draw it: a dashed loop with its knot and tail. */
const DashedLasso = createLucideIcon({
  name: "dashed-lasso",
  node: [
    ["path", { d: "M3.704 14.467a10 8 0 1 1 3.115 2.375", strokeDasharray: "3 2.6", key: "loop" }],
    ["path", { d: "M7 22a5 5 0 0 1-2-3.994", key: "tail" }],
    ["circle", { cx: "5", cy: "16", r: "2", key: "knot" }],
  ],
});
const TOOL_ICONS: Record<Tool, LucideIcon> = {
  select: MousePointer2,
  lasso: DashedLasso,
  hand: Hand,
  pen: Pen,
  highlighter: Highlighter,
  eraser: Eraser,
  laser: Wand,
  line: Minus,
  arrow: MoveUpRight,
  arrows: MoveDiagonal,
  rect: Square,
  round: Squircle,
  ellipse: Circle,
  triangle: Triangle,
  diamond: Diamond,
  star: Star,
  bubble: MessageSquare,
  sticky: StickyNote,
  text: Type,
  cover: Bandage,
};

/** A row in one of the bar's white menus. */
function MenuRow({
  icon: Icon,
  label,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-touch w-full items-center gap-2 rounded-lg px-2 text-start text-sm text-navy hover:bg-surface"
    >
      <Icon aria-hidden size={18} />
      {label}
    </button>
  );
}
