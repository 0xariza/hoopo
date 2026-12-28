"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect } from "react";
import type { Locale } from "@/i18n/routing";
import { formatDate, formatTime } from "@/lib/format";
import type { useBoardSave } from "./use-board";

/** How long “brought back” stays. */
const RESTORED_MS = 10_000;

/** About the writing kept on this device: which board to keep, and that it came back. */
export function SaveNotes({
  board: { found, choose, restored, closeRestored },
}: {
  board: ReturnType<typeof useBoardSave>;
}) {
  const t = useTranslations("Board.kept");
  const locale = useLocale() as Locale;
  useEffect(() => {
    if (!restored) return;
    const id = setTimeout(closeRestored, RESTORED_MS);
    return () => clearTimeout(id);
  }, [restored, closeRestored]);

  const box =
    "rounded-[12px] border bg-white px-3 py-2 text-sm text-navy shadow-[0_6px_18px_rgba(27,37,64,.12)]";
  if (found) {
    const at = new Date(found.at);
    const button = "min-h-11 rounded-lg px-3 font-semibold";
    return (
      <div role="alert" className={`max-w-md border-cinnamon ${box}`}>
        <p>{t("ask", { when: `${formatDate(at, locale)} · ${formatTime(at, locale)}` })}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => choose(true)}
            className={`bg-cinnamon text-navy hover:bg-[#d56d33] ${button}`}
          >
            {t("useMine")}
          </button>
          <button
            type="button"
            onClick={() => choose(false)}
            className={`border border-hairline hover:bg-surface ${button}`}
          >
            {t("keepThis")}
          </button>
        </div>
      </div>
    );
  }
  if (!restored) return null;
  return (
    <p role="status" className={`border-hairline font-semibold ${box}`}>
      {t("restored")}
    </p>
  );
}
