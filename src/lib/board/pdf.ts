import type { Box } from "./geometry";

/**
 * A small PDF writer for the board: lines and shapes stay lines and shapes, so they are sharp at
 * any zoom; text and photos go in as pictures. One world unit is `scale` points on the page, and
 * y grows downwards as on the board.
 */

/** A page's longer side is at least this (points, A4's); a bigger board gets a bigger page. */
const PAGE_SIDE = 842;
/** Points per world unit on a big board: small writing can still be zoomed into. */
const UNIT = 0.5;
/** PDF readers refuse a longer side. */
const MAX_PAGE = 14400;

const num = (n: number) => String(+n.toFixed(3));
const nums = (...n: number[]) => n.map(num).join(" ");
const rgb = (hex: string) => nums(...[1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16) / 255));

const deflate = async (data: Uint8Array) =>
  new Uint8Array(
    await new Response(
      new Blob([data.slice()]).stream().pipeThrough(new CompressionStream("deflate")),
    ).arrayBuffer(),
  );

/** An SVG arc as cubic curves (its radii never tilted, as the board's shapes draw them). */
function arcCurves(x1: number, y1: number, args: number[]): number[][] {
  const [, , , large, sweep, x2, y2] = args;
  let [rx, ry] = args;
  // In units of the radii the arc is part of a circle of radius 1.
  const hx = (x1 - x2) / 2 / rx,
    hy = (y1 - y2) / 2 / ry,
    grow = Math.max(1, Math.hypot(hx, hy));
  rx *= grow;
  ry *= grow;
  const [ux, uy] = [hx / grow, hy / grow],
    d2 = ux * ux + uy * uy;
  if (!d2) return [];
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, 1 / d2 - 1));
  const [ox, oy] = [k * uy, -k * ux];
  const from = Math.atan2(uy - oy, ux - ox);
  let turn = Math.atan2(-uy - oy, -ux - ox) - from;
  if (sweep && turn < 0) turn += 2 * Math.PI;
  if (!sweep && turn > 0) turn -= 2 * Math.PI;
  const [cx, cy] = [(x1 + x2) / 2 + ox * rx, (y1 + y2) / 2 + oy * ry];
  const n = Math.ceil(Math.abs(turn) / (Math.PI / 2) - 1e-6),
    step = turn / n,
    pull = (4 / 3) * Math.tan(step / 4);
  return Array.from({ length: n }, (_, j) => {
    const [a, b] = [from + j * step, from + (j + 1) * step];
    return [
      cx + rx * (Math.cos(a) - pull * Math.sin(a)),
      cy + ry * (Math.sin(a) + pull * Math.cos(a)),
      cx + rx * (Math.cos(b) + pull * Math.sin(b)),
      cy + ry * (Math.sin(b) - pull * Math.cos(b)),
      cx + rx * Math.cos(b),
      cy + ry * Math.sin(b),
    ];
  });
}

const ARGS: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, Q: 4, A: 7, Z: 0 };

/** The board's SVG paths (absolute M, L, H, V, Q, A and Z) as PDF path instructions. */
export function pdfPath(d: string) {
  const out: string[] = [];
  let x = 0,
    y = 0;
  for (const [, cmd, rest] of d.matchAll(/([MLHVQAZ])([^MLHVQAZ]*)/g)) {
    const all = (rest.match(/-?[\d.]+(?:e[-+]?\d+)?/g) ?? []).map(Number);
    if (cmd === "Z") out.push("h");
    for (let k = 0; k < all.length; k += ARGS[cmd]) {
      const a = all.slice(k, k + ARGS[cmd]);
      const [x0, y0] = [x, y];
      if (cmd === "H") x = a[0];
      else if (cmd === "V") y = a[0];
      else [x, y] = a.slice(-2);
      if (cmd === "Q") {
        const [qx, qy] = a;
        out.push(
          `${nums(x0 + ((qx - x0) * 2) / 3, y0 + ((qy - y0) * 2) / 3, x + ((qx - x) * 2) / 3, y + ((qy - y) * 2) / 3, x, y)} c`,
        );
      } else if (cmd === "A") for (const c of arcCurves(x0, y0, a)) out.push(`${nums(...c)} c`);
      else out.push(`${nums(x, y)} ${cmd === "M" ? "m" : "l"}`);
    }
  }
  return out.join(" ");
}

export type PathLook = {
  fill?: string;
  stroke?: string;
  width?: number;
  dash?: number[] | null;
  /** Flat line ends (a paper's pattern); a pen's are round. */
  flat?: boolean;
  alpha?: number;
};

/** The drawing of one board page, shown by one or more PDF pages. */
export class PdfDrawing {
  readonly ops: string[] = [];
  readonly alphas = new Set<number>();
  readonly images = new Set<number>();

  /** Draws inside its own move, turn and scale (a matrix as canvas has it). */
  async within(matrix: number[], draw: () => Promise<void>) {
    this.ops.push(`q ${matrix.map((n) => String(+n.toFixed(6))).join(" ")} cm`);
    await draw();
    this.ops.push("Q");
  }

