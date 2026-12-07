"use client";

import { Clock, Sparkle } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { useActionState, useState } from "react";
import { AttachmentPicker } from "@/components/homework/attachment-picker";
import { ErrorAlert } from "@/components/ui/alert";
import { buttonClass } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import { Field, TextareaField } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import { tehranClock, tehranDateKey } from "@/lib/format";
import { assignHomeworkAction, type HomeworkFormState } from "@/server/homework/actions";
import type { AfterClass, SessionHomework } from "@/server/homework/after-class";
import { HOMEWORK_TYPES, type HomeworkType } from "@/server/homework/types";
import { TYPE_LOOK } from "@/components/homework/homework-types";

const initial: HomeworkFormState = { status: "idle" };
const HOUR = 60 * 60 * 1000;
const DEFAULT_TIME = "18:00";

/** The default deadline: an hour before the class next meets (none when nothing is scheduled). */
const defaultDue = (next: Date | null) => {
  const before = next && new Date(next.getTime() - HOUR);
  return before
    ? { date: tehranDateKey(before), time: tehranClock(before), suggested: true }
    : { date: "", time: "", suggested: false };
};

/**
 * One homework item of a held session, new or being edited. Saving adds it to the session's list as a
 * draft; the page's Send button publishes it. A plain form, top to bottom: type, title, description,
 * files, deadline. It goes to the whole class; an item made earlier for one learner keeps its learner.
 */
