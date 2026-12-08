/** One page: a JPEG and its size in pixels. */
export type PdfPage = { jpeg: Uint8Array; w: number; h: number };

/** Every page is this wide (points, an A4 page's long side); its height follows the picture. */
const PAGE_WIDTH = 842;

/**
 * A PDF with one picture filling each page. Small on purpose: a catalog, the page list, and per
 * page the page, its drawing instructions and its JPEG, which PDF readers decode themselves.
 */
export function pdfFromJpegs(pages: PdfPage[]): Uint8Array {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (part: string | Uint8Array) => {
    const bytes = typeof part === "string" ? enc.encode(part) : part;
    chunks.push(bytes);
    length += bytes.length;
  };
  const obj = (n: number, ...body: (string | Uint8Array)[]) => {
    offsets[n] = length;
    push(`${n} 0 obj\n`);
    body.forEach(push);
    push("\nendobj\n");
  };

  push("%PDF-1.4\n");
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
  const kids = pages.map((_, k) => `${3 + 3 * k} 0 R`).join(" ");
  obj(2, `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`);
  pages.forEach((p, k) => {
    const [page, content, image] = [3 + 3 * k, 4 + 3 * k, 5 + 3 * k];
    const w = PAGE_WIDTH,
      h = Math.round((PAGE_WIDTH * p.h * 100) / p.w) / 100;
    obj(
      page,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /I ${image} 0 R >> >> /Contents ${content} 0 R >>`,
    );
    const draw = `q ${w} 0 0 ${h} 0 0 cm /I Do Q`;
    obj(content, `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`);
    obj(
      image,
      `<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`,
      p.jpeg,
      "\nendstream",
    );
  });

  const xref = length,
    size = 3 + 3 * pages.length;
  const rows = offsets.slice(1).map((o) => `${String(o).padStart(10, "0")} 00000 n \n`);
  push(`xref\n0 ${size}\n0000000000 65535 f \n${rows.join("")}`);
  push(`trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

  const out = new Uint8Array(length);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}
