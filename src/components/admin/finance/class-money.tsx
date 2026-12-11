import { getLocale, getTranslations } from "next-intl/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { enrollments, students } from "@/db/schema";
import { SubmitButton } from "@/components/ui/submit-button";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { formatToman } from "@/lib/format";
import { learnerNames } from "@/lib/names";
import { draftSessionsAction } from "@/server/billing/actions";
import { chargeableSessions } from "@/server/billing/invoices";
import { listInvoiceRows } from "@/server/billing/reports";
import { StatusTag } from "./status-tag";

/**
 * The class page's money card: a course fee and who has paid, or, paid per session, each learner's
 * held sessions not billed yet (billed at the class's end, or now). The price changes in "Edit".
 */
export async function ClassMoney({
  teacherId,
  cls,
}: {
  teacherId: string;
  cls: { id: string; billing: "session" | "course"; priceToman: number; startsOn: string };
}) {
  const [t, locale] = await Promise.all([
    getTranslations("Admin.finance.classMoney"),
    getLocale() as Promise<Locale>,
  ]);
  const money = (n: number) => formatToman(n, locale);
  const card = "space-y-4 rounded-card border border-hairline bg-white p-6";
  const heading = "font-sans text-lg font-extrabold normal-case tracking-normal";

  if (cls.priceToman === 0)
    return (
      <section aria-labelledby="money" className={card}>
        <h2 id="money" className={heading}>
          {t("title")}
        </h2>
        <p>{t("free")}</p>
      </section>
    );

  if (cls.billing === "course") {
    const rows = (await listInvoiceRows(teacherId, new Date())).filter(
      (r) => r.classId === cls.id && r.kind === "course" && r.status === "issued",
    );
    return (
      <section aria-labelledby="money" className={card}>
        <h2 id="money" className={heading}>
          {t("title")}
        </h2>
        <p>{t("groupLead", { fee: money(cls.priceToman) })}</p>
        <dl className="grid grid-cols-2 gap-3">
          <div>
            <dt className="text-sm font-bold">{t("received")}</dt>
            <dd className="font-extrabold text-ocean">
              {money(rows.reduce((n, r) => n + r.paid, 0))}
            </dd>
          </div>
          <div>
            <dt className="text-sm font-bold">{t("left")}</dt>
            <dd className="font-extrabold text-ocean">
              {money(rows.reduce((n, r) => n + r.left, 0))}
            </dd>
          </div>
        </dl>
        <ul className="divide-y divide-mist">
          {rows.map((r) => (
            <li key={r.id}>
              <Link
                href={`/admin/finance/invoices/${r.id}`}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5"
              >
                <b className="text-ocean">{learnerNames(r, locale).primary}</b>
                <StatusTag state={r.state} partial={r.partial} />
                <span>{r.left ? t("owes", { left: money(r.left) }) : t("full")}</span>
              </Link>
            </li>
          ))}
        </ul>
        <p className="text-sm">{t("feeHint")}</p>
      </section>
    );
  }

  const people = await db
    .selectDistinct({
      id: students.id,
      fullNameFa: students.fullNameFa,
      fullNameEn: students.fullNameEn,
    })
    .from(enrollments)
    .innerJoin(students, eq(students.id, enrollments.studentId))
    .where(eq(enrollments.classId, cls.id));
  const unbilled = (
    await Promise.all(
      people.map(async (p) => ({
        ...p,
        count: (await chargeableSessions(db, cls.id, p.id)).length,
      })),
    )
  ).filter((p) => p.count > 0);
  return (
    <section aria-labelledby="money" className={card}>
      <h2 id="money" className={heading}>
        {t("title")}
      </h2>
      <p>{t("privateLead", { price: money(cls.priceToman) })}</p>
      <h3 className="font-bold text-ocean">{t("unbilled")}</h3>
      <p className="text-sm">{t("unbilledLead")}</p>
      {unbilled.length === 0 ? (
        <p className="text-sm">{t("noneUnbilled")}</p>
      ) : (
        <ul className="divide-y divide-mist">
          {unbilled.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <b className="text-ocean">{learnerNames(p, locale).primary}</b>
              <span className="text-sm">{t("sessionsCount", { count: p.count })}</span>
              <form action={draftSessionsAction}>
                <input type="hidden" name="locale" value={locale} />
                <input type="hidden" name="classId" value={cls.id} />
                <input type="hidden" name="studentId" value={p.id} />
                <SubmitButton pendingLabel={t("billing")} variant="ghost" className="">
                  {t("billNow")}
                </SubmitButton>
              </form>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
