"use client";

import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Check,
  ChevronDown,
  Italic,
  Minus,
  Plus,
  Strikethrough,
  Underline,
  UnfoldVertical,
  type LucideIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { IconTip } from "@/components/ui/icon-tip";
import { shownInk } from "@/lib/board/paper";
import { FONTS, INKS, NOTE_FILLS, SPACINGS, type Paper, type TextStyle } from "@/lib/board/scene";
import { FONT_FAMILY, sideOf, TEXT_SIZES } from "@/lib/board/text";
import { loadFont } from "./fonts";
import { ROW_KEY } from "./option-row";

const INK_NAMES = ["navy", "red", "teal", "cinnamon"] as const;
const SIDES = [
  ["left", AlignLeft],
  ["center", AlignCenter],
  ["right", AlignRight],
] as const;
/** The room a menu needs to open over the bar, in pixels; else it opens under it. */
const MENU_ROOM = { fill: 72, color: 72, spacing: 220, font: 300 } as const;
/** A font sample, the same in every language. */
const SAMPLE = "Aa";
const RAINBOW =
  "bg-[conic-gradient(#f43f5e,#f59e0b,#eab308,#22c55e,#06b6d4,#3b82f6,#a855f7,#f43f5e)]";

/**
 * The text bar (design: canvas “Hoopo — Whiteboard”, “Text tool”): font, size, colour, bold,
 * italic, underline, strike, align and spacing for a whole text box. `sheet`: its menus come up
 * from the bottom (phones); `room`: free pixels over the bar, for them to stay off the text under
 * it. With `onFill` (a sticky note) it starts with the note's colour.
 */
