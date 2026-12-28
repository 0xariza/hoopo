"use client";

import {
  useLocalParticipant,
  useParticipantAttributes,
  useParticipants,
  useRoomContext,
} from "@livekit/components-react";
import { RoomEvent, type RemoteParticipant } from "livekit-client";
import { Files, PencilLine } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Board } from "@/components/board/board";
import { boardPdf } from "@/components/board/export";
import { PagedBoard } from "@/components/board/pages";
import { TOP_BAR } from "@/components/board/parts";
import { usePlanPicker, useSaveToPlan } from "@/components/plans/session-plans";
import { SaveNotes } from "@/components/board/save-notes";
import { boardUploader, newestBoard, useBoardSave } from "@/components/board/use-board";
import type { Box } from "@/lib/board/geometry";
import { gestureFeed, gestureMessage, gestureSender, type Gesture } from "@/lib/board/gesture";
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
const GESTURE_TOPIC = "board-gesture";
/** The last view goes once more after this long: on the lossy channel it may have been lost. */
const VIEW_AGAIN_MS = 500;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

/**
 * Messages where only the newest counts, over the fast, lossy channel; sent as they are, not with
 * LiveKit's `useDataChannel`, which draws the whole room again for each one.
 */
function useLossy(topic: string, onText: (text: string, from: RemoteParticipant) => void) {
  const room = useRoomContext();
  const handler = useRef(onText);
  useEffect(() => {
    handler.current = onText;
  });
  useEffect(() => {
    const got = (data: Uint8Array, from?: RemoteParticipant, _kind?: unknown, on?: string) => {
      if (on === topic && from) handler.current(decoder.decode(data), from);
    };
    room.on(RoomEvent.DataReceived, got);
    return () => void room.off(RoomEvent.DataReceived, got);
  }, [room, topic]);
  return useCallback(
    (msg: unknown) =>
      void room.localParticipant
        .publishData(encoder.encode(JSON.stringify(msg)), { topic, reliable: false })
        .catch(() => {}),
    [room, topic],
  );
}

/** The pictures on the page after page `k`. */
const picturesAfter = (d: BoardDoc, k: number) =>
  d.pages[k + 1]?.items.flatMap((i) => (i.kind === "image" ? [i.fileId] : []));

