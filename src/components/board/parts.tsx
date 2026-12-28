"use client";

import { Music, type LucideIcon } from "lucide-react";
import { memo, useEffect, useRef, useState } from "react";
import { IconTip } from "@/components/ui/icon-tip";
import { loadFont } from "./fonts";
import { ROW_KEY } from "./option-row";
import { pictureUrl } from "./pictures";
import {
  cssTransform,
  dashOf,
  headOf,
  isClosed,
  LIGHT_FILL,
  noteHeight,
  noteWidth,
  pathOf,
  svgTransform,
} from "@/lib/board/geometry";
import { shownInk } from "@/lib/board/paper";
import type { Cue } from "@/lib/board/live";
import {
  TAPE_OPEN,
  type AudioItem,
  type BoardItem,
  type ImageItem,
  type Paper,
  type Point,
} from "@/lib/board/scene";
import {
  FONT_FAMILY,
  letterSpacing,
  lineHeight,
  padOf,
  styleOf,
  unitOf,
  weightOf,
} from "@/lib/board/text";

/**
 * The board's ink, drawn once per change of the items: a re-render for anything else (the pen's
 * line being drawn, the laser, a menu) leaves these thousands of paths alone.
 */
export const Ink = memo(function Ink({ items, paper }: { items: BoardItem[]; paper: Paper }) {
  return items.map((i) =>
    i.kind === "stroke" || i.kind === "shape" ? (
      <InkPath key={i.id} item={i} paper={paper} />
    ) : null,
  );
});

/**
 * One pen line or shape: its line (maybe dashed), its inside (maybe filled), an arrow's heads.
 * Drawn once: a new line on a full board draws itself, not the thousands already there.
 */
export const InkPath = memo(function InkPath({
  item: i,
  paper,
}: {
  item: Extract<BoardItem, { kind: "stroke" | "shape" }>;
  paper: Paper;
}) {
  const color = shownInk(i.color, paper);
  // Tape: a solid strip, see-through once the teacher taps it.
  if (i.kind === "shape" && i.cover)
    return (
      <path
        data-id={i.id}
        transform={svgTransform(i)}
        d={pathOf(i)}
        fill={color}
        fillOpacity={i.cover === "open" ? TAPE_OPEN : 1}
      />
    );
  const fill = i.kind === "shape" && isClosed(i.shape) && i.fill !== "none" ? i.fill : undefined;
  const head = headOf(i);
  return (
    <g
      data-id={i.id}
      transform={svgTransform(i)}
      fill="none"
      stroke={color}
      strokeWidth={i.size}
      strokeOpacity={i.kind === "stroke" ? i.op : 1}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path
        d={pathOf(i)}
        fill={fill ? color : "none"}
        fillOpacity={fill === "light" ? LIGHT_FILL : undefined}
        strokeDasharray={dashOf(i)?.join(" ")}
      />
      {head && <path d={head} />}
    </g>
  );
});

/** The board's pictures and book pages, drawn like the ink: only when the items change. */
export const Pictures = memo(function Pictures({
  items,
  alt,
}: {
  items: BoardItem[];
  alt: string;
}) {
  return items.map((i) =>
    i.kind === "image" ? (
      <div
        key={i.id}
        data-id={i.id}
        className="absolute overflow-hidden rounded-md bg-white shadow-[0_6px_24px_rgba(27,37,64,.18)]"
        style={{ left: i.x, top: i.y, width: i.w, height: i.h, transform: cssTransform(i) }}
      >
        <Picture item={i} alt={alt} />
      </div>
    ) : null,
  );
});

/** Tries again after a lost connection, and the wait before each. */
const PICTURE_TRIES = 4;
const PICTURE_RETRY_MS = 2000;

/** The picture itself: a soft pulse in its place until it is there, then it fades in. */
function Picture({ item: { fileId }, alt }: { item: ImageItem; alt: string }) {
  const [shown, setShown] = useState(false);
  const [tries, setTries] = useState(0);
  const again = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(again.current), []);
  return (
    <>
      {!shown && <span className="absolute inset-0 animate-pulse bg-surface" />}
      {/* eslint-disable-next-line @next/next/no-img-element -- a private file, served by our own route */}
      <img
        key={tries}
        src={pictureUrl(fileId)}
        alt={alt}
        draggable={false}
        decoding="async"
        // One the browser already had may be there before React listens.
        ref={(el) => {
          if (el?.complete && el.naturalWidth) setShown(true);
        }}
        onLoad={() => setShown(true)}
        onError={() => {
          if (tries < PICTURE_TRIES)
            again.current = setTimeout(() => setTries(tries + 1), PICTURE_RETRY_MS * (tries + 1));
        }}
        className={`relative size-full transition-opacity duration-300 motion-reduce:transition-none ${shown ? "" : "opacity-0"}`}
      />
    </>
  );
}

