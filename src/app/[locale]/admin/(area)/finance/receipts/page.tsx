import { desc, eq } from "drizzle-orm";
import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { z } from "zod";
import { ReceiptDecision } from "@/components/admin/finance/forms";
import { CheckCircle, WarningCircle } from "@phosphor-icons/react/dist/ssr";
import { FinanceHeader } from "@/components/admin/finance/finance-header";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { db } from "@/db";
import { invoices, receipts, students } from "@/db/schema";
import { formatDate, formatNumber, formatToman } from "@/lib/format";
import { learnerNames } from "@/lib/names";
import { requireTeacher } from "@/server/auth/current";
import { invoiceDetail } from "@/server/billing/detail";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Admin.finance.receipts");
  return { title: t("title") };
}

export default function ReceiptsPage({
  searchParams,
}: PageProps<"/[locale]/admin/finance/receipts">) {
  return (
    <Suspense
      fallback={<div aria-hidden="true" className="h-96 animate-pulse rounded-card bg-mist" />}
    >
      <Receipts searchParams={searchParams} />
    </Suspense>
  );
}

const STATUSES = ["pending", "approved", "rejected"] as const;

async function Receipts({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { teacherId } = await requireTeacher();
  const params = await searchParams;
  const [t, locale] = await Promise.all([
    getTranslations("Admin.finance.receipts"),
    getLocale() as Promise<Locale>,
  ]);
  const all = await db
    .select({
      id: receipts.id,
      status: receipts.status,
      amount: receipts.amountToman,
      createdAt: receipts.createdAt,
      invoiceId: receipts.invoiceId,
      fileId: receipts.fileId,
      cardLast4: receipts.cardLast4,
      fullNameFa: students.fullNameFa,
      fullNameEn: students.fullNameEn,
      studentId: receipts.studentId,
    })
    .from(receipts)
    .innerJoin(students, eq(students.id, receipts.studentId))
    .innerJoin(invoices, eq(invoices.id, receipts.invoiceId))
    .where(eq(receipts.teacherId, teacherId))
    .orderBy(desc(receipts.createdAt));
  const wanted = z.uuid().safeParse(params.id);
  const picked = wanted.success ? all.find((r) => r.id === wanted.data) : undefined;
  const tab = picked?.status ?? STATUSES.find((s) => s === params.tab) ?? "pending";
  const list = all.filter((r) => r.status === tab);
  const cur = picked ?? list[0];
  const detail = cur && (await invoiceDetail(cur.invoiceId, { teacherId }, new Date()));
  const money = (n: number) => formatToman(n, locale);
  const exact = detail ? detail.row.left === cur.amount : false;

  return (
    <div className="space-y-5">
      <FinanceHeader current="receipts" title={t("title")} lead={t("lead")} />
      <div className="grid items-start gap-4 lg:grid-cols-[20rem_minmax(0,1fr)]">
        <section
          aria-label={t("title")}
          className="overflow-hidden rounded-[20px] border border-hairline bg-white"
        >
          <nav aria-label={t("title")} className="flex gap-1 border-b border-[#eef0f6] p-2">
            {STATUSES.map((s) => (
              <Link
                key={s}
                href={`/admin/finance/receipts?tab=${s}`}
                aria-current={s === tab ? "page" : undefined}
                className="flex min-h-10 flex-1 items-center justify-center gap-1 rounded-xl px-2 text-center text-sm font-bold text-body transition hover:text-ocean aria-[current=page]:bg-ocean aria-[current=page]:text-white"
              >
                {t(`tabs.${s}`)}
                <span className="text-xs">
                  {formatNumber(all.filter((r) => r.status === s).length, locale)}
                </span>
              </Link>
            ))}
          </nav>
          {list.length === 0 ? (
            <p className="p-5">{t("empty")}</p>
          ) : (
            <ul className="divide-y divide-[#eef0f6]">
              {list.map((r) => (
                <li key={r.id}>
                  <Link
                    href={`/admin/finance/receipts?id=${r.id}`}
                    aria-current={r.id === cur?.id ? "true" : undefined}
                    className="flex items-center gap-3 px-4 py-3 transition hover:bg-surface aria-[current=true]:bg-cinnamon-soft"
                  >
                    <span
                      aria-hidden="true"
                      className="grid size-10 shrink-0 place-items-center rounded-pill bg-mist font-extrabold text-brand"
                    >
                      {learnerNames(r, locale).primary.trim().charAt(0)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <b className="block truncate text-ocean">{learnerNames(r, locale).primary}</b>
                      <span className="text-xs">
                        {formatDate(r.createdAt, locale, { weekday: false, year: false })}
                      </span>
                    </span>
                    <b className="shrink-0 text-sm tabular-nums text-ocean">{money(r.amount)}</b>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
        {cur && (
          <section
            aria-label={t("detail")}
            className="grid gap-5 rounded-[20px] border border-hairline bg-white p-5 md:grid-cols-2"
          >
            <a href={`/api/files/${cur.fileId}`} target="_blank" rel="noreferrer" className="block">
              {/* eslint-disable-next-line @next/next/no-img-element -- the file route is private and not optimisable */}
              <img
                src={`/api/files/${cur.fileId}`}
                alt={t("photo")}
                className="max-h-[32rem] w-full rounded-2xl bg-surface object-contain"
              />
            </a>
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <span
                  aria-hidden="true"
                  className="grid size-11 shrink-0 place-items-center rounded-pill bg-mist text-lg font-extrabold text-brand"
                >
                  {learnerNames(cur, locale).primary.trim().charAt(0)}
                </span>
                <div>
                  <h2 className="font-sans text-lg font-extrabold normal-case tracking-normal">
                    {learnerNames(cur, locale).primary}
                  </h2>
                  <span className="text-sm">
                    {formatDate(cur.createdAt, locale, { weekday: false, year: false })}
                  </span>
                </div>
              </div>
              {detail && (
                <p
                  className={`flex items-center gap-2 rounded-2xl px-3.5 py-3 text-sm font-bold ${exact ? "bg-[#e7f4ec] text-[#1f7a4d]" : "bg-[#fdf3dc] text-[#6b4e00]"}`}
                >
                  {exact ? (
                    <CheckCircle aria-hidden size={20} className="shrink-0" />
                  ) : (
                    <WarningCircle aria-hidden size={20} className="shrink-0" />
                  )}
                  {exact ? t("matches") : t("differs")}
                </p>
              )}
              <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-2 [&_dd]:text-end">
                <dt>{t("written")}</dt>
                <dd className="font-bold text-ocean">{money(cur.amount)}</dd>
                {detail && (
                  <>
                    <dt>{t("invoiceLeft")}</dt>
                    <dd className="font-bold text-ocean">{money(detail.row.left)}</dd>
                  </>
                )}
                <dt>{t("card")}</dt>
                <dd className="font-bold text-ocean" dir="ltr">
                  {cur.cardLast4 ? `•••• ${cur.cardLast4}` : "—"}
                </dd>
              </dl>
              <Link
                href={`/admin/finance/invoices/${cur.invoiceId}`}
                className="inline-block text-sm font-bold text-brand hover:underline"
              >
                {t("openInvoice")}
              </Link>
              {cur.status === "pending" ? (
                <ReceiptDecision id={cur.id} amount={cur.amount} />
              ) : (
                <p className="font-bold text-ocean">{t(`tabs.${cur.status}`)}</p>
              )}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
