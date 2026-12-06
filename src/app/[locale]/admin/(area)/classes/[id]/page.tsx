import { Archive, CaretDown } from "@phosphor-icons/react/dist/ssr";
import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { BackLink } from "@/components/admin/learners/back-link";
import { ClassMoney } from "@/components/admin/finance/class-money";
import { Roster } from "@/components/admin/classes/roster";
import { PathCard } from "@/components/admin/paths/path-card";
import { scheduleText } from "@/components/admin/classes/schedule-text";
import { ClassActions } from "@/components/admin/classes/class-actions";
import { NextStepCard } from "@/components/admin/classes/next-step";
import { SessionActionsProvider } from "@/components/admin/classes/session-actions";
import { SessionsPanel } from "@/components/admin/classes/sessions-panel";
import { chipClass } from "@/components/ui/button";
import { Tabs } from "@/components/ui/tabs";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { formatDate, formatNumber, formatToman, fromTehranTime } from "@/lib/format";
import { classTitle, learnerNames } from "@/lib/names";
import { requireTeacher } from "@/server/auth/current";
import { listCandidates, listClasses } from "@/server/classes/classes";
import { archiveClassAction } from "@/server/classes/actions";
import { getClassDetail } from "@/server/classes/sessions";
import { moveCreditProposal } from "@/server/billing/payments";
import { listInvoiceRows } from "@/server/billing/reports";
import { getClassPath } from "@/server/paths/class-paths";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Admin.classes");
  return { title: t("title") };
}

