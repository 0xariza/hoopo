import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { z } from "zod";
import { CoveredForm } from "@/components/admin/after-class/covered-form";
import { SendPanel } from "@/components/admin/after-class/send-panel";
import { StationCheck } from "@/components/admin/after-class/station-check";
import { HomeworkList } from "@/components/admin/after-class/homework-list";
import { Check, CheckCircle } from "@phosphor-icons/react/dist/ssr";
import { BackLink } from "@/components/admin/learners/back-link";
import { buttonClass } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { formatDate, formatTime } from "@/lib/format";
import { classTitle } from "@/lib/names";
import { requireTeacher } from "@/server/auth/current";
import { getAfterClass } from "@/server/homework/after-class";
import { getAssessment } from "@/server/assessments/assessments";
import { getStationCheck } from "@/server/paths/station-check";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Admin.afterClass");
  return { title: t("title") };
}

export default function AfterClassPage({
  params,
  searchParams,
}: PageProps<"/[locale]/admin/sessions/[id]">) {
  return (
    <Suspense
      fallback={<div aria-hidden="true" className="h-96 animate-pulse rounded-card bg-mist" />}
    >
      <AfterClassView params={params} searchParams={searchParams} />
    </Suspense>
  );
}

const heading = "flex-1 font-sans text-lg font-extrabold normal-case tracking-normal text-ocean";

/** One numbered part of the page, with a tick once it is done. */
function Section({
  id,
  n,
  title,
  done,
  badge,
  children,
}: {
  id: string;
  n: number;
  title: string;
  done: boolean;
  badge?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className="scroll-mt-4 space-y-4 rounded-card border border-hairline bg-white p-4 sm:p-6"
    >
      <div className="flex items-center gap-3">
        <span
          className={`grid size-8 shrink-0 place-items-center rounded-xl text-sm font-extrabold ${done ? "bg-brand text-white" : "bg-mist text-brand"}`}
        >
          {done ? <Check aria-hidden size={16} weight="bold" /> : n}
        </span>
        <h2 id={`${id}-title`} className={heading}>
          {title}
        </h2>
        {badge}
      </div>
      {children}
    </section>
  );
}

