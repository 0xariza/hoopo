"use client";

import {
  ArrowDown,
  ArrowUp,
  Files,
  MoreHorizontal,
  NotebookPen,
  PanelLeftClose,
  PencilLine,
  Plus,
  Trash2,
  X,
  type LucideIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useLayoutEffect, useRef, useState, type ComponentProps } from "react";
import { flushSync } from "react-dom";
import { useNarrow } from "@/components/classroom/hooks";
import { IconTip } from "@/components/ui/icon-tip";
import { MAX_PAGES, newPage, type BoardDoc, type Page } from "@/lib/board/scene";
import { putUnder } from "@/lib/board/geometry";
import { Board, type BoardHandle, type Kept } from "./board";
import { ToolButton } from "./parts";
import { useUploads, type SendFile } from "./uploads";

/** How long “Page deleted · Undo” stays. */
const UNDO_MS = 10_000;

/** A page's name as shown: its own, or "Page N" (a board saved before pages has none). */
export function usePageName() {
  const t = useTranslations("Board.pages");
  return (p: Page, k: number) => p.name ?? t("pageN", { n: k + 1 });
}

/**
 * A board of pages, like a notebook (design: canvas “Hoopo — Whiteboard”, “Board pages”): the
 * pages in a side panel (a drawer on phones), the open page's board beside it. With `onChange` the
 * teacher adds, renames, reorders and deletes pages (a deleted one can be brought back for a
 * while); without it the list only opens pages.
 */
