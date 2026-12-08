import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { folderFallback, PlanFolder } from "./folder";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Plans");
  return { title: t("title") };
}

export default function PlansPage() {
  return (
    <Suspense fallback={folderFallback}>
      <PlanFolder id={null} />
    </Suspense>
  );
}
