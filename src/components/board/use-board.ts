"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Scene } from "@/lib/board/scene";
import { saveBoardAction, uploadBoardImageAction } from "@/server/boards/actions";

export type SaveStatus = "idle" | "saving" | "saved" | "error";

/**
 * Saves the teacher's board at once after each change, one save at a time: changes made while a
 * save runs are saved together right after it (only the newest board). No delay, because a save
 * started after the page is left never runs; and the browser asks before closing or reloading
 * while a save is still running.
 */
export function useBoardSave(sessionId: string) {
  const [status, setStatus] = useState<SaveStatus>("idle");
  const waiting = useRef<Scene | null>(null);
  const running = useRef(false);

  const run = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    let failed = false;
    while (waiting.current) {
      const scene = waiting.current;
      waiting.current = null;
      setStatus("saving");
      const result = await saveBoardAction(sessionId, scene).catch(() => null);
      failed = !result?.ok;
    }
    running.current = false;
    setStatus(failed ? "error" : "saved");
  }, [sessionId]);

  const save = useCallback(
    (scene: Scene) => {
      waiting.current = scene;
      void run();
    },
    [run],
  );

  useEffect(() => {
    const ask = (e: BeforeUnloadEvent) => {
      if (running.current || waiting.current) e.preventDefault();
    };
    addEventListener("beforeunload", ask);
    return () => removeEventListener("beforeunload", ask);
  }, []);
  return { status, save };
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
