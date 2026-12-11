"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";

/** Who called a private session off: the teacher (free) or the learner (free once a month). */
export function CancelledByField() {
  const t = useTranslations("Admin.classes");
  const [by, setBy] = useState<"teacher" | "learner">("teacher");
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-bold text-ocean">{t("cancel.who")}</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {(["teacher", "learner"] as const).map((k) => (
          <label
            key={k}
            className={`flex min-h-16 cursor-pointer items-start gap-3 rounded-2xl border p-3 has-focus-visible:outline-2 has-focus-visible:outline-brand ${
              by === k ? "border-2 border-brand bg-mist" : "border-hairline"
            }`}
          >
            <input
              type="radio"
              name="by"
              value={k}
              className="mt-1 accent-brand"
              checked={by === k}
              onChange={() => setBy(k)}
            />
            <span>
              <span className="block font-bold text-ocean">{t(`cancel.by.${k}`)}</span>
              <span className="block text-xs">{t(`cancel.by.${k}Hint`)}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
