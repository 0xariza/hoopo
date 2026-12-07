"use client";

import { Check, CheckCircle } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { useActionState } from "react";
import { SubmitButton } from "@/components/ui/submit-button";
import { sendAfterClassAction, type HomeworkFormState } from "@/server/homework/actions";

const initial: HomeworkFormState = { status: "idle" };

/**
 * The one place that sends the wrap-up to learners. On desktop a sticky side panel with a checklist
 * and a preview of what learners get; on phones a slim bar above the bottom menu.
 */
export function SendPanel({
  sessionId,
  learners,
  title,
  topics,
  summary,
  homework,
  issues,
  sent,
  everSent,
  checks,
}: {
  sessionId: string;
  learners: number;
  title: string;
  topics: string[];
  summary: string | null;
  /** Homework titles, in order. */
  homework: string[];
  /** Already worded, e.g. "homework 1: No audio". */
  issues: string[];
  /** Sent, and nothing changed since. */
  sent: boolean;
  /** Something was sent before, so the button sends changes. */
  everSent: boolean;
  checks: { label: string; done: boolean }[];
}) {
  const t = useTranslations("Admin.afterClass");
  const [state, action] = useActionState(sendAfterClassAction, initial);
  const blocked = issues.length > 0;
  const status = state.error
    ? t(`errors.${state.error as "issues"}`)
    : blocked
      ? t("complete", { list: issues.join(" · ") })
      : sent
        ? t("sentState")
        : everSent
          ? t("changedSince")
          : t("notSent");
  const counts = t("barCounts", { topics: topics.length, homework: homework.length });
  const headline = topics.length ? `${title} · ${topics.join(", ")}` : title;
  const empty = topics.length === 0 && !summary && homework.length === 0;

  return (
    <aside
      aria-label={t("panelTitle")}
      className="sticky bottom-[calc(max(0.75rem,env(safe-area-inset-bottom))+5.25rem)] z-20 rounded-card border border-hairline bg-white p-3 shadow-[0_8px_30px_rgba(7,30,54,.14)] lg:top-4 lg:bottom-auto lg:space-y-4 lg:p-5 lg:shadow-none"
    >
      <h2 className="hidden font-sans text-lg font-extrabold normal-case tracking-normal text-ocean lg:block">
        {t("panelTitle")}
      </h2>
      <ul className="hidden space-y-2.5 lg:block">
        {checks.map((c) => (
          <li key={c.label} className="flex items-center gap-2 text-sm font-bold text-ocean">
            <span
              className={`grid size-6 shrink-0 place-items-center rounded-lg ${c.done ? "bg-brand text-white" : "bg-mist text-brand"}`}
            >
              {c.done && <Check aria-hidden size={13} weight="bold" />}
            </span>
            {c.label}
          </li>
        ))}
      </ul>
      <div className="hidden space-y-1 rounded-2xl bg-surface p-3 text-sm leading-relaxed text-ocean lg:block">
        <p className="text-xs font-bold text-body">{t("previewLabel")}</p>
        {empty ? (
          <p className="text-body">{t("previewEmpty")}</p>
        ) : (
          <>
            <p className="font-bold">{headline}</p>
            {summary && <p className="line-clamp-3">{summary}</p>}
            {homework.map((h, i) => (
              <p key={i} dir="auto" className="truncate">
                {h}
              </p>
            ))}
          </>
        )}
      </div>

      <div className="flex items-center gap-3 lg:block lg:space-y-2">
        <div className="min-w-0 flex-1 leading-snug lg:hidden">
          <p className="truncate text-sm font-bold text-ocean">{counts}</p>
          <p
            role={blocked || state.error ? "alert" : "status"}
            className={`truncate text-xs ${blocked || state.error ? "font-bold text-cinnamon-ink" : ""}`}
          >
            {status}
          </p>
        </div>
        <p
          role={blocked || state.error ? "alert" : "status"}
          className={`hidden text-sm lg:block ${blocked || state.error ? "font-bold text-cinnamon-ink" : ""}`}
        >
          {status}
        </p>
        {sent ? (
          <span className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-[14px] bg-[#ddf5e8] px-4 font-bold text-[#14613a] lg:w-full">
            <CheckCircle aria-hidden weight="fill" size={20} />
            {t("sentState")}
          </span>
        ) : (
          <form action={action} className="shrink-0 lg:w-full">
            <input type="hidden" name="sessionId" value={sessionId} />
            <SubmitButton pendingLabel={t("sending")} blocked={blocked} className="lg:w-full">
              {everSent ? t("sendChanges") : t("sendTo", { count: learners })}
            </SubmitButton>
          </form>
        )}
      </div>
    </aside>
  );
}
