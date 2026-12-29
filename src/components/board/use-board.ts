"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { compareDraft, stamp, versionOf, type Draft } from "@/lib/board/draft";
import type { BoardDoc } from "@/lib/board/scene";
import { sendInParts } from "@/lib/board/send";
import { saveBoardAction } from "@/server/boards/actions";
import type { PartResult } from "@/server/boards/upload";
import { dropDraft, readDraft, writeDraft } from "./device-copy";
import type { SendFile } from "./uploads";

/** kept: not on the server yet, but safe on this device and tried again by itself. */
export type SaveStatus = "idle" | "saving" | "saved" | "kept" | "error";

/** Changes made close together are saved as one: the whole board goes up once per pause. */
const SAVE_DELAY = 1500;
/** But a teacher writing without a pause still gets a save at least this often. */
const MAX_WAIT = 10_000;
/** A change is on this device this soon after it is made. */
const KEEP_DELAY = 400;
/** After a save that didn't get through: the first wait, doubled each time up to the last. */
const RETRY_FIRST = 3000;
const RETRY_LAST = 30_000;

// The newest board of each session or plan written on in this tab: what the page was opened with
// is older when the teacher comes back to the class after a lost connection.
const written = new Map<string, Draft>();
const writtenSince = (id: string, server: BoardDoc | null) => {
  const mine = written.get(id);
  return mine && compareDraft(mine, server) !== "ask" ? mine : null;
};
/** The board to open: the server's, or this tab's own when that one is newer. */
export const newestBoard = (id: string, server: BoardDoc | null) =>
  writtenSince(id, server)?.doc ?? server;

/**
 * Saves the teacher's board (a session's, or a lesson plan's) shortly after the changes stop (and
 * at least every MAX_WAIT while they don't), one save at a time, always the newest board. It saves
 * at once when the page is hidden or left (a phone switching apps), and the browser asks before
 * closing or reloading while a change is not saved yet.
 *
 * Until the server has them, the changes are also kept on this device. A save that doesn't get
 * through is tried again by itself, and at once when the connection is back; when the browser was
 * closed before that, the writing comes back the next time the board opens here.
 */
