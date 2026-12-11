import { CaretRight, MagnifyingGlass } from "@phosphor-icons/react/dist/ssr";
import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { FinanceHeader } from "@/components/admin/finance/finance-header";
import { StatusTag } from "@/components/admin/finance/status-tag";
import { IssueForm } from "@/components/admin/finance/forms";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { formatDate, formatNumber, formatToman, fromTehranTime } from "@/lib/format";
import { classTitle, learnerNames } from "@/lib/names";
import { requireTeacher } from "@/server/auth/current";
import { jalaliMonthLabel } from "@/server/billing/pricing";
import { listInvoiceRows, type InvoiceRow } from "@/server/billing/reports";
import { runBillingSweep } from "@/server/billing/sweep";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Admin.finance.invoices");
  return { title: t("title") };
}

export default function InvoicesPage({
  searchParams,
}: PageProps<"/[locale]/admin/finance/invoices">) {
  return (
    <Suspense
      fallback={<div aria-hidden="true" className="h-96 animate-pulse rounded-card bg-mist" />}
    >
      <Invoices searchParams={searchParams} />
    </Suspense>
  );
}

const TABS = ["draft", "open", "overdue", "paid", "all"] as const;
type Tab = (typeof TABS)[number];
const inTab: Record<Tab, (r: InvoiceRow) => boolean> = {
  draft: (r) => r.state === "draft",
  open: (r) => r.status === "issued" && r.left > 0,
  overdue: (r) => r.state === "overdue",
  paid: (r) => r.state === "paid",
  all: (r) => r.state !== "void",
};
const th = "px-3 py-2.5 text-start text-xs font-bold text-body";

