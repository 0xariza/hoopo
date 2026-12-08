"use client";

import { CaretRight, Check } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { buttonClass } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { MAX_PAGES } from "@/lib/board/scene";
import { browsePlansAction, type PlanError } from "@/server/plans/actions";
import { FolderArt, NotebookArt } from "./covers";

type View = NonNullable<Awaited<ReturnType<typeof browsePlansAction>>>;

/**
 * The teacher's library in a dialog, folder by folder (design: “Choose a lesson plan”). `plan`:
 * pick a plan (a session's board, a live class). `folder`: pick the folder it shows (Move to).
 */
export function PlanBrowser({
  title,
  hint,
  mode,
  confirm,
  onPick,
  onClose,
  cancel,
}: {
  title: string;
  hint?: string;
  mode: "plan" | "folder";
  confirm: string;
  /** A plan's id, or a folder's (null: the top); answers with an error key or null. */
  onPick: (id: string | null) => Promise<PlanError | "tooMany" | null>;
  onClose: () => void;
  /** The close button's words, when not "Cancel". */
  cancel?: string;
}) {
  const t = useTranslations("Plans");
  const [folder, setFolder] = useState<string | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [failed, setFailed] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [error, setError] = useState<PlanError | "tooMany" | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    browsePlansAction(folder)
      .then((v) => {
        if (!live) return;
        setView(v);
        setFailed(!v);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [folder]);

  const open = (id: string | null) => {
    setView(null);
    setPicked(null);
    setFolder(id);
  };
  const choose = async () => {
    setBusy(true);
    const result = await onPick(mode === "plan" ? picked : folder).catch(() => "notFound" as const);
    setBusy(false);
    setError(result);
  };

  return (
    <Modal title={title} description={hint} closeLabel={t("close")} onClose={onClose}>
      <nav aria-label={t("path")} className="flex flex-wrap items-center gap-1 text-sm">
        {[{ id: null, name: t("title") }, ...(view?.path ?? [])].map((f, k, all) =>
          k === all.length - 1 ? (
            <span key={f.id ?? "top"} aria-current="page" className="px-1 font-bold text-ocean">
              {f.name}
            </span>
          ) : (
            <span key={f.id ?? "top"} className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => open(f.id)}
                className="min-h-10 rounded-lg px-1 font-semibold text-brand hover:bg-mist"
              >
                {f.name}
              </button>
              <CaretRight aria-hidden size={14} className="icon-directional" />
            </span>
          ),
        )}
      </nav>
      <div className="max-h-[55dvh] min-h-48 overflow-y-auto">
        {!view ? (
          failed ? (
            <p role="alert" className="py-8 text-center text-sm text-red-700">
              {t("errors.notFound")}
            </p>
          ) : (
            <div aria-hidden className="h-48 animate-pulse rounded-2xl bg-surface" />
          )
        ) : view.folders.length + (mode === "plan" ? view.plans.length : 0) === 0 ? (
          <p className="py-8 text-center text-sm">{t("emptyHere")}</p>
        ) : (
          <ul className="grid grid-cols-3 gap-x-3 gap-y-4 py-2 sm:grid-cols-4">
            {view.folders.map((f) => (
              <li key={f.id}>
                <button
                  type="button"
                  onClick={() => open(f.id)}
                  className="flex w-full flex-col items-center gap-1 rounded-2xl p-2 text-center hover:bg-surface"
                >
                  <FolderArt color={f.color} className="w-20" />
                  <span className="line-clamp-2 text-sm font-bold text-ocean">{f.name}</span>
                </button>
              </li>
            ))}
            {mode === "plan" &&
              view.plans.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    aria-pressed={picked === p.id}
                    onClick={() => setPicked(p.id)}
                    className="relative flex w-full flex-col items-center gap-1 rounded-2xl p-2 text-center hover:bg-surface aria-pressed:bg-mist"
                  >
                    <NotebookArt name={p.name} color={p.color} className="w-20" />
                    <span className="line-clamp-2 text-sm font-bold text-ocean">{p.name}</span>
                    <span className="text-xs">{t("pages", { count: p.pages })}</span>
                    {picked === p.id && (
                      <span className="absolute end-1 top-1 grid size-7 place-items-center rounded-full bg-brand text-white">
                        <Check aria-hidden size={16} weight="bold" />
                      </span>
                    )}
                  </button>
                </li>
              ))}
          </ul>
        )}
      </div>
      {error && (
        <p role="alert" className="text-sm font-semibold text-red-700">
          {t(`errors.${error}`, { max: MAX_PAGES })}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => void choose()}
          disabled={busy || !view || (mode === "plan" && !picked)}
          className={buttonClass("primary", "flex-1")}
        >
          {confirm}
        </button>
        <button type="button" onClick={onClose} className={buttonClass("ghost")}>
          {cancel ?? t("cancel")}
        </button>
      </div>
    </Modal>
  );
}
