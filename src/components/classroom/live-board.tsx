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
import {
  applyOps,
  boardMessage,
  diffItems,
  laserTrail,
  parseMessage,
  viewBox,
  type BoardMessage,
} from "@/lib/board/live";
import {
  emptyScene,
  lessonFrames,
  type BoardItem,
  type Point,
  type Scene,
} from "@/lib/board/scene";
import { nameOf } from "./tile";
import type { ClassroomInfo } from "./types";

const TOPIC = "board";
const VIEW_TOPIC = "board-view";
const LASER_TOPIC = "board-laser";
const MAX_ITEMS = 4000;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

/**
 * The class board in the live room (PLAN M13). The teacher's attributes say whether it is open,
 * whether learners follow the teacher's view, and whether they may write. The teacher's browser
 * holds the board: it saves it and, after each change, sends everyone only what changed (see
 * live.ts); learners ask for the whole board when it opens or when they missed a change, and send
 * the teacher what they add or take back.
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
  const { status, save, retry } = useBoardSave(info.sessionId);
  // The stream handler outlives renders: it reads the latest state from here.
  const latest = useRef({ scene, open, write });
  useEffect(() => {
    latest.current = { scene, open, write };
  });
  // The number of the teacher's last change: sent with each change, and with the whole board.
  const seq = useRef(0);
  // Teacher: who added each learner item (they may take back only their own). Learner: the last
  // change number they have, null while they wait for the whole board.
  const authors = useRef(new Map<string, string>());
  const have = useRef<number | null>(null);

  const send = useCallback(
    (msg: BoardMessage, to?: string[]) =>
      localParticipant
        .sendText(JSON.stringify(msg), { topic: TOPIC, destinationIdentities: to })
        .catch(() => {}),
    [localParticipant],
  );
  /** The teacher's change: kept, saved and sent to everyone, as small as it can be said. */
  const apply = useCallback(
    (next: Scene) => {
      const prev = latest.current.scene;
      latest.current.scene = next;
      setScene(next);
      save(next);
      seq.current += 1;
      const ops = prev && prev.frames === next.frames ? diffItems(prev.items, next.items) : null;
      if (ops && !ops.put.length && !ops.del.length) return;
      send(
        ops
          ? { t: "ops", seq: seq.current, ...ops }
          : { t: "scene", seq: seq.current, scene: next },
      );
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
        if (from.identity !== tid) return;
        if (msg.t === "scene") {
          have.current = msg.seq;
          setScene(msg.scene);
        } else if (msg.t === "ops") {
          if (have.current !== null && msg.seq === have.current + 1) {
            have.current = msg.seq;
            setScene((s) => s && { ...s, items: applyOps(s.items, msg) });
          } else if (have.current !== null) {
            // A change went missing: wait for the whole board, asked for once.
            have.current = null;
            send({ t: "hello" }, [tid]);
          }
        }
        return;
      }
      if (from.identity === tid || !now || !isOpen) return;
      if (msg.t === "hello") send({ t: "scene", seq: seq.current, scene: now }, [from.identity]);
      if (
        msg.t === "add" &&
        canWrite &&
        now.items.length < MAX_ITEMS &&
        !now.items.some((i) => i.id === msg.item.id)
      ) {
        authors.current.set(msg.item.id, from.identity);
        apply({ ...now, items: [...now.items, msg.item] });
      }
      if (msg.t === "del" && canWrite && authors.current.get(msg.id) === from.identity) {
        authors.current.delete(msg.id);
        apply({ ...now, items: now.items.filter((i) => i.id !== msg.id) });
      }
    });
    return () => room.unregisterTextStreamHandler(TOPIC);
  }, [room, tid, teacherSide, send, apply]);

  // A learner asks for the board each time it opens.
  useEffect(() => {
    if (teacherSide || !open || !tid) return;
    have.current = null;
    send({ t: "hello" }, [tid]);
  }, [teacherSide, open, tid, send]);

  // The laser dot goes over the fast, lossy channel: a lost message only makes it jump a little.
  const [laser, setLaser] = useState<Point[] | null>(null);
  const laserOff = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const { send: sendLaserRaw } = useDataChannel(LASER_TOPIC, (msg) => {
    if (teacherSide || msg.from?.identity !== tid) return;
    const pts = parseMessage(laserTrail, decoder.decode(msg.payload));
    if (!pts) return;
    setLaser(pts.length ? pts : null);
    // The teacher repeats a still dot every second: if nothing comes, it went away.
    clearTimeout(laserOff.current);
    laserOff.current = setTimeout(() => setLaser(null), 2500);
  });
  useEffect(() => () => clearTimeout(laserOff.current), []);
  const sendLaser = useCallback(
    (pts: Point[]) => {
      if (latest.current.open)
        sendLaserRaw(encoder.encode(JSON.stringify(pts)), { reliable: false }).catch(() => {});
    },
    [sendLaserRaw],
  );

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
      else send({ t: "scene", seq: seq.current, scene: first });
      // Following is on from the start, so everyone sees what the teacher shows; writing is off
      // until the teacher turns it on again.
      localParticipant.setAttributes({ board: "1", follow: "1", write: "" }).catch(() => {});
    } else localParticipant.setAttributes({ board: "", write: "" }).catch(() => {});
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
        onLaser={sendLaser}
        className="size-full rounded-[20px]"
      >
        <Switch label={t("live.follow")} on={follow} onClick={() => setAttr("follow", !follow)} />
        <Switch label={t("live.canWrite")} on={write} onClick={() => setAttr("write", !write)} />
        {status === "error" && (
          <p
            role="alert"
            className="flex min-h-11 items-center gap-2 rounded-[12px] border border-red-200 bg-red-50 px-3 text-sm font-semibold text-red-700 shadow-[0_6px_18px_rgba(27,37,64,.12)]"
          >
            {t("live.saveFailed")}
            <button type="button" onClick={retry} className="underline">
              {t("retry")}
            </button>
          </p>
        )}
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
        onRemove={(id) => {
          if (tid) send({ t: "del", id }, [tid]);
        }}
        follow={follow ? view : null}
        laser={laser}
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
