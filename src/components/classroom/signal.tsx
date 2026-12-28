"use client";

import { useConnectionQualityIndicator, useLocalParticipant } from "@livekit/components-react";
import { ConnectionQuality } from "livekit-client";
import { AudioLines, SignalHigh, SignalLow, SignalZero, Video } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

/**
 * Your own connection, at the start of the room's bar (design: canvas “Hoopo — Live class”): a
 * green icon alone while it is good, cinnamon with "Weak", red with "Lost". A press shows what it
 * means and offers audio only.
 */
export function SignalButton({
  audioOnly,
  onAudioOnly,
  up = false,
}: {
  audioOnly: boolean;
  /** Turns audio-only mode on (true) or off. */
  onAudioOnly: (on: boolean) => void;
  /** Opens upwards (at the bottom of the video view). */
  up?: boolean;
}) {
  const t = useTranslations("Classroom");
  const { localParticipant } = useLocalParticipant();
  const { quality } = useConnectionQualityIndicator({ participant: localParticipant });
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const poor = quality === ConnectionQuality.Poor;
  const lost = quality === ConnectionQuality.Lost;
  const Icon = lost ? SignalZero : poor ? SignalLow : SignalHigh;
  const label =
    quality === ConnectionQuality.Excellent
      ? t("header.quality.excellent")
      : quality === ConnectionQuality.Good
        ? t("header.quality.good")
        : poor
          ? t("header.quality.poor")
          : lost
            ? t("header.quality.lost")
            : t("header.quality.unknown");
  const tone = lost ? "text-room-danger" : poor ? "text-room-cinnamon" : "text-room-live";

  return (
    <div ref={root} className="relative shrink-0">
      <button
        type="button"
        aria-label={`${label} · ${t("header.details")}`}
        aria-expanded={open}
        title={label}
        onClick={() => setOpen(!open)}
        className={`flex min-h-12 min-w-12 items-center justify-center gap-1 rounded-[12px] px-2 text-sm font-bold hover:bg-white/12 md:min-h-10 md:min-w-10 ${tone}`}
      >
        <Icon aria-hidden size={20} />
        {(poor || lost) && <span>{lost ? t("header.short.lost") : t("header.short.poor")}</span>}
      </button>
      {open && (
        <div
          className={`absolute start-0 ${up ? "bottom-full mb-2" : "top-full mt-2"} z-40 w-64 rounded-[14px] border border-hairline bg-white p-1.5 text-navy shadow-[0_12px_32px_rgba(27,37,64,.18)]`}
        >
          <p
            role="status"
            className="flex min-h-11 items-center gap-2.5 px-2.5 text-sm font-semibold"
          >
            <Icon aria-hidden size={18} />
            {label}
          </p>
          <button
            type="button"
            aria-pressed={audioOnly}
            onClick={() => {
              setOpen(false);
              onAudioOnly(!audioOnly);
            }}
            className="flex min-h-11! w-full items-center gap-2.5 rounded-lg px-2.5 text-start text-sm hover:bg-surface"
          >
            {audioOnly ? <Video aria-hidden size={18} /> : <AudioLines aria-hidden size={18} />}
            {audioOnly ? t("controls.showVideo") : t("controls.audioOnly")}
          </button>
        </div>
      )}
    </div>
  );
}
