"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

/** How long "Time's up" stays after the count reaches zero. */
const UP_MS = 15_000;

/**
 * The class timer (2026-12-10): the teacher's countdown, on every board in the room. It rings once
 * at zero, for those who watched it count down. Keyed by its end, so a new timer starts afresh.
 */
export function ClassTimer({ end, top }: { end: number; top: number }) {
  const t = useTranslations("Board");
  const [now, setNow] = useState(() => Date.now());
  const [start] = useState(() => Date.now());
  const rang = useRef(false);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, []);
  const left = Math.max(0, Math.ceil((end - now) / 1000));
  useEffect(() => {
    if (left > 0 || rang.current || start >= end) return;
    rang.current = true;
    bell();
  }, [left, start, end]);
  if (now > end + UP_MS) return null;
  const up = left === 0;
  return (
    <div
      data-ui
      role="timer"
      aria-label={up ? t("timer.up") : t("timer.left")}
      className={`absolute z-20 flex min-h-11 items-center rounded-full px-4 text-lg font-bold tabular-nums ltr:end-3 rtl:end-28 shadow-[0_8px_24px_rgba(27,37,64,.2)] ${up ? "bg-red-600 text-white" : "bg-navy text-white"}`}
      style={{ top }}
    >
      {up ? t("timer.up") : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`}
    </div>
  );
}

/** A soft bell, made in the browser: no sound file to load. */
function bell() {
  const ctx = new AudioContext();
  const tone = ctx.createOscillator(),
    gain = ctx.createGain();
  tone.frequency.value = 880;
  gain.gain.setValueAtTime(0.2, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 1.2);
  tone.connect(gain).connect(ctx.destination);
  tone.onended = () => void ctx.close();
  tone.start();
  tone.stop(ctx.currentTime + 1.2);
}
