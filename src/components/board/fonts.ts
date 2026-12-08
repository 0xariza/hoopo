import type { TextStyle } from "@/lib/board/scene";

const ARABIC =
  "U+0600-06FF, U+0750-077F, U+0870-088E, U+0890-0891, U+0897-08E1, U+08E3-08FF, U+200C-200E, U+2010-2011, U+204F, U+2E41, U+FB50-FDFF, U+FE70-FE74, U+FE76-FEFC";
const LATIN =
  "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD";

/** The board's extra text fonts, self-hosted in /public/fonts (licences beside them). */
const FACES: Record<
  TextStyle["font"],
  [family: string, file: string, range: string, weight: string][]
> = {
  sans: [],
  serif: [
    ["Noto Naskh Arabic", "noto-naskh-arabic-arabic-400-normal.woff2", ARABIC, "400"],
    ["Noto Naskh Arabic", "noto-naskh-arabic-arabic-700-normal.woff2", ARABIC, "700"],
    ["Noto Serif", "noto-serif-latin-400-normal.woff2", LATIN, "400"],
    ["Noto Serif", "noto-serif-latin-700-normal.woff2", LATIN, "700"],
  ],
  display: [
    ["Lalezar", "lalezar-arabic-400-normal.woff2", ARABIC, "400"],
    ["Lalezar", "lalezar-latin-400-normal.woff2", LATIN, "400"],
  ],
  hand: [
    ["Caveat", "caveat-latin-400-normal.woff2", LATIN, "400"],
    ["Caveat", "caveat-latin-700-normal.woff2", LATIN, "700"],
  ],
};

const loading = new Map<string, Promise<unknown>>();

/**
 * Loads a text font the first time a board shows or picks it, so a board without styled text
 * downloads nothing more. Resolves when it is ready (for drawing a download), or failed.
 */
export function loadFont(font: TextStyle["font"]) {
  let done = loading.get(font);
  if (!done) {
    done = Promise.all(
      FACES[font].map(([family, file, unicodeRange, weight]) => {
        const face = new FontFace(family, `url(/fonts/${file}) format("woff2")`, {
          unicodeRange,
          weight,
          display: "swap",
        });
        document.fonts.add(face);
        return face.load().catch(() => null);
      }),
    );
    loading.set(font, done);
  }
  return done;
}
