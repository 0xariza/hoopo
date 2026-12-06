"use client";

import type { PDFDocumentLoadingTask, PDFDocumentProxy } from "pdfjs-dist";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { buttonClass } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import type { Locale } from "@/i18n/routing";
import { formatNumber } from "@/lib/format";
import { canvasBlob, openPdf, renderPage } from "./pdf";

export type PageImage = { blob: Blob; name: string; w: number; h: number };

/** Thumbnails for the first pages only: a whole book would take too long to draw. */
const MAX_THUMBS = 300;

/** Pick pages of a PDF; the browser draws each picked page as an image for the board. */
export function PdfDialog({
  file,
  onClose,
  onError,
  onAdd,
}: {
  file: File;
  onClose: () => void;
  onError: () => void;
  onAdd: (pages: PageImage[]) => Promise<void>;
}) {
  const t = useTranslations("Board.pdf");
  const locale = useLocale() as Locale;
  const num = (v: number) => formatNumber(v, locale);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [thumbs, setThumbs] = useState<string[]>([]);
  const [picked, setPicked] = useState<number[]>([]);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    let stop = false;
    let task: PDFDocumentLoadingTask | null = null;
    openPdf(file)
      .then(async (opened) => {
        task = opened;
        if (stop) return opened.destroy();
        const d = await opened.promise;
        if (stop) return;
        setDoc(d);
        for (let n = 1; n <= Math.min(d.numPages, MAX_THUMBS) && !stop; n++) {
          const url = (await renderPage(d, n, 160)).toDataURL("image/jpeg", 0.7);
          if (!stop) setThumbs((list) => [...list, url]);
        }
      })
      .catch(() => {
        if (!stop) {
          onError();
          onClose();
        }
      });
    return () => {
      stop = true;
      task?.destroy();
    };
    // Opened once per file; the callbacks don't change what is drawn.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);

  const pages = doc ? Math.min(doc.numPages, MAX_THUMBS) : 0;
  const sorted = [...picked].sort((a, b) => a - b);

  const add = async () => {
    if (!doc || !sorted.length) return;
    setAdding(true);
    try {
      const images = await Promise.all(
        sorted.map(async (n) => {
          const canvas = await renderPage(doc, n, 1400);
          return {
            blob: await canvasBlob(canvas),
            name: `${file.name.replace(/\.pdf$/i, "")} p${n}.jpg`,
            w: canvas.width,
            h: canvas.height,
          };
        }),
      );
      await onAdd(images);
    } catch {
      onError();
      onClose();
    }
  };

  return (
    <Modal
      title={t("title", { name: file.name })}
      description={t("body")}
      closeLabel={t("cancel")}
      onClose={onClose}
    >
      {!doc ? (
        <p role="status" className="text-sm">
          {t("opening")}
        </p>
      ) : (
        <ul className="grid max-h-[55dvh] grid-cols-3 gap-3 overflow-y-auto p-1 sm:grid-cols-4">
          {Array.from({ length: pages }, (_, k) => k + 1).map((n) => {
            const on = picked.includes(n);
            return (
              <li key={n}>
                <button
                  type="button"
                  aria-pressed={on}
                  onClick={() => setPicked(on ? picked.filter((p) => p !== n) : [...picked, n])}
                  className={`flex w-full flex-col items-center gap-1 rounded-xl border-2 p-1.5 text-xs text-navy ${on ? "border-cinnamon bg-cinnamon-soft" : "border-hairline bg-white"}`}
                >
                  {thumbs[n - 1] ? (
                    // eslint-disable-next-line @next/next/no-img-element -- drawn in the browser, never uploaded
                    <img
                      src={thumbs[n - 1]}
                      alt=""
                      className="aspect-[3/4] w-full object-contain"
                    />
                  ) : (
                    <span className="aspect-[3/4] w-full rounded bg-surface" />
                  )}
                  {t("page", { n: num(n) })}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <div className="flex flex-wrap items-center justify-end gap-3">
        <span className="me-auto text-sm" aria-live="polite">
          {sorted.length
            ? t("picked", {
                pages: new Intl.ListFormat(locale, { style: "narrow", type: "unit" }).format(
                  sorted.map(num),
                ),
              })
            : t("none")}
        </span>
        <button type="button" onClick={onClose} className={buttonClass("quiet")}>
          {t("cancel")}
        </button>
        <button
          type="button"
          onClick={add}
          disabled={!sorted.length || adding}
          className={buttonClass("primary")}
        >
          {adding ? t("adding") : t("add", { count: sorted.length })}
        </button>
      </div>
    </Modal>
  );
}
