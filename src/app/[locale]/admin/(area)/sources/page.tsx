import {
  ArrowRight,
  BookOpen,
  CaretRight,
  Check,
  PencilSimple,
  Plus,
  UsersThree,
} from "@phosphor-icons/react/dist/ssr";
import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { DeleteSource } from "@/components/admin/sources/delete-source";
import { buttonClass } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { formatNumber } from "@/lib/format";
import { requireTeacher } from "@/server/auth/current";
import { listSources } from "@/server/paths/sources";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Admin.sources");
  return { title: t("title") };
}

export default function SourcesPage() {
  return (
    <Suspense
      fallback={<div aria-hidden="true" className="h-96 animate-pulse rounded-card bg-mist" />}
    >
      <Sources />
    </Suspense>
  );
}

async function Sources() {
  const { teacherId } = await requireTeacher();
  const [t, locale, sources] = await Promise.all([
    getTranslations("Admin.sources"),
    getLocale() as Promise<Locale>,
    listSources(teacherId),
  ]);
  const n = (v: number) => formatNumber(v, locale);
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-4xl sm:text-5xl">{t("title")}</h1>
          <p className="mt-1">{t("lead")}</p>
        </div>
        <Link href="/admin/sources/new" className={buttonClass("primary")}>
          <Plus aria-hidden size={18} weight="bold" />
          {t("add")}
        </Link>
      </header>
      {sources.length === 0 ? (
        <p className="rounded-card border border-hairline bg-white p-6 text-center">{t("empty")}</p>
      ) : (
        <ul className="grid gap-4 xl:grid-cols-2">
          {sources.map((s) => {
            const full = s.state === "complete";
            const pct = s.total ? Math.round((s.done / s.total) * 100) : 0;
            return (
              <li key={s.id} className="relative">
                <Link
                  href={`/admin/sources/${s.id}`}
                  className={`flex h-full flex-col gap-4 rounded-[20px] border bg-white p-5 transition-colors hover:border-brand ${full ? "border-hairline" : "border-[#f6cfb5]"}`}
                >
                  <span className="flex items-start gap-3">
                    <span className="grid size-12 shrink-0 place-items-center rounded-card bg-mist text-brand">
                      <BookOpen aria-hidden size={22} />
                    </span>
                    <span className="min-w-0 flex-1 pe-10">
                      <span className="block text-lg font-bold [overflow-wrap:anywhere] text-ocean">
                        <bdi>{s.title}</bdi>
                      </span>
                      <span className="block text-sm">
                        {t("card.meta", {
                          stations: n(s.total),
                          skills: n(s.skills),
                          sessions: n(s.sessions),
                        })}
                      </span>
                      <span
                        className={`mt-1.5 flex w-fit items-center gap-1.5 rounded-pill px-2.5 py-0.5 text-xs font-bold ${full ? "bg-[#e7f4ec] text-[#1f7a4d]" : "bg-cinnamon-soft text-cinnamon-ink"}`}
                      >
                        {full ? (
                          <Check aria-hidden size={14} weight="bold" />
                        ) : (
                          <PencilSimple aria-hidden size={14} weight="bold" />
                        )}
                        {full
                          ? t("state.complete")
                          : t("state.partial", { done: n(s.done), total: n(s.total) })}
                      </span>
                    </span>
                  </span>
                  <span className="flex flex-col gap-2.5 rounded-2xl bg-surface p-3.5">
                    <span className="flex items-center gap-2.5">
                      <span className="sr-only">
                        {s.next ? t("card.journey", { from: s.level, to: s.next }) : s.level}
                      </span>
                      <span aria-hidden className="text-xs">
                        {t("card.from")}
                      </span>
                      <bdi
                        dir="ltr"
                        aria-hidden
                        className="grid h-8 min-w-11 place-items-center rounded-[10px] bg-ocean px-2.5 font-extrabold text-white"
                      >
                        {s.level}
                      </bdi>
                      {s.next ? (
                        <>
                          <span aria-hidden className="flex flex-1 items-center text-[#7f89a6]">
                            <span className="flex-1 border-t-2 border-dashed border-[#b8c0d4]" />
                            <ArrowRight className="icon-directional" size={16} weight="bold" />
                          </span>
                          <span aria-hidden className="text-xs">
                            {t("card.to")}
                          </span>
                          <bdi
                            dir="ltr"
                            aria-hidden
                            className="grid h-8 min-w-11 place-items-center rounded-[10px] border-2 border-cinnamon bg-white px-2.5 font-extrabold text-cinnamon-ink"
                          >
                            {s.next}
                          </bdi>
                        </>
                      ) : null}
                    </span>
                    <span
                      role="progressbar"
                      aria-label={t("card.progress", { done: n(s.done), total: n(s.total) })}
                      aria-valuenow={pct}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      className="block h-1.5 overflow-hidden rounded-pill bg-[#e3e7f0]"
                    >
                      <span
                        className={`block h-full rounded-pill ${full ? "bg-[#1f7a4d]" : "bg-cinnamon"}`}
                        style={{ width: `${pct}%` }}
                      />
                    </span>
                  </span>
                  <span className="mt-auto flex items-center justify-between gap-3 border-t border-[#eef0f6] pt-3 text-sm">
                    <span className="inline-flex items-center gap-1.5">
                      <UsersThree aria-hidden size={16} />
                      {t("card.classes", { count: s.classes })}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 font-bold ${full ? "text-brand" : "text-cinnamon-ink"}`}
                    >
                      {full ? t("card.open") : t("card.finish")}
                      <CaretRight
                        aria-hidden
                        className="icon-directional"
                        size={14}
                        weight="bold"
                      />
                    </span>
                  </span>
                </Link>
                <div className="absolute end-3 top-3">
                  <DeleteSource id={s.id} title={s.title} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
