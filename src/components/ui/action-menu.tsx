"use client";

import { DotsThreeVertical } from "@phosphor-icons/react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

/**
 * A "⋮" button that opens a list of actions: a sheet from the bottom on phones, a small dialog on
 * wider screens. Built on the native <dialog> (focus trap, Esc, inert page). `children` gets a
 * `close` function for items that open another dialog.
 */
export function ActionMenu({
  label,
  title,
  className = "",
  children,
}: {
  /** The button's accessible name, e.g. "Actions for session 7". */
  label: string;
  /** Shown at the top of the sheet. */
  title: string;
  className?: string;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
        className={`grid size-11 shrink-0 place-items-center rounded-xl text-body hover:bg-surface hover:text-ocean ${className}`}
      >
        <DotsThreeVertical aria-hidden size={22} weight="bold" />
      </button>
      {open && (
        <Sheet title={title} onClose={() => setOpen(false)}>
          {children(() => setOpen(false))}
        </Sheet>
      )}
    </>
  );
}

function Sheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        // A tap on the backdrop (the dialog box itself, outside its content) closes it.
        if (e.target === e.currentTarget) onClose();
      }}
      className="mx-0 mt-auto mb-0 w-full max-w-none rounded-t-3xl bg-white p-0 text-body shadow-[0_-12px_40px_rgba(7,30,54,.25)] backdrop:bg-ocean/45 sm:m-auto sm:w-[calc(100%-2rem)] sm:max-w-sm sm:rounded-3xl"
    >
      <div className="px-2 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <span
          aria-hidden="true"
          className="mx-auto mb-2 block h-1.5 w-10 rounded-full bg-hairline sm:hidden"
        />
        <h2
          id={id}
          className="px-3 pb-1.5 font-sans text-sm font-extrabold normal-case tracking-normal text-body"
        >
          {title}
        </h2>
        <ul className="space-y-0.5">{children}</ul>
      </div>
    </dialog>
  );
}

/** One row in an ActionMenu: an icon, a label and an optional hint under it. */
export function menuItemClass(tone: "normal" | "danger" = "normal") {
  return `flex min-h-13 w-full items-center gap-3 rounded-2xl px-3 py-2 text-start font-bold transition hover:bg-surface disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent ${
    tone === "danger" ? "text-red-700" : "text-ocean"
  }`;
}

/** The text part of a menu row. */
export function MenuText({ label, hint }: { label: ReactNode; hint?: ReactNode }) {
  return (
    <span className="leading-snug">
      {label}
      {hint && <span className="block text-xs font-medium text-body">{hint}</span>}
    </span>
  );
}

/** A line between normal and destructive items. */
export function MenuSeparator() {
  return <li role="separator" aria-hidden="true" className="mx-3 my-1.5 h-px bg-hairline" />;
}
