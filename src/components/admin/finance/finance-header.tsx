import { getLocale, getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { formatNumber } from "@/lib/format";
import { requireTeacher } from "@/server/auth/current";
import { pendingReceiptCount } from "@/server/billing/reports";

const TABS = {
  overview: "/admin/finance",
  invoices: "/admin/finance/invoices",
  receipts: "/admin/finance/receipts",
  settings: "/admin/finance/settings",
} as const;

/** A finance page's title and the tab bar shared by every finance page. */
export async function FinanceHeader({
  current,
  title,
  lead,
}: {
  current: keyof typeof TABS;
  title: string;
  lead?: string;
}) {
  const { teacherId } = await requireTeacher();
  const [t, locale, pending] = await Promise.all([
    getTranslations("Admin.finance.nav"),
    getLocale() as Promise<Locale>,
    pendingReceiptCount(teacherId),
  ]);
  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-4xl sm:text-5xl">{title}</h1>
        {lead && <p className="mt-1 max-w-3xl">{lead}</p>}
      </header>
      <nav
        aria-label={t("label")}
        className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0"
      >
        <ul className="flex min-w-max gap-1 border-b border-hairline">
          {(Object.keys(TABS) as (keyof typeof TABS)[]).map((key) => (
            <li key={key}>
              <Link
                href={TABS[key]}
                aria-current={key === current ? "page" : undefined}
                className="-mb-px flex min-h-touch items-center gap-2 border-b-2 border-transparent px-4 font-bold text-body transition hover:text-ocean aria-[current=page]:border-cinnamon aria-[current=page]:text-ocean"
              >
                {t(key)}
                {key === "receipts" && pending > 0 && (
                  <span className="grid h-5.5 min-w-5.5 place-items-center rounded-pill bg-cinnamon px-1.5 text-xs text-navy">
                    {formatNumber(pending, locale)}
                  </span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
