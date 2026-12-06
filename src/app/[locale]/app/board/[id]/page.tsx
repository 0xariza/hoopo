import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { ReviewBoard } from "@/components/board/review-board";
import type { Locale } from "@/i18n/routing";
import { formatDate, formatTime } from "@/lib/format";
import { classTitle } from "@/lib/names";
import { requireStudent } from "@/server/auth/current";
import { learnerBoard } from "@/server/boards/board";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Board.review");
  return { title: t("title") };
}

export default function LearnerBoard({ params }: PageProps<"/[locale]/app/board/[id]">) {
  return (
    <Suspense fallback={<div aria-hidden="true" className="min-h-dvh animate-pulse bg-page" />}>
      <Review params={params} />
    </Suspense>
  );
}

async function Review({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireStudent();
  const { id } = await params;
  const board = z.uuid().safeParse(id).success ? await learnerBoard(user.id, id) : null;
  if (!board) notFound();
  const locale = (await getLocale()) as Locale;
  const { session } = board;
  return (
    <ReviewBoard
      scene={board.scene}
      title={`${classTitle(session, locale)} · ${session.level}`}
      when={`${formatDate(session.startsAt, locale)} · ${formatTime(session.startsAt, locale)}`}
    />
  );
}
