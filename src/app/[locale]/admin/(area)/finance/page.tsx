import {
  Bank,
  Bell,
  CaretRight,
  CreditCard,
  DotsThree,
  FileText,
  HandCoins,
  Money,
  Receipt,
  Wallet,
  WarningCircle,
} from "@phosphor-icons/react/dist/ssr";
import type { Icon } from "@phosphor-icons/react";
import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { FinanceHeader } from "@/components/admin/finance/finance-header";
import { IconTip } from "@/components/ui/icon-tip";
import { iconButtonClass } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { incomeTrend } from "@/lib/dashboard";
import {
  formatCompact,
  formatDate,
  formatNumber,
  formatToman,
  fromTehranTime,
  jalaliMonthKey,
  recentJalaliMonths,
} from "@/lib/format";
import { classTitle, learnerNames } from "@/lib/names";
import { requireTeacher } from "@/server/auth/current";
import { remindAction } from "@/server/billing/actions";
import { jalaliMonthLabel } from "@/server/billing/pricing";
import {
  creditsByLearner,
  incomeByMonth,
  listInvoiceRows,
  listPayments,
  pendingReceiptCount,
  type InvoiceRow,
  type PaymentRow,
} from "@/server/billing/reports";
import { runBillingSweep } from "@/server/billing/sweep";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Admin.finance");
  return { title: t("title") };
}

export default function FinancePage({ searchParams }: PageProps<"/[locale]/admin/finance">) {
  return (
    <Suspense
      fallback={<div aria-hidden="true" className="h-96 animate-pulse rounded-card bg-mist" />}
    >
      <Finance searchParams={searchParams} />
    </Suspense>
  );
}

const card = "rounded-[20px] border border-hairline bg-white";
const h2 = "font-sans text-lg font-extrabold normal-case tracking-normal";
const th = "px-4 py-2.5 text-start text-xs font-bold text-body";
const td = "px-4 py-3";
const DAY = 86_400_000;

const BY = ["month", "class", "learner"] as const;
type By = (typeof BY)[number];

const methodIcon: Record<PaymentRow["method"], Icon> = {
  card: CreditCard,
  cash: Money,
  bank: Bank,
  other: DotsThree,
};

