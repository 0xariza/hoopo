"use client";

import { RotateCcw, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cssTransform } from "@/lib/board/geometry";
import type { AudioItem, BoardItem, ImageItem } from "@/lib/board/scene";
import { keepSent } from "./pictures";

/** Sends one file; the file's id, or null when the server refuses it. A lost connection throws. */
export type SendFile = (
  file: Blob,
  name: string,
  onProgress: (share: number) => void,
  signal: AbortSignal,
) => Promise<string | null>;

/** A file for the board: its place there, and how to get its bytes (a PDF page is drawn first). */
export type NewFile = {
  item: ImageItem | AudioItem;
  name: string;
  /** What to show in its place meanwhile. */
  preview?: string;
  make: () => Promise<Blob>;
};
export type Upload = {
  item: ImageItem | AudioItem;
  pageId: string;
  preview?: string;
  /** The share sent (0 to 1), null while the file is made ready. */
  share: number | null;
  failed: boolean;
};
type Job = NewFile & {
  pageId: string;
  /** The items the page had when it was picked: what is drawn since stays over it. */
  known: ReadonlySet<string>;
  stop: AbortController;
  file?: Blob;
  /** The job is over: sent, or taken away. */
  over: () => void;
};

/** This many at a time: a PDF's pages fill the line, and the first ones still come early. */
const AT_ONCE = 3;
/** Tries after a lost connection, before the teacher is asked, and the wait before each. */
const RETRIES = 3;
const RETRY_MS = 1500;

/**
 * The files on their way to the board. They keep going while the teacher writes or turns pages;
 * `onDone` puts each on its page as soon as it is there.
 */
export function useUploads(
  send: SendFile | undefined,
  onDone: (pageId: string, item: BoardItem, known: ReadonlySet<string>) => void,
) {
  const [list, setList] = useState<Upload[]>([]);
  const jobs = useRef(new Map<string, Job>());
  const queue = useRef<string[]>([]);
  const running = useRef(0);
  const latest = useRef({ send, onDone });
  useEffect(() => {
    latest.current = { send, onDone };
  });

  const patch = useCallback(
    (id: string, change: Partial<Upload>) =>
      setList((l) => l.map((u) => (u.item.id === id ? { ...u, ...change } : u))),
    [],
  );
  const finish = useCallback((id: string) => {
    jobs.current.get(id)?.over();
    jobs.current.delete(id);
    setList((l) => l.filter((u) => u.item.id !== id));
  }, []);

  const run = useCallback(
    async (id: string, job: Job) => {
      const { signal } = job.stop;
      try {
        const file = (job.file ??= await job.make());
        let shown = 0;
        const progress = (share: number) => {
          // In steps of 5%: the board is drawn again for each.
          const step = Math.floor(share * 20) / 20;
          if (step !== shown) patch(id, { share: (shown = step) });
        };
        for (let tried = 0; !signal.aborted; tried++) {
          patch(id, { share: (shown = 0) });
          try {
            const fileId = await latest.current.send!(file, job.name, progress, signal);
            if (signal.aborted) return;
            if (!fileId) return patch(id, { failed: true });
            if (job.item.kind === "image") keepSent(fileId, file);
            latest.current.onDone(job.pageId, { ...job.item, fileId }, job.known);
            return finish(id);
          } catch (e) {
            if (tried >= RETRIES) throw e;
            await new Promise((done) => setTimeout(done, RETRY_MS * (tried + 1)));
          }
        }
      } catch {
        if (!signal.aborted) patch(id, { failed: true });
      }
    },
    [patch, finish],
  );
  const next = useCallback(() => {
    // Each line of work takes the next file until none is left.
    const work = async () => {
      running.current++;
      for (let id = queue.current.shift(); id; id = queue.current.shift()) {
        const job = jobs.current.get(id);
        if (job) await run(id, job);
      }
      running.current--;
    };
    const free = Math.min(AT_ONCE - running.current, queue.current.length);
    for (let k = 0; k < free; k++) void work();
  }, [run]);

  const actions = useMemo(
    () => ({
      /** `release` is called when all of them are over (the open PDF can go). */
      add(pageId: string, items: BoardItem[], files: NewFile[], release?: () => void) {
        const known = new Set(items.map((i) => i.id));
        let left = files.length;
        for (const f of files) {
          const over = () => {
            if (!--left) release?.();
          };
          jobs.current.set(f.item.id, { ...f, pageId, known, stop: new AbortController(), over });
          queue.current.push(f.item.id);
        }
        setList((l) => [
          ...l,
          ...files.map(({ item, preview }) => ({
            item,
            pageId,
            preview,
            share: null,
            failed: false,
          })),
        ]);
        next();
      },
      retry(id: string) {
        patch(id, { failed: false, share: null });
        queue.current.push(id);
        next();
      },
      cancel(id: string) {
        jobs.current.get(id)?.stop.abort();
        finish(id);
      },
    }),
    [next, patch, finish],
  );

  useEffect(() => {
    const all = jobs.current;
    return () => {
      all.forEach((job) => {
        job.stop.abort();
        job.over();
      });
      all.clear();
    };
  }, []);
  return { list, ...actions };
}

