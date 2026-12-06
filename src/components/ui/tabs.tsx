"use client";

import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

export type Tab = { id: string; label: ReactNode; content: ReactNode };

/**
 * Tabs that keep the open tab in the URL (`?tab=`), so Back and shared links return to it.
 * Arrow keys move between tabs, in reading order in both directions of text.
 */
export function Tabs({ label, tabs, initial }: { label: string; tabs: Tab[]; initial?: string }) {
  const id = useId();
  const [current, setCurrent] = useState(
    tabs.some((t) => t.id === initial) ? initial! : tabs[0].id,
  );
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  function open(tab: string) {
    setCurrent(tab);
    const url = new URL(window.location.href);
    if (tab === tabs[0].id) url.searchParams.delete("tab");
    else url.searchParams.set("tab", tab);
    window.history.replaceState(window.history.state, "", url);
  }

  function onKeyDown(e: KeyboardEvent, index: number) {
    const rtl = getComputedStyle(e.currentTarget).direction === "rtl";
    const step =
      e.key === "ArrowRight" ? (rtl ? -1 : 1) : e.key === "ArrowLeft" ? (rtl ? 1 : -1) : 0;
    const to =
      e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : step ? index + step : null;
    if (to === null) return;
    e.preventDefault();
    const next = (to + tabs.length) % tabs.length;
    open(tabs[next].id);
    refs.current[next]?.focus();
  }

  return (
    <div className="space-y-4">
      <div
        role="tablist"
        aria-label={label}
        className="flex gap-0.5 rounded-2xl border border-hairline bg-white p-1"
      >
        {tabs.map((tab, i) => (
          <button
            key={tab.id}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="tab"
            id={`${id}-${tab.id}-tab`}
            aria-controls={`${id}-${tab.id}`}
            aria-selected={tab.id === current}
            tabIndex={tab.id === current ? 0 : -1}
            onClick={() => open(tab.id)}
            onKeyDown={(e) => onKeyDown(e, i)}
            className="min-h-11 flex-1 rounded-xl px-2 text-sm font-extrabold whitespace-nowrap text-body transition hover:text-ocean aria-selected:bg-mist aria-selected:text-brand"
          >
            {tab.label}
          </button>
        ))}
      </div>
      {tabs.map((tab) => (
        <div
          key={tab.id}
          role="tabpanel"
          id={`${id}-${tab.id}`}
          aria-labelledby={`${id}-${tab.id}-tab`}
          hidden={tab.id !== current}
          tabIndex={0}
        >
          {tab.content}
        </div>
      ))}
    </div>
  );
}
