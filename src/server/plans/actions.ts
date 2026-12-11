"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { boardDoc } from "@/lib/board/scene";
import { planLabel } from "@/lib/plans";
import { requireTeacher } from "../auth/current";
import { checkUploads, storeFiles, uploadedFiles, type FileError } from "../files/storage";
import {
  copyPlan,
  createFolder,
  createPlan,
  deleteFolder,
  deletePlan,
  folderView,
  movePlan,
  planPagesForSession,
  savePlan,
  teacherPlan,
  updateFolder,
  updatePlan,
} from "./plans";

/** Error keys map to messages under `Plans.errors`. */
export type PlanError = "notFound" | "invalid" | "notEmpty" | FileError;
type Result<T = object> = ({ ok: true } & T) | { ok: false; error: PlanError };

const uuid = z.uuid();
/** A folder id, or null for the top of the library. */
const folder = uuid.nullable();
const fail = (error: PlanError) => ({ ok: false, error }) as const;

/** One folder of the teacher's library, for the plan pickers (session board, live class). */
export async function browsePlansAction(folderId: string | null) {
  const { teacherId } = await requireTeacher();
  const id = folder.safeParse(folderId);
  return id.success ? folderView(teacherId, id.data) : null;
}

/**
 * A new folder, or a new plan: blank (the caller then opens it in the board), or with a session
 * board's pages ("Save as a new plan").
 */
export async function createAction(
  kind: "folder" | "plan",
  parentId: string | null,
  label: unknown,
  doc?: unknown,
): Promise<Result<{ id: string }>> {
  const { teacherId } = await requireTeacher();
  const parent = folder.safeParse(parentId);
  const parsed = planLabel.safeParse(label);
  const pages = doc === undefined ? null : boardDoc.safeParse(doc);
  if (!parent.success) return fail("notFound");
  if (!parsed.success || (pages && !pages.success)) return fail("invalid");
  const id =
    kind === "folder"
      ? await createFolder(teacherId, parent.data, parsed.data)
      : await createPlan(teacherId, parent.data, parsed.data, pages?.data);
  if (!id) return fail("notFound");
  if (kind === "folder") refresh();
  return { ok: true, id };
}

/** Renames and recolours a folder or a plan. */
export async function relabelAction(
  kind: "folder" | "plan",
  id: string,
  label: unknown,
): Promise<Result> {
  const { teacherId } = await requireTeacher();
  const target = uuid.safeParse(id);
  const parsed = planLabel.safeParse(label);
  if (!target.success) return fail("notFound");
  if (!parsed.success) return fail("invalid");
  const done = await (kind === "folder" ? updateFolder : updatePlan)(
    teacherId,
    target.data,
    parsed.data,
  );
  if (!done) return fail("notFound");
  refresh();
  return { ok: true };
}

/** Deletes a plan, or a folder that is empty. */
export async function deleteAction(kind: "folder" | "plan", id: string): Promise<Result> {
  const { teacherId } = await requireTeacher();
  const target = uuid.safeParse(id);
  if (!target.success) return fail("notFound");
  if (kind === "folder") {
    const result = await deleteFolder(teacherId, target.data);
    if (result !== "ok") return fail(result);
  } else if (!(await deletePlan(teacherId, target.data))) return fail("notFound");
  refresh();
  return { ok: true };
}

/** Moves a plan into another folder (or to the top). */
export async function movePlanAction(id: string, folderId: string | null): Promise<Result> {
  const { teacherId } = await requireTeacher();
  const target = uuid.safeParse(id);
  const to = folder.safeParse(folderId);
  if (!target.success || !to.success || !(await movePlan(teacherId, target.data, to.data)))
    return fail("notFound");
  refresh();
  return { ok: true };
}

/** A copy of a plan next to it, named "<name> (copy)". */
export async function copyPlanAction(id: string, name: string): Promise<Result> {
  const { teacherId } = await requireTeacher();
  const target = uuid.safeParse(id);
  const label = planLabel.shape.name.safeParse(String(name).slice(0, 60));
  if (!label.success) return fail("invalid");
  if (!target.success || !(await copyPlan(teacherId, target.data, label.data)))
    return fail("notFound");
  refresh();
  return { ok: true };
}

/** Saves every page of a plan (the plan editor, or a session board's "Save to plan"). */
export async function savePlanAction(id: string, doc: unknown): Promise<Result> {
  const { teacherId } = await requireTeacher();
  const target = uuid.safeParse(id);
  const parsed = boardDoc.safeParse(doc);
  if (!target.success) return fail("notFound");
  if (!parsed.success) return fail("invalid");
  return (await savePlan(teacherId, target.data, parsed.data)) ? { ok: true } : fail("notFound");
}

/** One page image (a photo, or a PDF page the browser rendered) or listening clip for a plan. */
export async function uploadPlanImageAction(
  id: string,
  form: FormData,
): Promise<Result<{ fileId: string }>> {
  const teacher = await requireTeacher();
  const target = uuid.safeParse(id);
  if (!target.success || !(await teacherPlan(teacher.teacherId, target.data)))
    return fail("notFound");
  const uploads = uploadedFiles(form, "file").slice(0, 1);
  if (!uploads.length) return fail("invalid");
  if (!/^(image|audio)\//.test(uploads[0].type)) return fail("file_type");
  const error = checkUploads(uploads);
  if (error) return fail(error);
  // A plan's image is read by the teacher who uploaded it; copied into a session, by its learners.
  const [fileId] = await storeFiles(teacher.id, uploads);
  return { ok: true, fileId };
}

/** A plan's pages for a session's board (to start it with, or to add in class). */
export async function planPagesAction(sessionId: string, planId: string) {
  const { teacherId } = await requireTeacher();
  const session = uuid.safeParse(sessionId);
  const plan = uuid.safeParse(planId);
  const found =
    session.success && plan.success
      ? await planPagesForSession(teacherId, session.data, plan.data)
      : null;
  return found ? ({ ok: true, ...found } as const) : fail("notFound");
}