/**
 * The board's listening clips. The teacher's copy tells the class what it does (`onCue`); a
 * learner's copy follows the teacher's (`cue`), and can be played on its own too.
 */
export function Clips({
  items,
  cue,
  onCue,
}: {
  items: BoardItem[];
  cue?: Cue | null;
  onCue?: (cue: Cue) => void;
}) {
  return items.map((i) =>
    i.kind === "audio" ? (
      <Clip key={i.id} item={i} cue={cue?.id === i.id ? cue : null} onCue={onCue} />
    ) : null,
  );
}

function Clip({
  item: i,
  cue,
  onCue,
}: {
  item: AudioItem;
  cue: Cue | null;
  onCue?: (cue: Cue) => void;
}) {
  const el = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    const a = el.current;
    if (!a || !cue) return;
    if (Math.abs(a.currentTime - cue.time) > 0.5) a.currentTime = cue.time;
    // A browser may refuse to play before this learner touched the page: they press play.
    if (cue.playing) a.play().catch(() => {});
    else a.pause();
  }, [cue]);
  const tell = () => {
    const a = el.current;
    if (a && onCue) onCue({ id: i.id, playing: !a.paused, time: a.currentTime });
  };
  return (
    <div
      data-id={i.id}
      className="absolute flex flex-col justify-center gap-2 rounded-[16px] border border-hairline bg-white px-4 py-3 text-navy shadow-[0_6px_24px_rgba(27,37,64,.18)]"
      style={{ left: i.x, top: i.y, width: i.w, height: i.h, transform: cssTransform(i) }}
    >
      <p dir="auto" className="flex items-center gap-2 text-sm font-semibold">
        <Music aria-hidden size={16} className="shrink-0 text-teal" />
        <span className="truncate">{i.name}</span>
      </p>
      {/* data-ui: pressing the player plays it, rather than picking the card up. */}
      <audio
        ref={el}
        data-ui
        controls
        preload="metadata"
        src={`/api/files/${i.fileId}`}
        aria-label={i.name}
        className="h-10 w-full"
        onPlay={tell}
        onPause={tell}
        onSeeked={tell}
      />
    </div>
  );
}

/**
 * The navy bar along the top, slim as in GoodNotes but a little taller: 44 px high with 32 px keys for a mouse or a
 * pen, 36 px keys for a finger on a tablet; a phone keeps its 44 px ones. It sizes every button in
 * it, so the live room's own controls match the board's tools.
 */
export const TOP_BAR =
  "items-center bg-navy px-2 py-1.5 text-white md:[&_button]:min-h-8 md:[&_button]:min-w-8 md:[&_button]:rounded-lg md:[&_button>svg:first-child]:size-4.5 md:pointer-coarse:[&_button]:min-h-9 md:pointer-coarse:[&_button]:min-w-9";

export function ToolButton({
  icon: Icon,
  label,
  pressed,
  expanded,
  disabled,
  wide,
  tip,
  dot,
  trailing: Trailing,
  onClick,
}: {
  icon?: LucideIcon;
  label: string;
  /** A small icon after the label (a chevron: the button opens a menu). */
  trailing?: LucideIcon;
  pressed?: boolean;
  expanded?: boolean;
  disabled?: boolean;
  wide?: boolean;
  /** The hover label, when it says more than the name. */
  tip?: string;
  /** The tool's ink colour, as a dot under the icon. */
  dot?: string;
  onClick: () => void;
}) {
  // On the board's navy top bar: white icons, the chosen one on a white chip.
  return (
    <button
      type="button"
      // Wide: the label shows beside the icon; a tip, when given, says what it is for.
      aria-label={wide ? (tip ? `${tip}: ${label}` : undefined) : label}
      title={wide ? (tip ?? label) : undefined}
      aria-pressed={pressed}
      aria-expanded={expanded}
      disabled={disabled}
      onClick={onClick}
      className={`group relative flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-2 rounded-[12px] transition-colors duration-150 disabled:opacity-40 ${wide ? "px-3 text-sm font-semibold" : ""} ${pressed ? "bg-white text-navy" : "text-white hover:bg-white/12"}`}
    >
      {Icon && <Icon aria-hidden size={18} />}
      {dot && (
        <span
          aria-hidden="true"
          className="absolute bottom-1 size-1.5 md:bottom-px md:size-1 rounded-full shadow-[0_0_0_1.5px_#fff]"
          style={{ background: dot }}
        />
      )}
      {wide ? (
        <>
          <span className="max-w-40 truncate">{label}</span>
          {Trailing && <Trailing aria-hidden size={14} className="-ms-1 opacity-70" />}
        </>
      ) : (
        // No label over the button's own open menu.
        !expanded && <IconTip text={tip ?? label} hidden below />
      )}
    </button>
  );
}

