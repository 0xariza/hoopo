"use server";

import { z } from "zod";
import { boardDoc } from "@/lib/board/scene";
import { requireTeacher } from "../auth/current";
import {
  checkUploads,
  deleteFiles,
  storeFiles,
  uploadedFiles,
  type FileError,
} from "../files/storage";
import { linkBoardFiles, saveBoard, teacherBoard } from "./board";

/** Error keys map to messages under `Board.errors`. */
export type BoardError = "notFound" | "invalid" | FileError;
export type SaveResult = { ok: true } | { ok: false; error: BoardError };
export type UploadResult = { ok: true; fileId: string } | { ok: false; error: BoardError };

const sessionId = z.uuid();

/** Saves the whole board, every page, of one of the teacher's sessions (prepare page, live room). */
export async function saveBoardAction(id: string, doc: unknown): Promise<SaveResult> {
  const { teacherId } = await requireTeacher();
  const session = sessionId.safeParse(id);
  const parsed = boardDoc.safeParse(doc);
  if (!session.success) return { ok: false, error: "notFound" };
  if (!parsed.success) return { ok: false, error: "invalid" };
  return (await saveBoard(teacherId, session.data, parsed.data))
    ? { ok: true }
    : { ok: false, error: "notFound" };
}

/** One page image (a photo, or a PDF page the browser rendered) or listening clip for a session's board. */
export async function uploadBoardImageAction(id: string, form: FormData): Promise<UploadResult> {
  const teacher = await requireTeacher();
  const session = sessionId.safeParse(id);
  if (!session.success || !(await teacherBoard(teacher.teacherId, session.data)))
    return { ok: false, error: "notFound" };
  const uploads = uploadedFiles(form, "file").slice(0, 1);
  if (!uploads.length) return { ok: false, error: "invalid" };
  if (!/^(image|audio)\//.test(uploads[0].type)) return { ok: false, error: "file_type" };
  const error = checkUploads(uploads);
  if (error) return { ok: false, error };
  const [fileId] = await storeFiles(teacher.id, uploads);
  try {
    await linkBoardFiles(session.data, [fileId]);
  } catch (e) {
    await deleteFiles([fileId]);
    throw e;
  }
  return { ok: true, fileId };
}
