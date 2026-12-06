"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Scene } from "@/lib/board/scene";
import { saveBoardAction, uploadBoardImageAction } from "@/server/boards/actions";

export type SaveStatus = "idle" | "saving" | "saved" | "error";

/** Changes made close together are saved as one: the whole board goes up once per pause. */
const SAVE_DELAY = 1500;

/**
 * Saves the teacher's board shortly after the changes stop, one save at a time, always the newest
 * board. It saves at once when the page is hidden or left (a phone switching apps), and the
 * browser asks before closing or reloading while a change is not saved yet. A failed save stays
 * waiting: the next change or `retry` sends it again.
 */
export function useBoardSave(sessionId: string) {
  const [status, setStatus] = useState<SaveStatus>("idle");
  const waiting = useRef<Scene | null>(null);
  const running = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const run = useCallback(async () => {
    clearTimeout(timer.current);
    if (running.current) return;
    running.current = true;
    let failed = false;
    while (waiting.current) {
      const scene = waiting.current;
      waiting.current = null;
      setStatus("saving");
      const result = await saveBoardAction(sessionId, scene).catch(() => null);
      if (!result?.ok) {
        // Keep it (unless a newer board is already waiting) and stop until the next try.
        waiting.current ??= scene;
        failed = true;
        break;
      }
    }
    running.current = false;
    setStatus(failed ? "error" : "saved");
  }, [sessionId]);

  const save = useCallback(
    (scene: Scene) => {
      waiting.current = scene;
      setStatus((s) => (s === "error" ? s : "saving"));
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void run(), SAVE_DELAY);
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

/** Uploads one page image for the session's board; the file id, or null when it failed. */
export function boardUploader(sessionId: string) {
  return async (image: Blob, name: string) => {
    const form = new FormData();
    form.append("file", new File([image], name, { type: image.type }));
    const result = await uploadBoardImageAction(sessionId, form).catch(() => null);
    return result?.ok ? result.fileId : null;
  };
}