export function FileItem({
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
    <label
      className={`flex cursor-pointer items-center gap-1.5 px-2 hover:bg-navy/10 focus-within:bg-navy/10 ${ROW_KEY}`}
    >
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
/** The caret position under a screen point, in browsers old and new. */
function caretRangeAt([x, y]: Point): Range | null {
  const pos = document.caretPositionFromPoint?.(x, y);
  if (!pos) return document.caretRangeFromPoint?.(x, y) ?? null;
  const range = document.createRange();
  range.setStart(pos.offsetNode, pos.offset);
  return range;
}

export function Note({
  item,
  editing,
  blank,
  rtl,
  zoom,
  at,
  paper,
  onType,
  onDone,
}: {
  item: Extract<BoardItem, { kind: "note" }>;
  /** Text without a sticky note is written on the paper: white on black paper. */
  paper: Paper;
  editing: boolean;
  /** Open it empty: a new note's "New note" goes as soon as it is pressed. */
  blank: boolean;
  /** While typing: the text runs from the right (an empty box has no letter to tell). */
  rtl: boolean;
  /** The board's zoom: the line around an open box is as thick on screen at any. */
  zoom: number;
  /** The press that opened it (on screen): the caret goes there. */
  at?: Point | null;
  /** The text so far, as it is typed. */
  onType: (text: string) => void;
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
      let range = at ? caretRangeAt(at) : null;
      if (!range || !el.contains(range.startContainer)) {
        range = document.createRange();
        range.selectNodeContents(el);
        range.collapse(false);
      }
      getSelection()?.removeAllRanges();
      getSelection()?.addRange(range);
    });
    return () => cancelAnimationFrame(id);
  }, [editing, at]);
  const s = styleOf(item);
  const pad = padOf(item);
  useEffect(() => void loadFont(s.font), [s.font]);
  // Plain text on black paper shows navy as white, as ink does; a sticky note keeps its colour.
  const color = item.sticky ? s.color : shownInk(s.color, paper);
  const lines = [s.underline && "underline", s.strike && "line-through"].filter(Boolean).join(" ");
  return (
    <div
      ref={ref}
      data-id={item.id}
      data-note
      dir={editing ? (rtl ? "rtl" : "ltr") : "auto"}
      // plaintext-only: Enter is a new line, and pasted text comes without its formatting.
      contentEditable={editing ? "plaintext-only" : false}
      suppressContentEditableWarning
      onInput={(e) => editing && onType(e.currentTarget.innerText)}
      onBlur={(e) => editing && onDone(e.currentTarget.innerText)}
      onKeyDown={(e) => {
        if (e.key === "Escape") e.currentTarget.blur();
      }}
      className={`absolute outline-none ${editing ? "cursor-text select-text" : ""}`}
      style={{
        left: item.x,
        top: item.y,
        // A box without a width grows with its text; one with a width wraps (old text: one line).
        width: item.style && !item.sticky && !item.w ? "max-content" : noteWidth(item),
        minHeight: item.sticky ? noteHeight(item) : undefined,
        padding: pad,
        borderRadius: item.sticky ? 6 * unitOf(item) : undefined,
        boxShadow:
          [
            editing && `0 0 0 ${2 / zoom}px var(--color-teal)`,
            item.sticky && `0 ${6 * unitOf(item)}px ${18 * unitOf(item)}px rgba(27,37,64,.16)`,
          ]
            .filter(Boolean)
            .join(", ") || undefined,
        background: item.sticky ? item.fill : undefined,
        fontFamily: FONT_FAMILY[s.font] ?? "var(--font-sans)",
        fontSize: s.size,
        fontWeight: weightOf(item),
        fontStyle: s.italic ? "italic" : undefined,
        textDecorationLine: lines || undefined,
        textAlign: s.align,
        lineHeight: `${lineHeight(s)}px`,
        letterSpacing: letterSpacing(s) || undefined,
        whiteSpace: item.sticky || item.w ? "pre-wrap" : "pre",
        overflowWrap: "anywhere",
        color,
        transform: cssTransform(item),
      }}
    >
      {editing && blank ? "" : item.text}
    </div>
  );
}
