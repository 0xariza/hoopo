"use client";

import { Trash } from "@phosphor-icons/react";
import { useLocale, useTranslations } from "next-intl";
import { useActionState, useState } from "react";
import { ErrorAlert } from "@/components/ui/alert";
import { Field } from "@/components/ui/field";
import { buttonClass } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { SubmitButton } from "@/components/ui/submit-button";
import { deleteClassAction, type ClassFormState } from "@/server/classes/actions";

const initial: ClassFormState = { status: "idle" };

/**
 * Deletes a class that has no history yet, after a confirm. A class with history offers a full
 * delete once its name is typed (shortcut: temporary data-repair tool; remove once data is clean).
 */
export function DeleteClass({ id, name }: { id: string; name: string }) {
  const t = useTranslations("Admin.classes");
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const [state, action] = useActionState(deleteClassAction, initial);
  const [typed, setTyped] = useState("");
  const forcing = state.error === "has_history";
  return (
    <section className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-red-200 bg-white p-6">
      <p className="text-sm">{t("deleteClass.hint")}</p>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`${buttonClass("ghost")} text-red-700`}
      >
        <Trash aria-hidden size={18} />
        {t("deleteClass.button")}
      </button>
      {open && (
        <Modal
          title={t("deleteClass.title", { name })}
          description={t("deleteClass.lead")}
          closeLabel={t("deleteClass.keep")}
          onClose={() => setOpen(false)}
        >
          <form action={action} className="space-y-4">
            <input type="hidden" name="id" value={id} />
            <input type="hidden" name="locale" value={locale} />
            {forcing && <input type="hidden" name="force" value="true" />}
            {state.error && (
              <ErrorAlert>
                {t(`deleteClass.errors.${state.error as "has_history" | "not_found"}`)}
              </ErrorAlert>
            )}
            {forcing && (
              <div className="space-y-2 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm">
                <p className="font-bold text-red-800">{t("deleteClass.forceTitle")}</p>
                <p>{t("deleteClass.forceLead")}</p>
                <Field
                  label={t("deleteClass.forceName", { name })}
                  name="confirmName"
                  value={typed}
                  onChange={(e) => setTyped(e.target.value)}
                  autoComplete="off"
                />
              </div>
            )}
            <div className="flex flex-wrap justify-end gap-3 border-t border-mist pt-4">
              <button type="button" onClick={() => setOpen(false)} className={buttonClass("ghost")}>
                {t("deleteClass.keep")}
              </button>
              <SubmitButton
                pendingLabel={t("deleteClass.saving")}
                variant="danger"
                blocked={forcing && typed.trim() !== name.trim()}
                className="w-full sm:w-auto"
              >
                {t(forcing ? "deleteClass.forceConfirm" : "deleteClass.confirm")}
              </SubmitButton>
            </div>
          </form>
        </Modal>
      )}
    </section>
  );
}
