"use client";

import { Trash } from "@phosphor-icons/react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { buttonClass } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { SubmitButton } from "@/components/ui/submit-button";
import { deleteSourceAction } from "@/server/paths/actions";

/** The trash icon on a map card: deletes the whole map after a confirm. */
export function DeleteSource({ id, title }: { id: string; title: string }) {
  const t = useTranslations("Admin.sources.deleteMap");
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={t("label", { title })}
        className="grid size-11 place-items-center rounded-xl text-body hover:bg-red-50 hover:text-red-700"
      >
        <Trash aria-hidden size={18} />
      </button>
      {open && (
        <Modal
          title={t("title", { title })}
          description={t("lead")}
          closeLabel={t("keep")}
          onClose={() => setOpen(false)}
        >
          <form action={deleteSourceAction} className="space-y-4">
            <input type="hidden" name="sourceId" value={id} />
            <input type="hidden" name="locale" value={locale} />
            <div className="flex flex-wrap justify-end gap-3 border-t border-mist pt-4">
              <button type="button" onClick={() => setOpen(false)} className={buttonClass("ghost")}>
                {t("keep")}
              </button>
              <SubmitButton
                pendingLabel={t("saving")}
                variant="danger"
                className="w-full sm:w-auto"
              >
                {t("confirm")}
              </SubmitButton>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