async function Invoices({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { teacherId } = await requireTeacher();
  await runBillingSweep(teacherId);
  const params = await searchParams;
  const rows = await listInvoiceRows(teacherId, new Date());
  const tab: Tab =
    TABS.find((x) => x === params.tab) ?? (rows.some(inTab.draft) ? "draft" : "open");
  const q = typeof params.q === "string" ? params.q.trim() : "";
  const [t, tf, locale] = await Promise.all([
    getTranslations("Admin.finance.invoices"),
    getTranslations("Admin.finance"),
    getLocale() as Promise<Locale>,
  ]);
  const money = (n: number) => formatToman(n, locale);
  const name = (r: InvoiceRow) => learnerNames(r, locale).primary;
  const cls = (r: InvoiceRow) => classTitle({ nameFa: r.classFa, nameEn: r.classEn }, locale);
  const needle = q.toLocaleLowerCase();
  const matches = (r: InvoiceRow) =>
    !needle ||
    [r.fullNameFa, r.fullNameEn, r.classFa, r.classEn].some((s) =>
      s?.toLocaleLowerCase().includes(needle),
    );
  const shown = rows.filter((r) => inTab[tab](r) && matches(r));
  const what = (r: InvoiceRow) =>
    r.period
      ? t("monthly", { month: jalaliMonthLabel(r.period, locale) })
      : t(r.kind === "sessions" ? "sessions" : "course");
  const draft = tab === "draft";

  const list = (
    <section
      aria-label={t("title")}
      className="overflow-hidden rounded-[20px] border border-hairline bg-white"
    >
      {shown.length === 0 ? (
        <p className="p-6">{t("empty")}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[44rem]">
            <thead className="bg-surface">
              <tr>
                {draft && (
                  <th scope="col" className="w-12">
                    <span className="sr-only">{t("cols.learner")}</span>
                  </th>
                )}
                <th scope="col" className={`${th} ${draft ? "" : "ps-5"}`}>
                  {t("cols.learner")}
                </th>
                <th scope="col" className={th}>
                  {t("cols.for")}
                </th>
                <th scope="col" className={th}>
                  {t("cols.due")}
                </th>
                <th scope="col" className={th}>
                  {t("cols.status")}
                </th>
                <th scope="col" className={`${th} text-end`}>
                  {t("cols.amount")}
                </th>
                <th scope="col" className="w-14">
                  <span className="sr-only">{t("cols.open")}</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#eef0f6]">
              {shown.map((r) => (
                <tr key={r.id} className="transition hover:bg-surface/60">
                  {draft && (
                    <td className="text-center">
                      <input
                        type="checkbox"
                        name="ids"
                        value={r.id}
                        defaultChecked
                        aria-label={name(r)}
                        className="size-5 accent-brand"
                      />
                    </td>
                  )}
                  <td className={`px-3 py-3 ${draft ? "" : "ps-5"}`}>
                    <span className="flex items-center gap-3">
                      <span
                        aria-hidden="true"
                        className="grid size-9 shrink-0 place-items-center rounded-pill bg-mist font-extrabold text-brand"
                      >
                        {name(r).trim().charAt(0)}
                      </span>
                      <span className="min-w-0">
                        <b className="block text-ocean">{name(r)}</b>
                        <span className="text-xs">{cls(r)}</span>
                      </span>
                    </span>
                  </td>
                  <td className="px-3 py-3 text-sm">{what(r)}</td>
                  <td className="px-3 py-3 text-sm whitespace-nowrap">
                    {r.dueOn
                      ? formatDate(fromTehranTime(r.dueOn, "12:00"), locale, {
                          weekday: false,
                          year: false,
                        })
                      : "—"}
                  </td>
                  <td className="px-3 py-3">
                    <StatusTag state={r.state} partial={r.partial} />
                  </td>
                  <td className="px-3 py-3 text-end whitespace-nowrap tabular-nums">
                    <b className="block text-ocean">{formatNumber(r.total, locale)}</b>
                    {r.status === "issued" && r.left > 0 && r.left < r.total && (
                      <span className="text-xs">
                        {tf("detail.left")}: {formatNumber(r.left, locale)}
                      </span>
                    )}
                  </td>
                  <td className="pe-2">
                    <Link
                      href={`/admin/finance/invoices/${r.id}`}
                      aria-label={`${t("cols.open")}: ${name(r)}`}
                      className="grid size-11 place-items-center rounded-xl text-body transition hover:bg-mist hover:text-brand"
                    >
                      <CaretRight aria-hidden size={18} className="icon-directional" />
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );

  return (
    <div className="space-y-5">
      <FinanceHeader current="invoices" title={t("title")} lead={t("lead")} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label={t("title")} className="flex flex-wrap gap-1.5">
          {TABS.map((x) => (
            <Link
              key={x}
              href={`/admin/finance/invoices?tab=${x}${q ? `&q=${encodeURIComponent(q)}` : ""}`}
              aria-current={x === tab ? "page" : undefined}
              className="group flex min-h-10 items-center gap-2 rounded-pill border border-hairline bg-white px-3.5 text-sm font-bold text-ocean transition hover:border-brand aria-[current=page]:border-ocean aria-[current=page]:bg-ocean aria-[current=page]:text-white"
            >
              {t(`tabs.${x}`)}
              <span className="grid h-5.5 min-w-5.5 place-items-center rounded-pill bg-surface px-1.5 text-xs text-ocean group-aria-[current=page]:bg-cinnamon group-aria-[current=page]:text-navy">
                {formatNumber(rows.filter(inTab[x]).length, locale)}
              </span>
            </Link>
          ))}
        </nav>
        <form role="search" className="relative w-full sm:w-72">
          <input type="hidden" name="tab" value={tab} />
          <label htmlFor="invoice-search" className="sr-only">
            {t("search")}
          </label>
          <MagnifyingGlass
            aria-hidden
            size={18}
            className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-body"
          />
          <input
            id="invoice-search"
            type="search"
            name="q"
            defaultValue={q}
            placeholder={t("search")}
            className="h-11 w-full rounded-xl border border-control bg-white ps-10 pe-3 text-ocean"
          />
        </form>
      </div>
      {draft && shown.length > 0 ? (
        <IssueForm count={shown.length} total={money(shown.reduce((n, r) => n + r.total, 0))}>
          {list}
        </IssueForm>
      ) : (
        list
      )}
    </div>
  );
}
