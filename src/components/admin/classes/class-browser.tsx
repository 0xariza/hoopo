"use client";

import {
  CaretLeft,
  CheckCircle,
  NotePencil,
  CaretRight,
  CaretUp,
  CaretDown,
  MagnifyingGlass,
  X,
} from "@phosphor-icons/react";
import { useLocale, useTranslations } from "next-intl";
import { useDeferredValue, useState, type ReactNode } from "react";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { formatNumber, toLatinDigits } from "@/lib/format";
import type { CefrLevel, ClassState } from "@/server/classes/classes";
import { classFilters, type ClassFilter } from "./class-filters";

/** One class, ready to show: labels are formatted on the server, raw values kept for sorting. */
export type ClassRow = {
  id: string;
  title: string;
  level: CefrLevel;
  type: "private" | "group";
  state: ClassState;
  schedule: string;
  /** Lower-case class and learner names, for the search box. */
  search: string;
  next: number | null;
  nextLabel: string | null;
  isToday: boolean;
  held: number;
  total: number;
  taken: number;
  capacity: number;
  attendance: number | null;
  attendanceLabel: string | null;
  owed: number;
  owedLabel: string | null;
  toMark: number;
  toReview: number;
};

type SortKey = "next" | "name" | "todo" | "progress" | "attendance" | "owed";
const sortKeys: SortKey[] = ["next", "name", "todo", "progress", "attendance", "owed"];
const levels: CefrLevel[] = ["A1", "A2", "B1", "B2", "C1", "C2"];
/** Keys that sort smallest first; the rest put the biggest first. */
const ascending = new Set<SortKey>(["name", "next", "attendance"]);
const DASH = "\u2014";
const DOT = " \u00b7 ";

const inFilter = (r: ClassRow, f: ClassFilter) =>
  f === "running" ? r.state === "open" || r.state === "full" : r.state === f;

const stateTone: Record<ClassState, string> = {
  open: "bg-[#ddf5e8] text-[#14613a]",
  full: "bg-[#fcefd3] text-[#8a520e]",
  finished: "bg-mist text-brand",
  archived: "bg-[#edf0f3] text-[#4a5866]",
};

/** Ascending order for each key; ties fall back to the class name. Nulls go last. */
function compare(a: ClassRow, b: ClassRow, key: SortKey, locale: string): number {
  const last = (x: number | null) => (x == null ? Number.POSITIVE_INFINITY : x);
  switch (key) {
    case "next":
      return last(a.next) - last(b.next);
    case "todo":
      return b.toMark + b.toReview - (a.toMark + a.toReview);
    case "progress":
      return (b.total ? b.held / b.total : 0) - (a.total ? a.held / a.total : 0);
    case "attendance":
      return last(a.attendance) - last(b.attendance);
    case "owed":
      return b.owed - a.owed;
    case "name":
      return a.title.localeCompare(b.title, locale);
  }
}

const field =
  "min-h-11 w-full min-w-0 rounded-xl border border-line/50 bg-white text-ocean transition hover:border-brand focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/30 focus-visible:outline-none";

/** A native select with its own caret, placed at the end so it sits right in both directions. */
function Select({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <label className="relative block min-w-0">
      <span className="sr-only">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`${field} cursor-pointer appearance-none ps-3 pe-9 text-sm font-bold`}
      >
        {children}
      </select>
      <CaretDown
        aria-hidden
        size={14}
        weight="bold"
        className="pointer-events-none absolute inset-y-0 end-3 my-auto text-body"
      />
    </label>
  );
}