export function TextBar({
  style,
  onStyle,
  fill,
  onFill,
  paper,
  rtl,
  textRtl,
  room,
  sheet,
}: {
  style: TextStyle;
  onStyle: (next: TextStyle) => void;
  fill?: string;
  onFill?: (fill: string) => void;
  paper: Paper;
  rtl: boolean;
  /** The text itself runs from the right. */
  textRtl: boolean;
  room: number;
  sheet: boolean;
}) {
  const t = useTranslations("Board.text");
  const tb = useTranslations("Board");
  const [open, setOpen] = useState<"fill" | "font" | "color" | "spacing" | null>(null);
  const set = (part: Partial<TextStyle>) => onStyle({ ...style, ...part });
  const step = (by: 1 | -1) => {
    const next =
      by > 0 ? TEXT_SIZES.find((n) => n > style.size) : TEXT_SIZES.findLast((n) => n < style.size);
    if (next) set({ size: next });
  };
  const custom = !(INKS as readonly string[]).includes(style.color);
  // A menu under its button; on phones a sheet from the bottom, the full width.
  const menu = (place: string) =>
    `z-10 rounded-[18px] border border-hairline bg-white p-2 text-navy shadow-[0_16px_40px_rgba(27,37,64,.2)] ${
      sheet
        ? "fixed inset-x-0 bottom-0 rounded-b-none pb-6"
        : `absolute ${open && room >= MENU_ROOM[open] ? "bottom-full mb-3" : "top-full mt-3"} ${place}`
    }`;

  return (
    <div
      role="toolbar"
      aria-label={t("title")}
      // Pressing a button keeps the text being typed in focus; the colour picker still opens.
      onMouseDown={(e) => {
        if (!(e.target as Element).closest("input")) e.preventDefault();
      }}
      className="relative flex items-center gap-0.5 text-navy"
    >
      {onFill && (
        <>
          <button
            type="button"
            aria-label={t("noteColor")}
            aria-expanded={open === "fill"}
            onClick={() => setOpen(open === "fill" ? null : "fill")}
            className={`group relative grid shrink-0 place-items-center hover:bg-navy/10 ${ROW_KEY}`}
          >
            <span
              className="size-5 rounded-md shadow-[inset_0_0_0_1px_rgba(27,37,64,.25)]"
              style={{ background: fill }}
            />
            {open !== "fill" && <IconTip text={t("noteColor")} hidden below />}
          </button>
          <Sep />
        </>
      )}
      <button
        type="button"
        aria-expanded={open === "font"}
        onClick={() => {
          // Each font shows in its own face in the menu.
          FONTS.forEach((f) => void loadFont(f));
          setOpen(open === "font" ? null : "font");
        }}
        className={`flex shrink-0 items-center gap-1.5 bg-navy/6 px-2 text-sm font-semibold ${ROW_KEY} ${open === "font" ? "ring-2 ring-teal" : ""}`}
      >
        <span
          aria-hidden="true"
          className="text-lg leading-none font-bold"
          style={{ fontFamily: FONT_FAMILY[style.font] ?? undefined }}
        >
          {SAMPLE}
        </span>
        <span className="max-md:sr-only">{t(`fonts.${style.font}`)}</span>
        <ChevronDown aria-hidden size={16} />
      </button>
      <Sep />
      <div className="flex shrink-0 items-center rounded-full bg-navy/6">
        <Icon
          icon={Minus}
          label={t("smaller")}
          disabled={style.size <= TEXT_SIZES[0]}
          onClick={() => step(-1)}
        />
        <output aria-label={t("size")} className="w-8 text-center text-sm font-bold tabular-nums">
          {style.size}
        </output>
        <Icon
          icon={Plus}
          label={t("bigger")}
          disabled={style.size >= TEXT_SIZES.at(-1)!}
          onClick={() => step(1)}
        />
      </div>
      <Sep />
      <button
        type="button"
        aria-label={t("color")}
        aria-expanded={open === "color"}
        onClick={() => setOpen(open === "color" ? null : "color")}
        className={`group relative grid shrink-0 place-items-center hover:bg-navy/10 ${ROW_KEY}`}
      >
        <span
          className="size-5 rounded-full shadow-[0_0_0_2px_#fff,0_0_0_3.5px_#d6dbe8]"
          style={{ background: style.color }}
        />
        {open !== "color" && <IconTip text={t("color")} hidden below />}
      </button>
      <Sep />
      <Icon
        icon={Bold}
        label={t("bold")}
        on={style.bold}
        onClick={() => set({ bold: !style.bold })}
      />
      <Icon
        icon={Italic}
        label={t("italic")}
        on={style.italic}
        onClick={() => set({ italic: !style.italic })}
      />
      <Icon
        icon={Underline}
        label={t("underline")}
        on={style.underline}
        onClick={() => set({ underline: !style.underline })}
      />
      <Icon
        icon={Strikethrough}
        label={t("strike")}
        on={style.strike}
        onClick={() => set({ strike: !style.strike })}
      />
      <Sep />
      {/* The left button always on the left, in Persian too. */}
      {(rtl ? SIDES.toReversed() : SIDES).map(([a, icon]) => (
        <Icon
          key={a}
          icon={icon}
          label={t(`align.${a}`)}
          on={sideOf(style, textRtl) === a}
          onClick={() => set({ align: a })}
        />
      ))}
      <Sep />
      <Icon
        icon={UnfoldVertical}
        label={t("spacing")}
        on={open === "spacing"}
        expanded={open === "spacing"}
        onClick={() => setOpen(open === "spacing" ? null : "spacing")}
      />

      {open === "font" && (
        <div className={menu("start-0 w-80")}>
          {FONTS.map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={style.font === f}
              onClick={() => {
                set({ font: f });
                setOpen(null);
              }}
              className={`flex min-h-13 w-full items-center gap-3 rounded-[10px] px-3 text-start ${style.font === f ? "bg-teal-soft" : "hover:bg-surface"}`}
            >
              <span className="flex-1 text-xl" style={{ fontFamily: FONT_FAMILY[f] ?? undefined }}>
                {t(`samples.${f}`)}
              </span>
              <span className="text-xs text-navy-muted">{t(`fonts.${f}`)}</span>
              <Check
                aria-hidden
                size={18}
                className={style.font === f ? "text-teal" : "invisible"}
              />
            </button>
          ))}
          <p className="mx-3 mt-1.5 border-t border-hairline pt-2 pb-1 text-xs text-navy-muted">
            {t("fontHint")}
          </p>
        </div>
      )}

      {open === "fill" && onFill && (
        <div
          role="group"
          aria-label={t("noteColor")}
          className={`${menu("start-0 w-fit")} flex gap-0.5`}
        >
          {NOTE_FILLS.map((c, k) => (
            <button
              key={c}
              type="button"
              aria-label={t("noteColorN", { n: k + 1 })}
              aria-pressed={fill === c}
              onClick={() => onFill(c)}
              className="grid size-11 place-items-center rounded-full"
            >
              <span
                className={`size-7 rounded-md shadow-[inset_0_0_0_1px_rgba(27,37,64,.2)] ${fill === c ? "ring-2 ring-navy ring-offset-2" : ""}`}
                style={{ background: c }}
              />
            </button>
          ))}
        </div>
      )}

      {open === "color" && (
        <div className={menu("start-1/2 w-fit -translate-x-1/2 rtl:translate-x-1/2")}>
          <div role="group" aria-label={t("color")} className="flex items-center gap-0.5">
            {INKS.map((c, k) => (
              <button
                key={c}
                type="button"
                aria-label={tb("ink", { color: tb(`colors.${INK_NAMES[k]}`) })}
                aria-pressed={style.color === c}
                onClick={() => set({ color: c })}
                className="grid size-11 shrink-0 place-items-center rounded-full"
              >
                <span
                  className={`size-7 rounded-full shadow-[inset_0_0_0_1px_rgba(27,37,64,.2)] ${style.color === c ? "ring-2 ring-navy ring-offset-2" : ""}`}
                  style={{ background: onFill ? c : shownInk(c, paper) }}
                />
              </button>
            ))}
            <span aria-hidden="true" className="mx-1 h-7 w-px bg-hairline" />
            <label className="group relative grid size-11 shrink-0 cursor-pointer place-items-center rounded-full">
              <span
                aria-hidden="true"
                className={`grid size-7 place-items-center rounded-full ${RAINBOW} ${custom ? "ring-2 ring-navy ring-offset-2" : ""}`}
              >
                <span
                  className="size-4 rounded-full ring-2 ring-white"
                  style={{ background: custom ? style.color : "#ffffff" }}
                />
              </span>
              <input
                type="color"
                value={style.color}
                onChange={(e) => set({ color: e.target.value })}
                aria-label={tb("customColor")}
                className="absolute inset-0 cursor-pointer opacity-0"
              />
              <IconTip text={tb("customColor")} hidden below />
            </label>
          </div>
        </div>
      )}

      {open === "spacing" && (
        <div className={`${menu("end-0 w-72")} p-3`}>
          {(["lead", "track"] as const).map((key) => (
            <div key={key} role="group" aria-label={t(`${key}.title`)} className="mb-3 last:mb-0">
              <h3 className="mb-1.5 text-sm font-semibold">{t(`${key}.title`)}</h3>
              <div className="flex gap-1 rounded-[12px] bg-surface p-1">
                {SPACINGS.map((v) => (
                  <button
                    key={v}
                    type="button"
                    aria-pressed={style[key] === v}
                    onClick={() => set({ [key]: v })}
                    className={`min-h-10 flex-1 rounded-[9px] text-sm ${style[key] === v ? "bg-white font-bold shadow-[0_1px_3px_rgba(27,37,64,.15)]" : "hover:bg-white/60"}`}
                  >
                    {t(`${key}.${v}`)}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const Sep = () => <span aria-hidden="true" className="mx-1 h-5 w-px shrink-0 bg-navy/15" />;

function Icon({
  icon: Glyph,
  label,
  on,
  expanded,
  disabled,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  on?: boolean;
  expanded?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={expanded === undefined ? on : undefined}
      aria-expanded={expanded}
      disabled={disabled}
      onClick={onClick}
      className={`group relative grid shrink-0 place-items-center ${ROW_KEY} disabled:opacity-40 ${on ? "bg-navy text-white" : "hover:bg-navy/10"}`}
    >
      <Glyph aria-hidden size={18} />
      {!expanded && <IconTip text={label} hidden below />}
    </button>
  );
}
