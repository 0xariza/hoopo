"use client";

import { Trash } from "@phosphor-icons/react";
import { useLocale, useTranslations } from "next-intl";
import { useActionState, useState } from "react";
import { ErrorAlert } from "@/components/ui/alert";
import { Field } from "@/components/ui/field";
import { buttonClass } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { SubmitButton } from "@/components/ui/submit-button";
import { removeLearnerAction, type RemoveLearnerState } from "@/server/students/actions";

/**
 * Takes the learner off the teacher's list, after a confirm. A learner with classes or payments
 * offers a full delete once their name is typed (shortcut: temporary data-repair tool; remove once
 * data is clean).
 */
export function RemoveLearner({ id, name }: { id: string; name: string }) {
  const t = useTranslations("Admin.learners.remove");
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const [state, action] = useActionState(removeLearnerAction, {} as RemoveLearnerState);
  const [typed, setTyped] = useState("");
  const forcing = state.error === "has_records";
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`${buttonClass("ghost")} text-red-700`}
      >
        <Trash aria-hidden size={18} />
        {t("button")}
      </button>
      {open && (
        <Modal
          title={t("title", { name })}
          description={t("lead")}
          closeLabel={t("keep")}
          onClose={() => setOpen(false)}
        >
          <form action={action} className="space-y-4">
            <input type="hidden" name="id" value={id} />
            <input type="hidden" name="locale" value={locale} />
            {forcing && <input type="hidden" name="force" value="true" />}
            {state.error && <ErrorAlert>{t(`errors.${state.error}`)}</ErrorAlert>}
            {forcing && (
              <div className="space-y-2 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm">
                <p className="font-bold text-red-800">{t("forceTitle")}</p>
                <p>{t("forceLead")}</p>
                <Field
                  label={t("forceName", { name })}
                  name="confirmName"
                  value={typed}
                  onChange={(e) => setTyped(e.target.value)}
                  autoComplete="off"
                />
              </div>
            )}
            <div className="flex flex-wrap justify-end gap-3 border-t border-mist pt-4">
              <button type="button" onClick={() => setOpen(false)} className={buttonClass("ghost")}>
                {t("keep")}
              </button>
              <SubmitButton
                pendingLabel={t("saving")}
                variant="danger"
                blocked={forcing && typed.trim() !== name.trim()}
                className="w-full sm:w-auto"
              >
                {t(forcing ? "forceConfirm" : "confirm")}
              </SubmitButton>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
