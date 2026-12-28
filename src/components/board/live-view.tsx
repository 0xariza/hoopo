"use client";

import {
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { strokePath } from "@/lib/board/geometry";
import { ease, type Gesture, type GestureFeed } from "@/lib/board/gesture";
import { shownInk } from "@/lib/board/paper";
import type { Paper } from "@/lib/board/scene";

/** How fast what is shown catches up with what came: most of the way in this many ms. */
const CATCH_UP_MS = 45;

/** Runs `step` once a frame (`f`: how much of the way to go) until it says it is done. */
function frames(step: (f: number) => boolean) {
  let id = 0,
    last = 0;
  const run = (t: number) => {
    const f = 1 - Math.exp(-Math.max(0, t - last) / CATCH_UP_MS);
    last = t;
    id = step(f) ? 0 : requestAnimationFrame(run);
  };
  return {
    wake() {
      if (id) return;
      last = performance.now() - 16;
      id = requestAnimationFrame(run);
    },
    stop() {
      cancelAnimationFrame(id);
      id = 0;
    },
  };
}

/** What the teacher is doing right now, moving smoothly between messages (lines: `RemoteInk`). */
export function useGestures(feed: GestureFeed | undefined): Gesture[] {
  const [shown, setShown] = useState<Gesture[]>([]);
  useEffect(() => {
    if (!feed) return;
    let at = new Map<string, Gesture>();
    const loop = frames((f) => {
      const next = new Map<string, Gesture>();
      let done = true;
      for (const [g, to] of feed.now()) {
        if (to.t === "ink") continue;
        const [now, there] = ease(at.get(g), to, f);
        next.set(g, now);
        done &&= there;
      }
      at = next;
      setShown([...next.values()]);
      return done;
    });
    const off = feed.on(() => {
      const live = feed.now();
      // One that ended goes at once, in the same render as the change that takes its place.
      const over = [...at.keys()].filter((g) => !live.has(g));
      if (over.length) {
        over.forEach((g) => at.delete(g));
        setShown([...at.values()]);
      }
      if ([...live.values()].some((g) => g.t !== "ink")) loop.wake();
    });
    return () => {
      off();
      loop.stop();
      setShown([]);
    };
  }, [feed]);
  return shown;
}

/**
 * The lines the teacher is drawing, set straight on their elements without a React render, on a
 * layer of their own (as in `LiveInk`). `view` places the layer as the board's own is placed.
 */
export function RemoteInk({
  feed,
  paper,
  className,
  style,
}: {
  feed: GestureFeed;
  paper: Paper;
  className: string;
  style: CSSProperties;
}) {
  const group = useRef<SVGGElement>(null);
  const lines = useRef(new Map<string, { el: SVGPathElement; n: number }>());
  // Each time a line ends: it goes in the same render that brings the saved one.
  const [ended, end] = useReducer((n: number) => n + 1, 0);
  useLayoutEffect(() => {
    for (const [g, line] of lines.current)
      if (!feed.now().has(g)) {
        line.el.remove();
        lines.current.delete(g);
      }
  }, [ended, feed]);
  useEffect(() => {
    const drawn = lines.current;
    const loop = frames((f) => {
      let done = true;
      for (const [g, ink] of feed.now()) {
        if (ink.t !== "ink") continue;
        let line = drawn.get(g);
        if (!line) {
          const el = document.createElementNS("http://www.w3.org/2000/svg", "path");
          el.setAttribute("stroke", shownInk(ink.color, paper));
          el.setAttribute("stroke-width", String(ink.size));
          el.setAttribute("stroke-opacity", String(ink.op));
          group.current?.append(el);
          drawn.set(g, (line = { el, n: 0 }));
        }
        const all = ink.pts.length;
        line.n = Math.min(all, Math.ceil(line.n + (all - line.n) * f));
        line.el.setAttribute("d", strokePath(ink.pts.slice(0, Math.max(1, line.n))));
        done &&= line.n === all;
      }
      return done;
    });
    const off = feed.on(() => {
      const live = feed.now();
      if ([...drawn.keys()].some((g) => !live.has(g))) end();
      if ([...live.values()].some((g) => g.t === "ink")) loop.wake();
    });
    return () => {
      off();
      loop.stop();
      drawn.forEach((line) => line.el.remove());
      drawn.clear();
    };
  }, [feed, paper]);
  return (
    <div
      aria-hidden="true"
      dir="ltr"
      className="pointer-events-none absolute inset-0 overflow-clip will-change-transform"
    >
      <div className={className} style={style}>
        <svg className="absolute start-0 top-0 overflow-visible" width="1" height="1">
          <g ref={group} fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
    </div>
  );
}