/** A file on its way, in its place on the board: what it is, how far it is, or that it failed. */
export function UploadCard({
  upload: { item, preview, share, failed },
  zoom,
  onRetry,
  onCancel,
}: {
  upload: Upload;
  zoom: number;
  onRetry: () => void;
  onCancel: () => void;
}) {
  const t = useTranslations("Board");
  const button =
    "grid size-9 shrink-0 cursor-pointer place-items-center rounded-full hover:bg-surface";
  return (
    <div
      className="absolute grid place-items-center overflow-visible rounded-md bg-white shadow-[0_6px_24px_rgba(27,37,64,.18)]"
      style={{
        left: item.x,
        top: item.y,
        width: item.w,
        height: item.h,
        transform: cssTransform(item),
      }}
    >
      {preview && (
        // eslint-disable-next-line @next/next/no-img-element -- drawn in the browser
        <img
          src={preview}
          alt=""
          draggable={false}
          className="absolute inset-0 size-full rounded-md opacity-45"
        />
      )}
      {/* The same size on screen at any zoom. */}
      <div
        data-ui
        dir="auto"
        className="relative flex w-52 cursor-default items-center gap-1 rounded-[14px] border border-hairline bg-white py-1.5 ps-3 pe-1.5 text-navy shadow-[0_6px_18px_rgba(27,37,64,.16)]"
        style={{ transform: `scale(${1 / (zoom * (item.sc ?? 1))})` }}
      >
        <div className="min-w-0 flex-1">
          <p role="status" className={`text-xs font-semibold ${failed ? "text-red-700" : ""}`}>
            {failed
              ? t("upload.failed")
              : share === null
                ? t("upload.preparing")
                : t("upload.sending", { value: share })}
          </p>
          {!failed && (
            <div
              role="progressbar"
              aria-label={t("upload.label")}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={share === null ? undefined : Math.round(share * 100)}
              className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface"
            >
              <div
                className={`h-full rounded-full bg-teal transition-[width] duration-300 ${share === null || share === 1 ? "animate-pulse" : ""}`}
                style={{ width: `${Math.max(4, (share ?? 0) * 100)}%` }}
              />
            </div>
          )}
        </div>
        {failed && (
          <button
            type="button"
            aria-label={t("retry")}
            title={t("retry")}
            onClick={onRetry}
            className={`${button} text-teal`}
          >
            <RotateCcw aria-hidden size={16} />
          </button>
        )}
        <button
          type="button"
          aria-label={t("upload.cancel")}
          title={t("upload.cancel")}
          onClick={onCancel}
          className={button}
        >
          <X aria-hidden size={16} />
        </button>
      </div>
    </div>
  );
}
