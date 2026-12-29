"use client";

/**
 * The longest side of a picture on the board, in pixels: sharp on a big high-density screen with
 * the picture filling it. A phone's photo is far bigger, and only slower to send and to open.
 */
const MAX_SIDE = 2560;
/** A book page's width: its small print stays sharp when the teacher zooms in on it. */
export const PDF_PAGE_WIDTH = 2000;
/** A picture this small goes as it is. */
const SMALL_BYTES = 100_000;
const QUALITY = 0.9;

const blobOf = (canvas: HTMLCanvasElement, type: string) =>
  new Promise<Blob | null>((done) => canvas.toBlob(done, type, QUALITY));

/** The canvas as WebP (far smaller at the same look), or JPEG where the browser can't (Safari). */
export async function pictureOf(canvas: HTMLCanvasElement): Promise<Blob> {
  const webp = await blobOf(canvas, "image/webp");
  if (webp?.type === "image/webp") return webp;
  const jpeg = await blobOf(canvas, "image/jpeg");
  if (!jpeg) throw new Error("picture");
  return jpeg;
}

/** A photo made ready to send: no more pixels than the board can show, and never a bigger file. */
export async function readyPicture(file: File, bitmap: ImageBitmap): Promise<Blob> {
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  if (scale === 1 && file.size <= SMALL_BYTES) return file;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext("2d")!;
  // A see-through picture lies on white on the board; JPEG would make it black.
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const small = await pictureOf(canvas);
  return small.size < file.size ? small : file;
}

// What this browser has itself, by file id (a preview, then what it sent): shown from here, not
// fetched back from the server.
const own = new Map<string, string>();
export const keepOwn = (fileId: string, url: string) => void own.set(fileId, url);
export const pictureUrl = (fileId: string) => own.get(fileId) ?? `/api/files/${fileId}`;
