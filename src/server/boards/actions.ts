"use server";

import { z } from "zod";
import { boardDoc } from "@/lib/board/scene";
import { requireTeacher } from "../auth/current";
import type { FileError } from "../files/storage";
import { saveBoard } from "./board";

/** Error keys map to messages under `Board.errors`. */
export type BoardError = "notFound" | "invalid" | FileError;
export type SaveResult = { ok: true } | { ok: false; error: BoardError };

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