async function Finance({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { teacherId } = await requireTeacher();
  await runBillingSweep(teacherId);
  const raw = (await searchParams).by;
  const by: By = BY.find((b) => b === raw) ?? "month";
  const now = new Date();

  const [t, locale, rows, pays, credits, pending] = await Promise.all([
    getTranslations("Admin.finance"),
    getLocale() as Promise<Locale>,
    listInvoiceRows(teacherId, now),
    listPayments(teacherId),
    creditsByLearner(teacherId),
    pendingReceiptCount(teacherId),
  ]);
  const money = (n: number) => formatToman(n, locale);
  const num = (n: number) => formatNumber(n, locale);
  const name = (r: { fullNameFa: string; fullNameEn: string | null }) =>
    learnerNames(r, locale).primary;
  const thisMonth = jalaliMonthKey(now);
  const income = incomeByMonth(pays);
  const drafts = rows.filter((r) => r.state === "draft");
  const open = rows.filter((r) => r.status === "issued" && r.left > 0);
  const overdue = rows.filter((r) => r.state === "overdue");
  const sum = (list: InvoiceRow[]) => list.reduce((n, r) => n + r.left, 0);
  const creditTotal = [...credits.values()].reduce((a, b) => a + b, 0);
  const invoiceClass = new Map(rows.map((r) => [r.id, r]));
  const received = (p: PaymentRow) =>
    jalaliMonthKey(fromTehranTime(p.paidOn, "12:00")) === thisMonth;
  const classOf = (p: PaymentRow) => {
    const r = p.invoiceId ? invoiceClass.get(p.invoiceId) : undefined;
    return r ? classTitle({ nameFa: r.classFa, nameEn: r.classEn }, locale) : "—";
  };

  const classRows = [...new Set(rows.map((r) => r.classId))].map((id) => {
    const mine = rows.filter((r) => r.classId === id);
    return {
      key: id,
      label: classTitle({ nameFa: mine[0].classFa, nameEn: mine[0].classEn }, locale),
      received: pays
        .filter((p) => p.invoiceId && invoiceClass.get(p.invoiceId)?.classId === id && received(p))
        .reduce((n, p) => n + p.amount, 0),
      open: sum(mine.filter((r) => r.status === "issued")),
    };
  });
  const learnerRows = [...new Set(rows.map((r) => r.studentId))].map((id) => {
    const mine = rows.filter((r) => r.studentId === id);
    return {
      key: id,
      label: name(mine[0]),
      received: pays
        .filter((p) => p.studentId === id && received(p))
        .reduce((n, p) => n + p.amount, 0),
      open: sum(mine.filter((r) => r.status === "issued")),
    };
  });
  const recent = recentJalaliMonths(now, 6);
  const trend = incomeTrend(income, recent);
  const months = recent.map((m, i) => ({
    key: m.key,
    label: jalaliMonthLabel(m.key, locale),
    total: trend.amounts[i],
  }));
  const top = Math.max(1, ...trend.amounts);
  const lastMonth = jalaliMonthLabel(recent[recent.length - 2].key, locale);
  const percent = (r: number) =>
    new Intl.NumberFormat(locale === "fa" ? "fa-IR" : "en", {
      style: "percent",
      signDisplay: "exceptZero",
    }).format(r);

  return (
    <div className="space-y-6">
      <FinanceHeader current="overview" title={t("title")} lead={t("lead")} />

      {(drafts.length > 0 || pending > 0) && (
        <div className={`grid gap-3 ${drafts.length && pending ? "md:grid-cols-2" : ""}`}>
          {drafts.length > 0 && (
            <Link
              href="/admin/finance/invoices?tab=draft"
              className="flex items-center gap-4 rounded-2xl border border-[#bfe3e3] bg-mist p-4 transition hover:border-brand"
            >
              <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-brand text-white">
                <FileText aria-hidden size={22} />
              </span>
              <span className="min-w-0 flex-1">
                <b className="block text-ocean">{t("banner.drafts", { count: drafts.length })}</b>
                <span className="text-sm">
                  {t("banner.draftsLead", {
                    total: money(drafts.reduce((n, r) => n + r.total, 0)),
                  })}
                </span>
              </span>
              <span className="hidden items-center gap-1 font-bold text-brand sm:flex">
                {t("banner.review")}
                <CaretRight aria-hidden size={16} className="icon-directional" />
              </span>
            </Link>
          )}
          {pending > 0 && (
            <Link
              href="/admin/finance/receipts"
              className="flex items-center gap-4 rounded-2xl border border-[#f6cfb5] bg-cinnamon-soft p-4 transition hover:border-cinnamon"
            >
              <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-cinnamon text-navy">
                <Receipt aria-hidden size={22} />
              </span>
              <b className="min-w-0 flex-1 text-ocean">
                {t("banner.receipts", { count: pending })}
              </b>
              <span className="hidden items-center gap-1 font-bold text-cinnamon-ink sm:flex">
                {t("banner.see")}
                <CaretRight aria-hidden size={16} className="icon-directional" />
              </span>
            </Link>
          )}
        </div>
      )}

      <dl className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <Stat
          icon={Money}
          label={t("stats.income", { month: jalaliMonthLabel(thisMonth, locale) })}
          value={formatCompact(trend.current, locale)}
          full={money(trend.current)}
        >
          {trend.change == null ? (
            t("stats.noLast", { month: lastMonth })
          ) : (
            <b className={trend.change >= 0 ? "text-[#1f7a4d]" : "text-[#b42318]"}>
              {t("stats.vsLast", { change: percent(trend.change), month: lastMonth })}
            </b>
          )}
        </Stat>
        <Stat
          icon={HandCoins}
          label={t("stats.open")}
          value={formatCompact(sum(open), locale)}
          full={money(sum(open))}
        >
          {t("stats.openCount", { count: open.length })}
        </Stat>
        <Stat
          icon={WarningCircle}
          tone={overdue.length ? "danger" : undefined}
          label={t("stats.overdue")}
          value={formatCompact(sum(overdue), locale)}
          full={money(sum(overdue))}
        >
          {t("stats.overdueCount", { count: new Set(overdue.map((r) => r.studentId)).size })}
        </Stat>
        <Stat
          icon={Wallet}
          label={t("stats.credit")}
          value={formatCompact(creditTotal, locale)}
          full={money(creditTotal)}
        />
      </dl>

      <div
        className={`grid grid-cols-1 items-start gap-4 ${overdue.length ? "xl:grid-cols-2" : ""}`}
      >
        <section aria-labelledby="inc" className={`${card} space-y-5 p-5`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 id="inc" className={h2}>
                {t("income.title")}
              </h2>
              {by === "month" && <p className="text-sm">{t("income.lead")}</p>}
            </div>
            <nav
              aria-label={t("income.title")}
              className="flex rounded-xl border border-hairline bg-surface p-1"
            >
              {BY.map((b) => (
                <Link
                  key={b}
                  href={`/admin/finance?by=${b}`}
                  aria-current={b === by ? "page" : undefined}
                  className="grid min-h-10 place-items-center rounded-lg px-3.5 text-sm font-bold text-body transition hover:text-ocean aria-[current=page]:bg-ocean aria-[current=page]:text-white"
                >
                  {t(`income.by.${b}`)}
                </Link>
              ))}
            </nav>
          </div>
          {by === "month" ? (
            <ul className="grid h-64 grid-cols-6 items-end gap-2 sm:gap-4">
              {months.map((m, i) => {
                const current = i === months.length - 1;
                return (
                  <li key={m.key} className="flex h-full flex-col items-center justify-end gap-1.5">
                    <span
                      aria-hidden="true"
                      className={`text-xs font-bold ${current ? "text-cinnamon-ink" : "text-body"}`}
                    >
                      {formatCompact(m.total, locale)}
                    </span>
                    <span
                      aria-hidden="true"
                      className={`w-full max-w-14 rounded-t-[10px] rounded-b-sm ${current ? "bg-cinnamon" : "bg-[#c7e6e6]"}`}
                      style={{ height: `${Math.max(2, (m.total / top) * 80)}%` }}
                    />
                    <span
                      className={`border-t border-hairline pt-1.5 text-sm self-stretch text-center ${current ? "font-bold text-ocean" : "text-body"}`}
                    >
                      {m.label}
                      <span className="sr-only">: {money(m.total)}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="-mx-5 overflow-x-auto">
              <table className="w-full">
                <thead className="bg-surface">
                  <tr>
                    <th scope="col" className={`${th} ps-5`}>
                      {t(`income.by.${by}`)}
                    </th>
                    <th scope="col" className={th}>
                      {t("income.received", { month: jalaliMonthLabel(thisMonth, locale) })}
                    </th>
                    <th scope="col" className={`${th} pe-5 text-end`}>
                      {t("income.open")}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#eef0f6] tabular-nums">
                  {(by === "class" ? classRows : learnerRows).map((r) => (
                    <tr key={r.key}>
                      <td className={`${td} ps-5 font-bold text-ocean`}>{r.label}</td>
                      <td className={td}>{money(r.received)}</td>
                      <td className={`${td} pe-5 text-end`}>{money(r.open)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {overdue.length > 0 && (
          <section aria-labelledby="od" className={`${card} p-5`}>
            <div className="flex items-center justify-between gap-3">
              <h2 id="od" className={`${h2} flex items-center gap-2`}>
                <WarningCircle aria-hidden size={20} className="text-[#b42318]" />
                {t("overdue.title")}
              </h2>
              <Link
                href="/admin/finance/invoices?tab=overdue"
                className="text-sm font-bold text-brand hover:underline"
              >
                {t("overdue.all")}
              </Link>
            </div>
            <ul className="mt-2">
              {overdue.map((r) => {
                const days = Math.max(
                  1,
                  Math.floor((now.getTime() - fromTehranTime(r.dueOn!, "12:00").getTime()) / DAY),
                );
                return (
                  <li
                    key={r.id}
                    className="flex items-center gap-3 border-t border-[#eef0f6] py-3 first:border-t-0"
                  >
                    <Link
                      href={`/admin/finance/invoices/${r.id}`}
                      className="flex min-w-0 flex-1 items-center gap-3"
                    >
                      <Initial name={name(r)} />
                      <span className="min-w-0 flex-1">
                        <b className="block truncate text-ocean">{name(r)}</b>
                        <span className="block text-xs">
                          {classTitle({ nameFa: r.classFa, nameEn: r.classEn }, locale)} ·{" "}
                          <b className="text-[#b42318]">{t("overdue.late", { count: days })}</b>
                          {r.partial && ` · ${t("state.partial")}`}
                        </span>
                      </span>
                      <b className="shrink-0 tabular-nums text-ocean">{num(r.left)}</b>
                    </Link>
                    <form action={remindAction}>
                      <input type="hidden" name="id" value={r.id} />
                      <button
                        aria-label={t("overdue.remindName", { name: name(r) })}
                        className={iconButtonClass("normal")}
                      >
                        <Bell aria-hidden size={18} />
                        <IconTip text={t("overdue.remind")} hidden />
                      </button>
                    </form>
                  </li>
                );
              })}
            </ul>
            <p className="mt-2 text-xs">{t("overdue.note")}</p>
          </section>
        )}
      </div>

      <section aria-labelledby="pay" className={`${card} overflow-hidden`}>
        <h2 id="pay" className={`${h2} px-5 py-4`}>
          {t("payments.title")}
        </h2>
        {pays.length === 0 ? (
          <p className="px-5 pb-5">{t("payments.empty")}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[36rem]">
              <thead className="bg-surface">
                <tr>
                  <th scope="col" className={`${th} ps-5`}>
                    {t("payments.date")}
                  </th>
                  <th scope="col" className={th}>
                    {t("payments.learner")}
                  </th>
                  <th scope="col" className={th}>
                    {t("payments.class")}
                  </th>
                  <th scope="col" className={th}>
                    {t("payments.method")}
                  </th>
                  <th scope="col" className={`${th} pe-5 text-end`}>
                    {t("payments.amount")}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#eef0f6]">
                {pays.slice(0, 10).map((p) => {
                  const MethodIcon = p.hasReceipt ? Receipt : methodIcon[p.method];
                  return (
                    <tr key={p.id}>
                      <td className={`${td} ps-5 whitespace-nowrap`}>
                        {formatDate(fromTehranTime(p.paidOn, "12:00"), locale, {
                          weekday: false,
                          year: false,
                        })}
                      </td>
                      <td className={`${td} font-bold text-ocean`}>{name(p)}</td>
                      <td className={td}>{classOf(p)}</td>
                      <td className={td}>
                        <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-pill border border-[#e3e7f0] bg-surface px-2.5 py-0.5 text-sm">
                          <MethodIcon aria-hidden size={15} />
                          {t(`pay.methods.${p.method}`)}
                          {p.hasReceipt ? ` · ${t("payments.receipt")}` : ""}
                        </span>
                      </td>
                      <td
                        className={`${td} pe-5 text-end font-extrabold whitespace-nowrap tabular-nums text-[#1f7a4d]`}
                      >
                        {money(p.amount)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function Stat({
  icon: IconComponent,
  label,
  value,
  full,
  tone,
  children,
}: {
  icon: Icon;
  label: string;
  value: string;
  full: string;
  tone?: "danger";
  children?: React.ReactNode;
}) {
  const danger = tone === "danger";
  return (
    <div
      className={`flex min-w-0 flex-col gap-1 rounded-[20px] border bg-white p-4 sm:p-5 ${danger ? "border-[#f3c0ba]" : "border-hairline"}`}
    >
      <dt className="flex items-center justify-between gap-2 text-sm font-bold">
        {label}
        <span
          className={`grid size-8 shrink-0 place-items-center rounded-[10px] ${danger ? "bg-[#fdecea] text-[#b42318]" : "bg-mist text-brand"}`}
        >
          <IconComponent aria-hidden size={18} />
        </span>
      </dt>
      <dd
        title={full}
        className={`text-2xl font-extrabold tabular-nums sm:text-[1.75rem] ${danger ? "text-[#b42318]" : "text-ocean"}`}
      >
        <span aria-hidden="true">{value}</span>
        <span className="sr-only">{full}</span>
      </dd>
      {children && <dd className="text-xs">{children}</dd>}
    </div>
  );
}

function Initial({ name }: { name: string }) {
  return (
    <span
      aria-hidden="true"
      className="grid size-10 shrink-0 place-items-center rounded-pill bg-mist font-extrabold text-brand"
    >
      {name.trim().charAt(0)}
    </span>
  );
}
