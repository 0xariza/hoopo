import { INKS, type NoteItem, type TextStyle } from "./scene";

/**
 * How a text box looks (design: canvas “Hoopo — Whiteboard”, “Text tool”). The style is for the
 * whole box. A note made before styles has none and keeps its old look: text 34px semibold, a
 * sticky note 26px.
 */
export const DEFAULT_TEXT: TextStyle = {
  font: "sans",
  size: 34,
  color: INKS[0],
  bold: false,
  italic: false,
  underline: false,
  strike: false,
  align: "start",
  lead: "normal",
  track: "normal",
};
export const DEFAULT_STICKY: TextStyle = { ...DEFAULT_TEXT, size: 26 };

/** The sizes −/+ step through. */
export const TEXT_SIZES = [16, 20, 24, 28, 34, 40, 48, 56, 64, 72, 88, 104, 120];

/** Each font as a Persian and an English face; "sans" is the app's own (null: the page's font). */
export const FONT_FAMILY = {
  sans: null,
  serif: '"Noto Serif", "Noto Naskh Arabic", Georgia, "Times New Roman", serif',
  display: 'Lalezar, "Vazirmatn", "Lexend", sans-serif',
  hand: 'Caveat, "Vazirmatn", cursive',
} as const;
const LEAD = { tight: 1.15, normal: 1.4, wide: 1.8 } as const;
const TRACK = { tight: -0.02, normal: 0, wide: 0.08 } as const;
/** A rough width of one letter, as a share of the size: enough for the box around the text. */
const LETTER = { sans: 0.5, serif: 0.5, display: 0.4, hand: 0.4 } as const;
const STICKY_W = 260,
  STICKY_H = 200,
  STICKY_PAD = 20;

const legacy = (i: NoteItem): TextStyle => (i.sticky ? DEFAULT_STICKY : DEFAULT_TEXT);
export const styleOf = (i: NoteItem): TextStyle => i.style ?? legacy(i);
/** Old plain text was semibold. */
export const weightOf = (i: NoteItem) =>
  i.style ? (i.style.bold ? 700 : 400) : i.sticky ? 400 : 600;
export const lineHeight = (s: TextStyle) => s.size * LEAD[s.lead];
export const letterSpacing = (s: TextStyle) => s.size * TRACK[s.track];
export const padOf = (i: NoteItem) => (i.sticky ? STICKY_PAD : 0);

/** The lines a box shows: its own, wrapped where a width holds them (estimated). */
function lineCount(i: NoteItem, s: TextStyle, inner: number | null) {
  const letter = s.size * (LETTER[s.font] + (s.bold ? 0.04 : 0)) + letterSpacing(s);
  return i.text
    .split("\n")
    .reduce((n, l) => n + (inner ? Math.max(1, Math.ceil((l.length * letter) / inner)) : 1), 0);
}

/** A text note grows with its text, or wraps inside its width; a sticky note is a square. */
export function noteWidth(i: NoteItem) {
  if (!i.style) return i.w ?? (i.sticky ? STICKY_W : Math.max(120, i.text.length * 22));
  if (i.w || i.sticky) return i.w ?? STICKY_W;
  const s = i.style;
  const letter = s.size * (LETTER[s.font] + (s.bold ? 0.04 : 0)) + letterSpacing(s);
  return Math.max(60, Math.max(...i.text.split("\n").map((l) => l.length)) * letter + 8);
}
export function noteHeight(i: NoteItem) {
  if (!i.style && !i.w) return i.sticky ? STICKY_H : 48;
  const s = styleOf(i),
    pad = padOf(i);
  const wraps = i.w || i.sticky ? noteWidth(i) - 2 * pad : null;
  const h = lineCount(i, s, wraps) * lineHeight(s) + 2 * pad;
  return i.sticky ? Math.max(STICKY_H, h) : h;
}
