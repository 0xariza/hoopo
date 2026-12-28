"use client";

import type { TrackReferenceOrPlaceholder } from "@livekit/components-react";
import { Maximize, Minimize, Minus, Plus, ScreenShare } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { clampPan, clampZoom, pictureSize } from "@/lib/video-grid";
import { useBoxSize } from "./hooks";
import { Tile, nameOf } from "./tile";

const STEP = 0.5;

/**
 * A shared screen you can zoom (buttons, or pinch on a phone), drag around once zoomed, and open
 * full screen. Zoom is yours alone: nobody else's view changes. Whose screen it is and the zoom
 * stand under the picture, never over it; with `side` (a phone held sideways) the zoom is beside it.
 */
export function ShareView({
  trackRef,
  below,
  side = false,
}: {
  trackRef: TrackReferenceOrPlaceholder;
  /** Actions in the row under the picture (stop sharing, take the permission back). */
  below?: ReactNode;
  side?: boolean;
}) {
  const t = useTranslations("Classroom.stage");
  const box = useRef<HTMLDivElement | null>(null);
  // Full screen takes the picture and the row under it.
  const outer = useRef<HTMLDivElement | null>(null);
  const [setBox, boxSize] = useBoxSize<HTMLDivElement>();
  const ref = useCallback(
    (node: HTMLDivElement | null) => {
      box.current = node;
      setBox(node);
    },
    [setBox],
  );
  // The shared window's own size: it may not match the box, and it changes when it is resized.
  const [video, setVideo] = useState<{ width: number; height: number } | null>(null);
  const [view, setView] = useState({ zoom: 1, x: 0, y: 0 });
  const [full, setFull] = useState(false);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; zoom: number } | null>(null);
  // Clamped when drawn too, so a resize (full screen, a new window size) never shows an empty edge.
  const { zoom } = view;
  const pan = clampPan(view, zoom, boxSize, video);

  // The picture's own edges inside the box, to round its corners rather than the bars'.
  const pic = pictureSize(boxSize, video);
  const barX = Math.max(0, (boxSize.width - pic.width * zoom) / 2);
  const barY = Math.max(0, (boxSize.height - pic.height * zoom) / 2);
  // At its normal size the box hugs the picture, so the row stands right under it.
  const hug = !side && zoom === 1 && !!video?.width && !!video.height;

  const setZoom = (z: number) =>
    setView((v) => {
      const next = clampZoom(z);
      return { zoom: next, ...clampPan(v, next, boxSize, video) };
    });

  useEffect(() => {
    const on = () => setFull(document.fullscreenElement === outer.current);
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);

  // Trackpad pinch and Ctrl + wheel zoom; a plain wheel moves a zoomed picture. Not passive, so the
  // page doesn't zoom or scroll underneath.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const on = (e: WheelEvent) => {
      e.preventDefault();
      setView((v) => {
        if (e.ctrlKey || e.metaKey) {
          const zoom = clampZoom(v.zoom * Math.exp(-e.deltaY / 200));
          return { zoom, ...clampPan(v, zoom, boxSize, video) };
        }
        return {
          ...v,
          ...clampPan({ x: v.x - e.deltaX, y: v.y - e.deltaY }, v.zoom, boxSize, video),
        };
      });
    };
    el.addEventListener("wheel", on, { passive: false });
    return () => el.removeEventListener("wheel", on);
  }, [boxSize, video]);

  const button =
    "grid size-10 place-items-center rounded-full text-room-ink hover:bg-room-line disabled:opacity-40";
  return (
    <div
      ref={outer}
      className={`flex size-full justify-center gap-3 bg-room ${side ? "items-center" : "flex-col"}`}
    >
      <div
        ref={ref}
        style={hug ? { aspectRatio: video.width / video.height } : undefined}
        className={`relative min-h-0 min-w-0 touch-none overflow-hidden ${side ? "h-full" : "w-full"} ${hug ? "" : "flex-1"} ${zoom > 1 ? "cursor-grab active:cursor-grabbing" : ""}`}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        }}
        onPointerMove={(e) => {
          const prev = pointers.current.get(e.pointerId);
          if (!prev) return;
          pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          const [a, b] = [...pointers.current.values()];
          if (b) {
            const dist = Math.hypot(a.x - b.x, a.y - b.y);
            pinch.current ??= { dist, zoom };
            setZoom((pinch.current.zoom * dist) / pinch.current.dist);
          } else if (zoom > 1) {
            setView({
              zoom,
              ...clampPan(
                { x: pan.x + e.clientX - prev.x, y: pan.y + e.clientY - prev.y },
                zoom,
                boxSize,
                video,
              ),
            });
          }
        }}
        onPointerUp={(e) => {
          pointers.current.delete(e.pointerId);
          pinch.current = null;
        }}
        onPointerCancel={(e) => {
          pointers.current.delete(e.pointerId);
          pinch.current = null;
        }}
      >
        <div
          className="absolute inset-0"
          style={{ clipPath: `inset(${barY}px ${barX}px round var(--share-round, 20px))` }}
        >
          <Tile
            trackRef={trackRef}
            bare
            onVideoSize={setVideo}
            videoStyle={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}
          />
        </div>
      </div>
      {/* Design: canvas “Hoopo — Video call mode”, screen share. */}
      <div
        className={`flex shrink-0 items-center gap-2 ${
          side
            ? "max-w-28 flex-col justify-center text-center"
            : "flex-wrap justify-between px-4 md:grid md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] md:px-2"
        }`}
      >
        {!side && (
          <p className="flex min-w-0 items-center gap-2 text-sm font-semibold text-room-ink/85">
            <ScreenShare aria-hidden size={18} className="shrink-0" />
            <span className="truncate">
              {trackRef.participant.isLocal
                ? t("sharedToAll")
                : t("screen", { name: nameOf(trackRef.participant) })}
            </span>
          </p>
        )}
        <div
          role="toolbar"
          aria-label={t("zoom")}
          className={`flex w-fit items-center gap-1 rounded-full bg-room-card p-1 ${side ? "flex-col-reverse" : ""} ${document.fullscreenEnabled ? "" : "[@media(pointer:coarse)]:hidden"}`}
        >
          {/* Touch screens pinch instead. */}
          <div
            className={`flex items-center gap-1 [@media(pointer:coarse)]:hidden ${side ? "flex-col-reverse" : ""}`}
          >
            <button
              type="button"
              aria-label={t("zoomOut")}
              title={t("zoomOut")}
              disabled={zoom <= 1}
              onClick={() => setZoom(zoom - STEP)}
              className={button}
            >
              <Minus aria-hidden size={20} />
            </button>
            <button
              type="button"
              aria-label={t("zoomReset")}
              title={t("zoomReset")}
              onClick={() => setView({ zoom: 1, x: 0, y: 0 })}
              className="h-10 min-w-12 rounded-full px-1 text-sm font-bold tabular-nums text-room-ink hover:bg-room-line"
            >
              {t("zoomLevel", { level: zoom })}
            </button>
            <button
              type="button"
              aria-label={t("zoomIn")}
              title={t("zoomIn")}
              disabled={zoom >= clampZoom(Infinity)}
              onClick={() => setZoom(zoom + STEP)}
              className={button}
            >
              <Plus aria-hidden size={20} />
            </button>
          </div>
          {/* iPhones can't put a page element in full screen; the button only shows where it works. */}
          {document.fullscreenEnabled && (
            <button
              type="button"
              aria-label={full ? t("exitFullscreen") : t("fullscreen")}
              title={full ? t("exitFullscreen") : t("fullscreen")}
              onClick={() =>
                full
                  ? document.exitFullscreen()
                  : outer.current?.requestFullscreen().catch(() => {})
              }
              className={button}
            >
              {full ? <Minimize aria-hidden size={20} /> : <Maximize aria-hidden size={20} />}
            </button>
          )}
        </div>
        {below && (
          <div
            className={`flex flex-wrap items-center gap-2 ${side ? "justify-center" : "md:justify-end"}`}
          >
            {below}
          </div>
        )}
      </div>
    </div>
  );
}
