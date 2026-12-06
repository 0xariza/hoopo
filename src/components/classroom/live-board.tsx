"use client";

import {
  useDataChannel,
  useLocalParticipant,
  useParticipants,
  useRoomContext,
} from "@livekit/components-react";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Board } from "@/components/board/board";
import { boardUploader, useBoardSave } from "@/components/board/use-board";
import type { Box } from "@/lib/board/geometry";
import { boardMessage, parseMessage, viewBox, type BoardMessage } from "@/lib/board/live";
import { emptyScene, lessonFrames, type BoardItem, type Scene } from "@/lib/board/scene";
import { nameOf } from "./tile";
import type { ClassroomInfo } from "./types";

const TOPIC = "board";
const VIEW_TOPIC = "board-view";
const MAX_ITEMS = 4000;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

/**
 * The class board in the live room (PLAN M13). The teacher's attributes say whether it is open,
 * whether learners follow the teacher's view, and whether they may write. The teacher's browser
 * holds the board: it saves it and sends it to everyone after each change; learners ask for it
 * when it opens and send the teacher what they add.
 */
export function useClassBoard(info: ClassroomInfo) {
  const t = useTranslations("Board");
  const room = useRoomContext();
  const { localParticipant } = useLocalParticipant();
  const participants = useParticipants();
  const teacherSide = info.role === "teacher";
  const tid = info.board?.teacherIdentity;
  const teacher = participants.find((p) => p.identity === tid);
  const attrs = teacher?.attributes ?? {};
  const open = !!tid && attrs.board === "1";
  const follow = attrs.follow === "1";
  const write = attrs.write === "1";

  const [scene, setScene] = useState<Scene | null>(info.board?.scene ?? null);
  const [view, setView] = useState<Box | null>(null);
  const { save } = useBoardSave(info.sessionId);
  // The stream handler outlives renders: it reads the latest state from here.
  const latest = useRef({ scene, open, write });
  useEffect(() => {
    latest.current = { scene, open, write };
  });

  const send = useCallback(
    (msg: BoardMessage, to?: string[]) =>
      localParticipant
        .sendText(JSON.stringify(msg), { topic: TOPIC, destinationIdentities: to })
        .catch(() => {}),
    [localParticipant],
  );
  /** The teacher's change: kept, saved and sent to everyone. */
  const apply = useCallback(
    (next: Scene) => {
      latest.current.scene = next;
      setScene(next);
      save(next);
      send({ t: "scene", scene: next });
    },
    [save, send],
  );

  useEffect(() => {
    if (!tid) return;
    room.registerTextStreamHandler(TOPIC, async (reader, from) => {
      const msg = parseMessage(boardMessage, await reader.readAll());
      if (!msg) return;
      const { scene: now, open: isOpen, write: canWrite } = latest.current;
      if (!teacherSide) {
        if (from.identity === tid && msg.t === "scene") setScene(msg.scene);
        return;
      }
      if (from.identity === tid || !now || !isOpen) return;
      if (msg.t === "hello") send({ t: "scene", scene: now }, [from.identity]);
      if (
        msg.t === "add" &&
        canWrite &&
        now.items.length < MAX_ITEMS &&
        !now.items.some((i) => i.id === msg.item.id)
      )
        apply({ ...now, items: [...now.items, msg.item] });
    });
    return () => room.unregisterTextStreamHandler(TOPIC);
  }, [room, tid, teacherSide, send, apply]);

  // A learner asks for the board each time it opens.
  useEffect(() => {
    if (!teacherSide && open && tid) send({ t: "hello" }, [tid]);
  }, [teacherSide, open, tid, send]);

  const lastView = useRef<Box | null>(null);
  const { send: sendView } = useDataChannel(VIEW_TOPIC, (msg) => {
    if (teacherSide || msg.from?.identity !== tid) return;
    const box = parseMessage(viewBox, decoder.decode(msg.payload));
    if (box) setView(box);
  });
  const shareView = useCallback(
    (box: Box) => {
      lastView.current = box;
      if (latest.current.open && follow)
        sendView(encoder.encode(JSON.stringify(box)), { reliable: false }).catch(() => {});
    },
    [follow, sendView],
  );
  // Turning "follow" on brings everyone to where the teacher is now.
  useEffect(() => {
    if (teacherSide && follow && lastView.current) shareView(lastView.current);
  }, [teacherSide, follow, shareView]);

  const setAttr = (key: "board" | "follow" | "write", on: boolean) =>
    localParticipant.setAttributes({ [key]: on ? "1" : "" }).catch(() => {});
  const toggle = () => {
    if (!open) {
      // No board prepared: the class starts from the five lesson steps.
      const first =
        scene ??
        emptyScene(
          lessonFrames([
            t("lesson.warmup"),
            t("lesson.words"),
            t("lesson.grammar"),
            t("lesson.practice"),
            t("lesson.homework"),
          ]),
        );
      if (!scene) apply(first);
      else send({ t: "scene", scene: first });
      // Following is on from the start, so everyone sees what the teacher shows.
      localParticipant.setAttributes({ board: "1", follow: "1" }).catch(() => {});
    } else setAttr("board", false);
  };

  let element: ReactNode = null;
  if (open && teacherSide && scene)
    element = (
      <Board
        scene={scene}
        access="all"
        onChange={apply}
        upload={boardUploader(info.sessionId)}
        onView={shareView}
        className="size-full rounded-[20px]"
      >
        <Switch label={t("live.follow")} on={follow} onClick={() => setAttr("follow", !follow)} />
        <Switch label={t("live.canWrite")} on={write} onClick={() => setAttr("write", !write)} />
      </Board>
    );
  else if (open && scene)
    element = (
      <Board
        scene={scene}
        access={write ? "ink" : "none"}
        onAdd={(item: BoardItem) => {
          if (tid && item.kind !== "image") send({ t: "add", item }, [tid]);
        }}
        follow={follow ? view : null}
        className="size-full rounded-[20px]"
      >
        {(follow || write) && (
          <p className="flex min-h-11 items-center rounded-[12px] border border-hairline bg-white px-3 text-sm font-semibold text-navy shadow-[0_6px_18px_rgba(27,37,64,.12)]">
            {write
              ? t("live.youCanWrite")
              : t("live.following", { name: teacher ? nameOf(teacher) : "" })}
          </p>
        )}
      </Board>
    );
  else if (open)
    element = (
      <div className="grid size-full place-items-center rounded-[20px] bg-page text-navy">
        <p role="status">{t("live.waiting")}</p>
      </div>
    );

  return { available: !!tid, open, toggle, element };
}

function Switch({ label, on, onClick }: { label: string; on: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={onClick}
      className="flex min-h-11 items-center gap-2 rounded-[12px] border border-hairline bg-white px-3 text-sm font-semibold text-navy shadow-[0_6px_18px_rgba(27,37,64,.12)]"
    >
      <span
        aria-hidden="true"
        className={`flex h-6 w-10 rounded-pill p-0.5 transition-colors ${on ? "justify-end bg-teal" : "justify-start bg-control"}`}
      >
        <span className="size-5 rounded-full bg-white" />
      </span>
      {label}
    </button>
  );
}
