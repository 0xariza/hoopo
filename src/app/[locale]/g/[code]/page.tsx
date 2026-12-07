import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";
import { ClassroomSkeleton, GuestPage } from "@/components/classroom/classroom-page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Classroom");
  // The code in the URL is the guest's key: keep the page out of search results.
  return { title: t("title"), robots: { index: false, follow: false } };
}

/** A guest's class room from the class's share link: no login, the link's code is the key. */
export default function GuestClassroom({ params }: PageProps<"/[locale]/g/[code]">) {
  return (
    <Suspense fallback={<ClassroomSkeleton />}>
      <Room params={params} />
    </Suspense>
  );
}

async function Room({ params }: { params: Promise<{ code: string }> }) {
  // No cookie is read here, so ask for request time explicitly: the room depends on now.
  await connection();
  const { code } = await params;
  return <GuestPage code={code} />;
}
