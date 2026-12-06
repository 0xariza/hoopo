/** Pill button styles for links and buttons. One source so every CTA looks the same. */
const base =
  "inline-flex min-h-touch items-center justify-center gap-2 rounded-[14px] px-6 text-base font-bold transition active:translate-y-px disabled:opacity-70";

const variants = {
  /** Main action on light backgrounds: cinnamon with a navy label, never white. */
  primary: "bg-cinnamon text-navy hover:bg-[#d56d33]",
  /** Main action on navy backgrounds: the dark-theme cinnamon. */
  sand: "bg-room-cinnamon text-navy hover:bg-[#f29a62]",
  /** Secondary action on ocean backgrounds. */
  ghostLight: "border border-whale/60 text-white hover:border-white hover:bg-white/10",
  /** Main action on light-blue or sand panels. */
  ocean: "bg-ocean text-white hover:bg-deep",
  /** Secondary action on light backgrounds. */
  ghost: "border border-brand text-brand hover:bg-mist",
  /** Low-emphasis action next to a primary one: no border, so several can sit in a row. */
  quiet: "px-4 text-brand hover:bg-mist",
  /** Destructive confirmation (e.g. cancel a session). */
  danger: "bg-red-700 text-white hover:bg-red-800",
} as const;

export type ButtonVariant = keyof typeof variants;

export function buttonClass(variant: ButtonVariant = "primary", extra = "") {
  return `${base} ${variants[variant]} ${extra}`.trim();
}

/** A small text button with an icon, for the secondary actions in a list row. */
export function chipClass(tone: "normal" | "danger" = "normal") {
  return `inline-flex min-h-10 items-center gap-1 rounded-xl px-2.5 text-sm font-bold transition ${
    tone === "danger" ? "text-red-700 hover:bg-red-50" : "text-brand hover:bg-mist"
  }`;
}

/** A square 44px icon button; name it with an IconTip inside (and aria-label when longer). */
export function iconButtonClass(tone: "main" | "todo" | "normal" | "danger" = "normal") {
  const tones = {
    main: "bg-brand text-white hover:bg-ocean",
    todo: "bg-cinnamon text-navy hover:bg-cinnamon-ink hover:text-white",
    normal: "bg-mist text-brand hover:bg-[#d3eeee]",
    danger: "bg-red-50 text-red-700 hover:bg-red-100",
  };
  return `group relative grid size-11 shrink-0 place-items-center rounded-xl transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${tones[tone]}`;
}
