"use client";

import { CaretRight, DotsThreeVertical, Plus } from "@phosphor-icons/react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { buttonClass } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Link, useRouter } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { formatNumber } from "@/lib/format";
import type { Cover } from "@/lib/plans";
import {
  copyPlanAction,
  createAction,
  deleteAction,
  movePlanAction,
  relabelAction,
  type PlanError,
} from "@/server/plans/actions";
import type { folderView } from "@/server/plans/plans";
import { FolderArt, NotebookArt } from "./covers";
import { LabelDialog, type PlanKind } from "./label-dialog";
import { PlanBrowser } from "./plan-browser";

type View = NonNullable<Awaited<ReturnType<typeof folderView>>>;
type Thing = { kind: PlanKind; id: string; name: string; color: Cover };
type Dialog =
  { is: "new" } | { is: "relabel" | "delete"; thing: Thing } | { is: "move"; thing: Thing };

const hrefOf = (folderId: string | null) =>
  folderId ? (`/admin/plans/${folderId}` as const) : ("/admin/plans" as const);

/**
 * The teacher's lesson plans, one folder at a time (design: canvas “Hoopo — Whiteboard”, “Lesson
 * plans”): the path, the folders, then the plans. “+ New” makes a folder or a plan (a plan opens in
 * the board). Plans are chosen for a session from the session's board, not here.
 */
export function Library({ folderId, view }: { folderId: string | null; view: View }) {
  const t = useTranslations("Plans");
  const locale = useLocale() as Locale;
  const n = (v: number) => formatNumber(v, locale);
  const router = useRouter();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const close = () => setDialog(null);
  const here = view.path.at(-1)?.name ?? t("title");

  // A menu closes on Escape or a tap outside it.
  useEffect(() => {
    if (!menu) return;
    const shut = (e: Event) => {
      if (
        e instanceof KeyboardEvent
          ? e.key === "Escape"
          : !(e.target as Element).closest("[data-plan-menu]")
      )
        setMenu(null);
    };
    document.addEventListener("keydown", shut);
    document.addEventListener("pointerdown", shut);
    return () => {
      document.removeEventListener("keydown", shut);
      document.removeEventListener("pointerdown", shut);
    };
  }, [menu]);

  const done = (r: { ok: true } | { ok: false; error: PlanError }) => {
    if (!r.ok) return r.error;
    close();
    return null;
  };

  const menuFor = (thing: Thing) => (
    <div data-plan-menu className="pointer-events-none absolute inset-x-1 top-1 flex justify-end">
      <button
        type="button"
        aria-label={t("menu", { name: thing.name })}
        aria-expanded={menu === thing.id}
        onClick={() => setMenu(menu === thing.id ? null : thing.id)}
        className="pointer-events-auto grid size-11 place-items-center rounded-xl bg-white/90 text-ocean shadow-sm hover:bg-white"
      >
        <DotsThreeVertical aria-hidden size={22} weight="bold" />
      </button>
      {menu === thing.id && (
        <div className="pointer-events-auto absolute inset-x-0 top-12 z-20 rounded-2xl border border-hairline bg-white p-2 text-start shadow-[0_12px_32px_rgba(27,37,64,.18)]">
          {thing.kind === "plan" && (
            <>
              <MenuLink href={`/admin/plan/${thing.id}`} label={t("open")} />
              <MenuItem
                label={t("copy")}
                onClick={async () => {
                  setMenu(null);
                  await copyPlanAction(thing.id, t("copyOf", { name: thing.name })).catch(
                    () => null,
                  );
                }}
              />
              <MenuItem
                label={t("move")}
                onClick={() => {
                  setMenu(null);
                  setDialog({ is: "move", thing });
                }}
              />
            </>
          )}
          <MenuItem
            label={t("relabel")}
            onClick={() => {
              setMenu(null);
              setDialog({ is: "relabel", thing });
            }}
          />
          <MenuItem
            label={t("delete")}
            danger
            onClick={() => {
              setMenu(null);
              setDialog({ is: "delete", thing });
            }}
          />
        </div>
      )}
    </div>
  );

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <header className="space-y-2">
        {view.path.length > 0 && (
          <nav aria-label={t("path")} className="flex flex-wrap items-center gap-1 text-sm">
            {[{ id: null, name: t("title") }, ...view.path.slice(0, -1)].map((f) => (
              <span key={f.id ?? "top"} className="flex items-center gap-1">
                <Link
                  href={hrefOf(f.id)}
                  className="rounded-lg px-1 py-2 font-semibold text-brand hover:bg-mist"
                >
                  {f.name}
                </Link>
                <CaretRight aria-hidden size={14} className="icon-directional" />
              </span>
            ))}
          </nav>
        )}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-4xl sm:text-5xl">{here}</h1>
            {!folderId && <p className="mt-1">{t("lead")}</p>}
          </div>
          <button
            type="button"
            onClick={() => setDialog({ is: "new" })}
            className={buttonClass("primary")}
          >
            <Plus aria-hidden size={18} weight="bold" />
            {t("new")}
          </button>
        </div>
      </header>

      {view.folders.length + view.plans.length === 0 && (
        <p className="rounded-card border border-hairline bg-white p-6 text-center">
          {folderId ? t("emptyHere") : t("emptyTop")}
        </p>
      )}

      {view.folders.length > 0 && (
        <section aria-labelledby="plan-folders" className="space-y-3">
          <h2
            id="plan-folders"
            className="font-sans text-base font-bold tracking-normal normal-case"
          >
            {t("folders", { count: n(view.folders.length) })}
          </h2>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-4">
            {view.folders.map((f) => (
              <li key={f.id} className="relative">
                <Link
                  href={hrefOf(f.id)}
                  className="flex flex-col items-center gap-1 rounded-2xl px-2 pt-2 pb-3 text-center hover:bg-white"
                >
                  <FolderArt color={f.color} className="w-28" />
                  <span className="mt-1 line-clamp-2 font-bold text-ocean">{f.name}</span>
                  <span className="text-sm">
                    {f.folders + f.plans === 0
                      ? t("emptyFolder")
                      : [
                          f.folders ? t("folderCount", { count: f.folders }) : null,
                          f.plans ? t("planCount", { count: f.plans }) : null,
                        ]
                          .filter(Boolean)
                          .join(t("and"))}
                  </span>
                </Link>
                {menuFor({ kind: "folder", ...f })}
              </li>
            ))}
          </ul>
        </section>
      )}

      {view.plans.length > 0 && (
        <section aria-labelledby="plan-notebooks" className="space-y-3">
          <h2
            id="plan-notebooks"
            className="font-sans text-base font-bold tracking-normal normal-case"
          >
            {t("plans", { count: n(view.plans.length) })}
          </h2>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-x-4 gap-y-6">
            {view.plans.map((p) => (
              <li key={p.id} className="relative">
                <Link
                  href={`/admin/plan/${p.id}`}
                  className="flex flex-col items-center gap-1 rounded-2xl p-2 text-center hover:bg-white"
                >
                  <NotebookArt name={p.name} color={p.color} className="w-32" />
                  <span className="mt-1 line-clamp-2 font-bold text-ocean">{p.name}</span>
                  <span className="text-sm">
                    {t("pages", { count: p.pages })}
                    {t("and")}
                    {p.uses ? t("uses", { count: p.uses }) : t("unused")}
                  </span>
                </Link>
                {menuFor({ kind: "plan", ...p })}
              </li>
            ))}
          </ul>
        </section>
      )}

      {dialog?.is === "new" && (
        <LabelDialog
          title={t("newTitle", { place: here })}
          submit={(k) => (k === "plan" ? t("createPlan") : t("createFolder"))}
          onSubmit={async (kind, label) => {
            const r = await createAction(kind, folderId, label);
            if (!r.ok) return r.error;
            if (kind === "plan") router.push(`/admin/plan/${r.id}`);
            else close();
            return null;
          }}
          onClose={close}
        />
      )}
      {dialog?.is === "relabel" && (
        <LabelDialog
          title={t("relabel")}
          kind={dialog.thing.kind}
          initial={{ name: dialog.thing.name, color: dialog.thing.color }}
          submit={() => t("save")}
          onSubmit={async (kind, label) => done(await relabelAction(kind, dialog.thing.id, label))}
          onClose={close}
        />
      )}
      {dialog?.is === "move" && (
        <PlanBrowser
          title={t("moveTitle", { name: dialog.thing.name })}
          mode="folder"
          confirm={t("moveHere")}
          onPick={async (to) => done(await movePlanAction(dialog.thing.id, to))}
          onClose={close}
        />
      )}
      {dialog?.is === "delete" && (
        <DeleteDialog
          thing={dialog.thing}
          onDelete={async () => done(await deleteAction(dialog.thing.kind, dialog.thing.id))}
          onClose={close}
        />
      )}
    </div>
  );
}

