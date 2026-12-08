import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { PrepareBoard } from "@/components/board/prepare-board";
import type { Locale } from "@/i18n/routing";
import { formatDate, formatTime } from "@/lib/format";
import { classTitle } from "@/lib/names";
import { requireTeacher } from "@/server/auth/current";
import { teacherBoard } from "@/server/boards/board";
import { hasPlans, sessionPlan } from "@/server/plans/plans";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Board.prepare");
  return { title: t("title") };
}

export default function TeacherBoard({ params }: PageProps<"/[locale]/admin/board/[id]">) {
  return (
    <Suspense fallback={<div aria-hidden="true" className="min-h-dvh animate-pulse bg-page" />}>
      <Prepare params={params} />
    </Suspense>
  );
}

async function Prepare({ params }: { params: Promise<{ id: string }> }) {
  const { teacherId } = await requireTeacher();
  const { id } = await params;
  const board = z.uuid().safeParse(id).success ? await teacherBoard(teacherId, id) : null;
  if (!board) notFound();
  const [locale, t, plan, plans] = await Promise.all([
    getLocale() as Promise<Locale>,
    getTranslations("Board.prepare"),
    sessionPlan(teacherId, id),
    board.doc ? false : hasPlans(teacherId),
  ]);
  const { session } = board;
  return (
    <PrepareBoard
      target={{ kind: "session", id: session.id, plan }}
      initial={board.doc}
      askPlan={plans}
      title={`${t("title")} · ${classTitle(session, locale)} · ${session.level}`}
      when={`${formatDate(session.startsAt, locale)} · ${formatTime(session.startsAt, locale)}`}
      backHref={`/admin/classes/${session.classId}`}
      backLabel={t("back")}
    />
  );
}
