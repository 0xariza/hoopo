import { randomUUID } from "node:crypto";
import { constants, createReadStream } from "node:fs";
import { mkdir, open, readdir, rename, stat, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { files } from "@/db/schema";
import { MAX_FILE_BYTES, MAX_FILES } from "./limits";

export { MAX_FILES };

/** Declared types we accept: documents, images and audio (voice recordings included). */
const ALLOWED = new Set([
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "image/jpeg",
  "image/png",
  "image/webp",
  "audio/mp4",
  "audio/x-m4a",
  "audio/mpeg",
  "audio/webm",
  "audio/ogg",
]);

export type FileError = "file_type" | "file_size" | "file_count";

/** `audio/webm;codecs=opus` → `audio/webm`. */
const baseType = (type: string) => type.split(";")[0].trim().toLowerCase();

/** The upload form's real files (an empty file input still sends one empty entry). */
export const uploadedFiles = (form: FormData, key: string): File[] =>
  form.getAll(key).filter((f): f is File => f instanceof File && f.size > 0);

/**
 * `shortcut`: the type is the browser's declared one, not sniffed from the bytes. Files are only
 * ever served with `nosniff`, and documents as downloads, so a mislabelled file can't run.
 */
export function checkUploads(
  uploads: Pick<File, "type" | "size">[],
  alreadyKept = 0,
): FileError | null {
  if (uploads.length + alreadyKept > MAX_FILES) return "file_count";
  if (uploads.some((f) => !ALLOWED.has(baseType(f.type)))) return "file_type";
  if (uploads.some((f) => f.size > MAX_FILE_BYTES)) return "file_size";
  return null;
}

const uploadDir = () => process.env.UPLOAD_DIR ?? ".uploads";
const pathOf = (id: string) => join(uploadDir(), id);

/** Writes the bytes and the rows; the caller links the returned ids, or calls `deleteFiles`. */
export async function storeFiles(ownerUserId: string, uploads: File[]): Promise<string[]> {
  if (!uploads.length) return [];
  await mkdir(uploadDir(), { recursive: true });
  const rows = uploads.map((f) => ({
    id: randomUUID(),
    ownerUserId,
    originalName: f.name.slice(0, 200) || "file",
    mime: baseType(f.type),
    sizeBytes: f.size,
  }));
  await Promise.all(
    uploads.map(async (f, i) => writeFile(pathOf(rows[i].id), Buffer.from(await f.arrayBuffer()))),
  );
  await db.insert(files).values(rows);
  return rows.map((r) => r.id);
}

/** A file that comes in pieces. The browser picks the id, so a piece sent twice is harmless. */
export type PartialFile = { id: string; name: string; type: string; size: number };

/** Pieces of a file that never came whole are thrown away after this long. */
const PARTS_KEPT_MS = 24 * 60 * 60 * 1000;
const partsDir = () => join(uploadDir(), "parts");
// With the owner in the name, nobody can write into another person's file.
const partOf = (ownerUserId: string, id: string) => join(partsDir(), `${ownerUserId}-${id}`);
const sizeOf = (path: string) =>
  stat(path).then(
    (s) => s.size,
    () => 0,
  );

async function dropOldParts() {
  for (const name of await readdir(partsDir())) {
    const path = join(partsDir(), name);
    const at = await stat(path).then(
      (s) => s.mtimeMs,
      () => Infinity,
    );
    if (at < Date.now() - PARTS_KEPT_MS) await unlink(path).catch(() => {});
  }
}

/**
 * Adds the piece that starts at byte `from`, and keeps the file (row and bytes) once it is whole.
 * Returns how many bytes are here: the browser goes on from there, also when an answer was lost or
 * a piece came twice. Pieces go to their own place in the file, so a late copy changes nothing.
 */
export async function receivePart(
  ownerUserId: string,
  file: PartialFile,
  from: number,
  bytes: Uint8Array,
): Promise<number> {
  const [whole] = await db
    .select({ id: files.id })
    .from(files)
    .where(and(eq(files.id, file.id), eq(files.ownerUserId, ownerUserId)));
  if (whole) return file.size;

  const path = partOf(ownerUserId, file.id);
  let here = await sizeOf(path);
  if (from === here) {
    if (!here) {
      await mkdir(partsDir(), { recursive: true });
      await dropOldParts();
    }
    const part = await open(path, constants.O_WRONLY | constants.O_CREAT);
    try {
      here += (await part.write(bytes, 0, bytes.length, from)).bytesWritten;
    } finally {
      await part.close();
    }
  }
  if (here < file.size) return here;
  await db.transaction(async (tx) => {
    await tx.insert(files).values({
      id: file.id,
      ownerUserId,
      originalName: file.name.slice(0, 200) || "file",
      mime: baseType(file.type),
      sizeBytes: file.size,
    });
    await rename(path, pathOf(file.id));
  });
  return file.size;
}

export async function deleteFiles(ids: string[]): Promise<void> {
  if (!ids.length) return;
  await db.delete(files).where(inArray(files.id, ids));
  await Promise.all(ids.map((id) => unlink(pathOf(id)).catch(() => {})));
}

export const openFile = (id: string, range?: { start: number; end: number }) =>
  createReadStream(pathOf(id), range);
