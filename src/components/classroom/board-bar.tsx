"use client";

import { useTrackToggle } from "@livekit/components-react";
import { Track } from "livekit-client";
import { Check, Mic, MicOff, Phone, Video, VideoOff, type LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { IconTip } from "@/components/ui/icon-tip";

/*
 * The live room's own controls at the end of the board's navy bar (the Board layout; design:
 * canvas “Hoopo — Whiteboard”, “Board layout”). Same look as the board's tool buttons. Inside a
 * <Dock> (the video view; design: canvas “Hoopo — Video call mode”) they are round, as on a call.
 */

const InDock = createContext(false);

/** The video view's row of round call buttons at the bottom of the screen. */
export function Dock({ className = "", children }: { className?: string; children: ReactNode }) {
  return (
    <InDock value={true}>
      <div className={`flex items-center gap-2.5 max-lg:gap-2 ${className}`}>{children}</div>
    </InDock>
  );
}

// 56 px on a phone, 44 px on a tablet, 52 px on a computer.
const round =
  "group relative flex h-14 min-w-14 shrink-0 items-center justify-center gap-2 rounded-full transition-colors duration-150 disabled:opacity-40 md:h-11 md:min-w-11 lg:h-13 lg:min-w-13";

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
  /** A small count on the button (unread messages, raised hands). */
  badge?: string;
  /** A small orange dot: something new behind it (unread chat in More). */
  dot?: boolean;
  /** Words beside the icon. */
  text?: ReactNode;
  disabled?: boolean;
  onClick: () => void;
}) {
  const dock = useContext(InDock);
  // What a button at rest looks like; on a call every one stands on its own circle.
  const rest = dock ? "bg-room-line hover:bg-room-control" : "hover:bg-white/12";
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      aria-expanded={expanded}
      disabled={disabled}
      onClick={onClick}
      className={`${dock ? round : base} ${
        text
          ? `text-sm font-semibold ${dock ? "px-5" : "px-3"}`
          : dock
            ? ""
            : "min-w-12 md:min-w-10"
      } ${
        hand
          ? pressed
            ? "bg-room-cinnamon text-room"
            : `text-room-cinnamon ${rest}`
          : pressed
            ? "bg-white text-navy"
            : off
              ? dock
                ? "bg-room-danger text-room"
                : `text-room-danger ${rest}`
              : `text-white ${rest}`
      }`}
    >
      <Icon aria-hidden size={dock ? 22 : 20} strokeWidth={hand ? 2.25 : 2} />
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
      {!expanded && <IconTip text={label} hidden below={!dock} />}
    </button>
  );
}

/** Leave: red, always last. */
export function LeaveButton({ label, onClick }: { label: string; onClick: () => void }) {
  const dock = useContext(InDock);
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`${dock ? `${round} md:w-14 lg:w-19` : `${base} ms-1 min-w-12 md:min-w-10`} bg-room-leave text-white`}
    >
      {/* A handset lying down: hang up. */}
      <Phone aria-hidden size={dock ? 24 : 20} className="rotate-[135deg]" />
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
  /** A small drawing in the icon's place (the video's views), with a line that explains it. */
  art?: ReactNode;
  note?: string;
};

/**
 * A button that opens a menu under it, or above it in the lower half of the screen. A press
 * elsewhere or Escape closes it; choosing an item closes it too.
 */
export function BarMenu({
  icon,
  label,
  dot,
  items,
  title,
  footer,
}: {
  icon: LucideIcon;
  label: string;
  dot?: boolean;
  items: BarMenuItem[];
  /** Words over the items. */
  title?: string;
  /** A quiet line under the items (the class time). */
  footer?: ReactNode;
}) {
  const dock = useContext(InDock);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  // The list opens in <body>, placed from the button, so nothing on the page can cover it.
  const [place, setPlace] = useState<CSSProperties>({});
  const toggle = () => {
    const r = root.current?.getBoundingClientRect();
    if (r) {
      const up = r.top > innerHeight / 2;
      setPlace({
        insetInlineEnd:
          document.dir === "rtl" ? Math.max(8, r.left) : Math.max(8, innerWidth - r.right),
        ...(up
          ? { bottom: innerHeight - r.top + 8, maxHeight: r.top - 16 }
          : { top: r.bottom + 8, maxHeight: innerHeight - r.bottom - 16 }),
      });
    }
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
  return (
    <div ref={root} className="relative">
      <BarButton
        icon={icon}
        label={label}
        pressed={open}
        expanded={open}
        dot={dot}
        onClick={toggle}
      />
      {open &&
        createPortal(
          <div
            ref={pop}
            style={place}
            className={`fixed z-[60] max-w-[calc(100vw-1rem)] overflow-y-auto border ${
              items.some((item) => item.art) ? "w-87 p-2.5" : "w-64 p-1.5"
            } ${
              dock
                ? "rounded-[20px] border-room-line bg-room-card text-room-ink shadow-[0_16px_40px_rgba(0,0,0,.5)]"
                : "rounded-[14px] border-hairline bg-white text-navy shadow-[0_12px_32px_rgba(27,37,64,.18)]"
            }`}
          >
            {title && <p className="px-3 pt-1 pb-1.5 text-sm font-bold text-room-muted">{title}</p>}
            {items.map(({ icon: ItemIcon, label: text, onClick, pressed, hint, art, note }) => (
              <button
                key={text}
                type="button"
                aria-pressed={pressed}
                onClick={() => {
                  setOpen(false);
                  onClick();
                }}
                className={`flex min-h-11 w-full items-center px-2.5 text-start ${art ? "gap-3.5 py-3 text-[15px] font-bold" : "gap-2.5 text-sm"} ${
                  dock
                    ? `rounded-[14px] hover:bg-room-raised ${pressed ? "bg-room-line font-semibold" : ""}`
                    : `rounded-lg hover:bg-surface ${pressed ? "bg-teal-soft font-semibold text-teal" : ""}`
                }`}
              >
                {art ?? <ItemIcon aria-hidden size={18} />}
                <span className="flex-1">
                  {text}
                  {note && (
                    <span className="block text-[13px] font-normal text-room-muted">{note}</span>
                  )}
                </span>
                {hint && (
                  <span
                    className={`text-xs tabular-nums ${dock ? "text-room-muted" : "text-navy-muted"}`}
                  >
                    {hint}
                  </span>
                )}
                {dock && pressed && (
                  <Check aria-hidden size={18} className="shrink-0 text-room-teal" />
                )}
              </button>
            ))}
            {footer && (
              <p
                className={`mt-1 border-t px-2.5 pt-2 pb-1 text-xs ${dock ? "border-room-line text-room-muted" : "border-hairline text-navy-muted"}`}
              >
                {footer}
              </p>
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}
