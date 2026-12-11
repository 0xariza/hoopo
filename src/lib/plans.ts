import { z } from "zod";
import type { Page } from "./board/scene";

/** Cover colours of lesson plan folders and notebooks (design: “Lesson plans”, 2026-12-08). */
export const COVERS = {
  teal: "#0e7c7f",
  aqua: "#3cc4c4",
  cinnamon: "#e27a3f",
  sand: "#f2a541",
  navy: "#1b2540",
  slate: "#7f89a6",
  red: "#b42318",
  olive: "#6b8e23",
} as const;
export type Cover = keyof typeof COVERS;

/** A folder's or a plan's name and cover, as the teacher sets them. */
export const planLabel = z.object({
  name: z.string().trim().min(1).max(60),
  color: z.enum(Object.keys(COVERS) as [Cover, ...Cover[]]),
});
export type PlanLabel = z.infer<typeof planLabel>;

/** A folder's path from the top, for the breadcrumbs: [] for the top, else its ancestors and itself. */
export function folderPath<F extends { id: string; parentId: string | null }>(
  folders: F[],
  id: string | null,
): F[] {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const path: F[] = [];
  for (
    let f = id ? byId.get(id) : undefined;
    f;
    f = f.parentId ? byId.get(f.parentId) : undefined
  ) {
    // A loop can't be made (folders don't move), but a broken path must not hang the page.
    if (path.includes(f)) break;
    path.unshift(f);
  }
  return path;
}

/** A plan's pages with new ids, so they can join a board that already has the same pages. */
export const freshPages = (pages: Page[], newId: () => string): Page[] =>
  pages.map((p) => ({ ...p, id: newId() }));

/** The uploaded files on these pages: pictures and listening clips. */
export const pageFiles = (pages: Page[]) => [
  ...new Set(pages.flatMap((p) => p.items.flatMap((i) => ("fileId" in i ? [i.fileId] : [])))),
];
