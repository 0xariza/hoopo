"use client";

import { useTrackToggle } from "@livekit/components-react";
import { Track } from "livekit-client";
import { ChevronDown, Mic, MicOff, Video, VideoOff, type LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { IconTip } from "@/components/ui/icon-tip";

/*
 * The live room's own controls at the end of the board's navy bar (the Board layout; design:
 * canvas “Hoopo — Whiteboard”, “Board layout”). Same look as the board's tool buttons.
 */

// 48 px on a phone, 40 px with a mouse (design: canvas “Hoopo — Live class”).
const base =
  "group relative flex min-h-12 shrink-0 items-center justify-center gap-1.5 rounded-[12px] transition-colors duration-150 disabled:opacity-40 md:min-h-10";

/**
 * An icon button on the navy bar. Off (a muted microphone) is red with a slash, never colour alone;
 * "hand" is the orange Raise hand, filled while the hand is up.
 */
export function BarButton({
  icon: Icon,
  label,
  pressed,
  expanded,
  off,
  hand,
  tone,
  badge,
  dot,
  text,
  disabled,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  pressed?: boolean;
  expanded?: boolean;
  off?: boolean;
  hand?: boolean;
  /** `fill`: the icon alone turns orange and filled when off. `teal`: the icon alone is green when pressed. */
  tone?: "fill" | "teal";
  /** A small count on the button (unread messages, raised hands). */
  badge?: string;
  /** A small orange dot: something new behind it (unread chat in More). */
  dot?: boolean;
  /** Words beside the icon. */
  text?: ReactNode;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      aria-expanded={expanded}
      disabled={disabled}
      onClick={onClick}
      className={`${base} ${text ? "px-3 text-sm font-semibold" : "min-w-12 md:min-w-10"} ${
        tone
          ? tone === "teal" && pressed
            ? "text-room-teal hover:bg-white/12"
            : "text-white hover:bg-white/12"
          : hand
            ? pressed
              ? "bg-room-cinnamon text-room"
              : "text-room-cinnamon hover:bg-white/12"
            : pressed
              ? "bg-white text-navy"
              : off
                ? "text-room-danger hover:bg-white/12"
                : "text-white hover:bg-white/12"
      }`}
    >
      <Icon
        aria-hidden
        size={20}
        strokeWidth={hand ? 2.25 : 2}
        className={
          tone === "fill" && !pressed ? "fill-room-cinnamon text-room-cinnamon" : undefined
        }
      />
      {text && <span className="inline-flex items-center gap-1 tabular-nums">{text}</span>}
      {badge && (
        <span
          aria-hidden="true"
          className="absolute -top-0.5 -end-0.5 grid h-4.5 min-w-4.5 place-items-center rounded-pill bg-room-cinnamon px-1 text-[11px] font-bold text-room"
        >
          {badge}
        </span>
      )}
      {dot && (
        <span
          aria-hidden="true"
          className="absolute top-1.5 end-1.5 size-2.5 rounded-full border-2 border-navy bg-room-cinnamon"
        />
      )}
      {!expanded && <IconTip text={label} hidden below />}
    </button>
  );
}

/** Leave: red, with its word, always last in the corner. */
export function LeaveButton({
  text,
  label,
  onClick,
}: {
  text: string;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`${base} ms-1 bg-room-leave px-3.5 text-sm font-bold whitespace-nowrap text-white`}
    >
      {text}
    </button>
  );
}

/** Microphone or camera. */
export function BarMedia({
  source,
  onExitAudioOnly,
}: {
  source: Track.Source.Microphone | Track.Source.Camera;
  onExitAudioOnly?: () => void;
}) {
  const t = useTranslations("Classroom.controls");
  const { enabled, pending, toggle } = useTrackToggle({ source });
  if (onExitAudioOnly)
    return <BarButton icon={VideoOff} label={t("showVideo")} off onClick={onExitAudioOnly} />;
  const mic = source === Track.Source.Microphone;
  return (
    <BarButton
      icon={mic ? (enabled ? Mic : MicOff) : enabled ? Video : VideoOff}
      label={mic ? (enabled ? t("micOff") : t("micOn")) : enabled ? t("camOff") : t("camOn")}
      off={!enabled}
      disabled={pending}
      onClick={() => toggle()}
    />
  );
}

export type BarMenuItem = {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  /** Chosen (a layout), or switched on (full screen). */
  pressed?: boolean;
  /** Something on the end of the row: a count, a key. */
  hint?: string;
};

/**
 * A button on the bar that opens a menu under it (Layout, More). A press elsewhere or Escape
 * closes it; choosing an item closes it too.
 */
export function BarMenu({
  icon,
  label,
  chevron,
  badge,
  dot,
  up,
  items,
  footer,
}: {
  icon: LucideIcon;
  label: string;
  /** Shows that the button opens a list (Layout). */
  chevron?: boolean;
  badge?: string;
  dot?: boolean;
  /** Opens above the button (a bar at the bottom of a phone). */
  up?: boolean;
  items: BarMenuItem[];
  /** A quiet line under the items (the class time). */
  footer?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  // The list opens in <body>, placed from the button, so nothing on the page can cover it.
  const [place, setPlace] = useState<CSSProperties>({});
  const toggle = () => {
    const r = root.current?.getBoundingClientRect();
    if (r)
      setPlace({
        insetInlineEnd:
          document.dir === "rtl" ? Math.max(8, r.left) : Math.max(8, innerWidth - r.right),
        ...(up ? { bottom: innerHeight - r.top + 8 } : { top: r.bottom + 8 }),
      });
    setOpen(!open);
  };
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      const at = e.target as Node;
      if (!root.current?.contains(at) && !pop.current?.contains(at)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  const Icon = icon;
  return (
    <div ref={root} className="relative">
      {chevron ? (
        <button
          type="button"
          aria-label={label}
          aria-expanded={open}
          title={label}
          onClick={toggle}
          className={`${base} gap-1 px-2.5 ${open ? "bg-white text-navy" : "bg-white/8 text-white hover:bg-white/12"}`}
        >
          <Icon aria-hidden size={18} />
          <ChevronDown aria-hidden size={14} className="opacity-70" />
        </button>
      ) : (
        <BarButton
          icon={icon}
          label={label}
          pressed={open}
          expanded={open}
          badge={badge}
          dot={dot}
          onClick={toggle}
        />
      )}
      {open &&
        createPortal(
          <div
            ref={pop}
            style={place}
            className={`fixed z-[60] w-64 max-w-[calc(100vw-1rem)] rounded-[14px] border border-hairline bg-white p-1.5 text-navy shadow-[0_12px_32px_rgba(27,37,64,.18)]`}
          >
            {items.map(({ icon: ItemIcon, label: text, onClick, pressed, hint }) => (
              <button
                key={text}
                type="button"
                aria-pressed={pressed}
                onClick={() => {
                  setOpen(false);
                  onClick();
                }}
                className={`flex min-h-11 w-full items-center gap-2.5 rounded-lg px-2.5 text-start text-sm hover:bg-surface ${pressed ? "bg-teal-soft font-semibold text-teal" : ""}`}
              >
                <ItemIcon aria-hidden size={18} />
                <span className="flex-1">{text}</span>
                {hint && <span className="text-xs text-navy-muted tabular-nums">{hint}</span>}
              </button>
            ))}
            {footer && (
              <p className="mt-1 border-t border-hairline px-2.5 pt-2 pb-1 text-xs text-navy-muted">
                {footer}
              </p>
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}
