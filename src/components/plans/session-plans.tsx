"use client";

import { Notebook } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { useEffect, useState, type ReactNode } from "react";
import { buttonClass } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { stamp } from "@/lib/board/draft";
import { MAX_PAGES, type BoardDoc, type Page } from "@/lib/board/scene";
import { createAction, planPagesAction, savePlanAction } from "@/server/plans/actions";
import { LabelDialog } from "./label-dialog";
import { PlanBrowser } from "./plan-browser";

/** The plan a session's board was copied from. */
export type SourcePlan = { id: string; name: string; folderId: string | null };

const isBlank = (doc: BoardDoc) =>
  doc.pages.length === 1 && !doc.pages[0].items.length && !doc.pages[0].frames.length;

/**
 * Choosing a lesson plan for a session's board (design: “Choose a lesson plan”): the picker, then
 * the plan's pages copied in. A blank board takes them as they are; otherwise the teacher chooses
 * to replace the board or add the pages at the end. `pick(true)` always adds them (the pages
 * list, a live class).
 */
export function usePlanPicker({
  sessionId,
  doc,
  apply,
  goTo,
  onPlan,
  first = false,
}: {
  sessionId: string;
  doc: BoardDoc;
  apply: (doc: BoardDoc) => void;
  goTo: (pageId: string) => void;
  onPlan?: (plan: SourcePlan) => void;
  /** Open the picker at once, for a board not made yet ("start blank" closes it). */
  first?: boolean;
}) {
  const t = useTranslations("Plans");
  // Open: whether the pages are only added.
  const [open, setOpen] = useState<{ append: boolean; first?: boolean } | null>(
    first ? { append: false, first } : null,
  );
  const [asking, setAsking] = useState<{ pages: Page[] } | null>(null);

  const put = (pages: Page[], replace: boolean) => {
    apply({ ...doc, pages: replace ? pages : [...doc.pages, ...pages] });
    goTo(pages[0].id);
    setAsking(null);
  };

  const element: ReactNode = (
    <>
      {open && (
        <PlanBrowser
          title={t("session.pickTitle")}
          hint={t("session.pickHint")}
          mode="plan"
          confirm={open.append ? t("session.addPages") : t("session.use")}
          cancel={open.first ? t("session.blank") : undefined}
          onPick={async (planId) => {
            if (!planId) return "notFound";
            const r = await planPagesAction(sessionId, planId);
            if (!r.ok) return r.error;
            const { append } = open;
            const replace = !append && isBlank(doc);
            if (append && doc.pages.length + r.pages.length > MAX_PAGES) return "tooMany";
            setOpen(null);
            onPlan?.({ id: planId, name: r.name, folderId: r.folderId });
            if (replace || append) put(r.pages, replace);
            else setAsking({ pages: r.pages });
            return null;
          }}
          onClose={() => setOpen(null)}
        />
      )}
      {asking && (
        <Modal
          title={t("session.hasBoard")}
          closeLabel={t("close")}
          onClose={() => setAsking(null)}
        >
          <div className="flex flex-col gap-2">
            <button
              type="button"
              onClick={() => put(asking.pages, true)}
              className={buttonClass("primary")}
            >
              {t("session.replace")}
            </button>
            <button
              type="button"
              disabled={doc.pages.length + asking.pages.length > MAX_PAGES}
              onClick={() => put(asking.pages, false)}
              className={buttonClass("ghost")}
            >
              {t("session.append")}
            </button>
            {doc.pages.length + asking.pages.length > MAX_PAGES && (
              <p className="text-sm">{t("errors.tooMany", { max: MAX_PAGES })}</p>
            )}
          </div>
        </Modal>
      )}
    </>
  );
  return { pick: (append = false) => setOpen({ append }), element };
}

/**
 * “Save to plan” on a session's board: over the plan it was copied from (sessions copied before
 * keep their copies), or as a new plan next to it (at the top when it came from none). `open()`
 * asks which (straight to naming when there is no source plan); `element` holds the dialogs.
 */
export function useSaveToPlan(doc: BoardDoc, plan: SourcePlan | null) {
  const t = useTranslations("Plans");
  const [asking, setAsking] = useState(false);
  const [naming, setNaming] = useState(false);
  const [note, setNote] = useState<"saved" | "failed" | null>(null);
  useEffect(() => {
    if (!note) return;
    const id = setTimeout(() => setNote(null), 4000);
    return () => clearTimeout(id);
  }, [note]);

  const element: ReactNode = (
    <>
      {note && (
        <p
          role="status"
          className={`fixed start-1/2 bottom-4 z-50 -translate-x-1/2 rounded-pill bg-white px-4 py-2 text-sm font-semibold shadow-lg rtl:translate-x-1/2 ${note === "failed" ? "text-red-700" : "text-ocean"}`}
        >
          {note === "saved" ? t("session.savedToPlan") : t("errors.notFound")}
        </p>
      )}
      {asking && plan && (
        <Modal
          title={t("session.saveTo")}
          closeLabel={t("cancel")}
          onClose={() => setAsking(false)}
        >
          <button
            type="button"
            onClick={async () => {
              setAsking(false);
              const r = await savePlanAction(plan.id, stamp(doc)).catch(() => null);
              setNote(r?.ok ? "saved" : "failed");
            }}
            className="block w-full rounded-xl p-3 text-start hover:bg-surface"
          >
            <span className="block font-bold text-ocean">
              {t("session.update", { name: plan.name })}
            </span>
            <span className="block text-xs">{t("session.updateHint")}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setAsking(false);
              setNaming(true);
            }}
            className="block w-full rounded-xl p-3 text-start hover:bg-surface"
          >
            <span className="block font-bold text-ocean">{t("session.saveNew")}</span>
            <span className="block text-xs">{t("session.saveNewHint")}</span>
          </button>
        </Modal>
      )}
      {naming && (
        <LabelDialog
          title={t("session.saveNew")}
          kind="plan"
          initial={{ name: plan?.name ?? "", color: "teal" }}
          submit={() => t("save")}
          onSubmit={async (_, label) => {
            const r = await createAction("plan", plan?.folderId ?? null, label, stamp(doc));
            if (!r.ok) return r.error;
            setNaming(false);
            setNote("saved");
            return null;
          }}
          onClose={() => setNaming(false)}
        />
      )}
    </>
  );
  return { open: () => (plan ? setAsking(true) : setNaming(true)), element };
}

/** The header button for the same thing. */
export function SaveToPlan({ doc, plan }: { doc: BoardDoc; plan: SourcePlan | null }) {
  const t = useTranslations("Plans");
  const save = useSaveToPlan(doc, plan);
  return (
    <>
      <button
        type="button"
        onClick={save.open}
        className="flex min-h-touch items-center gap-1.5 rounded-xl border border-line bg-white px-3 text-sm font-bold text-ocean hover:bg-surface"
      >
        <Notebook aria-hidden size={18} />
        {t("session.saveTo")}
      </button>
      {save.element}
    </>
  );
}
