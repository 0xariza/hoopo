import { notFound } from "next/navigation";
import { Library } from "@/components/plans/library";
import { requireTeacher } from "@/server/auth/current";
import { folderView } from "@/server/plans/plans";

/** One folder of the teacher's lesson plans (the top when null), for both library routes. */
export async function PlanFolder({ id }: { id: string | null }) {
  const { teacherId } = await requireTeacher();
  const view = await folderView(teacherId, id);
  if (!view) notFound();
  return <Library folderId={id} view={view} />;
}

export const folderFallback = (
  <div aria-hidden="true" className="h-96 animate-pulse rounded-card bg-mist" />
);