export default function ClassPage({
  params,
  searchParams,
}: PageProps<"/[locale]/admin/classes/[id]">) {
  return (
    <div className="space-y-5">
      <Suspense
        fallback={<div aria-hidden="true" className="h-96 animate-pulse rounded-card bg-mist" />}
      >
        <ClassView params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

const isRunningState = (state: string) => state === "open" || state === "full";
const card = "space-y-3 rounded-card border border-hairline bg-white p-5";
const heading = "font-sans text-lg font-extrabold normal-case tracking-normal";

async function ClassView({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  const { teacherId } = await requireTeacher();
  const { id } = await params;
  const valid = z.uuid().safeParse(id);
  const cls = valid.success ? await getClassDetail(teacherId, valid.data) : null;
  if (!cls) notFound();
  const now = new Date();

  const [t, locale, candidates, cards, path, credits, invoices, sp] = await Promise.all([
    getTranslations("Admin.classes"),
    getLocale() as Promise<Locale>,
    listCandidates(teacherId),
    listClasses(teacherId),
    getClassPath(teacherId, cls.id),
    cls.type === "group" && isRunningState(cls.state)
      ? Promise.all(
          cls.learners.map(
            async (l) => [l.id, await moveCreditProposal(teacherId, cls.id, l.id)] as const,
          ),
        )
      : Promise.resolve([]),
    cls.type === "group" ? listInvoiceRows(teacherId, now) : Promise.resolve([]),
    searchParams,
  ]);
  const n = (v: number) => formatNumber(v, locale);
  const daysShort = t.raw("weekdaysShort") as string[];
  const running = isRunningState(cls.state);
  const free = cls.capacity - cls.learners.length;
  const last = cls.sessions.filter((s) => s.phase !== "cancelled").at(-1);
  const title = classTitle(cls, locale);
  const schedule = scheduleText(cls.slots, daysShort, t("and"), locale);
  const stateLabel =
    cls.state === "open" ? t("detail.freeSeats", { count: free }) : t(`state.${cls.state}`);
  const targets = cards
    .filter((c) => c.id !== cls.id && (c.state === "open" || c.state === "full"))
    .map((c) => ({
      id: c.id,
      name: classTitle(c, locale),
      level: c.level,
      schedule: scheduleText(c.slots, daysShort, t("and"), locale),
      free: c.capacity - c.taken,
    }));
  const dues = Object.fromEntries(
    invoices
      .filter((r) => r.classId === cls.id && r.kind === "course" && r.status === "issued")
      .map((r) => [r.studentId, { invoiceId: r.id, owed: r.left }]),
  );
  const details: [string, string][] = [
    [t("detail.level"), `${cls.level} · ${t(`levels.${cls.level}`)}`],
    [t("detail.type"), t(`type.${cls.type}`)],
    [t("detail.capacity"), t("detail.capacityValue", { count: cls.capacity })],
    [t("detail.starts"), formatDate(fromTehranTime(cls.startsOn, "12:00"), locale)],
    [t("detail.schedule"), schedule],
    [
      t("detail.sessions"),
      t("detail.sessionsValue", {
        count: n(cls.sessionCount),
        date: last ? formatDate(last.startsAt, locale, { year: false }) : "—",
      }),
    ],
    [
      t("detail.price"),
      cls.type === "private"
        ? t("detail.pricePrivate", { amount: formatToman(cls.priceToman, locale) })
        : t("detail.priceGroup", { amount: formatToman(cls.priceToman, locale) }),
    ],
  ];
  if (cls.type === "group")
    details.push([
      t("detail.landing"),
      cls.isPublic ? t("detail.landingYes") : t("detail.landingNo"),
    ]);
  const detailList = (
    <>
      <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-2 text-sm">
        {details.map(([label, value]) => (
          <div key={label} className="contents">
            <dt>{label}</dt>
            <dd className="font-bold text-ocean">{value}</dd>
          </div>
        ))}
      </dl>
      {cls.description && (
        <p className="text-sm whitespace-pre-line text-ocean">{cls.description}</p>
      )}
    </>
  );

  const learnersTab = (
    <div className="space-y-4">
      <Roster
        classId={cls.id}
        className={title}
        capacity={cls.capacity}
        canAdd={cls.state === "open"}
        running={running}
        learners={cls.learners}
        candidates={candidates}
        targets={targets}
        credits={Object.fromEntries(
          credits.flatMap(([id, c]) => (c && c.paid > 0 ? [[id, c]] : [])),
        )}
        dues={dues}
      />
      {cls.pastLearners.length > 0 && (
        <details className="group rounded-card border border-hairline bg-white p-5">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 font-extrabold text-ocean">
            {t("detail.pastCount", { count: cls.pastLearners.length })}
            <CaretDown aria-hidden size={18} className="transition group-open:rotate-180" />
          </summary>
          <ul className="mt-3 divide-y divide-mist">
            {cls.pastLearners.map((p) => (
              <li key={`${p.id}-${p.until.toISOString()}`} className="py-2.5">
                <Link
                  href={`/admin/students/${p.id}`}
                  className="font-bold text-ocean hover:underline"
                >
                  {learnerNames(p, locale).primary}
                </Link>
                <p className="text-sm">
                  {t("detail.pastRange", {
                    from: formatDate(p.since, locale, { weekday: false, year: false }),
                    to: formatDate(p.until, locale, { weekday: false, year: false }),
                  })}
                </p>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );

  return (
    <SessionActionsProvider learners={cls.learners} serverNow={now.getTime()}>
      <BackLink href="/admin/classes" label={t("back")} />
      <header className="space-y-2">
        <div className="flex min-w-0 items-center gap-3 sm:gap-4">
          <span
            dir="ltr"
            className="grid size-14 shrink-0 place-items-center rounded-2xl bg-ocean text-xl font-extrabold text-white sm:size-16 sm:text-2xl"
          >
            {cls.level}
          </span>
          <div className="min-w-0">
            <h1 className="text-2xl sm:text-4xl">{title}</h1>
            <div className="mt-1.5 flex flex-wrap gap-1.5 text-sm font-bold">
              <span className="rounded-pill bg-[#ddf5e8] px-2.5 text-[#14613a]">{stateLabel}</span>
              <span className="rounded-pill bg-mist px-2.5 text-brand">
                {t(`type.${cls.type}`)}
              </span>
              <span className="rounded-pill bg-mist px-2.5 text-brand">{schedule}</span>
            </div>
          </div>
        </div>
        <ClassActions
          classId={cls.id}
          shareUrl={running ? `${process.env.APP_URL}/j/${cls.id}` : null}
          canEdit={cls.state !== "archived"}
        />
      </header>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <aside className="space-y-4 lg:sticky lg:top-4 lg:col-start-2 lg:row-start-1">
          <NextStepCard
            classId={cls.id}
            sessions={cls.sessions}
            sessionCount={cls.sessionCount}
            finished={cls.state === "finished"}
            nextLocked={
              running && last
                ? t("detail.nextLocked", {
                    date: formatDate(last.startsAt, locale, { year: false }),
                  })
                : null
            }
          />
          <details className="group rounded-card border border-hairline bg-white p-5 lg:hidden">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 font-extrabold text-ocean">
              {t("detail.details")}
              <CaretDown aria-hidden size={18} className="transition group-open:rotate-180" />
            </summary>
            <div className="mt-3 space-y-3">{detailList}</div>
          </details>
          <section aria-labelledby="details-title" className={`hidden lg:block ${card}`}>
            <h2 id="details-title" className={heading}>
              {t("detail.details")}
            </h2>
            {detailList}
          </section>
        </aside>
        <div className="min-w-0 lg:col-start-1 lg:row-start-1">
          <Tabs
            label={t("detail.tabsLabel")}
            initial={Array.isArray(sp.tab) ? sp.tab[0] : sp.tab}
            tabs={[
              {
                id: "sessions",
                label: t("detail.sessions"),
                content: (
                  <SessionsPanel classId={cls.id} sessions={cls.sessions} learners={cls.learners} />
                ),
              },
              { id: "learners", label: t("detail.learners"), content: learnersTab },
              {
                id: "path",
                label: t("detail.tabPath"),
                content: (
                  <PathCard classId={cls.id} path={path} locale={locale} editable={running} />
                ),
              },
              {
                id: "money",
                label: t("detail.tabMoney"),
                content: <ClassMoney teacherId={teacherId} cls={cls} />,
              },
            ]}
          />
        </div>
      </div>
      {cls.state !== "archived" && cls.learners.length === 0 && (
        <form action={archiveClassAction} className="border-t border-hairline pt-4">
          <input type="hidden" name="id" value={cls.id} />
          <input type="hidden" name="locale" value={locale} />
          <button type="submit" className={chipClass("danger")}>
            <Archive aria-hidden size={18} />
            {t("detail.archive")}
          </button>
        </form>
      )}
    </SessionActionsProvider>
  );
}
