"use client";

import type { PDFDocumentLoadingTask, PDFDocumentProxy } from "pdfjs-dist";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { buttonClass } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import type { Locale } from "@/i18n/routing";
import { formatNumber } from "@/lib/format";
import { openPdf, renderPage } from "./pdf";
import { PDF_PAGE_WIDTH, pictureOf } from "./pictures";

/** A picked page: its shape, its small picture, and how to draw the big one. */
export type PdfPick = {
  name: string;
  w: number;
  h: number;
  preview?: string;
  make: () => Promise<Blob>;
};

/** Thumbnails for the first pages only: a whole book would take too long to draw. */
const MAX_THUMBS = 300;

/**
 * Pick pages of a PDF; the browser draws each picked page as an image for the board. The PDF stays
 * open for that after the dialog closes, until `release` is called.
 */
export function PdfDialog({
  file,
  onClose,
  onError,
  onAdd,
}: {
  file: File;
  onClose: () => void;
  onError: () => void;
  onAdd: (pages: PdfPick[], release: () => void) => void;
}) {
  const t = useTranslations("Board.pdf");
  const locale = useLocale() as Locale;
  const num = (v: number) => formatNumber(v, locale);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [thumbs, setThumbs] = useState<string[]>([]);
  const [picked, setPicked] = useState<number[]>([]);
  const [adding, setAdding] = useState(false);
  const task = useRef<PDFDocumentLoadingTask | null>(null);
  const handedOver = useRef(false);

  useEffect(() => {
    let stop = false;
    openPdf(file)
      .then(async (opened) => {
        task.current = opened;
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
      if (!handedOver.current) task.current?.destroy();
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
      const picks = await Promise.all(
        sorted.map(async (n) => {
          const { width: w, height: h } = (await doc.getPage(n)).getViewport({ scale: 1 });
          return {
            name: `${file.name.replace(/\.pdf$/i, "")} p${n}`,
            w,
            h,
            preview: thumbs[n - 1],
            make: async () => pictureOf(await renderPage(doc, n, PDF_PAGE_WIDTH)),
          };
        }),
      );
      handedOver.current = true;
      onAdd(picks, () => void task.current?.destroy());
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