export function useBoardSave({
  id,
  initial,
  action = saveBoardAction,
  onRestore,
}: {
  /** The session's id, or the lesson plan's with `savePlanAction`; null saves nothing (a learner). */
  id: string | null;
  /** The board the server had when the page opened. */
  initial: BoardDoc | null;
  action?: (id: string, doc: BoardDoc) => Promise<{ ok: boolean }>;
  /** Shows writing found on this device as the teacher's change (it is saved like one). */
  onRestore: (doc: BoardDoc) => void;
}) {
  const [status, setStatus] = useState<SaveStatus>("idle");
  /** Writing found here, while the board was changed elsewhere since: the teacher picks one. */
  const [found, setFound] = useState<Draft | null>(null);
  const [restored, setRestored] = useState(false);
  /** Saves that didn't get through, one after another; each one waits longer for the next. */
  const [lost, setLost] = useState(0);
  const waiting = useRef<BoardDoc | null>(null);
  const running = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // When the oldest change not yet sent was made.
  const since = useRef<number | null>(null);
  const keeping = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // The device's older writing is looked at, and any question about it answered: until then
  // nothing may be written over it.
  const looked = useRef(false);
  const latest = useRef({ initial, onRestore });
  useEffect(() => {
    latest.current = { initial, onRestore };
  });

  /** Puts what the server doesn't have on this device now; whether that worked. */
  const keep = useCallback(async () => {
    clearTimeout(keeping.current);
    keeping.current = undefined;
    const draft = id && written.get(id);
    // Nothing the server doesn't have, or older writing is still in its place.
    if (!draft || !(waiting.current || running.current) || !looked.current) return false;
    return writeDraft(id, draft).then(
      () => true,
      () => false,
    );
  }, [id]);

  const run = useCallback(async () => {
    clearTimeout(timer.current);
    since.current = null;
    if (!id || running.current) return;
    running.current = true;
    let failed: "lost" | "refused" | null = null;
    while (waiting.current && !failed) {
      const doc = waiting.current;
      waiting.current = null;
      // A try nobody asked for doesn't take the notice away and bring it back.
      setStatus((s) => (s === "error" || s === "kept" ? s : "saving"));
      const known = written.get(id)?.known;
      if (doc.rev && !known?.includes(doc.rev)) known?.push(doc.rev);
      const result = await action(id, doc).catch(() => null);
      if (result?.ok) {
        setLost(0);
        if (looked.current) void dropDraft(id, doc.rev).catch(() => {});
      } else {
        // Keep it, unless a newer board is already waiting.
        waiting.current ??= doc;
        failed = result ? "refused" : "lost";
      }
    }
    const safe = !!failed && (await keep());
    running.current = false;
    if (!failed) return setStatus("saved");
    setStatus(safe && failed === "lost" ? "kept" : "error");
    // The server's own "no" stays a "no"; a lost connection comes back.
    setLost((n) => (failed === "lost" ? n + 1 : 0));
  }, [id, action, keep]);
  useEffect(() => {
    if (!lost) return;
    const wait = Math.min(RETRY_LAST, RETRY_FIRST * 2 ** (lost - 1));
    const again = setTimeout(() => void run(), wait);
    return () => clearTimeout(again);
  }, [lost, run]);

  const save = useCallback(
    (next: BoardDoc) => {
      if (!id) return;
      const doc = stamp(next);
      const known = writtenSince(id, latest.current.initial)?.known ?? [
        versionOf(latest.current.initial),
      ];
      written.set(id, { doc, known, at: Date.now() });
      waiting.current = doc;
      setStatus((s) => (s === "error" || s === "kept" ? s : "saving"));
      keeping.current ??= setTimeout(() => void keep(), KEEP_DELAY);
      since.current ??= Date.now();
      const left = MAX_WAIT - (Date.now() - since.current);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void run(), Math.max(0, Math.min(SAVE_DELAY, left)));
    },
    [id, run, keep],
  );
  const retry = useCallback(() => {
    setStatus("saving");
    void run();
  }, [run]);

  // Writing left on this device from before: brought back, or asked about.
  useEffect(() => {
    if (!id || looked.current) return;
    let gone = false;
    const look = async () => {
      const draft = await readDraft(id).catch(() => undefined);
      if (gone) return;
      const server = latest.current.initial;
      const open = written.get(id);
      const what = draft && compareDraft(draft, server);
      if (!draft || what === "saved") {
        looked.current = true;
        if (draft) void dropDraft(id, draft.doc.rev).catch(() => {});
      } else if (open?.doc.rev === draft.doc.rev) {
        // Already on the screen (the teacher came back to the class): it only has to be saved.
        looked.current = true;
        waiting.current ??= draft.doc;
        void run();
      } else if (what === "newer" && !waiting.current) {
        looked.current = true;
        written.set(id, draft);
        latest.current.onRestore(draft.doc);
        setRestored(true);
      } else setFound(draft);
    };
    void look();
    return () => {
      gone = true;
    };
  }, [id, run]);
  /** The teacher's answer about `found`: this device's writing, or the board as it is. */
  const choose = (mine: boolean) => {
    if (!id || !found) return;
    looked.current = true;
    setFound(null);
    if (mine) onRestore(found.doc);
    else if (waiting.current) void keep();
    else void dropDraft(id).catch(() => {});
  };
  const closeRestored = useCallback(() => setRestored(false), []);

  useEffect(() => {
    const ask = (e: BeforeUnloadEvent) => {
      if (running.current || waiting.current) e.preventDefault();
    };
    const flush = () => {
      if (!waiting.current) return;
      void keep();
      void run();
    };
    const hidden = () => {
      if (document.visibilityState === "hidden") flush();
    };
    addEventListener("beforeunload", ask);
    addEventListener("pagehide", flush);
    addEventListener("online", flush);
    document.addEventListener("visibilitychange", hidden);
    // Back on a page that was only hidden, with a change still waiting.
    flush();
    return () => {
      // Leaving for another page of the app: the last change goes now.
      flush();
      removeEventListener("beforeunload", ask);
      removeEventListener("pagehide", flush);
      removeEventListener("online", flush);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [run, keep]);
  return { status, save, retry, found, choose, restored, closeRestored };
}

/** A piece of a file that takes longer than this is lost: the line went silent. */
const PART_TIMEOUT_MS = 15_000;

/** Uploads files for the session's board (or the plan's), piece by piece. */
export function boardUploader(targetId: string, target: "session" | "plan" = "session"): SendFile {
  return (fileId, file, name, onProgress, signal) => {
    const about = { target, targetId, fileId, name, type: file.type, size: String(file.size) };
    const send = async (from: number, to: number) => {
      const stop = new AbortController();
      const abort = () => stop.abort();
      const timer = setTimeout(abort, PART_TIMEOUT_MS);
      signal.addEventListener("abort", abort);
      try {
        const query = new URLSearchParams({ ...about, from: String(from) });
        const response = await fetch(`/api/board-files?${query}`, {
          method: "POST",
          headers: { "Content-Type": "application/octet-stream" },
          body: file.slice(from, to),
          signal: stop.signal,
        });
        // The route's own "no" is final; anything else (a restart, a proxy's error) is no JSON,
        // throws here and may pass.
        const result = (await response.json()) as PartResult;
        return result.ok ? result.received : null;
      } finally {
        clearTimeout(timer);
        signal.removeEventListener("abort", abort);
      }
    };
    return sendInParts(file.size, send, onProgress, signal);
  };
}
