import {
  CalendarCheck,
  ClipboardText,
  UserCheck,
  Wallet,
  WarningCircle,
} from "@phosphor-icons/react/dist/ssr";
import type { Icon } from "@phosphor-icons/react";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { formatNumber, formatTime, formatToman } from "@/lib/format";
import { learnerNames } from "@/lib/names";
import type { ClassOverview } from "@/server/classes/stats";

const tones = {
  teal: "bg-mist text-brand",
  green: "bg-[#ddf5e8] text-[#14613a]",
  sand: "bg-[#fcefd3] text-[#8a520e]",
  cinnamon: "bg-cinnamon-soft text-cinnamon-ink",
} as const;

/** One number that leads somewhere: the whole tile is a link. */
function Tile({
  href,
  icon: IconComponent,
  tone,
  label,
  value,
  detail,
}: {
  /** Where to act on it; without one the tile is plain. */
  href?: string;
  icon: Icon;
  tone: keyof typeof tones;
  label: string;
  value: string;
  detail: string;
}) {
  const body = (
    <>
      <span className={`grid size-10 shrink-0 place-items-center rounded-xl ${tones[tone]}`}>
        <IconComponent aria-hidden size={22} />
      </span>
      <span className="min-w-0 leading-snug">
        <span className="block text-sm">{label}</span>
        <span className="block font-heading text-xl text-ocean sm:text-2xl">{value}</span>
        <span className="block text-sm">{detail}</span>
      </span>
    </>
  );
  const box =
    "flex flex-col items-start gap-2 rounded-card border border-hairline bg-white p-4 sm:flex-row sm:gap-3";
  return href ? (
    <Link href={href} className={`${box} transition hover:border-brand hover:shadow-sm`}>
      {body}
    </Link>
  ) : (
    <div className={box}>{body}</div>
  );
}

/** What the teacher needs to know about their running classes, each tile linking to where to act. */
export async function ClassStats({ stats, locale }: { stats: ClassOverview; locale: Locale }) {
  const t = await getTranslations("Admin.classes");
  const n = (v: number) => formatNumber(v, locale);
  const percent = (r: number) =>
    new Intl.NumberFormat(locale === "fa" ? "fa-IR" : "en", { style: "percent" }).format(r);
  const rate = stats.attendance.rate;
  const todo = stats.todo.toMark + stats.todo.toReview;
  const sep = locale === "fa" ? "، " : ", ";
  const idle = stats.withoutClass;
  const idleNames = idle
    .slice(0, 3)
    .map((p) => learnerNames(p, locale).primary)
    .join(sep);
  const idleText = `${t("stats.idle", { count: idle.length, names: idleNames })} · ${t("stats.idleSeats", { count: stats.freeSeats })}`;

  return (
    <div className="space-y-3">
      <section aria-label={t("stats.label")} className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Tile
          href="/admin/schedule"
          icon={CalendarCheck}
          tone="teal"
          label={t("stats.week")}
          value={t("stats.weekValue", { count: stats.week.sessions })}
          detail={
            stats.week.firstToday
              ? t("stats.weekToday", {
                  count: stats.week.today,
                  time: formatTime(stats.week.firstToday, locale),
                })
              : t("stats.weekNoToday")
          }
        />
        <Tile
          icon={UserCheck}
          tone={rate == null || rate >= 0.8 ? "green" : "sand"}
          label={t("stats.attendance")}
          value={rate == null ? "—" : percent(rate)}
          detail={
            rate == null
              ? t("stats.noMarks")
              : t("stats.attendanceDetail", { count: stats.attendance.absences })
          }
        />
        <Tile
          href="/admin/finance/invoices"
          icon={Wallet}
          tone={stats.owed.total ? "cinnamon" : "green"}
          label={t("stats.owed")}
          value={formatToman(stats.owed.total, locale)}
          detail={
            stats.owed.total
              ? t("stats.owedDetail", {
                  learners: stats.owed.learners,
                  overdue: stats.owed.overdue,
                })
              : t("stats.owedNone")
          }
        />
        <Tile
          href="/admin/homework"
          icon={ClipboardText}
          tone={todo ? "cinnamon" : "green"}
          label={t("stats.todo")}
          value={n(todo)}
          detail={
            todo
              ? t("stats.todoDetail", { mark: stats.todo.toMark, review: stats.todo.toReview })
              : t("stats.todoNone")
          }
        />
      </section>
      {idle.length > 0 && (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-card border border-[#f3d9a4] bg-[#fdf6e7] px-4 py-3 text-sm text-[#6b4210]">
          <WarningCircle aria-hidden size={20} className="shrink-0" />
          <span>{idleText}</span>
          <Link href="/admin/students" className="ms-auto font-bold text-brand hover:underline">
            {t("stats.idleLink")}
          </Link>
        </p>
      )}
    </div>
  );
}