/**
 * The class board in the live room (PLAN M13). The teacher's attributes say whether it is open,
 * whether learners follow the teacher's view, and whether they may write. The teacher's browser
 * holds the board: it saves it and, after each change, sends everyone only what changed (see
 * live.ts), and while the teacher draws, drags or types, what they are doing (see gesture.ts);
 * learners ask for the whole board when it opens or when they missed a change, and send the
 * teacher what they add or take back.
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
  // Whether Mona lets this learner write: she sets it on them, one by one, from the people panel.
  const { attributes: mine } = useParticipantAttributes({ participant: localParticipant });
  const write = !teacherSide && mine?.write === "1";
  const mayWrite = useCallback(
    (identity: string) => room.remoteParticipants.get(identity)?.attributes.write === "1",
    [room],
  );
  // The class timer's end (ms), on the teacher so a learner who joins late sees it too.
  const timer = Number(attrs.timer) || null;

  // Teacher: the whole board and the page they are on. Learner: only the page the teacher is on.
  const initial = info.board?.doc ?? null;
  const [doc, setDoc] = useState(() => newestBoard(info.sessionId, initial));
  const [pageId, setPageId] = useState(doc?.pages[0].id ?? "");
  const [page, setPage] = useState<Page | null>(null);
  const [view, setView] = useState<Box | null>(null);
  const [cue, setCue] = useState<Cue | null>(null);
  const restore = useRef<(kept: BoardDoc) => void>(() => {});
  const saving = useBoardSave({
    id: teacherSide && tid ? info.sessionId : null,
    initial,
    onRestore: (kept) => restore.current(kept),
  });
  const { status, save, retry } = saving;
  // The stream handler outlives renders: it reads the latest state from here.
  const latest = useRef({ doc, pageId, open });
  useEffect(() => {
    latest.current = { doc, pageId, open };
  });
  // The number of the teacher's last change: sent with each change, and with the whole board.
  const seq = useRef(0);
  // Teacher: who added each learner item (they may take back only their own). Learner: the last
  // change number they have, null while they wait for the whole board.
  const authors = useRef(new Map<string, string>());
  const have = useRef<number | null>(null);
  // Learner: the page the numbered changes are for, as it is now.
  const seen = useRef<Page | null>(null);

  // What the teacher is doing right now: sent as it happens, shown on the learners' boards.
  const [feed] = useState(gestureFeed);
  const sendGesture = useLossy(GESTURE_TOPIC, (text, from) => {
    if (teacherSide || from.identity !== tid || !seen.current || have.current === null) return;
    const msg = parseMessage(gestureMessage, text);
    if (msg?.page === seen.current.id)
      feed.take(msg, { seq: have.current, items: seen.current.items });
  });
  const sender = useRef<ReturnType<typeof gestureSender> | null>(null);
  // A gesture just finished, for the change that comes with it to name.
  const finished = useRef<string | null>(null);
  useEffect(() => {
    const s = gestureSender(() => {
      const { doc: d, pageId: id, open: isOpen } = latest.current;
      const p = isOpen && d?.pages.find((q) => q.id === id);
      return p ? { id, seq: seq.current, items: p.items } : null;
    }, sendGesture);
    sender.current = s;
    return () => void s.end();
  }, [sendGesture]);
  const showGesture = useCallback(
    (gesture: Gesture | null) => {
      if (gesture) return sender.current?.show(gesture);
      const g = sender.current?.end();
      if (!g) return;
      finished.current = g;
      const { pageId: id } = latest.current;
      // Its change, if there is one, is made before this runs; otherwise learners drop it.
      queueMicrotask(() => {
        if (finished.current !== g) return;
        finished.current = null;
        sendGesture({ t: "off", g, page: id });
      });
    },
    [sendGesture],
  );
  const takeFinished = () => {
    const g = finished.current ?? undefined;
    finished.current = null;
    return g;
  };

  // The part of the board the teacher sees, for everyone to follow.
  const lastView = useRef<Box | null>(null);
  const sendView = useLossy(VIEW_TOPIC, (text, from) => {
    if (teacherSide || from.identity !== tid) return;
    const box = parseMessage(viewBox, text);
    if (box) setView(box);
  });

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
          next: picturesAfter(d, k),
          ends: takeFinished(),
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
      if (ops) send({ t: "ops", seq: seq.current, page: id, ...ops, ends: takeFinished() });
      else pageScene(next, id);
    },
    [save, send, pageScene],
  );
  useEffect(() => {
    restore.current = (kept) => {
      if (!kept.pages.some((p) => p.id === latest.current.pageId)) {
        latest.current.pageId = kept.pages[0].id;
        setPageId(kept.pages[0].id);
      }
      apply(kept);
    };
  }, [apply]);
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
      const { doc: now, pageId: at, open: isOpen } = latest.current;
      if (!teacherSide) {
        if (from.identity !== tid) return;
        if (msg.t === "scene") {
          // Another page, or changes were missed: what this page shows is up to date.
          if (have.current === null || seen.current?.id !== msg.page.id) feed.clear();
          have.current = msg.seq;
          seen.current = msg.page;
          setPage(msg.page);
          if (msg.ends) feed.end(msg.ends);
          msg.next?.forEach((id) => void (new Image().src = `/api/files/${id}`));
        } else if (msg.t === "ops") {
          const p = seen.current;
          if (have.current !== null && msg.seq === have.current + 1 && msg.page === p?.id) {
            have.current = msg.seq;
            seen.current = { ...p, items: applyOps(p.items, msg) };
            setPage(seen.current);
            if (msg.ends) feed.end(msg.ends);
          } else if (have.current !== null) {
            // A change went missing: wait for the whole board, asked for once.
            have.current = null;
            send({ t: "hello" }, [tid]);
          }
        } else if (msg.t === "cue" && msg.page === seen.current?.id) {
          setCue({ id: msg.id, playing: msg.playing, time: msg.time });
        }
        return;
      }
      if (from.identity === tid || !now || !isOpen) return;
      if (msg.t === "hello") {
        pageScene(now, at, [from.identity]);
        if (lastView.current) sendView(lastView.current);
        return;
      }
      if (msg.t !== "add" && msg.t !== "del") return;
      // What learners write goes to the page they saw it on, if it is still there.
      const target = now.pages.find((p) => p.id === msg.page);
      if (!target || !mayWrite(from.identity)) return;
      const items = learnerChange(target.items, msg, from.identity, authors.current);
      if (items)
        apply({
          ...now,
          pages: now.pages.map((p) => (p === target ? { ...p, items } : p)),
        });
    });
    return () => room.unregisterTextStreamHandler(TOPIC);
  }, [room, tid, teacherSide, send, apply, pageScene, mayWrite, feed, sendView]);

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
  const sendDot = useLossy(LASER_TOPIC, (text, from) => {
    const who = from.identity;
    if (who !== tid && !mayWrite(who)) return;
    const pts = parseMessage(laserTrail, text);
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
  const sendLaser = useCallback(
    (pts: Point[]) => {
      if (latest.current.open) sendDot(pts);
    },
    [sendDot],
  );
  const viewAgain = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const shareView = useCallback(
    (box: Box) => {
      lastView.current = box;
      clearTimeout(viewAgain.current);
      if (!latest.current.open) return;
      sendView(box);
      viewAgain.current = setTimeout(() => sendView(box), VIEW_AGAIN_MS);
    },
    [sendView],
  );
  useEffect(() => () => clearTimeout(viewAgain.current), []);
  // Opening the board brings everyone to where the teacher is now.
  useEffect(() => {
    if (teacherSide && open && lastView.current) shareView(lastView.current);
  }, [teacherSide, open, shareView]);

  // In class the teacher can add pages from a lesson plan; they join the end and open.
  const planPicker = usePlanPicker({
    sessionId: info.sessionId,
    doc: doc ?? emptyBoard(""),
    apply,
    goTo: goToPage,
  });
  // The class's board can be kept as a new lesson plan (from the download menu).
  const savePlan = useSaveToPlan(doc ?? emptyBoard(""), null);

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
      // Everyone follows what the teacher shows; who may write is set in the people panel.
      localParticipant.setAttributes({ board: "1" }).catch(() => {});
    } else localParticipant.setAttributes({ board: "" }).catch(() => {});
  };

  // A learner takes the page the teacher shows home as a PDF, from the room's ⋮ menu.
  const downloadPdf = () =>
    page &&
    boardPdf([page])
      .then((made) => {
        if (!made) return;
        const a = document.createElement("a");
        a.href = URL.createObjectURL(made.file);
        a.download = "board.pdf";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
      })
      .catch(() => {});

  const teacherName = teacher ? nameOf(teacher) : "";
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
            onGesture={showGesture}
            onLaser={sendLaser}
            laser={laser}
            timer={timer}
            onTimer={setTimer}
            onCue={(c: Cue) => send({ t: "cue", page: pageId, ...c })}
            className={shape}
          >
            <SaveNotes board={saving} />
            {(status === "error" || status === "kept") && (
              <p
                role={status === "error" ? "alert" : "status"}
                className={`flex min-h-11 items-center gap-2 rounded-[12px] border px-3 text-sm font-semibold shadow-[0_6px_18px_rgba(27,37,64,.12)] ${status === "error" ? "border-red-200 bg-red-50 text-red-700" : "border-hairline bg-white text-navy"}`}
              >
                {t(status === "error" ? "live.saveFailed" : "live.kept")}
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
          follow={view}
          gestures={feed}
          onLaser={write ? sendLaser : undefined}
          noExport
          laser={laser}
          timer={timer}
          cue={cue}
          trail={bar?.trail}
          barTo={bar?.to}
          lead={
            <>
              {bar?.lead}
              <p
                dir="auto"
                // A phone has no room for the page's name or the pill; the unlocked tools say it already.
                className="flex max-w-60 items-center gap-2 px-2 text-sm font-semibold @max-[40rem]:hidden"
              >
                <Files aria-hidden size={18} className="shrink-0" />
                <span className="truncate">{page.name}</span>
              </p>
              {write && (
                <p
                  title={t("live.youCanWrite")}
                  className="flex min-h-7 items-center gap-1.5 rounded-pill bg-teal-soft px-3 text-sm font-semibold whitespace-nowrap text-teal @max-[40rem]:hidden"
                >
                  <PencilLine aria-hidden size={14} />
                  {t("live.youCanWrite")}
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
              <div className={`flex gap-1 ${TOP_BAR}`}>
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

  return { available: !!tid, open, toggle, render, teacherName, downloadPdf };
}

export type BarSlots = {
  /** The element the board's bar goes into; null while it isn't there yet. */
  to?: HTMLElement | null;
  lead?: ReactNode;
  trail?: ReactNode;
};
