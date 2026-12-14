"use client";

import { ChevronDown, ChevronUp } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, useState, type ReactNode } from "react";
import { GLASS_BAR } from "@/components/board/board";

type Corner = "tl" | "tr" | "bl" | "br";
type Face = { id: string; corner: Corner; node: ReactNode };

const GAP = 8;

/**
 * Small faces over the board that a finger can drag; on release each snaps to the nearest corner
 * of the board. Two faces in one corner sit side by side. Corners are physical (left/right), so
 * they mean the same in both text directions. Only the first `max` show; a round button under
 * them opens the rest and closes them again.
 */
export function FloatingFaces({
  faces: all,
  max = 4,
  w: W = 90,
  h: H = 120,
}: {
  faces: Face[];
  max?: number;
  w?: number;
  h?: number;
}) {
  const t = useTranslations("Classroom.stage");
  const [more, setMore] = useState(false);
  const faces = more ? all : all.slice(0, max);
  const rest = `+${all.length - max}`;
  const box = useRef<HTMLDivElement>(null);
  const [corners, setCorners] = useState<Record<string, Corner>>({});
  const [moving, setMoving] = useState<{ id: string; dx: number; dy: number } | null>(null);
  const start = useRef({ x: 0, y: 0 });
  const at = (f: Face) => corners[f.id] ?? f.corner;

  return (
    <div ref={box} className="pointer-events-none absolute inset-0 z-10">
      {faces.map((f) => {
        const corner = at(f);
        // Where this face stands among those in the same corner, so none covers another.
        const slot = faces.filter(
          (o) => at(o) === corner && faces.indexOf(o) < faces.indexOf(f),
        ).length;
        const inset = GAP + slot * (W + GAP);
        const drag = moving?.id === f.id ? moving : null;
        return (
          <div
            key={f.id}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              start.current = { x: e.clientX, y: e.clientY };
              setMoving({ id: f.id, dx: 0, dy: 0 });
            }}
            onPointerMove={(e) =>
              drag &&
              setMoving({
                id: f.id,
                dx: e.clientX - start.current.x,
                dy: e.clientY - start.current.y,
              })
            }
            onPointerUp={(e) => {
              const area = box.current?.getBoundingClientRect();
              const me = e.currentTarget.getBoundingClientRect();
              if (area) {
                const left = me.left + me.width / 2 < area.left + area.width / 2;
                const top = me.top + me.height / 2 < area.top + area.height / 2;
                setCorners({
                  ...corners,
                  [f.id]: `${top ? "t" : "b"}${left ? "l" : "r"}` as Corner,
                });
              }
              setMoving(null);
            }}
            onPointerCancel={() => setMoving(null)}
            className={`pointer-events-auto absolute touch-none shadow-lg ${drag ? "" : "transition-all duration-200"}`}
            style={{
              width: W,
              height: H,
              [corner[0] === "t" ? "top" : "bottom"]: GAP,
              [corner[1] === "l" ? "left" : "right"]: inset,
              transform: drag ? `translate(${drag.dx}px, ${drag.dy}px)` : undefined,
              zIndex: drag ? 1 : undefined,
            }}
          >
            {f.node}
          </div>
        );
      })}
      {all.length > max && (
        <div
          style={{ right: GAP }}
          className={`pointer-events-auto absolute top-1/2 flex -translate-y-1/2 items-center gap-0.5 p-0.5 text-sm font-semibold ${GLASS_BAR}`}
        >
          <button
            type="button"
            aria-expanded={more}
            aria-label={more ? t("lessFaces") : t("moreFaces", { count: all.length - max })}
            onClick={() => setMore(!more)}
            className="flex items-center justify-center gap-1 px-2"
          >
            {!more && <span aria-hidden="true">{rest}</span>}
            {more ? <ChevronUp aria-hidden size={18} /> : <ChevronDown aria-hidden size={18} />}
          </button>
        </div>
      )}
    </div>
  );
}
