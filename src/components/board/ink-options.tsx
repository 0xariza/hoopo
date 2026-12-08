"use client";

import { useTranslations } from "next-intl";
import { IconTip } from "@/components/ui/icon-tip";
import { LIGHT_FILL } from "@/lib/board/geometry";
import { shownInk } from "@/lib/board/paper";
import {
  DASHES,
  FILLS,
  INKS,
  PEN_WIDTHS,
  type Paper,
  type ShapeDash,
  type ShapeFill,
} from "@/lib/board/scene";

const INK_NAMES = ["navy", "red", "teal", "cinnamon"] as const;
const WIDTH_NAMES = ["thin", "medium", "thick"] as const;
const RAINBOW =
  "bg-[conic-gradient(#f43f5e,#f59e0b,#eab308,#22c55e,#06b6d4,#3b82f6,#a855f7,#f43f5e)]";

/**
 * The pen's and the shapes' options (design: canvas “Hoopo — Whiteboard”, “Shapes”): colour and
 * width; with `shape`, also the inside (`closed` shapes only) and the line's dashes.
 */
export function InkOptions({
  color,
  onColor,
  width,
  onWidth,
  paper,
  shape,
}: {
  color: string;
  onColor: (c: string) => void;
  /** The width in screen pixels, when one of the toolbar's widths. */
  width: number | undefined;
  onWidth: (px: number) => void;
  paper: Paper;
  shape?: {
    fill: ShapeFill;
    onFill: (f: ShapeFill) => void;
    dash: ShapeDash;
    onDash: (d: ShapeDash) => void;
    closed: boolean;
  };
}) {
  const t = useTranslations("Board");
  const custom = !(INKS as readonly string[]).includes(color);
  const shown = shownInk(color, paper);
  const heading = "mx-1 mt-2 border-t border-hairline pt-2 text-xs font-semibold text-navy-muted";
  return (
    <>
      <div role="group" aria-label={t("inkColor")} className="flex items-center gap-0.5">
        {INKS.map((c, k) => (
          <button
            key={c}
            type="button"
            aria-label={t("ink", { color: t(`colors.${INK_NAMES[k]}`) })}
            aria-pressed={color === c}
            onClick={() => onColor(c)}
            className="grid size-11 place-items-center rounded-full"
          >
            <span
              className={`size-7 rounded-full shadow-[inset_0_0_0_1px_rgba(27,37,64,.2)] ${color === c ? "ring-2 ring-navy ring-offset-2" : ""}`}
              style={{ background: shownInk(c, paper) }}
            />
          </button>
        ))}
        <span aria-hidden="true" className="mx-1 h-7 w-px bg-hairline" />
        {/* Any colour: the system picker, behind a rainbow ring that shows the colour chosen. */}
        <label className="group relative grid size-11 cursor-pointer place-items-center rounded-full">
          <span
            aria-hidden="true"
            className={`grid size-7 place-items-center rounded-full ${RAINBOW} ${custom ? "ring-2 ring-navy ring-offset-2" : ""}`}
          >
            <span
              className="size-4 rounded-full ring-2 ring-white"
              style={{ background: custom ? color : "#ffffff" }}
            />
          </span>
          <input
            type="color"
            value={color}
            onChange={(e) => onColor(e.target.value)}
            aria-label={t("customColor")}
            className="absolute inset-0 cursor-pointer opacity-0"
          />
          <IconTip text={t("customColor")} hidden below />
        </label>
      </div>
      {shape?.closed && (
        <>
          <h3 className={heading}>{t("fill.title")}</h3>
          <Segments
            label={t("fill.title")}
            values={FILLS}
            on={shape.fill}
            onPick={shape.onFill}
            name={(v) => t(`fill.${v}`)}
            sample={(v) => (
              <span
                className="h-4 w-7 rounded-[4px] border-2"
                style={{
                  borderColor: shown,
                  background:
                    v === "none"
                      ? undefined
                      : `color-mix(in srgb, ${shown} ${v === "light" ? LIGHT_FILL * 100 : 100}%, transparent)`,
                }}
              />
            )}
          />
        </>
      )}
      {shape && (
        <>
          <h3 className={heading}>{t("dash.title")}</h3>
          <Segments
            label={t("dash.title")}
            values={DASHES}
            on={shape.dash}
            onPick={shape.onDash}
            name={(v) => t(`dash.${v}`)}
            sample={(v) => (
              <svg aria-hidden="true" width="32" height="6" className="text-navy">
                <line
                  x1="3"
                  y1="3"
                  x2="29"
                  y2="3"
                  stroke="currentColor"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeDasharray={v === "dashed" ? "7 5" : v === "dotted" ? "0 6" : undefined}
                />
              </svg>
            )}
          />
        </>
      )}
      <div
        role="group"
        aria-label={t("inkWidth")}
        className="mt-2 flex justify-center gap-1 border-t border-hairline pt-2"
      >
        {PEN_WIDTHS.map((px, k) => (
          <button
            key={px}
            type="button"
            aria-label={t(`widths.${WIDTH_NAMES[k]}`)}
            aria-pressed={width === px}
            onClick={() => onWidth(px)}
            className={`group relative grid h-11 w-14 place-items-center rounded-[12px] ${width === px ? "bg-surface ring-1 ring-hairline" : "hover:bg-surface"}`}
          >
            <span className="rounded-full bg-navy" style={{ width: px + 4, height: px + 4 }} />
            <IconTip text={t(`widths.${WIDTH_NAMES[k]}`)} hidden below />
          </button>
        ))}
      </div>
    </>
  );
}

/** A row of choices with a small picture over each name. */
function Segments<V extends string>({
  label,
  values,
  on,
  onPick,
  name,
  sample,
}: {
  label: string;
  values: readonly V[];
  on: V;
  onPick: (v: V) => void;
  name: (v: V) => string;
  sample: (v: V) => React.ReactNode;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="mt-1.5 flex gap-1 rounded-[12px] bg-surface p-1"
    >
      {values.map((v) => (
        <button
          key={v}
          type="button"
          aria-pressed={on === v}
          onClick={() => onPick(v)}
          className={`flex min-h-14 flex-1 flex-col items-center justify-center gap-1 rounded-[9px] text-xs ${on === v ? "bg-white font-bold shadow-[0_1px_3px_rgba(27,37,64,.15)]" : "text-navy-muted hover:bg-white/60"}`}
        >
          {sample(v)}
          {name(v)}
        </button>
      ))}
    </div>
  );
}
