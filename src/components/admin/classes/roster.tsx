"use client";

import { ArrowsLeftRight, Receipt, SignOut, UserCircle } from "@phosphor-icons/react";
import { useLocale, useTranslations } from "next-intl";
import { useActionState, useState } from "react";
import { ActionMenu, MenuSeparator, MenuText, menuItemClass } from "@/components/ui/action-menu";
import { ErrorAlert } from "@/components/ui/alert";
import { buttonClass } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { SubmitButton } from "@/components/ui/submit-button";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { formatDate, formatNumber, formatToman } from "@/lib/format";
import { learnerNames } from "@/lib/names";
import {
  endEnrollmentAction,
  moveLearnerAction,
  type ClassFormState,
} from "@/server/classes/actions";
import { AddLearnerPicker } from "./add-learner-button";
import type { Candidate } from "./learner-picker-items";

type Person = { id: string; fullNameFa: string; fullNameEn: string | null };
export type MoveTarget = {
  id: string;
  name: string;
  level: string;
  schedule: string;
  free: number;
};

const initial: ClassFormState = { status: "idle" };

/**
 * Who's in the class, with what each still owes for a group course. Each learner's "⋮" menu holds
 * their page, their invoice, moving them and ending their place (asked once before it happens).
 */
export function Roster({
  classId,
  className,
  capacity,
  canAdd,
  running,
  learners,
  candidates,
  targets,
  credits,
  dues,
}: {
  classId: string;
  className: string;
  capacity: number;
  canAdd: boolean;
  running: boolean;
  learners: (Person & { since: Date })[];
  candidates: Candidate[];
  targets: MoveTarget[];
  /** Per group learner: what they paid and the credit we suggest when they leave. */
  credits: Record<string, { paid: number; suggested: number; remaining: number; total: number }>;
  /** Per group learner: their issued course invoice and what is left on it. */
  dues: Record<string, { invoiceId: string; owed: number }>;
}) {
  const t = useTranslations("Admin.classes");
  const locale = useLocale() as Locale;
  const n = (v: number) => formatNumber(v, locale);
  const [moving, setMoving] = useState<Person | null>(null);
  const [ending, setEnding] = useState<Person | null>(null);
  const nameOf = (p: Person) => learnerNames(p, locale).primary;
  const item = menuItemClass();

  return (
    <section aria-labelledby="roster-title" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2
          id="roster-title"
          className="font-sans text-lg font-extrabold normal-case tracking-normal"
        >
          {t("detail.seats", { taken: n(learners.length), capacity: n(capacity) })}
        </h2>
        {running && !canAdd && <p className="text-sm">{t("detail.full")}</p>}
      </div>
      {running && canAdd && (
        <div className="rounded-card border border-hairline bg-white p-4">
          <AddLearnerPicker
            classId={classId}
            candidates={candidates}
            inClass={learners.map((l) => l.id)}
          />
          <p className="mt-2 text-sm">{t("detail.addHint")}</p>
        </div>
      )}
      {learners.length === 0 ? (
        <p>{t("detail.noLearners")}</p>
      ) : (
        <ul className="divide-y divide-mist overflow-hidden rounded-card border border-hairline bg-white">
          {learners.map((p) => {
            const due = dues[p.id];
            return (
              <li key={p.id} className="flex items-center gap-3 px-4 py-3 sm:px-5">
                <span
                  aria-hidden="true"
                  className="grid size-10 shrink-0 place-items-center rounded-full bg-cinnamon-soft font-extrabold text-cinnamon-ink"
                >
                  {nameOf(p).slice(0, 1)}
                </span>
                <div className="min-w-0 flex-1 leading-snug">
                  <Link
                    href={`/admin/students/${p.id}`}
                    className="font-bold text-ocean hover:underline"
                  >
                    {nameOf(p)}
                  </Link>
                  <p className="text-sm">
                    {t("detail.since", {
                      date: formatDate(p.since, locale, { weekday: false, year: false }),
                    })}
                  </p>
                </div>
                {due && (
                  <span
                    className={`shrink-0 rounded-pill px-2.5 text-xs font-bold ${due.owed ? "bg-cinnamon-soft text-cinnamon-ink" : "bg-[#ddf5e8] text-[#14613a]"}`}
                  >
                    {due.owed
                      ? t("detail.owes", { amount: formatToman(due.owed, locale) })
                      : t("detail.paid")}
                  </span>
                )}
                <ActionMenu
                  label={t("detail.learnerActions", { name: nameOf(p) })}
                  title={nameOf(p)}
                >
                  {(close) => (
                    <>
                      <li>
                        <Link href={`/admin/students/${p.id}`} className={item}>
                          <UserCircle aria-hidden size={22} className="text-brand" />
                          <MenuText label={t("detail.learnerPage")} />
                        </Link>
                      </li>
                      {due && (
                        <li>
                          <Link href={`/admin/finance/invoices/${due.invoiceId}`} className={item}>
                            <Receipt aria-hidden size={22} className="text-brand" />
                            <MenuText label={t("detail.invoice")} />
                          </Link>
                        </li>
                      )}
                      {running && (
                        <>
                          <li>
                            <button
                              type="button"
                              onClick={() => {
                                close();
                                setMoving(p);
                              }}
                              className={item}
                            >
                              <ArrowsLeftRight aria-hidden size={22} className="text-brand" />
                              <MenuText label={t("detail.moveLearner")} />
                            </button>
                          </li>
                          <MenuSeparator />
                          <li>
                            <button
                              type="button"
                              onClick={() => {
                                close();
                                setEnding(p);
                              }}
                              className={menuItemClass("danger")}
                            >
                              <SignOut aria-hidden size={22} />
                              <MenuText label={t("detail.endPlace")} />
                            </button>
                          </li>
                        </>
                      )}
                    </>
                  )}
                </ActionMenu>
              </li>
            );
          })}
        </ul>
      )}
      {moving && (
        <MoveDialog
          classId={classId}
          fromName={className}
          person={moving}
          name={nameOf(moving)}
          targets={targets}
          credit={credits[moving.id]}
          onClose={() => setMoving(null)}
        />
      )}
      {ending && (
        <EndDialog
          classId={classId}
          person={ending}
          name={nameOf(ending)}
          onClose={() => setEnding(null)}
        />
      )}
    </section>
  );
}

