"use client";

import {
  useDataChannel,
  useLocalParticipant,
  useParticipants,
  useRoomContext,
} from "@livekit/components-react";
import { Eye, Files, PencilLine } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Board } from "@/components/board/board";
import { PagedBoard } from "@/components/board/pages";
import { usePlanPicker, useSaveToPlan } from "@/components/plans/session-plans";
import { boardUploader, useBoardSave } from "@/components/board/use-board";
import type { Box } from "@/lib/board/geometry";
import {
  applyOps,
  boardMessage,
  diffItems,
  laserTrail,
  learnerChange,
  parseMessage,
  viewBox,
  type BoardMessage,
  type Cue,
} from "@/lib/board/live";
import {
  emptyBoard,
  type BoardDoc,
  type BoardItem,
  type Page,
  type Point,
} from "@/lib/board/scene";
import { nameOf } from "./tile";
import type { ClassroomInfo } from "./types";

const TOPIC = "board";
const VIEW_TOPIC = "board-view";
const LASER_TOPIC = "board-laser";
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
  // The class timer's end (ms), on the teacher so a learner who joins late sees it too.
  const timer = Number(attrs.timer) || null;

  // Teacher: the whole board and the page they are on. Learner: only the page the teacher is on.
  const [doc, setDoc] = useState<BoardDoc | null>(info.board?.doc ?? null);
  const [pageId, setPageId] = useState(doc?.pages[0].id ?? "");
  const [page, setPage] = useState<Page | null>(null);
  const [view, setView] = useState<Box | null>(null);
  const [cue, setCue] = useState<Cue | null>(null);
  const { status, save, retry } = useBoardSave(info.sessionId);
  // The stream handler outlives renders: it reads the latest state from here.
  const latest = useRef({ doc, pageId, open, write });
  useEffect(() => {
    latest.current = { doc, pageId, open, write };
  });
  // The number of the teacher's last change: sent with each change, and with the whole board.
  const seq = useRef(0);
  // Teacher: who added each learner item (they may take back only their own). Learner: the last
  // change number they have, null while they wait for the whole board.
  const authors = useRef(new Map<string, string>());
  const have = useRef<number | null>(null);
  // Learner: the page the numbered changes are for.
  const seen = useRef("");

  const send = useCallback(
    (msg: BoardMessage, to?: string[]) =>
      localParticipant
        .sendText(JSON.stringify(msg), { topic: TOPIC, destinationIdentities: to })
        .catch(() => {}),
    [localParticipant],
  );
  /** A page as learners get it: named, so they can show "Page N" without the other pages. */
  const pageScene = useCallback(
    (d: BoardDoc, id: string, to?: string[]) => {
      const k = d.pages.findIndex((p) => p.id === id);
      if (k < 0) return;
      const p = d.pages[k];
      send(
        {
          t: "scene",
          seq: seq.current,
          page: { ...p, name: p.name ?? t("pages.pageN", { n: k + 1 }) },
        },
        to,
      );
    },
    [send, t],
  );
  /**
   * The teacher's change: kept, saved, and sent to everyone when it touches the page they are on,
   * as small as it can be said. Other pages reach learners when the teacher turns to them.
   */
  const apply = useCallback(
    (next: BoardDoc) => {
      const prevDoc = latest.current.doc;
      latest.current.doc = next;
      setDoc(next);
      save(next);
      const id = latest.current.pageId;
      const prev = prevDoc?.pages.find((p) => p.id === id);
      const now = next.pages.find((p) => p.id === id);
      if (!now || prev === now) return;
      const ops =
        prev && prev.frames === now.frames && prev.name === now.name && prev.paper === now.paper
          ? diffItems(prev.items, now.items)
          : null;
      if (ops && !ops.put.length && !ops.del.length) return;
      seq.current += 1;
      if (ops) send({ t: "ops", seq: seq.current, page: id, ...ops });
      else pageScene(next, id);
    },
    [save, send, pageScene],
  );
  /** The teacher turns to another page: learners get it whole. */
  const goToPage = useCallback(
    (id: string) => {
      latest.current.pageId = id;
      setPageId(id);
      const d = latest.current.doc;
      if (!d) return;
      seq.current += 1;
      pageScene(d, id);
    },
    [pageScene],
  );

  useEffect(() => {
    if (!tid) return;
    room.registerTextStreamHandler(TOPIC, async (reader, from) => {
      const msg = parseMessage(boardMessage, await reader.readAll());
      if (!msg) return;
      const { doc: now, pageId: at, open: isOpen, write: canWrite } = latest.current;
      if (!teacherSide) {
        if (from.identity !== tid) return;
        if (msg.t === "scene") {
          have.current = msg.seq;
          seen.current = msg.page.id;
          setPage(msg.page);
        } else if (msg.t === "ops") {
          if (have.current !== null && msg.seq === have.current + 1 && msg.page === seen.current) {
            have.current = msg.seq;
            setPage((p) => p && { ...p, items: applyOps(p.items, msg) });
          } else if (have.current !== null) {
            // A change went missing: wait for the whole board, asked for once.
            have.current = null;
            send({ t: "hello" }, [tid]);
          }
        } else if (msg.t === "cue" && msg.page === seen.current) {
          setCue({ id: msg.id, playing: msg.playing, time: msg.time });
        }
        return;
      }
      if (from.identity === tid || !now || !isOpen) return;
      if (msg.t === "hello") return pageScene(now, at, [from.identity]);
      if (msg.t !== "add" && msg.t !== "del") return;
      // What learners write goes to the page they saw it on, if it is still there.
      const target = now.pages.find((p) => p.id === msg.page);
      if (!target || !canWrite) return;
      const items = learnerChange(target.items, msg, from.identity, authors.current);
      if (items)
        apply({
          ...now,
          pages: now.pages.map((p) => (p === target ? { ...p, items } : p)),
        });
    });
    return () => room.unregisterTextStreamHandler(TOPIC);
  }, [room, tid, teacherSide, send, apply, pageScene]);

  // A learner asks for the board each time it opens.
  useEffect(() => {
    if (teacherSide || !open || !tid) return;
    have.current = null;
    send({ t: "hello" }, [tid]);
  }, [teacherSide, open, tid, send]);

  // The laser dot goes over the fast, lossy channel: a lost message only makes it jump a little.
  // Everyone's dot but your own: the teacher's, and those of learners while they may write.
  const [lasers, setLasers] = useState<Record<string, Point>>({});
  const laserOff = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const { send: sendLaserRaw } = useDataChannel(LASER_TOPIC, (msg) => {
    const who = msg.from?.identity;
    if (!who || (who !== tid && !latest.current.write)) return;
    const pts = parseMessage(laserTrail, decoder.decode(msg.payload));
    if (!pts) return;
    const drop = () =>
      setLasers((l) => {
        const rest = { ...l };
        delete rest[who];
        return rest;
      });
    if (pts.length) setLasers((l) => ({ ...l, [who]: pts[0] }));
    else drop();
    // A still dot is sent again every second: if nothing comes, it went away.
    clearTimeout(laserOff.current.get(who));
    laserOff.current.set(who, setTimeout(drop, 2500));
  });
  useEffect(() => {
    const timers = laserOff.current;
    return () => timers.forEach(clearTimeout);
  }, []);
  const laser = Object.values(lasers);
  const lastView = useRef<Box | null>(null);
  const { send: sendView } = useDataChannel(VIEW_TOPIC, (msg) => {
    if (teacherSide || msg.from?.identity !== tid) return;
    const box = parseMessage(viewBox, decoder.decode(msg.payload));
    if (box) setView(box);
  });
  // LiveKit's send functions change with each send (it tracks "sending" in state): kept here, so
  // that sending the view doesn't re-run the effects that send it, which looped without end.
  const channels = useRef({ laser: sendLaserRaw, view: sendView });
  useEffect(() => {
    channels.current = { laser: sendLaserRaw, view: sendView };
  });
  const sendLaser = useCallback((pts: Point[]) => {
    if (latest.current.open)
      channels.current
        .laser(encoder.encode(JSON.stringify(pts)), { reliable: false })
        .catch(() => {});
  }, []);

  const shareView = useCallback(
    (box: Box) => {
      lastView.current = box;
      if (latest.current.open && follow)
        channels.current
          .view(encoder.encode(JSON.stringify(box)), { reliable: false })
          .catch(() => {});
    },
    [follow],
  );
  // Turning "follow" on brings everyone to where the teacher is now.
  useEffect(() => {
    if (teacherSide && follow && lastView.current) shareView(lastView.current);
  }, [teacherSide, follow, shareView]);

  // In class the teacher can add pages from a lesson plan; they join the end and open.
  const planPicker = usePlanPicker({
    sessionId: info.sessionId,
    doc: doc ?? emptyBoard(""),
    apply,
    goTo: goToPage,
  });
  // The class's board can be kept as a new lesson plan (from the download menu).
  const savePlan = useSaveToPlan(doc ?? emptyBoard(""), null);

  const setAttr = (key: "board" | "follow" | "write", on: boolean) =>
    localParticipant.setAttributes({ [key]: on ? "1" : "" }).catch(() => {});
  const setTimer = (end: number | null) =>
    localParticipant.setAttributes({ timer: end ? String(end) : "" }).catch(() => {});
  const toggle = () => {
    if (!open) {
      // No board prepared: the class starts from a blank board.
      if (!doc) {
        const first = emptyBoard(crypto.randomUUID());
        latest.current.pageId = first.pages[0].id;
        setPageId(first.pages[0].id);
        apply(first);
      } else pageScene(doc, latest.current.pageId);
      // Following is on from the start, so everyone sees what the teacher shows; writing is off
      // until the teacher turns it on again.
      localParticipant.setAttributes({ board: "1", follow: "1", write: "" }).catch(() => {});
    } else localParticipant.setAttributes({ board: "", write: "" }).catch(() => {});
  };

  const teacherName = teacher ? nameOf(teacher) : "";
  // The teacher's class switches: in the people panel, beside the people they are about.
  const switches = teacherSide && open && (
    <>
      <Switch label={t("live.follow")} on={follow} onClick={() => setAttr("follow", !follow)} />
      <Switch label={t("live.canWrite")} on={write} onClick={() => setAttr("write", !write)} />
    </>
  );

  /**
   * The board. `bar` puts its top bar in the room's own (`to`), with the room's controls at its
   * start (`lead`: the connection) and end (`trail`).
   */
  const render = (bar?: BarSlots): ReactNode => {
    const shape = `size-full ${bar ? "" : "rounded-[20px]"}`;
    if (open && teacherSide && doc)
      return (
        <>
          <PagedBoard
            doc={doc}
            page={pageId}
            onPage={goToPage}
            asMenu
            lead={bar?.lead}
            trail={bar?.trail}
            barTo={bar?.to}
            access="all"
            onChange={apply}
            onFromPlan={() => planPicker.pick(true)}
            onSavePlan={savePlan.open}
            upload={boardUploader(info.sessionId)}
            onView={shareView}
            onLaser={sendLaser}
            laser={laser}
            timer={timer}
            onTimer={setTimer}
            onCue={(c: Cue) => send({ t: "cue", page: pageId, ...c })}
            className={shape}
          >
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
          </PagedBoard>
          {planPicker.element}
          {savePlan.element}
        </>
      );
    if (open && page)
      return (
        <Board
          key={page.id}
          scene={page}
          access={write ? "ink" : "none"}
          locked={!write}
          onAdd={(item: BoardItem) => {
            if (tid && item.kind !== "image" && item.kind !== "audio")
              send({ t: "add", page: page.id, item }, [tid]);
          }}
          onRemove={(id) => {
            if (tid) send({ t: "del", page: page.id, id }, [tid]);
          }}
          follow={follow ? view : null}
          onLaser={write ? sendLaser : undefined}
          laser={laser}
          timer={timer}
          cue={cue}
          trail={bar?.trail}
          barTo={bar?.to}
          lockNote={write ? undefined : t("live.lockedWhy", { name: teacherName })}
          lead={
            <>
              {bar?.lead}
              <p
                dir="auto"
                // A phone has no room for the page's name or the pill; the unlocked tools say it already.
                className="flex min-h-11 max-w-60 items-center gap-2 px-2 text-sm font-semibold @max-[40rem]:hidden"
              >
                <Files aria-hidden size={18} className="shrink-0" />
                <span className="truncate">{page.name}</span>
              </p>
              {(follow || write) && (
                <p
                  title={write ? t("live.youCanWrite") : t("live.following", { name: teacherName })}
                  className="flex min-h-8 items-center gap-1.5 rounded-pill bg-teal-soft px-3 text-sm font-semibold whitespace-nowrap text-teal @max-[40rem]:hidden"
                >
                  {write ? <PencilLine aria-hidden size={14} /> : <Eye aria-hidden size={14} />}
                  {write ? t("live.youCanWrite") : t("live.with", { name: teacherName })}
                </p>
              )}
            </>
          }
          className={shape}
        />
      );
    if (open)
      return (
        <>
          {/* No board yet, so no board bar: the room's controls still need one. */}
          {bar?.to &&
            createPortal(
              <div className="flex items-center gap-1 bg-navy px-2 py-1.5 text-white">
                {bar.lead}
                <span className="flex-1" />
                {bar.trail}
              </div>,
              bar.to,
            )}
          <div className={`grid place-items-center bg-page text-navy ${shape}`}>
            <p role="status">{t("live.waiting")}</p>
          </div>
        </>
      );
    return null;
  };

  return { available: !!tid, open, follow, write, toggle, render, switches, teacherName };
}

export type BarSlots = {
  /** The element the board's bar goes into; null while it isn't there yet. */
  to?: HTMLElement | null;
  lead?: ReactNode;
  trail?: ReactNode;
};

function Switch({ label, on, onClick }: { label: string; on: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={onClick}
      className="flex min-h-11 items-center gap-2 rounded-[12px] border bg-white px-3 text-sm font-semibold text-navy border-control/45 shadow-[0_1px_3px_rgba(27,37,64,.10),0_8px_24px_rgba(27,37,64,.16)]"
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
