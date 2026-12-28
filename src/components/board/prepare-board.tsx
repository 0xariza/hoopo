"use client";

import { Notebook } from "@phosphor-icons/react";
import { ArrowLeft } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import {
  SaveToPlan,
  usePlanPicker,
  useSaveToPlan,
  type SourcePlan,
} from "@/components/plans/session-plans";
import { Link } from "@/i18n/navigation";
import { emptyBoard, type BoardDoc } from "@/lib/board/scene";
import { savePlanAction } from "@/server/plans/actions";
import { PagedBoard } from "./pages";
import { SaveNotes } from "./save-notes";
import { boardUploader, newestBoard, useBoardSave } from "./use-board";

/** Whose board this is: a session's (with the plan it came from), or a lesson plan's. */
export type PrepareTarget =
  { kind: "session"; id: string; plan: SourcePlan | null } | { kind: "plan"; id: string };

/**
 * The teacher prepares a board away from class (design: “Prepare the board”, “Lesson plans”): a
 * session's before class, where a lesson plan can be chosen and the board saved back to a plan,
 * or a lesson plan itself.
 */
export function PrepareBoard({
  target,
  initial,
  askPlan = false,
  title,
  when,
  backHref,
  backLabel,
}: {
  target: PrepareTarget;
  initial: BoardDoc | null;
  /** A session with no board yet, and plans to choose from: the picker opens first. */
  askPlan?: boolean;
  title: string;
  when: string;
  backHref: `/admin/${string}`;
  backLabel: string;
}) {
  const t = useTranslations("Board");
  const tp = useTranslations("Plans");
  const session = target.kind === "session";
  // No board yet: a blank one, saved with the first change.
  const [doc, setDoc] = useState(
    () => newestBoard(target.id, initial) ?? emptyBoard(crypto.randomUUID()),
  );
  const [page, setPage] = useState(doc.pages[0].id);
  const [plan, setPlan] = useState(session ? target.plan : null);
  const savePlan = useSaveToPlan(doc, session ? plan : null);
  const saving = useBoardSave({
    id: target.id,
    initial,
    action: session ? undefined : savePlanAction,
    onRestore: (kept) => {
      if (!kept.pages.some((p) => p.id === page)) setPage(kept.pages[0].id);
      change(kept);
    },
  });
  const { status, save, retry } = saving;
  const change = (next: BoardDoc) => {
    setDoc(next);
    save(next);
  };
  const picker = usePlanPicker({
    sessionId: target.id,
    doc,
    apply: change,
    goTo: setPage,
    onPlan: setPlan,
    first: askPlan,
  });
  return (
    <div className="flex h-dvh flex-col bg-page text-navy">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-control/45 bg-page px-4 py-2.5">
        <Link
          href={backHref}
          className="flex min-h-touch items-center gap-1.5 rounded-lg px-2 text-sm font-semibold text-teal hover:bg-teal-soft"
        >
          <ArrowLeft aria-hidden size={18} className="rtl:rotate-180" />
          {backLabel}
        </Link>
        <div className="min-w-48 flex-1 leading-snug">
          <h1 className="truncate font-sans text-lg font-bold tracking-normal normal-case">
            {title}
          </h1>
          <p className="text-sm text-navy-muted">{when}</p>
        </div>
        <p
          role="status"
          className={`text-sm ${status === "error" ? "text-red-700" : "text-navy-muted"}`}
        >
          {status === "saving"
            ? t("prepare.saving")
            : status === "saved"
              ? t("prepare.saved")
              : status === "error"
                ? t("prepare.saveFailed")
                : status === "kept"
                  ? t("prepare.kept")
                  : ""}
        </p>
        {(status === "error" || status === "kept") && (
          <button
            type="button"
            onClick={retry}
            className="flex min-h-touch items-center rounded-lg px-2 text-sm font-semibold text-teal hover:bg-teal-soft"
          >
            {t("retry")}
          </button>
        )}
        {session && (
          <>
            <SaveToPlan doc={doc} plan={plan} />
            <button
              type="button"
              onClick={() => picker.pick()}
              className="flex min-h-touch items-center gap-1.5 rounded-xl bg-cinnamon px-4 text-sm font-bold text-navy hover:bg-[#d56d33]"
            >
              <Notebook aria-hidden size={18} />
              {tp("session.pickTitle")}
            </button>
          </>
        )}
      </header>
      {plan && (
        <p className="flex items-center gap-2 border-b border-[#c6e6e6] bg-teal-soft px-4 py-2 text-sm">
          <Notebook aria-hidden size={18} weight="fill" className="flex-none text-teal" />
          {tp("session.fromPlan", { name: plan.name })}
        </p>
      )}
      <PagedBoard
        doc={doc}
        page={page}
        onPage={setPage}
        access="all"
        onChange={change}
        onFromPlan={session ? () => picker.pick(true) : undefined}
        onSavePlan={session ? savePlan.open : undefined}
        upload={boardUploader(target.id, session ? "session" : "plan")}
        className="min-h-0 flex-1"
      >
        <SaveNotes board={saving} />
      </PagedBoard>
      {picker.element}
      {savePlan.element}
    </div>
  );
}
