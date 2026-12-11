"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState, useState } from "react";
import { ErrorAlert } from "@/components/ui/alert";
import { buttonClass } from "@/components/ui/button";
import { Field, TextareaField } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { formatNumber, toLatinDigits } from "@/lib/format";
import { updateClassAction, type ClassFormState } from "@/server/classes/actions";
import { BillingField, BillingSummary, priceLabelKey, type Billing } from "./billing-field";
import { heading, section, segment } from "./form-styles";
import { LevelPicker } from "./level-picker";

const initial: ClassFormState = { status: "idle" };

/**
 * What can change after a class exists, in the new-class form's sections: the class (names,
 * level, type), its tuition (how it's paid, price) and how it's shown.
 */
export function EditClassForm({
  cls,
}: {
  cls: {
    id: string;
    nameFa: string;
    nameEn: string | null;
    level: string;
    type: "private" | "group";
    billing: Billing;
    hasInvoices: boolean;
    priceToman: number;
    description: string | null;
    isPublic: boolean;
  };
}) {
  const t = useTranslations("Admin.classes");
  const locale = useLocale() as Locale;
  const [state, action] = useActionState(updateClassAction, initial);
  const [level, setLevel] = useState(cls.level);
  const [type, setType] = useState(cls.type);
  const [billing, setBilling] = useState(cls.billing);
  const [price, setPrice] = useState(String(cls.priceToman));
  const err = (field: string) => {
    const key = state.fieldErrors?.[field];
    return key ? t(`errors.${key as "nameFa"}`) : undefined;
  };
  const changedPay = type !== cls.type || (type === "group" && billing !== cls.billing);

  return (
    <form action={action} noValidate className="space-y-5">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="id" value={cls.id} />
      <input type="hidden" name="type" value={type} />
      <input type="hidden" name="price" value={price} />
      {state.error && <ErrorAlert>{t(`errors.${state.error as "tooMany"}`)}</ErrorAlert>}
      <p className="rounded-2xl bg-surface px-4 py-3 text-sm">{t("form.editNote")}</p>

      <section aria-labelledby="sec-class" className={section}>
        <h2 id="sec-class" className={heading}>
          {t("form.sectionClass")}
        </h2>
        <div className="grid items-start gap-5 sm:grid-cols-2">
          <Field
            label={t("form.nameFa")}
            name="nameFa"
            lang="fa"
            dir="rtl"
            defaultValue={cls.nameFa}
            autoComplete="off"
            error={err("nameFa")}
          />
          <Field
            label={t("form.nameEn")}
            name="nameEn"
            lang="en"
            dir="ltr"
            defaultValue={cls.nameEn ?? ""}
            autoComplete="off"
            hint={t("form.nameEnHint")}
            error={err("nameEn")}
          />
        </div>
        <LevelPicker value={level} onChange={setLevel} />
        <fieldset>
          <legend className="mb-1.5 text-sm font-bold text-ocean">{t("form.type")}</legend>
          <div className="grid grid-cols-2 gap-1 rounded-2xl bg-mist p-1">
            {(["private", "group"] as const).map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={type === v}
                onClick={() => setType(v)}
                className={segment}
              >
                {t(`type.${v}`)}
                <span className="block text-xs font-medium">{t(`type.${v}Hint`)}</span>
              </button>
            ))}
          </div>
        </fieldset>
      </section>

      <section aria-labelledby="sec-price" className={section}>
        <h2 id="sec-price" className={heading}>
          {t("form.sectionPrice")}
        </h2>
        <BillingField type={type} value={billing} onChange={setBilling} segment={segment} />
        {cls.hasInvoices && changedPay && (
          <p className="rounded-2xl bg-surface px-4 py-3 text-sm">{t("form.invoicesStay")}</p>
        )}
        <div className="space-y-1.5">
          <label htmlFor="price" className="block text-sm font-bold text-ocean">
            {t(priceLabelKey(type, billing))}
          </label>
          <div className="flex h-12 items-center overflow-hidden rounded-2xl border-[1.5px] border-line bg-white focus-within:border-brand focus-within:ring-4 focus-within:ring-brand/15">
            <input
              id="price"
              inputMode="numeric"
              dir="ltr"
              value={price ? formatNumber(Number(price), locale) : ""}
              onChange={(e) =>
                setPrice(toLatinDigits(e.target.value).replace(/\D/g, "").slice(0, 10))
              }
              aria-invalid={err("price") ? true : undefined}
              className="h-full min-w-0 flex-1 px-4 text-end text-lg font-bold text-ocean outline-none"
            />
            <span className="flex h-full items-center border-s border-mist bg-surface px-4 font-semibold">
              {t("form.toman")}
            </span>
          </div>
          {err("price") ? (
            <p className="text-sm font-medium text-red-700">{err("price")}</p>
          ) : (
            price === "0" && <p className="text-sm">{t("form.priceFree")}</p>
          )}
        </div>
        {price !== "0" && <BillingSummary type={type} billing={billing} />}
      </section>

      <section aria-labelledby="sec-display" className={section}>
        <h2 id="sec-display" className={heading}>
          {t("form.sectionDisplay")}
        </h2>
        <TextareaField
          label={t("form.description")}
          name="description"
          defaultValue={cls.description ?? ""}
          hint={t("form.descriptionHint")}
          error={err("description")}
        />
        {type === "group" && (
          <label className="flex cursor-pointer items-start gap-3">
            <input
              type="checkbox"
              name="isPublic"
              defaultChecked={cls.isPublic}
              className="mt-1 size-4.5 accent-brand"
            />
            <span className="leading-snug">
              <span className="block font-bold text-ocean">{t("form.isPublic")}</span>
              <span className="text-sm">{t("form.isPublicHint")}</span>
            </span>
          </label>
        )}
      </section>

      <div className="flex flex-wrap justify-end gap-3">
        <Link href={`/admin/classes/${cls.id}`} className={buttonClass("ghost")}>
          {t("form.cancel")}
        </Link>
        <SubmitButton pendingLabel={t("form.saving")} className="w-full sm:w-auto">
          {t("form.save")}
        </SubmitButton>
      </div>
    </form>
  );
}
