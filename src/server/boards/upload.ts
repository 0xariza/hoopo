import { z } from "zod";
import { MAX_PART_BYTES } from "@/lib/board/send";
import { checkUploads, receivePart, type FileError } from "../files/storage";
import { teacherPlan } from "../plans/plans";
import { linkBoardFiles, teacherBoard } from "./board";

/** One piece of a file for a board: which file, for which session or plan, and where it goes. */
export const boardPart = z.object({
  target: z.enum(["session", "plan"]),
  targetId: z.uuid(),
  fileId: z.uuid(),
  name: z.string(),
  type: z.string(),
  size: z.coerce.number().int().positive(),
  from: z.coerce.number().int().nonnegative(),
});
export type BoardPart = z.infer<typeof boardPart>;
export type PartResult =
  { ok: true; received: number } | { ok: false; error: "notFound" | "invalid" | FileError };

/**
 * A piece of a page image (a photo, or a PDF page the browser rendered) or listening clip for a
 * teacher's board. With the last piece the file is there: a session's learners may read it then,
 * a plan's only the teacher (copied into a session, its learners too).
 */
export async function receiveBoardPart(
  teacher: { id: string; teacherId: string },
  { target, targetId, from, fileId, ...file }: BoardPart,
  bytes: Uint8Array,
): Promise<PartResult> {
  const own = await (target === "plan" ? teacherPlan : teacherBoard)(teacher.teacherId, targetId);
  if (!own) return { ok: false, error: "notFound" };
  if (!/^(image|audio)\//.test(file.type)) return { ok: false, error: "file_type" };
  const error = checkUploads([file]);
  if (error) return { ok: false, error };
  if (!bytes.length || bytes.length > MAX_PART_BYTES || from + bytes.length > file.size)
    return { ok: false, error: "invalid" };
  const received = await receivePart(teacher.id, { ...file, id: fileId }, from, bytes);
  if (received === file.size && target === "session") await linkBoardFiles(targetId, [fileId]);
  return { ok: true, received };
}
