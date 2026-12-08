"use client";

import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { buttonClass } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { COVERS, type Cover, type PlanLabel } from "@/lib/plans";
import type { PlanError } from "@/server/plans/actions";
import { FolderArt, NotebookArt } from "./covers";

export type PlanKind = "folder" | "plan";

/**
 * A folder's or a plan's name and cover colour, with a preview (design: “+ New”). Creating, it
 * first asks which of the two (`choose`); `onSubmit` answers with an error key or null.
 */
export function LabelDialog({
  title,
  kind: fixed,
  initial = { name: "", color: "teal" },
  submit,
  onSubmit,
  onClose,
}: {
  title: string;
  /** Leave out to let the teacher choose. */
  kind?: PlanKind;
  initial?: PlanLabel;
  /** The button's text for a kind. */
  submit: (kind: PlanKind) => string;
  onSubmit: (kind: PlanKind, label: PlanLabel) => Promise<PlanError | null>;
  onClose: () => void;
}) {
  const t = useTranslations("Plans");
  const id = useId();
  const [kind, setKind] = useState<PlanKind>(fixed ?? "plan");
  const [label, setLabel] = useState(initial);
  const [error, setError] = useState<PlanError | null>(null);
  const [busy, setBusy] = useState(false);
  const name = label.name.trim();

  const send = async () => {
    if (!name) return setError("invalid");
    setBusy(true);
    const result = await onSubmit(kind, { ...label, name }).catch(() => "notFound" as const);
    setBusy(false);
    setError(result);
  };

  return (
    <Modal title={title} closeLabel={t("close")} onClose={onClose}>
      <form
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        {!fixed && (
          <fieldset>
            <legend className="mb-2 text-sm font-bold text-ocean">{t("kind.label")}</legend>
            <div className="grid grid-cols-2 gap-2">
              {(["folder", "plan"] as const).map((k) => (
                <label
                  key={k}
                  className={`flex min-h-16 cursor-pointer items-center gap-3 rounded-2xl border p-3 has-focus-visible:outline-2 has-focus-visible:outline-brand ${
                    kind === k ? "border-2 border-brand bg-mist" : "border-hairline"
                  }`}
                >
                  <input
                    type="radio"
                    name={`${id}-kind`}
                    className="sr-only"
                    checked={kind === k}
                    onChange={() => setKind(k)}
                  />
                  {k === "folder" ? (
                    <FolderArt color={label.color} className="w-10 flex-none" />
                  ) : (
                    <NotebookArt name="" color={label.color} className="w-7 flex-none" />
                  )}
                  <span>
                    <span className="block font-bold text-ocean">{t(`kind.${k}`)}</span>
                    <span className="block text-xs">{t(`kind.${k}Hint`)}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        )}
        <div className="flex items-start gap-5">
          <div className="min-w-0 flex-1 space-y-4">
            <div>
              <label htmlFor={`${id}-name`} className="mb-1.5 block text-sm font-bold text-ocean">
                {t("name")}
              </label>
              <input
                id={`${id}-name`}
                value={label.name}
                maxLength={60}
                autoFocus
                aria-invalid={error === "invalid" || undefined}
                aria-describedby={error ? `${id}-error` : undefined}
                onChange={(e) => {
                  setLabel({ ...label, name: e.target.value });
                  setError(null);
                }}
                className="min-h-touch w-full rounded-[14px] border border-line bg-white px-4 text-base text-ocean"
              />
            </div>
            <fieldset>
              <legend className="mb-2 text-sm font-bold text-ocean">{t("color")}</legend>
              <div className="flex flex-wrap gap-2">
                {(Object.keys(COVERS) as Cover[]).map((c) => (
                  <label
                    key={c}
                    title={t(`colors.${c}`)}
                    className="grid size-11 cursor-pointer place-items-center rounded-full has-focus-visible:outline-2 has-focus-visible:outline-brand"
                  >
                    <input
                      type="radio"
                      name={`${id}-color`}
                      aria-label={t(`colors.${c}`)}
                      className="sr-only"
                      checked={label.color === c}
                      onChange={() => setLabel({ ...label, color: c })}
                    />
                    <span
                      aria-hidden
                      className={`size-8 rounded-full ${label.color === c ? "ring-2 ring-ocean ring-offset-2" : ""}`}
                      style={{ background: COVERS[c] }}
                    />
                  </label>
                ))}
              </div>
            </fieldset>
          </div>
          <div className="hidden flex-none flex-col items-center gap-2 rounded-2xl bg-surface p-4 sm:flex">
            {kind === "folder" ? (
              <FolderArt color={label.color} className="w-28" />
            ) : (
              <NotebookArt name={name || t("name")} color={label.color} className="w-24" />
            )}
            <span className="text-xs">{t("preview")}</span>
          </div>
        </div>
        {error && (
          <p id={`${id}-error`} role="alert" className="text-sm font-semibold text-red-700">
            {t(`errors.${error}`)}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={busy} className={buttonClass("primary", "flex-1")}>
            {submit(kind)}
          </button>
          <button type="button" onClick={onClose} className={buttonClass("ghost")}>
            {t("cancel")}
          </button>
        </div>
      </form>
    </Modal>
  );
}
