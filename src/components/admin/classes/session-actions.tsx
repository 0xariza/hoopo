"use client";

import { useLocale, useTranslations } from "next-intl";
import { createContext, use, useActionState, useEffect, useState, type ReactNode } from "react";
import { ErrorAlert } from "@/components/ui/alert";
import { buttonClass } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { SubmitButton } from "@/components/ui/submit-button";
import type { Locale } from "@/i18n/routing";
import { formatDate, formatNumber, formatTime } from "@/lib/format";
import { learnerNames } from "@/lib/names";
import { cancelSessionAction, markHeldAction, type ClassFormState } from "@/server/classes/actions";
import type { AttendanceStatus, SessionRow } from "@/server/classes/sessions";
import { CancelledByField } from "./cancelled-by-field";
import { MoveSessionDialog } from "./move-session-dialog";

type Person = { id: string; fullNameFa: string; fullNameEn: string | null };

const initial: ClassFormState = { status: "idle" };

type SessionActions = {
  /** The clock, ticking while the page is open. */
  now: Date;
  when: (s: SessionRow) => string;
  markHeld: (s: SessionRow) => void;
  move: (s: SessionRow) => void;
  cancel: (s: SessionRow) => void;
};

const Context = createContext<SessionActions | null>(null);

export function useSessionActions() {
  const value = use(Context);
  if (!value) throw new Error("useSessionActions needs a SessionActionsProvider");
  return value;
}

/**
 * Shared by the class page's "next step" card and its sessions list: one clock and the session
 * dialogs (mark held with attendance, move, cancel), so both open the same ones.
 */
export function SessionActionsProvider({
  learners,
  classType,
  serverNow,
  children,
}: {
  learners: Person[];
  /** Only a private class asks who cancelled. */
  classType: "private" | "group";
  /** The server's clock (ms) for the first paint, so the page doesn't change on load. */
  serverNow: number;
  children: ReactNode;
}) {
  const t = useTranslations("Admin.classes");
  const locale = useLocale() as Locale;
  const n = (v: number) => formatNumber(v, locale);
  const [now, setNow] = useState(() => new Date(serverNow));
  const [cancelling, setCancelling] = useState<SessionRow | null>(null);
  const [marking, setMarking] = useState<SessionRow | null>(null);
  const [moving, setMoving] = useState<SessionRow | null>(null);

  useEffect(() => {
    const tick = () => setNow(new Date());
    const timer = setInterval(tick, 15_000);
    return () => clearInterval(timer);
  }, []);

  const when = (s: SessionRow) =>
    `${formatDate(s.startsAt, locale, { year: false })} · ${formatTime(s.startsAt, locale)}–${formatTime(s.endsAt, locale)}`;
  const nameOf = (p: Person) => learnerNames(p, locale).primary;

  return (
    <Context value={{ now, when, markHeld: setMarking, move: setMoving, cancel: setCancelling }}>
      {children}
      {moving && (
        <MoveSessionDialog
          session={moving}
          title={
            moving.number
              ? t("detail.moveTitle", { n: n(moving.number) })
              : t("detail.moveTitleMakeup")
          }
          when={when(moving)}
          onClose={() => setMoving(null)}
        />
      )}
      {cancelling && (
        <CancelDialog
          session={cancelling}
          when={when(cancelling)}
          askWho={classType === "private"}
          onClose={() => setCancelling(null)}
        />
      )}
      {marking && (
        <AttendanceDialog
          session={marking}
          people={marking.participants ?? learners}
          nameOf={nameOf}
          onClose={() => setMarking(null)}
        />
      )}
    </Context>
  );
}

function CancelDialog({
  session,
  when,
  askWho,
  onClose,
}: {
  session: SessionRow;
  when: string;
  askWho: boolean;
  onClose: () => void;
}) {
  const t = useTranslations("Admin.classes");
  const locale = useLocale() as Locale;
  const [state, action] = useActionState(async (prev: ClassFormState, form: FormData) => {
    const next = await cancelSessionAction(prev, form);
    if (next.status === "success") onClose();
    return next;
  }, initial);
  return (
    <Modal
      title={
        session.number
          ? t("cancel.title", { n: formatNumber(session.number, locale) })
          : t("cancel.titleMakeup")
      }
      description={askWho ? when : t("cancel.lead", { when })}
      closeLabel={t("close")}
      onClose={onClose}
    >
      <form action={action} className="space-y-4">
        <input type="hidden" name="sessionId" value={session.id} />
        {state.error && <ErrorAlert>{t(`errors.${state.error as "not_cancellable"}`)}</ErrorAlert>}
        {askWho && <CancelledByField />}
        <Field
          label={t("cancel.reason")}
          name="reason"
          maxLength={200}
          hint={t("cancel.reasonHint")}
          error={state.fieldErrors?.reason ? t("errors.reason") : undefined}
        />
        <p className="rounded-2xl bg-surface px-4 py-3 text-sm">{t("cancel.replaceNote")}</p>
        <div className="flex flex-wrap justify-end gap-3 border-t border-mist pt-4">
          <button type="button" onClick={onClose} className={buttonClass("ghost")}>
            {t("cancel.keep")}
          </button>
          <SubmitButton
            pendingLabel={t("cancel.saving")}
            variant="danger"
            className="w-full sm:w-auto"
          >
            {t("cancel.confirm")}
          </SubmitButton>
        </div>
      </form>
    </Modal>
  );
}

