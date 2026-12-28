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
import { ROW_KEY, RowButton, RowGroup } from "./option-row";

const INK_NAMES = ["navy", "red", "teal", "cinnamon"] as const;
const WIDTH_NAMES = ["thin", "medium", "thick"] as const;
const RAINBOW =
  "bg-[conic-gradient(#f43f5e,#f59e0b,#eab308,#22c55e,#06b6d4,#3b82f6,#a855f7,#f43f5e)]";

/**
 * The pen's and the shapes' options, as groups of one row: width and colour; with `shape`, also
 * the inside (`closed` shapes only) and the line's dashes. `first`: nothing stands before them.
 */
export function InkOptions({
  color,
  onColor,
  width,
  onWidth,
  paper,
  shape,
  first,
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
  first?: boolean;
}) {
  const t = useTranslations("Board");
  const custom = !(INKS as readonly string[]).includes(color);
  const shown = shownInk(color, paper);
  return (
    <>
      {shape?.closed && (
        <RowGroup label={t("fill.title")} first={first}>
          {FILLS.map((v) => (
            <RowButton
              key={v}
              label={`${t("fill.title")}: ${t(`fill.${v}`)}`}
              pressed={shape.fill === v}
              onClick={() => shape.onFill(v)}
            >
              <span
                className="size-4 rounded-[4px] border-2"
                style={{
                  borderColor: shown,
                  background:
                    v === "none"
                      ? undefined
                      : `color-mix(in srgb, ${shown} ${v === "light" ? LIGHT_FILL * 100 : 100}%, transparent)`,
                }}
              />
            </RowButton>
          ))}
        </RowGroup>
      )}
      {shape && (
        <RowGroup label={t("dash.title")} first={first && !shape.closed}>
          {DASHES.map((v) => (
            <RowButton
              key={v}
              label={`${t("dash.title")}: ${t(`dash.${v}`)}`}
              pressed={shape.dash === v}
              onClick={() => shape.onDash(v)}
            >
              <svg aria-hidden="true" width="20" height="4">
                <line
                  x1="2"
                  y1="2"
                  x2="18"
                  y2="2"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeDasharray={v === "dashed" ? "4 4" : v === "dotted" ? "0 5.3" : undefined}
                />
              </svg>
            </RowButton>
          ))}
        </RowGroup>
      )}
      <RowGroup label={t("inkWidth")} first={first && !shape}>
        {PEN_WIDTHS.map((px, k) => (
          <RowButton
            key={px}
            label={t(`widths.${WIDTH_NAMES[k]}`)}
            pressed={width === px}
            onClick={() => onWidth(px)}
          >
            <span className="w-4 rounded-full bg-navy" style={{ height: px * 0.75 + 0.5 }} />
          </RowButton>
        ))}
      </RowGroup>
      <RowGroup label={t("inkColor")}>
        {INKS.map((c, k) => (
          <button
            key={c}
            type="button"
            aria-label={t("ink", { color: t(`colors.${INK_NAMES[k]}`) })}
            aria-pressed={color === c}
            onClick={() => onColor(c)}
            className={`grid place-items-center ${ROW_KEY}`}
          >
            <span
              className={`size-5 rounded-full shadow-[inset_0_0_0_1px_rgba(27,37,64,.2)] ${color === c ? "ring-2 ring-navy ring-offset-1" : ""}`}
              style={{ background: shownInk(c, paper) }}
            />
          </button>
        ))}
        {/* Any colour: the system picker, behind a rainbow ring that shows the colour chosen. */}
        <label className={`group relative grid cursor-pointer place-items-center ${ROW_KEY}`}>
          <span
            aria-hidden="true"
            className={`grid size-5 place-items-center rounded-full ${RAINBOW} ${custom ? "ring-2 ring-navy ring-offset-1" : ""}`}
          >
            <span
              className="size-2.5 rounded-full ring-1 ring-white"
              style={{ background: custom ? color : "#ffffff" }}
            />
          </span>
          <input
            type="color"
            value={color}
            onChange={(e) => onColor(e.target.value)}
            aria-label={t("customColor")}
            className="absolute inset-0 size-full cursor-pointer opacity-0"
          />
          <IconTip text={t("customColor")} hidden below />
        </label>
      </RowGroup>
    </>
  );
}
