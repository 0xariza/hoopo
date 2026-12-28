"use client";

import { useImperativeHandle, useRef, type Ref } from "react";
import { strokePath, type Camera } from "@/lib/board/geometry";
import type { Point } from "@/lib/board/scene";
import { SMOOTH_PX, smoothAt } from "@/lib/board/smooth";

export type LiveInkHandle = {
  /** A new line begins, in this look. */
  start: (look: { color: string; size: number; op: number }) => void;
  /** The line so far, and the points the browser expects next. */
  draw: (pts: Point[], ahead: Point[]) => void;
  /** The line is saved or dropped. */
  clear: () => void;
};

/**
 * The pen line being drawn, set straight on its element without a React render. It has a layer of
 * its own over the board (`will-change`), so a new point never draws the ink under it again. It is
 * smoothed as the saved line will be, so nothing jumps when the pen lifts.
 */
export function LiveInk({ ref, cam }: { ref: Ref<LiveInkHandle>; cam: Camera }) {
  const path = useRef<SVGPathElement>(null);
  useImperativeHandle(ref, () => ({
    start: ({ color, size, op }) => {
      path.current?.setAttribute("stroke", color);
      path.current?.setAttribute("stroke-width", String(size));
      path.current?.setAttribute("stroke-opacity", String(op));
    },
    draw: (pts, ahead) => {
      const smooth = pts.map((_, k) => smoothAt(pts, k, SMOOTH_PX / cam.z));
      path.current?.setAttribute("d", strokePath([...smooth, ...ahead]));
    },
    clear: () => path.current?.removeAttribute("d"),
  }));
  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 size-full will-change-transform"
    >
      <g transform={`translate(${cam.x} ${cam.y}) scale(${cam.z})`}>
        <path ref={path} fill="none" strokeLinecap="round" strokeLinejoin="round" />
      </g>
    </svg>
  );
}
