"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { BoardDoc } from "@/lib/board/scene";
import { saveBoardAction } from "@/server/boards/actions";

export type SaveStatus = "idle" | "saving" | "saved" | "error";

/** Changes made close together are saved as one: the whole board goes up once per pause. */
const SAVE_DELAY = 1500;
/** But a teacher writing without a pause still gets a save at least this often. */
const MAX_WAIT = 10_000;

/**
 * Saves the teacher's board (a session's, or a lesson plan's) shortly after the changes stop (and at least every MAX_WAIT while
 * they don't), one save at a time, always the newest board. It saves at once when the page is
 * hidden or left (a phone switching apps), and the browser asks before closing or reloading while
 * a change is not saved yet. A failed save stays waiting: the next change or `retry` sends it again.
 */
export function useBoardSave(
  /** The session's id, or the lesson plan's with `savePlanAction`. */
  id: string,
  action: (id: string, doc: BoardDoc) => Promise<{ ok: boolean }> = saveBoardAction,
) {
  const [status, setStatus] = useState<SaveStatus>("idle");
  const waiting = useRef<BoardDoc | null>(null);
  const running = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // When the oldest change not yet sent was made.
  const since = useRef<number | null>(null);

  const run = useCallback(async () => {
    clearTimeout(timer.current);
    since.current = null;
    if (running.current) return;
    running.current = true;
    let failed = false;
    while (waiting.current) {
      const doc = waiting.current;
      waiting.current = null;
      setStatus("saving");
      const result = await action(id, doc).catch(() => null);
      if (!result?.ok) {
        // Keep it (unless a newer board is already waiting) and stop until the next try.
        waiting.current ??= doc;
        failed = true;
        break;
      }
    }
    running.current = false;
    setStatus(failed ? "error" : "saved");
  }, [id, action]);

  const save = useCallback(
    (doc: BoardDoc) => {
      waiting.current = doc;
      setStatus((s) => (s === "error" ? s : "saving"));
      since.current ??= Date.now();
      const left = MAX_WAIT - (Date.now() - since.current);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void run(), Math.max(0, Math.min(SAVE_DELAY, left)));
    },
    [run],
  );
  const retry = useCallback(() => void run(), [run]);

  useEffect(() => {
    const ask = (e: BeforeUnloadEvent) => {
      if (running.current || waiting.current) e.preventDefault();
    };
    const flush = () => {
      if (waiting.current) void run();
    };
    const hidden = () => {
      if (document.visibilityState === "hidden") flush();
    };
    addEventListener("beforeunload", ask);
    addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      clearTimeout(timer.current);
      removeEventListener("beforeunload", ask);
      removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [run]);
  return { status, save, retry };
}

/** Uploads one page image for the session's board (or the plan's); the file id, or null. */
export function boardUploader(id: string, target: "session" | "plan" = "session") {
  return async (image: Blob, name: string) => {
    const form = new FormData();
    form.append("id", id);
    form.append("target", target);
    form.append("file", new File([image], name, { type: image.type }));
    const result = await fetch("/api/board-files", { method: "POST", body: form })
      .then((r) => r.json() as Promise<{ ok: boolean; fileId?: string }>)
      .catch(() => null);
    return result?.ok ? (result.fileId ?? null) : null;
  };
}