function DeleteDialog({
  thing,
  onDelete,
  onClose,
}: {
  thing: Thing;
  onDelete: () => Promise<PlanError | null>;
  onClose: () => void;
}) {
  const t = useTranslations("Plans");
  const [error, setError] = useState<PlanError | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      title={
        thing.kind === "plan"
          ? t("deletePlan", { name: thing.name })
          : t("deleteFolder", { name: thing.name })
      }
      description={thing.kind === "plan" ? t("deletePlanHint") : undefined}
      closeLabel={t("close")}
      onClose={onClose}
    >
      {error && (
        <p role="alert" className="text-sm font-semibold text-red-700">
          {t(`errors.${error}`)}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError(await onDelete().catch(() => "notFound" as const));
            setBusy(false);
          }}
          className={buttonClass("danger", "flex-1")}
        >
          {t("delete")}
        </button>
        <button type="button" onClick={onClose} className={buttonClass("ghost")}>
          {t("cancel")}
        </button>
      </div>
    </Modal>
  );
}

const itemClass = "flex min-h-11 w-full items-center rounded-xl px-3 text-start font-semibold";

function MenuItem({
  label,
  onClick,
  danger,
}: {
  label: string;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`${itemClass} ${danger ? "text-red-700 hover:bg-red-50" : "text-ocean hover:bg-surface"}`}
    >
      {label}
    </button>
  );
}

function MenuLink({ href, label }: { href: `/admin/plan/${string}`; label: string }) {
  return (
    <Link href={href} className={`${itemClass} text-ocean hover:bg-surface`}>
      {label}
    </Link>
  );
}
