/**
 * Mouse pointers shaped like the tool in hand (pen, highlighter, eraser, lasso, sticky note),
 * drawn from the same Lucide icons as the toolbar, with a white edge so they show on any page.
 * The hotspot is where the tool touches the board.
 */

const SIZE = 28;
const k = SIZE / 24;

function cursor(paths: string[], hot: [number, number], fallback: string, fill = "none") {
  const shapes = paths
    .map(
      (d, i) =>
        `<path d="${d}" fill="none" stroke="#fff" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>` +
        `<path d="${d}" fill="${i === 0 ? fill : "none"}" stroke="#1b2540" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`,
    )
    .join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 24 24">${shapes}</svg>`;
  const [x, y] = hot.map((v) => Math.round(v * k));
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${x} ${y}, ${fallback}`;
}

const PEN = [
  "M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z",
];
const HIGHLIGHTER = [
  "m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4",
  "m9 11-6 6v3h9l3-3",
];
const ERASER = [
  "M21 21H8a2 2 0 0 1-1.42-.587l-3.994-3.999a2 2 0 0 1 0-2.828l10-10a2 2 0 0 1 2.829 0l5.999 6a2 2 0 0 1 0 2.828L12.834 21",
  "m5.082 11.09 8.828 8.828",
];
const LASSO = [
  "M3.704 14.467a10 8 0 1 1 3.115 2.375",
  "M7 22a5 5 0 0 1-2-3.994",
  "M7 16a2 2 0 1 1-4 0a2 2 0 1 1 4 0",
];
const STICKY = [
  "M21 9a2.4 2.4 0 0 0-.706-1.706l-3.588-3.588A2.4 2.4 0 0 0 15 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2z",
  "M15 3v5a1 1 0 0 0 1 1h5",
];

/** The pen takes the colour of its ink; the rest look the same whatever is picked. */
export const penCursor = (ink: string) => cursor(PEN, [2.3, 21.7], "crosshair", ink);
export const HIGHLIGHTER_CURSOR = cursor(HIGHLIGHTER, [3, 20], "crosshair", "#f2a541");
export const ERASER_CURSOR = cursor(ERASER, [5, 18], "cell", "#fff");
export const LASSO_CURSOR = cursor(LASSO, [7, 22], "crosshair");
export const STICKY_CURSOR = cursor(STICKY, [3, 3], "copy", "#fdf3d8");