function EndDialog({
  classId,
  person,
  name,
  onClose,
}: {
  classId: string;
  person: Person;
  name: string;
  onClose: () => void;
}) {
  const t = useTranslations("Admin.classes");
  return (
    <Modal
      title={t("end.title", { name })}
      description={t("end.lead")}
      closeLabel={t("close")}
      onClose={onClose}
    >
      <form
        action={async (form) => {
          await endEnrollmentAction(form);
          onClose();
        }}
        className="flex flex-wrap justify-end gap-3 border-t border-mist pt-4"
      >
        <input type="hidden" name="classId" value={classId} />
        <input type="hidden" name="studentId" value={person.id} />
        <button type="button" onClick={onClose} className={buttonClass("ghost")}>
          {t("end.keep")}
        </button>
        <SubmitButton pendingLabel={t("end.saving")} variant="danger" className="w-full sm:w-auto">
          {t("end.confirm")}
        </SubmitButton>
      </form>
    </Modal>
  );
}

function MoveDialog({
  classId,
  fromName,
  person,
  name,
  targets,
  credit,
  onClose,
}: {
  classId: string;
  fromName: string;
  person: Person;
  name: string;
  targets: MoveTarget[];
  credit?: { paid: number; suggested: number; remaining: number; total: number };
  onClose: () => void;
}) {
  const t = useTranslations("Admin.classes");
  const [to, setTo] = useState("");
  const [state, action] = useActionState(async (prev: ClassFormState, form: FormData) => {
    const next = await moveLearnerAction(prev, form);
    if (next.status === "success") onClose();
    return next;
  }, initial);

  return (
    <Modal
      title={t("move.title", { name })}
      description={t("move.lead", { from: fromName })}
      closeLabel={t("close")}
      onClose={onClose}
    >
      <form action={action} className="space-y-4">
        <input type="hidden" name="classId" value={classId} />
        <input type="hidden" name="studentId" value={person.id} />
        <input type="hidden" name="toClassId" value={to} />
        {state.error && <ErrorAlert>{t(`errors.${state.error as "full"}`)}</ErrorAlert>}
        {targets.length === 0 ? (
          <p>{t("move.none")}</p>
        ) : (
          <div role="radiogroup" aria-label={t("move.pick")} className="space-y-2">
            {targets.map((c) => (
              <button
                key={c.id}
                type="button"
                role="radio"
                aria-checked={to === c.id}
                disabled={c.free === 0}
                onClick={() => setTo(c.id)}
                className="flex w-full items-center gap-3 rounded-2xl border border-mist bg-white px-3 py-2.5 text-start aria-checked:border-brand aria-checked:bg-surface aria-checked:ring-1 aria-checked:ring-brand disabled:cursor-not-allowed disabled:opacity-50"
              >
                <span
                  dir="ltr"
                  className="grid size-10 shrink-0 place-items-center rounded-xl bg-ocean text-sm font-extrabold text-white"
                >
                  {c.level}
                </span>
                <span className="min-w-0 flex-1 leading-snug">
                  <span className="block font-bold text-ocean">{c.name}</span>
                  <span className="text-sm">{c.schedule}</span>
                </span>
                <span className="rounded-pill bg-mist px-2.5 text-xs font-bold text-brand">
                  {c.free ? t("move.free", { count: c.free }) : t("move.full")}
                </span>
              </button>
            ))}
          </div>
        )}
        {credit && (
          <Field
            label={t("move.credit")}
            name="credit"
            inputMode="numeric"
            dir="ltr"
            defaultValue={String(credit.suggested)}
            hint={t("move.creditHint", { remaining: credit.remaining, total: credit.total })}
          />
        )}
        <div className="flex flex-wrap justify-end gap-3 border-t border-mist pt-4">
          <button type="button" onClick={onClose} className={buttonClass("ghost")}>
            {t("form.cancel")}
          </button>
          {targets.length > 0 && (
            <SubmitButton pendingLabel={t("move.saving")} className="w-full sm:w-auto">
              {t("move.confirm")}
            </SubmitButton>
          )}
        </div>
      </form>
    </Modal>
  );
}