async function AfterClassView({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ step?: string | string[] }>;
}) {
  const { teacherId } = await requireTeacher();
  const { id } = await params;
  const valid = z.uuid().safeParse(id);
  const page = valid.success ? await getAfterClass(teacherId, valid.data) : null;
  if (!page) notFound();
  const [t, locale, check, exam] = await Promise.all([
    getTranslations("Admin.afterClass"),
    getLocale() as Promise<Locale>,
    getStationCheck(teacherId, page.sessionId),
    getAssessment(teacherId, page.sessionId),
  ]);
  const sp = await searchParams;
  const wanted = Array.isArray(sp.step) ? sp.step[0] : sp.step;
  const name = classTitle(page, locale);
  const when = `${formatDate(page.startsAt, locale, { year: false })} · ${formatTime(page.startsAt, locale)}–${formatTime(page.endsAt, locale)}`;

  const coveredDone = page.topics.length > 0 || Boolean(page.summary);
  const homeworkDone = page.homework.length > 0;
  const parts = [coveredDone, homeworkDone, ...(check ? [check.closed] : [])];
  const done = parts.filter(Boolean).length;
  const issues = page.homework.flatMap((h, i) =>
    h.issue
      ? [
          t("issueItem", {
            n: i + 1,
            issue: t(
              h.issue === "no_audio"
                ? "warnNoAudio"
                : h.issue === "no_text"
                  ? "warnNoText"
                  : "warnNoBody",
            ),
          }),
        ]
      : [],
  );
  const sent = page.sentAt !== null && issues.length === 0;
  const chip = "rounded-pill px-2.5 py-0.5 text-sm font-bold";

  return (
    <div className="space-y-4">
      <BackLink href={`/admin/classes/${page.classId}`} label={name} />
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="min-w-0 space-y-4">
          <header className="space-y-2">
            <h1 className="text-3xl sm:text-4xl">
              {page.number ? t("titleN", { n: page.number }) : t("titleMakeup")}
            </h1>
            <p className="flex flex-wrap gap-1.5">
              <span className={`${chip} bg-[#edf0f3] text-[#4a5866]`}>{when}</span>
              <span className={`${chip} bg-[#ddf5e8] text-[#14613a]`}>
                {t("presentChip", { present: page.present })}
              </span>
              {page.station && (
                <span className={`${chip} bg-mist text-brand`}>
                  {t("stationChip", { n: page.station.position })}
                </span>
              )}
            </p>
            <div aria-hidden className="flex gap-1.5 pt-1">
              {parts.map((ok, i) => (
                <span
                  key={i}
                  className={`h-1.5 flex-1 rounded-pill ${ok ? "bg-brand" : "bg-hairline"}`}
                />
              ))}
            </div>
            <p className="flex justify-between text-xs">
              <span>{t("progress", { done, total: parts.length })}</span>
              <span>{t("autosave")}</span>
            </p>
          </header>

          {sent && (
            <div role="status" className="flex gap-3 rounded-card bg-[#ddf5e8] p-4 text-[#14613a]">
              <CheckCircle aria-hidden weight="fill" size={22} className="shrink-0" />
              <div>
                <p className="font-bold">
                  {t("sentBanner", {
                    time: formatTime(page.sentAt!, locale),
                    count: page.learners.length,
                  })}
                </p>
                <p className="text-sm">{t("sentBannerHint")}</p>
              </div>
            </div>
          )}

          <Section id="covered" n={1} title={t("coveredTitle")} done={coveredDone}>
            <CoveredForm page={page} />
          </Section>

          <Section
            id="homework"
            n={2}
            title={t("homeworkTitle")}
            done={homeworkDone}
            badge={
              <span
                className={`${chip} text-xs ${homeworkDone ? "bg-mist text-brand" : "bg-cinnamon-soft text-cinnamon-ink"}`}
              >
                {homeworkDone
                  ? t("panelHomework", { count: page.homework.length })
                  : t("homeworkNone")}
              </span>
            }
          >
            <HomeworkList page={page} startOpen={wanted === "homework"} />
          </Section>

          {check && (
            <Section id="check" n={3} title={t("check.title")} done={check.closed}>
              <p className="text-sm">{t("check.hint")}</p>
              <StationCheck sessionId={page.sessionId} check={check} />
            </Section>
          )}

          {exam && (
            <Section
              id="exam"
              n={check ? 4 : 3}
              title={t("examTitle")}
              done={Boolean(exam.assessment)}
            >
              <p className="text-sm">{t("examLead")}</p>
              <Link
                href={`/admin/sessions/${page.sessionId}/assessment`}
                className={buttonClass("ghost", "w-full sm:w-auto")}
              >
                {t(exam.kind === "stage" ? "examStage" : "examFinal")}
              </Link>
            </Section>
          )}
        </div>

        <SendPanel
          sessionId={page.sessionId}
          learners={page.learners.length}
          topics={page.topics}
          summary={page.summary}
          homework={page.homework.map((h) => h.title)}
          issues={issues}
          sent={sent}
          everSent={page.homework.some((h) => h.published)}
          title={page.number ? t("titleN", { n: page.number }) : t("titleMakeup")}
          checks={[
            { label: t("panelAttendance"), done: true },
            {
              label: t("panelCovered", {
                topics: page.topics.length,
                summary: page.summary ? "yes" : "no",
              }),
              done: coveredDone,
            },
            { label: t("panelHomework", { count: page.homework.length }), done: homeworkDone },
            ...(check ? [{ label: t("check.title"), done: check.closed }] : []),
          ]}
        />
      </div>
    </div>
  );
}
