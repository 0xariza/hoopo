"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState, useState } from "react";
import { ErrorAlert } from "@/components/ui/alert";
import { Combobox, type ComboItem } from "@/components/ui/combobox";
import { SubmitButton } from "@/components/ui/submit-button";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { enrollAction, type ClassFormState } from "@/server/classes/actions";
import { learnerItems, type Candidate } from "./learner-picker-items";

const initial: ClassFormState = { status: "idle" };

/** Search a learner and seat them in the class, on the class page. */
export function AddLearnerPicker({
  classId,
  candidates,
  inClass,
  onDone,
  autoFocus,
}: {
  classId: string;
  candidates: Candidate[];
  inClass: string[];
  onDone?: () => void;
  autoFocus?: boolean;
}) {
  const t = useTranslations("Admin.classes");
  const ts = useTranslations("Admin.learners.status");
  const locale = useLocale() as Locale;
  const [picked, setPicked] = useState<ComboItem | null>(null);
  const [state, action] = useActionState(async (prev: ClassFormState, form: FormData) => {
    const next = await enrollAction(prev, form);
    if (next.status === "success") {
      setPicked(null);
      onDone?.();
    }
    return next;
  }, initial);
  const items = learnerItems(
    candidates,
    locale,
    (s) => ts(s),
    (id) => (inClass.includes(id) ? t("detail.inClass") : null),
  );

  return (
    <div className="space-y-3">
      {state.status === "error" && state.error && (
        <ErrorAlert>{t(`errors.${state.error as "full"}`)}</ErrorAlert>
      )}
      <Combobox
        label={t("detail.addLearner")}
        placeholder={t("form.learnersPlaceholder")}
        clearLabel={t("form.clear")}
        items={items}
        autoFocus={autoFocus}
        onPick={setPicked}
        empty={(query) => (
          <>
            {t("form.noMatch", { query })}{" "}
            <Link href="/admin/students/new" className="font-bold text-brand underline">
              {t("form.newLearner")}
            </Link>
          </>
        )}
      />
      {picked && (
        <form
          action={action}
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-whale bg-surface px-4 py-3"
        >
          <input type="hidden" name="classId" value={classId} />
          <input type="hidden" name="studentId" value={picked.id} />
          <span>
            <strong className="text-ocean">{picked.primary}</strong>{" "}
            <span className="text-sm">{picked.meta}</span>
          </span>
          <span className="flex gap-2">
            <button
              type="button"
              onClick={() => setPicked(null)}
              className="min-h-touch rounded-pill border border-line/50 px-4 font-bold"
            >
              {t("form.cancel")}
            </button>
            <SubmitButton pendingLabel={t("form.saving")} className="px-5">
              {t("detail.addButton")}
            </SubmitButton>
          </span>
        </form>
      )}
    </div>
  );
}
