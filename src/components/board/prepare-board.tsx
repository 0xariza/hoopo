"use client";

import { ArrowLeft, LayoutTemplate, Square } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Link } from "@/i18n/navigation";
import { emptyScene, lessonFrames, type Scene } from "@/lib/board/scene";
import { Board } from "./board";
import { boardUploader, useBoardSave } from "./use-board";

/** The teacher prepares a session's board before class (design: “Prepare the board”). */
export function PrepareBoard({
  sessionId,
  initial,
  title,
  when,
  backHref,
}: {
  sessionId: string;
  initial: Scene | null;
  title: string;
  when: string;
  backHref: string;
}) {
  const t = useTranslations("Board");
  const [scene, setScene] = useState(initial);
  const { status, save, retry } = useBoardSave(sessionId);
  const change = (next: Scene) => {
    setScene(next);
    save(next);
  };
  const lesson = () =>
    change(
      emptyScene(
        lessonFrames([
          t("lesson.warmup"),
          t("lesson.words"),
          t("lesson.grammar"),
          t("lesson.practice"),
          t("lesson.homework"),
        ]),
      ),
    );

  return (
    <div className="flex h-dvh flex-col bg-page text-navy">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-hairline bg-white px-4 py-2.5">
        <Link
          href={backHref}
          className="flex min-h-touch items-center gap-1.5 rounded-lg px-2 text-sm font-semibold text-teal hover:bg-teal-soft"
        >
          <ArrowLeft aria-hidden size={18} className="rtl:rotate-180" />
          {t("prepare.back")}
        </Link>
        <div className="min-w-0 flex-1 leading-snug">
          <h1 className="truncate font-sans text-lg font-bold tracking-normal normal-case">
            {t("prepare.title")} · {title}
          </h1>
          <p className="text-sm text-navy-muted">{when}</p>
        </div>
        <p
          role="status"
          className={`text-sm ${status === "error" ? "text-red-700" : "text-navy-muted"}`}
        >
          {status === "saving"
            ? t("prepare.saving")
            : status === "saved"
              ? t("prepare.saved")
              : status === "error"
                ? t("prepare.saveFailed")
                : ""}
        </p>
        {status === "error" && (
          <button
            type="button"
            onClick={retry}
            className="flex min-h-touch items-center rounded-lg px-2 text-sm font-semibold text-teal hover:bg-teal-soft"
          >
            {t("retry")}
          </button>
        )}
      </header>
      {scene ? (
        <Board
          scene={scene}
          access="all"
          onChange={change}
          upload={boardUploader(sessionId)}
          className="min-h-0 flex-1"
        />
      ) : (
        <main id="main" className="grid flex-1 place-items-center p-6">
          <section className="w-full max-w-md rounded-[22px] border border-hairline bg-white p-6">
            <h2 className="font-sans text-lg font-semibold tracking-normal normal-case">
              {t("prepare.startTitle")}
            </h2>
            <div className="mt-4 flex flex-col gap-2">
              <StartButton
                icon={<LayoutTemplate aria-hidden size={22} />}
                title={t("prepare.lesson")}
                hint={t("prepare.lessonHint")}
                onClick={lesson}
                main
              />
              <StartButton
                icon={<Square aria-hidden size={22} />}
                title={t("prepare.blank")}
                hint={t("prepare.blankHint")}
                onClick={() => change(emptyScene())}
              />
            </div>
          </section>
        </main>
      )}
    </div>
  );
}

function StartButton({
  icon,
  title,
  hint,
  main,
  onClick,
}: {
  icon: React.ReactNode;
  title: string;
  hint: string;
  main?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex items-center gap-3 rounded-[14px] px-4 py-3 text-start ${main ? "border-2 border-cinnamon bg-cinnamon-soft" : "border border-hairline bg-white hover:bg-surface"}`}
    >
      {icon}
      <span className="flex flex-col">
        <span className="font-semibold">{title}</span>
        <span className="text-sm text-navy-muted">{hint}</span>
      </span>
    </button>
  );
}
