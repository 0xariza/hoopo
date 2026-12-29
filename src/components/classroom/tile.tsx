"use client";

import {
  VideoTrack,
  isTrackReference,
  useIsMuted,
  useConnectionQualityIndicator,
  useIsSpeaking,
  useParticipantAttributes,
  type TrackReferenceOrPlaceholder,
} from "@livekit/components-react";
import { ConnectionQuality, Track } from "livekit-client";
import {
  AudioLines,
  Hand,
  MicOff,
  SignalHigh,
  SignalLow,
  SignalMedium,
  SignalZero,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, type CSSProperties } from "react";
import { faceFit, videoFit } from "@/lib/video-grid";
import { avatarColor, useBoxSize } from "./hooks";

export const isTeacher = (p: { attributes?: Record<string, string> }) =>
  p.attributes?.role === "teacher";
/** Came in with the class's share link, with no account. */
export const isGuest = (p: { attributes?: Record<string, string> }) => p.attributes?.guest === "1";
export const nameOf = (p: { name?: string; identity: string }) => p.name || p.identity;

/**
 * One person on the stage: their video (or a coloured initial), a name tag with the microphone
 * state, the raised-hand badge and the "their turn" tag. Three small bars mark who is speaking.
 * The CSS variables --tile-top and --tile-bottom move a large tile's tags clear of bars over it,
 * and --tile-name caps the name's width. `videoStyle` zooms a shared screen.
 */
