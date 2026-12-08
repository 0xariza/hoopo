import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { folderFallback, PlanFolder } from "../folder";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Plans");
  return { title: t("title") };
}

export default function PlanFolderPage({ params }: PageProps<"/[locale]/admin/plans/[id]">) {
  return (
    <Suspense fallback={folderFallback}>
      <Folder params={params} />
    </Suspense>
  );
}

async function Folder({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  return <PlanFolder id={id} />;
}
