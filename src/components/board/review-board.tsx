"use client";

import { ArrowLeft } from "lucide-react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import type { Scene } from "@/lib/board/scene";
import { Board } from "./board";

/** A learner looks back at a class's board after the class: read only. */
export function ReviewBoard({ scene, title, when }: { scene: Scene; title: string; when: string }) {
  const t = useTranslations("Board");
  return (
    <div className="flex h-dvh flex-col bg-page text-navy">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-hairline bg-white px-4 py-2.5">
        <Link
          href="/app/schedule"
          className="flex min-h-touch items-center gap-1.5 rounded-lg px-2 text-sm font-semibold text-teal hover:bg-teal-soft"
        >
          <ArrowLeft aria-hidden size={18} className="rtl:rotate-180" />
          {t("review.back")}
        </Link>
        <div className="min-w-0 flex-1 leading-snug">
          <h1 className="truncate font-sans text-lg font-bold tracking-normal normal-case">
            {t("review.title")} · {title}
          </h1>
          <p className="text-sm text-navy-muted">{when}</p>
        </div>
        <span className="rounded-pill bg-teal-soft px-3 py-1 text-sm font-semibold text-teal">
          {t("review.readOnly")}
        </span>
      </header>
      <main id="main" className="flex min-h-0 flex-1 flex-col">
        <Board scene={scene} access="none" className="min-h-0 flex-1" />
      </main>
    </div>
  );
}