export function Tile({
  trackRef,
  size = "large",
  self = false,
  videoStyle,
  onVideoSize,
  fill = false,
  bare = false,
}: {
  trackRef: TrackReferenceOrPlaceholder;
  size?: "large" | "small" | "pip";
  self?: boolean;
  videoStyle?: CSSProperties;
  /** Told whenever the picture's own size changes (a shared window being resized). */
  onVideoSize?: (size: { width: number; height: number }) => void;
  /** Fill the tile even if that crops the camera, as Meet's phone grid does. */
  fill?: boolean;
  /** A shared screen whose name stands under it: no tag, no frame. */
  bare?: boolean;
}) {
  const t = useTranslations("Classroom");
  const p = trackRef.participant;
  const camMuted = useIsMuted(trackRef);
  const micMuted = useIsMuted({ participant: p, source: Track.Source.Microphone });
  const speaking = useIsSpeaking(p) && !micMuted;
  const { attributes } = useParticipantAttributes({ participant: p });
  const hand = attributes?.hand === "1";
  const turn = attributes?.turn === "1";
  // Everyone else's connection, so a silent learner can be told apart from a frozen one.
  const { quality } = useConnectionQualityIndicator({ participant: p });
  const lost = !self && quality === ConnectionQuality.Lost;
  const isShare = trackRef.source === Track.Source.ScreenShare;
  const showVideo = isTrackReference(trackRef) && !camMuted;
  const name = isShare
    ? t("stage.screen", { name: nameOf(p) })
    : self
      ? t("you")
      : isTeacher(p)
        ? `${nameOf(p)} · ${t("teacher")}`
        : isGuest(p)
          ? `${nameOf(p)} · ${t("guest")}`
          : nameOf(p);
  const small = size !== "large";
  // Only a weak or lost line is marked: a good one needs nothing on screen.
  const weak = !self && !isShare && (quality === ConnectionQuality.Poor || lost);
  const [box, boxSize] = useBoxSize<HTMLElement>();
  const [video, setVideo] = useState<{ width: number; height: number } | null>(null);
  // A screen is never cropped. A face in a strip is always filled, one floating over the board
  // unless its phone is upright; a big one fills only when the shapes match.
  const fit = isShare
    ? "contain"
    : fill || size === "small"
      ? "cover"
      : size === "pip"
        ? faceFit(video)
        : videoFit(boxSize, video);

  return (
    <figure
      ref={box}
      aria-label={name}
      className={`relative m-0 size-full overflow-hidden ${small ? "rounded-[16px]" : bare ? "" : "rounded-[20px]"} ${
        showVideo ? (bare ? "" : "bg-room-raised") : "border border-room-line bg-room-card"
      }`}
    >
      {showVideo ? (
        <VideoTrack
          trackRef={trackRef}
          style={videoStyle}
          onResize={(e) => {
            const v = e.currentTarget;
            const next = { width: v.videoWidth, height: v.videoHeight };
            setVideo(next);
            onVideoSize?.(next);
          }}
          className={`size-full ${fit === "cover" ? "object-cover" : "object-contain"} ${self && !isShare ? "-scale-x-100" : ""}`}
        />
      ) : (
        <span className="absolute inset-0 grid place-items-center">
          <span
            aria-hidden="true"
            className={`grid place-items-center rounded-full font-bold text-white ${small ? "size-11 text-lg" : "size-24 text-4xl"}`}
            style={{ background: avatarColor(p.identity) }}
          >
            {nameOf(p).slice(0, 1).toUpperCase()}
          </span>
        </span>
      )}

      {!isShare && hand ? (
        <span
          role="img"
          aria-label={t("stage.handUp")}
          className={`absolute grid place-items-center rounded-full bg-room-cinnamon text-room ${
            small ? "start-2.5 top-2.5 size-6" : "start-3 top-(--tile-top,.75rem) size-10"
          }`}
        >
          <Hand aria-hidden size={small ? 14 : 20} strokeWidth={2.25} />
        </span>
      ) : (
        !isShare &&
        turn && (
          <span
            className={`absolute start-2.5 inline-flex items-center gap-1.5 rounded-pill bg-room-teal-soft font-bold text-room-teal ${
              small
                ? "top-2.5 size-6 justify-center"
                : "top-(--tile-top,.625rem) h-7.5 px-2.5 text-[13px]"
            }`}
          >
            <AudioLines aria-hidden size={small ? 14 : 16} />
            {!small && t("stage.turn")}
          </span>
        )
      )}

      {!bare && (
        <figcaption
          // The left in both languages: the right corner is your own picture's.
          style={{ left: small ? 8 : 12 }}
          className={`absolute inline-flex items-center gap-1.5 rounded-full font-semibold ${
            turn ? "bg-room-teal text-room" : "bg-room/78 text-white"
          } ${
            small
              ? "bottom-2 max-w-[calc(100%-1rem)] px-2 text-xs"
              : "bottom-(--tile-bottom,.75rem) max-w-(--tile-name,calc(100%-1.5rem)) px-2.5 py-0.75 text-sm"
          }`}
        >
          {!isShare &&
            (micMuted ? (
              <MicOff
                role="img"
                aria-label={t("stage.micOff")}
                size={small ? 12 : 15}
                className="shrink-0 text-room-danger"
              />
            ) : (
              speaking && <TalkBars label={t("stage.speaking")} />
            ))}
          <span className="truncate">{name}</span>
          {weak && <QualityIcon quality={quality} small={small} />}
        </figcaption>
      )}

      {lost && (
        <span className="absolute inset-0 grid place-items-center bg-room/70 p-2 text-center text-sm font-bold text-room-ink">
          {t("stage.reconnecting")}
        </span>
      )}
    </figure>
  );
}

/** Three small bars in the name tag of who is speaking. */
function TalkBars({ label }: { label: string }) {
  return (
    <span role="img" aria-label={label} className="flex shrink-0 items-center gap-0.5">
      {["h-1.5", "h-3", "h-2"].map((h) => (
        <span key={h} className={`w-0.75 rounded-full bg-room-live ${h}`} />
      ))}
    </span>
  );
}

/** A small signal icon: teal when good, cinnamon when poor, red when lost. */
function QualityIcon({ quality, small }: { quality: ConnectionQuality; small: boolean }) {
  const t = useTranslations("Classroom.header.quality");
  const [Icon, label, tone] =
    quality === ConnectionQuality.Excellent
      ? [SignalHigh, t("excellent"), "text-room-teal"]
      : quality === ConnectionQuality.Good
        ? [SignalMedium, t("good"), "text-room-teal"]
        : quality === ConnectionQuality.Poor
          ? [SignalLow, t("poor"), "text-room-cinnamon"]
          : quality === ConnectionQuality.Lost
            ? [SignalZero, t("lost"), "text-room-danger"]
            : [SignalMedium, t("unknown"), "text-room-muted"];
  return (
    <Icon
      role="img"
      aria-label={label}
      size={small ? 12 : 16}
      strokeWidth={2.25}
      className={`shrink-0 ${tone}`}
    />
  );
}
