import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { PrepareBoard } from "@/components/board/prepare-board";
import { requireTeacher } from "@/server/auth/current";
import { teacherPlan } from "@/server/plans/plans";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Plans");
  return { title: t("title") };
}

export default function PlanEditorPage({ params }: PageProps<"/[locale]/admin/plan/[id]">) {
  return (
    <Suspense fallback={<div aria-hidden="true" className="min-h-dvh animate-pulse bg-page" />}>
      <Editor params={params} />
    </Suspense>
  );
}

/** A lesson plan open in the board (design: “Lesson plans”); it is chosen for sessions elsewhere. */
async function Editor({ params }: { params: Promise<{ id: string }> }) {
  const { teacherId } = await requireTeacher();
  const { id } = await params;
  const found = z.uuid().safeParse(id).success ? await teacherPlan(teacherId, id) : null;
  if (!found) notFound();
  const t = await getTranslations("Plans");
  const folder = found.path.at(-1);
  return (
    <PrepareBoard
      target={{ kind: "plan", id }}
      initial={found.doc}
      title={t("editorTitle", { name: found.plan.name })}
      when={[t("title"), ...found.path.map((f) => f.name)].join(" ‹ ")}
      backHref={folder ? `/admin/plans/${folder.id}` : "/admin/plans"}
      backLabel={folder?.name ?? t("title")}
    />
  );
}