/** Search, filters and sort over the teacher's classes; a compact list on phones, a table on desktop. */
export function ClassBrowser({
  rows,
  initialFilter,
  hasClasses,
}: {
  rows: ClassRow[];
  initialFilter: ClassFilter;
  hasClasses: boolean;
}) {
  const t = useTranslations("Admin.classes");
  const locale = useLocale() as Locale;
  const n = (v: number) => formatNumber(v, locale);
  const [filter, setFilterState] = useState(initialFilter);
  const [query, setQuery] = useState("");
  const [level, setLevel] = useState<CefrLevel | "">("");
  const [type, setType] = useState<ClassRow["type"] | "">("");
  const [sort, setSort] = useState<SortKey>("next");
  const deferred = useDeferredValue(query);

  const setFilter = (f: ClassFilter) => {
    setFilterState(f);
    const url = new URL(window.location.href);
    if (f === "running") url.searchParams.delete("show");
    else url.searchParams.set("show", f);
    window.history.replaceState(null, "", url);
  };

  const q = toLatinDigits(deferred.trim().toLowerCase());
  const shown = rows
    .filter(
      (r) =>
        inFilter(r, filter) &&
        (!level || r.level === level) &&
        (!type || r.type === type) &&
        (!q || toLatinDigits(r.search).includes(q)),
    )
    .sort((a, b) => compare(a, b, sort, locale) || a.title.localeCompare(b.title, locale));
  const filtered = !!(q || level || type);
  const clear = () => {
    setQuery("");
    setLevel("");
    setType("");
  };
  const Chevron = locale === "fa" ? CaretLeft : CaretRight;

  const header = (key: SortKey, label: string) => (
    <th
      scope="col"
      aria-sort={sort === key ? (ascending.has(key) ? "ascending" : "descending") : undefined}
      className="px-4 py-3 text-start font-bold"
    >
      <button
        type="button"
        onClick={() => setSort(key)}
        className={`inline-flex items-center gap-1 rounded-lg hover:text-brand ${sort === key ? "text-brand" : ""}`}
      >
        {label}
        {sort === key &&
          (ascending.has(key) ? (
            <CaretUp aria-hidden size={12} weight="bold" />
          ) : (
            <CaretDown aria-hidden size={12} weight="bold" />
          ))}
      </button>
    </th>
  );

  return (
    <section aria-labelledby="class-list" className="space-y-3">
      <h2 id="class-list" className="sr-only">
        {t("title")}
      </h2>

      <nav aria-label={t("filters.label")} className="flex flex-wrap gap-1.5 sm:gap-2">
        {classFilters.map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            aria-pressed={f === filter}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-pill border px-3 text-sm font-bold sm:px-4 sm:text-base ${
              f === filter
                ? "border-ocean bg-ocean text-white"
                : "border-line/50 bg-white hover:border-brand"
            }`}
          >
            {t(`filters.${f}`)}
            <span className="font-semibold">{n(rows.filter((r) => inFilter(r, f)).length)}</span>
          </button>
        ))}
      </nav>

      <div className="grid grid-cols-3 gap-2 sm:flex sm:flex-wrap sm:items-center">
        <label className="relative col-span-3 sm:min-w-48 sm:flex-1">
          <span className="sr-only">{t("list.search")}</span>
          <MagnifyingGlass
            aria-hidden
            size={18}
            className="pointer-events-none absolute inset-y-0 start-3 my-auto text-body"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("list.searchPlaceholder")}
            className={`${field} ps-10 pe-3 text-base`}
          />
        </label>
        <Select
          label={t("list.level")}
          value={level}
          onChange={(v) => setLevel(v as CefrLevel | "")}
        >
          <option value="">{t("list.levelAll")}</option>
          {levels.map((l) => (
            <option key={l} value={l}>
              {l}
            </option>
          ))}
        </Select>
        <Select
          label={t("list.type")}
          value={type}
          onChange={(v) => setType(v as ClassRow["type"] | "")}
        >
          <option value="">{t("list.typeAll")}</option>
          <option value="group">{t("type.group")}</option>
          <option value="private">{t("type.private")}</option>
        </Select>
        <Select label={t("list.sort")} value={sort} onChange={(v) => setSort(v as SortKey)}>
          {sortKeys.map((k) => (
            <option key={k} value={k}>
              {t(`list.sortBy.${k}`)}
            </option>
          ))}
        </Select>
      </div>

      {shown.length === 0 ? (
        <div className="space-y-3 rounded-card border border-hairline bg-white p-6">
          <p>{!hasClasses ? t("empty") : filtered ? t("list.noResults") : t("noMatch")}</p>
          {filtered && (
            <button
              type="button"
              onClick={clear}
              className="inline-flex items-center gap-1 font-bold text-brand hover:underline"
            >
              <X aria-hidden size={16} weight="bold" />
              {t("list.clear")}
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Phones and tablets: one short row per class. */}
          <ul className="divide-y divide-mist rounded-card border border-hairline bg-white lg:hidden">
            {shown.map((r) => {
              const todo = r.toMark + r.toReview;
              return (
                <li key={r.id}>
                  <Link
                    href={`/admin/classes/${r.id}`}
                    className="flex items-center gap-3 px-4 py-3 transition first:rounded-t-card last:rounded-b-card hover:bg-surface"
                  >
                    <span
                      dir="ltr"
                      className="grid size-10 shrink-0 place-items-center rounded-xl bg-ocean text-sm font-extrabold text-white"
                    >
                      {r.level}
                    </span>
                    <span className="min-w-0 flex-1 leading-snug">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate font-bold text-ocean">{r.title}</span>
                        {todo > 0 && (
                          <span className="shrink-0 rounded-pill bg-cinnamon-soft px-1.5 text-xs font-bold text-cinnamon-ink">
                            {t("list.todoBadge", { count: todo })}
                          </span>
                        )}
                        {r.state !== "open" && (
                          <span
                            className={`shrink-0 rounded-pill px-1.5 text-xs font-bold ${stateTone[r.state]}`}
                          >
                            {t(`state.${r.state}`)}
                          </span>
                        )}
                      </span>
                      <span className="block text-sm">
                        {r.nextLabel ? (
                          <span className={r.isToday ? "font-bold text-cinnamon-ink" : ""}>
                            {r.nextLabel}
                          </span>
                        ) : (
                          r.schedule
                        )}
                        {r.total > 0 && DOT + t("list.heldShort", { held: r.held, total: r.total })}
                        {DOT + t("card.seatsShort", { taken: r.taken, capacity: r.capacity })}
                      </span>
                    </span>
                    {r.owedLabel && (
                      <span className="shrink-0 text-xs font-bold text-cinnamon-ink">
                        {r.owedLabel}
                      </span>
                    )}
                    <Chevron aria-hidden size={16} className="shrink-0 text-body" />
                  </Link>
                </li>
              );
            })}
          </ul>

          {/* Desktop: a sortable table. */}
          <div className="hidden overflow-hidden rounded-card border border-hairline bg-white lg:block">
            <table className="w-full text-sm">
              <thead className="border-b border-mist bg-surface/60 text-body">
                <tr>
                  {header("name", t("list.cols.class"))}
                  {header("next", t("list.cols.next"))}
                  {header("progress", t("list.cols.progress"))}
                  {header("attendance", t("list.cols.attendance"))}
                  {header("owed", t("list.cols.owed"))}
                  {header("todo", t("list.cols.todo"))}
                </tr>
              </thead>
              <tbody className="divide-y divide-mist">
                {shown.map((r) => (
                  <tr key={r.id} className="relative transition hover:bg-surface">
                    <td className="px-4 py-4">
                      <div className="flex items-center gap-2.5">
                        <span
                          dir="ltr"
                          className="grid h-7 min-w-9 place-items-center rounded-lg bg-ocean px-1.5 text-xs font-extrabold text-white"
                        >
                          {r.level}
                        </span>
                        <div className="min-w-0">
                          <Link
                            href={`/admin/classes/${r.id}`}
                            className="font-bold text-ocean outline-none after:absolute after:inset-0 after:content-[''] focus-visible:underline"
                          >
                            {r.title}
                          </Link>
                          <p className="text-xs">
                            {t(`type.${r.type}`)}
                            {r.state !== "open" && (
                              <span
                                className={`ms-1.5 rounded-pill px-1.5 font-bold ${stateTone[r.state]}`}
                              >
                                {t(`state.${r.state}`)}
                              </span>
                            )}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className={`px-4 py-4 ${r.isToday ? "font-bold text-cinnamon-ink" : ""}`}>
                      {r.nextLabel ?? <span className="text-body">{r.schedule}</span>}
                    </td>
                    <td className="px-4 py-4">
                      {r.total > 0 ? (
                        <div className="w-32 space-y-1.5">
                          <div aria-hidden className="h-2 rounded-pill bg-mist">
                            <div
                              className="h-full rounded-pill bg-brand"
                              style={{ width: `${(r.held / r.total) * 100}%` }}
                            />
                          </div>
                          <p className="text-xs tabular-nums text-body">
                            {t("list.heldShort", { held: r.held, total: r.total })}
                          </p>
                        </div>
                      ) : (
                        <span className="text-line">{DASH}</span>
                      )}
                    </td>
                    <td
                      className={`px-4 py-4 tabular-nums ${r.attendance != null && r.attendance < 0.75 ? "font-bold text-cinnamon-ink" : ""}`}
                    >
                      {r.attendanceLabel ?? <span className="text-line">{DASH}</span>}
                    </td>
                    <td className={`px-4 py-4 ${r.owedLabel ? "font-bold text-cinnamon-ink" : ""}`}>
                      {r.owedLabel ?? <span className="text-line">{DASH}</span>}
                    </td>
                    <td className="px-4 py-4">
                      <div className="flex items-center gap-1.5">
                        {r.toMark > 0 && (
                          <span
                            title={t("card.toMark", { count: r.toMark })}
                            className="inline-flex items-center gap-1 rounded-pill bg-cinnamon-soft px-2 py-0.5 text-xs font-bold text-cinnamon-ink"
                          >
                            <CheckCircle aria-hidden size={14} weight="bold" />
                            {n(r.toMark)}
                            <span className="sr-only">{t("card.toMark", { count: r.toMark })}</span>
                          </span>
                        )}
                        {r.toReview > 0 && (
                          <span
                            title={t("card.toReview", { count: r.toReview })}
                            className="inline-flex items-center gap-1 rounded-pill bg-mist px-2 py-0.5 text-xs font-bold text-brand"
                          >
                            <NotePencil aria-hidden size={14} />
                            {n(r.toReview)}
                            <span className="sr-only">
                              {t("card.toReview", { count: r.toReview })}
                            </span>
                          </span>
                        )}
                        {r.toMark + r.toReview === 0 && <span className="text-line">{DASH}</span>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