export function PagedBoard({
  doc,
  page,
  onPage,
  onChange,
  onFromPlan,
  upload,
  asMenu = false,
  lead,
  className = "",
  ...rest
}: Omit<
  ComponentProps<typeof Board>,
  "ref" | "scene" | "onChange" | "allPages" | "pageMenu" | "onStep" | "uploads"
> & {
  doc: BoardDoc;
  /** The open page's id. */
  page: string;
  onPage: (id: string) => void;
  onChange?: (doc: BoardDoc) => void;
  /** A session's board: offers pages from a lesson plan (the caller picks the plan). */
  onFromPlan?: () => void;
  /** The teacher's upload (a page picture or a listening clip). */
  upload?: SendFile;
  /** The pages open from the page button as a menu over the board (the live class). */
  asMenu?: boolean;
}) {
  const t = useTranslations("Board.pages");
  const name = usePageName();
  const narrow = useNarrow();
  // Open beside the board on wide screens; a drawer on phones, closed until asked for.
  const [shown, setShown] = useState<boolean | null>(null);
  const open = shown ?? !narrow;
  const [menu, setMenu] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [deleted, setDeleted] = useState<{ page: Page; at: number } | null>(null);
  useEffect(() => {
    if (!deleted) return;
    const id = setTimeout(() => setDeleted(null), UNDO_MS);
    return () => clearTimeout(id);
  }, [deleted]);

  const k = Math.max(
    0,
    doc.pages.findIndex((p) => p.id === page),
  );
  const current = doc.pages[k];
  const edit =
    onChange &&
    ((pages: Page[]) => {
      setDeleted(null);
      onChange({ ...doc, pages });
    });

  // Files on their way go on while the teacher turns pages: each lands on the page it is for.
  const board = useRef<BoardHandle>(null);
  const [kept] = useState<Kept>(() => new Map());
  const latest = useRef({ doc, page: current.id, onChange });
  useLayoutEffect(() => {
    latest.current = { doc, page: current.id, onChange };
  });
  const uploads = useUploads(upload, (id, item, known) =>
    // Drawn at once, so the next file that arrives finds this one on the board.
    flushSync(() => {
      const now = latest.current;
      if (id === now.page) return board.current?.insert(item, known);
      now.onChange?.({
        ...now.doc,
        pages: now.doc.pages.map((p) =>
          p.id === id ? { ...p, items: putUnder(p.items, item, known) } : p,
        ),
      });
    }),
  );

  const pick = (id: string) => {
    onPage(id);
    setMenu(null);
    if (narrow) setShown(false);
  };
  /** The page before or after this one, if there is one. */
  const step = (by: -1 | 1) => {
    const to = doc.pages[k + by];
    if (to) pick(to.id);
  };
  const add = () => {
    // A new page gets the paper of the page the teacher is on.
    const p = {
      ...newPage(crypto.randomUUID(), t("pageN", { n: doc.pages.length + 1 })),
      paper: current.paper,
    };
    edit?.([...doc.pages, p]);
    pick(p.id);
  };
  const rename = (j: number, text: string) => {
    setRenaming(null);
    const clean = text.trim().slice(0, 60);
    if (!clean || clean === name(doc.pages[j], j)) return;
    edit?.(doc.pages.map((p, i) => (i === j ? { ...p, name: clean } : p)));
  };
  const move = (j: number, by: -1 | 1) => {
    const next = [...doc.pages];
    [next[j], next[j + by]] = [next[j + by], next[j]];
    edit?.(next);
    setMenu(null);
  };
  const remove = (j: number) => {
    const gone = doc.pages[j];
    const next = doc.pages.filter((_, i) => i !== j);
    edit?.(next);
    if (gone.id === current.id) onPage(next[Math.min(j, next.length - 1)].id);
    setDeleted({ page: gone, at: j });
    setMenu(null);
    setAsking(false);
  };
  const restore = () => {
    if (!deleted || !onChange || doc.pages.length >= MAX_PAGES) return;
    const next = [...doc.pages];
    next.splice(Math.min(deleted.at, next.length), 0, deleted.page);
    onChange({ ...doc, pages: next });
    onPage(deleted.page.id);
    setDeleted(null);
  };

  const list = (
    <>
      <ol className="space-y-1">
        {doc.pages.map((p, j) => (
          <li key={p.id} className="relative">
            {renaming === p.id ? (
              <input
                autoFocus
                defaultValue={name(p, j)}
                maxLength={60}
                aria-label={t("name")}
                onFocus={(e) => e.currentTarget.select()}
                onBlur={(e) => rename(j, e.currentTarget.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.currentTarget.blur();
                  if (e.key === "Escape") setRenaming(null);
                }}
                dir="auto"
                className="min-h-12 w-full rounded-xl px-3 text-sm text-navy ring-2 ring-teal outline-none"
              />
            ) : (
              <div
                className={`flex min-h-12 items-center gap-1 rounded-xl ${p.id === current.id ? "bg-cinnamon-soft" : "hover:bg-surface"}`}
              >
                <button
                  type="button"
                  aria-current={p.id === current.id ? "page" : undefined}
                  onClick={() => pick(p.id)}
                  onDoubleClick={() => edit && setRenaming(p.id)}
                  className="flex min-h-12 min-w-0 flex-1 items-center gap-2.5 px-2.5 text-start text-sm text-navy"
                >
                  <span
                    className={`grid size-7 shrink-0 place-items-center rounded-full text-xs font-bold ${p.id === current.id ? "bg-cinnamon text-navy" : "bg-page text-navy-muted"}`}
                  >
                    {j + 1}
                  </span>
                  <span
                    dir="auto"
                    className={`min-w-0 flex-1 truncate ${p.id === current.id ? "font-semibold" : ""}`}
                  >
                    {name(p, j)}
                  </span>
                </button>
                {edit && (
                  <button
                    type="button"
                    aria-label={t("options")}
                    title={t("options")}
                    aria-expanded={menu === p.id}
                    data-page-menu
                    onClick={() => {
                      setMenu(menu === p.id ? null : p.id);
                      setAsking(false);
                    }}
                    className="me-1 grid size-10 shrink-0 place-items-center rounded-lg text-navy hover:bg-white"
                  >
                    <MoreHorizontal aria-hidden size={18} />
                  </button>
                )}
              </div>
            )}
            {edit && menu === p.id && (
              <div
                data-page-menu
                className="absolute end-1 top-full z-10 mt-1 w-56 rounded-[14px] border border-hairline bg-white p-1.5 shadow-[0_12px_32px_rgba(27,37,64,.18)]"
              >
                {asking ? (
                  <div className="p-1.5">
                    <p className="text-sm text-navy" dir="auto">
                      {t("deleteAsk", { name: name(p, j) })}
                    </p>
                    <div className="mt-2 flex gap-2">
                      <button
                        type="button"
                        onClick={() => remove(j)}
                        className="min-h-11 flex-1 rounded-lg bg-red-700 px-3 text-sm font-semibold text-white"
                      >
                        {t("deleteYes")}
                      </button>
                      <button
                        type="button"
                        onClick={() => setAsking(false)}
                        className="min-h-11 flex-1 rounded-lg border border-hairline px-3 text-sm text-navy"
                      >
                        {t("cancel")}
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <MenuItem
                      icon={PencilLine}
                      label={t("rename")}
                      onClick={() => {
                        setMenu(null);
                        setRenaming(p.id);
                      }}
                    />
                    <MenuItem
                      icon={ArrowUp}
                      label={t("up")}
                      disabled={j === 0}
                      onClick={() => move(j, -1)}
                    />
                    <MenuItem
                      icon={ArrowDown}
                      label={t("down")}
                      disabled={j === doc.pages.length - 1}
                      onClick={() => move(j, 1)}
                    />
                    <MenuItem
                      icon={Trash2}
                      label={t("delete")}
                      danger
                      disabled={doc.pages.length === 1}
                      onClick={() => setAsking(true)}
                    />
                  </>
                )}
              </div>
            )}
          </li>
        ))}
      </ol>
      {edit && doc.pages.length < MAX_PAGES && (
        <button
          type="button"
          onClick={add}
          className="mt-2 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-navy-muted text-sm font-semibold text-navy-muted hover:bg-surface"
        >
          <Plus aria-hidden size={18} />
          {t("add")}
        </button>
      )}
      {edit && onFromPlan && doc.pages.length < MAX_PAGES && (
        <button
          type="button"
          onClick={() => {
            if (narrow) setShown(false);
            onFromPlan();
          }}
          className="mt-2 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-navy-muted text-sm font-semibold text-brand hover:bg-surface"
        >
          <NotebookPen aria-hidden size={18} />
          {t("fromPlan")}
        </button>
      )}
      {deleted && (
        <p
          role="status"
          className="mt-2 flex items-center gap-2 rounded-xl bg-navy ps-3 pe-1 text-sm text-white"
        >
          <span className="flex-1">{t("deleted")}</span>
          <button
            type="button"
            onClick={restore}
            className="min-h-11 rounded-lg px-2 font-semibold underline"
          >
            {t("undo")}
          </button>
        </p>
      )}
    </>
  );

  const panel = (
    <aside
      aria-label={t("title")}
      className={`flex flex-col bg-white ${
        narrow
          ? "absolute inset-y-0 start-0 z-30 w-72 max-w-[85%] shadow-[0_0_32px_rgba(27,37,64,.22)]"
          : "w-64 flex-none border-e border-hairline"
      }`}
    >
      <div className="flex items-center gap-2 py-2 ps-5 pe-2">
        <h2 className="flex-1 font-sans text-base font-bold tracking-normal normal-case">
          {t("title")}
        </h2>
        <button
          type="button"
          aria-label={t("hide")}
          onClick={() => setShown(false)}
          className="group relative grid size-11 place-items-center rounded-lg text-navy hover:bg-surface"
        >
          <IconTip text={t("hide")} hidden below />
          {narrow ? (
            <X aria-hidden size={20} />
          ) : (
            <PanelLeftClose aria-hidden size={20} className="rtl:-scale-x-100" />
          )}
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">{list}</div>
      {edit && (
        <p className="border-t border-hairline px-5 py-3 text-xs text-navy-muted">{t("hint")}</p>
      )}
    </aside>
  );

  return (
    <div
      className={`relative flex min-h-0 ${className}`}
      // A tap anywhere but the open menu closes it.
      onPointerDownCapture={(e) => {
        if (!(e.target as Element).closest("[data-page-menu]")) setMenu(null);
      }}
    >
      {open && !asMenu && panel}
      <Board
        key={current.id}
        ref={board}
        kept={kept}
        {...rest}
        uploads={
          upload && {
            list: uploads.list.filter((u) => u.pageId === current.id),
            add: (files, release) => uploads.add(current.id, current.items, files, release),
            retry: uploads.retry,
            cancel: uploads.cancel,
          }
        }
        scene={current}
        onStep={step}
        allPages={doc.pages}
        pageMenu={
          asMenu
            ? {
                label: `${k + 1} / ${doc.pages.length}`,
                list,
                index: k,
                count: doc.pages.length,
              }
            : undefined
        }
        lead={
          asMenu ? (
            lead
          ) : (
            <ToolButton
              icon={Files}
              label={`${k + 1} · ${name(current, k)}`}
              expanded={open}
              onClick={() => setShown(!open)}
              wide
            />
          )
        }
        onChange={
          onChange &&
          ((s) =>
            onChange({
              ...doc,
              pages: doc.pages.map((p) =>
                p.id === current.id
                  ? { ...p, frames: s.frames, items: s.items, paper: s.paper }
                  : p,
              ),
            }))
        }
        className="min-h-0 min-w-0 flex-1"
      />
      {narrow && open && !asMenu && (
        <div
          aria-hidden="true"
          onClick={() => setShown(false)}
          className="absolute inset-0 z-20 bg-navy/40"
        />
      )}
    </div>
  );
}

function MenuItem({
  icon: Icon,
  label,
  danger,
  disabled,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  danger?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`flex min-h-11 w-full items-center gap-2.5 rounded-lg px-2.5 text-start text-sm hover:bg-surface disabled:opacity-40 ${danger ? "text-red-700" : "text-navy"}`}
    >
      <Icon aria-hidden size={18} />
      {label}
    </button>
  );
}