function AttendanceDialog({
  session,
  people,
  nameOf,
  onClose,
}: {
  session: SessionRow;
  people: Person[];
  nameOf: (p: Person) => string;
  onClose: () => void;
}) {
  const t = useTranslations("Admin.classes");
  const locale = useLocale() as Locale;
  // With the room's join/leave times: at least half the session in the room suggests present.
  const inRoom = session.roomMinutes;
  const sessionMinutes = (session.endsAt.getTime() - session.startsAt.getTime()) / 60_000;
  const [marks, setMarks] = useState<Record<string, AttendanceStatus>>(
    Object.fromEntries(
      people.map((p) => [
        p.id,
        !inRoom || Object.keys(inRoom).length === 0 || (inRoom[p.id] ?? 0) * 2 >= sessionMinutes
          ? "present"
          : "absent",
      ]),
    ),
  );
  const [state, action] = useActionState(async (prev: ClassFormState, form: FormData) => {
    const next = await markHeldAction(prev, form);
    if (next.status === "success") onClose();
    return next;
  }, initial);
  const charged = Object.values(marks).filter((m) => m !== "excused").length;
  const note: Record<AttendanceStatus, string> = {
    present: t("attendance.presentNote"),
    absent: t("attendance.absentNote"),
    excused: t("attendance.excusedNote"),
  };

  return (
    <Modal
      title={
        session.number
          ? t("attendance.title", { n: formatNumber(session.number, locale) })
          : t("attendance.titleMakeup")
      }
      description={t("attendance.lead")}
      closeLabel={t("close")}
      onClose={onClose}
    >
      <form action={action} className="space-y-4">
        <input type="hidden" name="sessionId" value={session.id} />
        <input type="hidden" name="marks" value={JSON.stringify(marks)} />
        {state.error && <ErrorAlert>{t(`errors.${state.error as "attendance"}`)}</ErrorAlert>}
        <ul className="divide-y divide-mist">
          {people.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div>
                <p className="font-bold text-ocean">{nameOf(p)}</p>
                <p
                  className={`text-sm ${marks[p.id] === "absent" ? "text-red-700" : marks[p.id] === "excused" ? "text-[#8a520e]" : ""}`}
                >
                  {note[marks[p.id]]}
                  {inRoom && Object.keys(inRoom).length > 0
                    ? ` · ${t("attendance.inRoom", { minutes: formatNumber(inRoom[p.id] ?? 0, locale) })}`
                    : ""}
                </p>
              </div>
              <div
                role="group"
                aria-label={t("attendance.group", { name: nameOf(p) })}
                className="grid grid-cols-3 gap-1 rounded-xl bg-mist p-1"
              >
                {(["present", "absent", "excused"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={marks[p.id] === m}
                    onClick={() => setMarks({ ...marks, [p.id]: m })}
                    className="min-h-10 rounded-lg px-3 text-sm font-bold text-body aria-pressed:bg-white aria-pressed:text-ocean aria-pressed:shadow-[0_1px_3px_rgba(7,30,54,.12)]"
                  >
                    {t(`attendance.${m}`)}
                  </button>
                ))}
              </div>
            </li>
          ))}
        </ul>
        <p className="rounded-2xl bg-surface px-4 py-3 text-sm">
          {t("attendance.charged", {
            count: formatNumber(charged, locale),
            total: formatNumber(people.length, locale),
          })}
        </p>
        <div className="flex flex-wrap justify-end gap-3 border-t border-mist pt-4">
          <button type="button" onClick={onClose} className={buttonClass("ghost")}>
            {t("attendance.notYet")}
          </button>
          <SubmitButton pendingLabel={t("attendance.saving")} className="w-full sm:w-auto">
            {t("attendance.confirm")}
          </SubmitButton>
        </div>
      </form>
    </Modal>
  );
}