export function HomeworkEditor({
  page,
  item,
  onDone,
}: {
  page: AfterClass;
  item: SessionHomework | null;
  onDone: () => void;
}) {
  const t = useTranslations("Admin.homework.assignDialog");
  const te = useTranslations("Admin.homework.errors");
  const [state, action] = useActionState(async (prev: HomeworkFormState, form: FormData) => {
    const next = await assignHomeworkAction(prev, form);
    if (next.status === "success") onDone();
    return next;
  }, initial);

  const [type, setType] = useState<HomeworkType>(item?.type ?? "writing");
  const [title, setTitle] = useState(item?.title ?? "");
  const [body, setBody] = useState(item?.body ?? "");
  // Prefilled with an hour before the next session; an empty date means no deadline.
  const suggested = defaultDue(page.nextStartsAt);
  const [due, setDue] = useState(
    item
      ? item.dueAt
        ? { date: tehranDateKey(item.dueAt), time: tehranClock(item.dueAt) }
        : { date: "", time: "" }
      : { date: suggested.date, time: suggested.time },
  );
  const [ai, setAi] = useState({ request: "", error: "", busy: false });
  const [aiOpen, setAiOpen] = useState(false);
  // Without a title the item is "type: description…".
  const fallback = body.trim()
    ? `${t(`types.${type}`)}: ${body.trim().slice(0, 40)}${body.trim().length > 40 ? "…" : ""}`
    : t(`types.${type}`);
  const err = (k: string) => state.fieldErrors?.[k] && te(state.fieldErrors[k] as "title");

  async function draft() {
    setAi((a) => ({ ...a, busy: true, error: "" }));
    try {
      const res = await fetch("/api/homework/draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: page.sessionId, type, request: ai.request }),
      });
      if (!res.ok || !res.body) {
        const { error } = await res.json().catch(() => ({ error: "ai_failed" }));
        throw new Error(error);
      }
      // The first line is the title, the rest (after the blank line) the instructions.
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let text = "";
      for (let part = await reader.read(); !part.done; part = await reader.read()) {
        text += part.value;
        const [first, ...rest] = text.split("\n");
        setTitle(first);
        setBody(rest.join("\n").trimStart());
      }
    } catch (e) {
      setAi((a) => ({ ...a, error: e instanceof Error ? e.message : "ai_failed" }));
    } finally {
      setAi((a) => ({ ...a, busy: false }));
    }
  }

  const isSuggested =
    !item && suggested.suggested && due.date === suggested.date && due.time === suggested.time;

  return (
    <form id="homework-form" action={action} className="space-y-4">
      <input type="hidden" name="sessionId" value={page.sessionId} />
      {item && <input type="hidden" name="id" value={item.id} />}
      <input type="hidden" name="type" value={type} />
      <input type="hidden" name="titleFallback" value={fallback} />
      <input type="hidden" name="dueDate" value={due.date} />
      <input type="hidden" name="dueTime" value={due.date ? due.time : ""} />
      {item?.skillId && <input type="hidden" name="stationSkillId" value={item.skillId} />}
      {item &&
        !item.all &&
        item.recipientIds.map((id) => (
          <input key={id} type="hidden" name="studentIds" value={id} />
        ))}

      {state.status === "error" && state.error && (
        <ErrorAlert>{te(state.error as "not_held")}</ErrorAlert>
      )}

      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-bold text-ocean">{t("type")}</legend>
        <div className="grid grid-cols-4 gap-1.5">
          {HOMEWORK_TYPES.map((k) => {
            const Icon = TYPE_LOOK[k].icon;
            return (
              <button
                key={k}
                type="button"
                aria-pressed={type === k}
                onClick={() => setType(k)}
                className="flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-xl border-[1.5px] border-hairline bg-white text-xs font-bold text-ocean hover:border-brand aria-pressed:border-ocean aria-pressed:bg-ocean aria-pressed:text-white sm:text-sm"
              >
                <Icon aria-hidden size={20} />
                {t(`types.${k}`)}
              </button>
            );
          })}
        </div>
      </fieldset>

      <div>
        {aiOpen ? (
          <div className="space-y-2 rounded-2xl bg-cinnamon-soft/60 p-3">
            <Field
              label={t("aiRequest")}
              name="aiRequest"
              value={ai.request}
              maxLength={500}
              autoFocus
              onChange={(e) => setAi((a) => ({ ...a, request: e.target.value }))}
              hint={t("aiHint")}
            />
            {ai.error && <ErrorAlert>{te(ai.error as "ai_failed")}</ErrorAlert>}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={draft}
                disabled={ai.busy || !ai.request.trim()}
                className={buttonClass("primary", "min-h-11 px-5 text-sm")}
              >
                {ai.busy ? t("aiWorking") : t("aiGo")}
              </button>
              <button
                type="button"
                onClick={() => setAiOpen(false)}
                className={buttonClass("quiet", "min-h-11 text-sm")}
              >
                {t("cancel")}
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setAiOpen(true)}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-pill bg-cinnamon-soft px-3.5 text-sm font-bold text-cinnamon-ink hover:bg-[#ffe2cf]"
          >
            <Sparkle aria-hidden size={16} weight="fill" />
            {t("aiButton")}
          </button>
        )}
      </div>

      <Field
        label={t("titleLabel")}
        name="title"
        dir="auto"
        error={err("title")}
        maxLength={120}
        value={title}
        placeholder={fallback}
        hint={t("titleHint", { type: t(`types.${type}`) })}
        onChange={(e) => setTitle(e.target.value)}
      />

      <TextareaField
        label={t("body")}
        name="body"
        dir="auto"
        rows={4}
        error={err("body")}
        hint={t(`typeHint.${type}`)}
        value={body}
        onChange={(e) => setBody(e.target.value)}
      />

      <div className="space-y-1.5">
        <p className="text-sm font-bold text-ocean">
          {t("attachLabel")}{" "}
          <span className="font-normal text-body">{t(`attachNeed.${type}`)}</span>
        </p>
        <AttachmentPicker
          kept={item?.files ?? []}
          recordLabel={type === "speaking" ? t("recordSample") : undefined}
        />
      </div>

      <fieldset className="space-y-2">
        <legend className="sr-only">{t("due")}</legend>
        <div className="grid items-start gap-3 sm:grid-cols-2">
          <DatePicker
            label={t("due")}
            value={due.date}
            onChange={(date) => setDue((d) => ({ date, time: d.time || DEFAULT_TIME }))}
            allowed={(key) => key >= tehranDateKey(new Date())}
            placeholder={t("dueNone")}
            error={err("dueDate")}
          />
          <label className="block space-y-1.5">
            <span className="block text-sm font-bold text-ocean">{t("dueTime")}</span>
            <span className="flex h-12 items-center gap-2 rounded-2xl border-[1.5px] border-line bg-white px-3 focus-within:border-brand focus-within:ring-4 focus-within:ring-brand/15">
              <Clock aria-hidden size={18} className="shrink-0 text-body" />
              <input
                inputMode="numeric"
                dir="ltr"
                maxLength={5}
                placeholder={DEFAULT_TIME}
                disabled={!due.date}
                value={due.date ? due.time : ""}
                onChange={(e) => setDue((d) => ({ ...d, time: e.target.value }))}
                className="min-w-0 flex-1 bg-transparent text-ocean outline-none disabled:cursor-not-allowed"
              />
            </span>
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          {isSuggested && <p>{t("dueSuggested")}</p>}
          {due.date && (
            <button
              type="button"
              onClick={() => setDue({ date: "", time: "" })}
              className="min-h-10 font-bold text-teal hover:underline"
            >
              {t("dueClear")}
            </button>
          )}
        </div>
      </fieldset>

      <div className="flex gap-2 pt-1">
        <button
          type="button"
          onClick={onDone}
          className={buttonClass("ghost", "min-h-12 flex-1 sm:flex-none")}
        >
          {t("cancel")}
        </button>
        <SubmitButton
          pendingLabel={t("savingItem")}
          className="min-h-12 flex-[2] sm:flex-none sm:px-8"
        >
          {item ? t("saveChanges") : t("addToList")}
        </SubmitButton>
      </div>
    </form>
  );
}
