"use client";

import { Lock } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";

export type Billing = "session" | "course";

/** The price label for a class of this type and billing. */
export function priceLabelKey(type: "private" | "group", billing: Billing) {
  if (type === "private") return "form.pricePrivate" as const;
  return billing === "session" ? ("form.priceGroupSession" as const) : ("form.priceGroup" as const);
}

/** How a class is paid: a group picks per session or whole course; a private class shows its fixed choice. */
export function BillingField({
  type,
  value,
  onChange,
  segment,
}: {
  type: "private" | "group";
  value: Billing;
  onChange: (v: Billing) => void;
  /** The form's segment-button class. */
  segment: string;
}) {
  const t = useTranslations("Admin.classes");
  const billing = type === "private" ? "session" : value;
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-bold text-ocean">{t("form.billing")}</legend>
      <input type="hidden" name="billing" value={billing} />
      {type === "private" ? (
        <p className="flex items-start gap-2 rounded-2xl bg-mist px-4 py-3">
          <Lock aria-hidden size={18} className="mt-0.5 shrink-0 text-brand" />
          <span>
            <b className="text-ocean">{t("form.billingSession")}</b>
            <span className="block text-sm">{t("form.billingPrivate")}</span>
          </span>
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-1 rounded-2xl bg-mist p-1">
          {(["session", "course"] as const).map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={billing === v}
              onClick={() => onChange(v)}
              className={segment}
            >
              {t(v === "session" ? "form.billingSession" : "form.billingCourse")}
              <span className="block text-xs font-medium">
                {t(v === "session" ? "form.billingSessionHint" : "form.billingCourseHint")}
              </span>
            </button>
          ))}
        </div>
      )}
    </fieldset>
  );
}

/** One sentence under the price saying who pays what, and when. */
export function BillingSummary({ type, billing }: { type: "private" | "group"; billing: Billing }) {
  const t = useTranslations("Admin.classes");
  const key =
    type === "private"
      ? "form.summaryPrivate"
      : billing === "session"
        ? "form.summarySession"
        : "form.summaryCourse";
  return <p className="rounded-2xl bg-mist px-4 py-3 text-sm font-bold text-ocean">{t(key)}</p>;
}