  path(d: string, { fill, stroke, width = 1, dash, flat, alpha = 1 }: PathLook) {
    this.alphas.add(alpha);
    const look = [`/G${alpha * 1000} gs`];
    if (fill) look.push(`${rgb(fill)} rg`);
    if (stroke)
      look.push(
        `${rgb(stroke)} RG ${num(width)} w ${flat ? "0 J" : "1 J 1 j"} [${nums(...(dash ?? []))}] 0 d`,
      );
    this.ops.push(`q ${look.join(" ")} ${pdfPath(d)} ${fill && stroke ? "B" : fill ? "f" : "S"} Q`);
  }

  image(id: number, { x, y, w, h }: Box) {
    this.images.add(id);
    this.ops.push(`q ${nums(w, 0, 0, -h, x, y + h)} cm /I${id} Do Q`);
  }
}

const CATALOG = 1,
  PAGES = 2;

export class PdfFile {
  private readonly bodies: (string | Uint8Array)[][] = [[], []];
  private readonly pages: number[] = [];

  private add(...body: (string | Uint8Array)[]) {
    this.bodies.push(body);
    return this.bodies.length;
  }

  private stream(dict: string, data: Uint8Array) {
    return this.add(`<< ${dict} /Length ${data.length} >>\nstream\n`, data, "\nendstream");
  }

  /** A photo, kept as the JPEG it is. */
  jpeg(data: Uint8Array, w: number, h: number) {
    return this.stream(
      `/Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`,
      data,
    );
  }

  /**
   * A see-through picture from a canvas's pixels (RGBA). With `color` only how solid each pixel is
   * counts, and the file stays small.
   */
  async pixels(rgba: Uint8ClampedArray, w: number, h: number, color: string | null) {
    const mask = new Uint8Array(w * h);
    for (let k = 0; k < mask.length; k++) mask[k] = rgba[4 * k + 3];
    const size = `/Type /XObject /Subtype /Image /Width ${w} /Height ${h} /Filter /FlateDecode`;
    const smask = this.stream(
      `${size} /ColorSpace /DeviceGray /BitsPerComponent 8`,
      await deflate(mask),
    );
    if (color)
      return this.stream(
        `${size} /SMask ${smask} 0 R /ColorSpace [/Indexed /DeviceRGB 0 <${color.slice(1)}>] /BitsPerComponent 1`,
        await deflate(new Uint8Array(Math.ceil(w / 8) * h)),
      );
    const data = new Uint8Array(3 * w * h);
    for (let k = 0; k < mask.length; k++)
      data.set([rgba[4 * k], rgba[4 * k + 1], rgba[4 * k + 2]], 3 * k);
    return this.stream(
      `${size} /SMask ${smask} 0 R /ColorSpace /DeviceRGB /BitsPerComponent 8`,
      await deflate(data),
    );
  }

  /** One PDF page for each view: the part of the drawing it shows. */
  async show(drawing: PdfDrawing, views: Box[]) {
    const ops = await deflate(new TextEncoder().encode(drawing.ops.join("\n")));
    const content = this.stream("/Filter /FlateDecode", ops);
    const gs = [...drawing.alphas].map((a) => `/G${a * 1000} << /ca ${num(a)} /CA ${num(a)} >>`);
    const images = [...drawing.images].map((id) => `/I${id} ${id} 0 R`);
    const resources = this.add(
      `<< /ExtGState << ${gs.join(" ")} >> /XObject << ${images.join(" ")} >> >>`,
    );
    for (const { x, y, w, h } of views) {
      const long = Math.max(w, h),
        s = Math.min(Math.max(PAGE_SIDE / long, UNIT), MAX_PAGE / long);
      const place = `${[s, 0, 0, -s, -x * s, (y + h) * s].map((n) => String(+n.toFixed(6))).join(" ")} cm\n`;
      const start = this.stream("", new TextEncoder().encode(place));
      this.pages.push(
        this.add(
          `<< /Type /Page /Parent ${PAGES} 0 R /MediaBox [0 0 ${nums(w * s, h * s)}] /Resources ${resources} 0 R /Contents [${start} 0 R ${content} 0 R] >>`,
        ),
      );
    }
  }

  /** The finished file. */
  bytes(): Uint8Array<ArrayBuffer> {
    this.bodies[CATALOG - 1] = [`<< /Type /Catalog /Pages ${PAGES} 0 R >>`];
    this.bodies[PAGES - 1] = [
      `<< /Type /Pages /Kids [${this.pages.map((n) => `${n} 0 R`).join(" ")}] /Count ${this.pages.length} >>`,
    ];
    const enc = new TextEncoder();
    const chunks: Uint8Array[] = [];
    let length = 0;
    const push = (part: string | Uint8Array) => {
      const bytes = typeof part === "string" ? enc.encode(part) : part;
      chunks.push(bytes);
      length += bytes.length;
    };
    push("%PDF-1.4\n");
    const rows = this.bodies.map((body, k) => {
      const at = length;
      [`${k + 1} 0 obj\n`, ...body, "\nendobj\n"].forEach(push);
      return `${String(at).padStart(10, "0")} 00000 n \n`;
    });
    const xref = length,
      size = rows.length + 1;
    push(`xref\n0 ${size}\n0000000000 65535 f \n${rows.join("")}`);
    push(`trailer\n<< /Size ${size} /Root ${CATALOG} 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    const out = new Uint8Array(length);
    let at = 0;
    for (const c of chunks) {
      out.set(c, at);
      at += c.length;
    }
    return out;
  }
}
