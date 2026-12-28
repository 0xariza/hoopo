import type { ReactNode } from "react";
import { IconTip } from "@/components/ui/icon-tip";

/** What floats over the board (zoom, pages, a tool's options, the text bar): frosted glass. */
export const GLASS =
  "border border-white/70 bg-white/55 text-navy shadow-[0_10px_30px_rgba(27,37,64,.18),inset_0_1px_0_rgba(255,255,255,.9)] backdrop-blur-xl backdrop-saturate-150";

/** One key on a glass row: small with a mouse or a pen, bigger for a finger (as on the navy bar). */
export const ROW_KEY =
  "min-h-11 min-w-11 rounded-full md:min-h-8 md:min-w-8 md:pointer-coarse:min-h-9 md:pointer-coarse:min-w-9";

/** A tool's options: one slim row under the bar (as in GoodNotes); a phone wraps it. */
export function OptionRow({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <div
      role={label ? "group" : undefined}
      aria-label={label}
      className={`absolute inset-x-0 top-full mx-auto mt-2 flex w-fit max-w-[calc(100%-1rem)] flex-wrap items-center justify-center gap-1 rounded-[22px] p-1.5 text-sm font-semibold ${GLASS}`}
    >
      {children}
    </div>
  );
}

/** Choices that belong together; `first`: no line before them. */
export function RowGroup({
  label,
  first,
  children,
}: {
  label: string;
  first?: boolean;
  children: ReactNode;
}) {
  return (
    <>
      {!first && <span aria-hidden="true" className="h-5 w-px bg-navy/15 max-md:hidden" />}
      <div
        role="group"
        aria-label={label}
        className="flex flex-wrap items-center justify-center gap-1"
      >
        {children}
      </div>
    </>
  );
}

/** One choice, as a small picture. `tool`: a tool, tinted when chosen; the rest turn grey. */
export function RowButton({
  label,
  pressed,
  tool,
  onClick,
  children,
}: {
  label: string;
  pressed: boolean;
  tool?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      onClick={onClick}
      className={`group relative grid place-items-center ${ROW_KEY} ${pressed ? (tool ? "bg-teal/25" : "bg-navy/12") : "hover:bg-navy/10"}`}
    >
      {children}
      <IconTip text={label} hidden below />
    </button>
  );
}
