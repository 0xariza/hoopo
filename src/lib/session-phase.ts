import { roomWindow } from "./room-window";

/**
 * Where a session stands right now:
 * - `upcoming`: hasn't started (can be cancelled)
 * - `live`: on now (Mona can enter the room, then mark it held)
 * - `ended`: over but not confirmed yet
 * - `held` / `cancelled`
 */
export type SessionPhase = "upcoming" | "live" | "ended" | "held" | "cancelled";

export function sessionPhase(
  s: { status: "scheduled" | "held" | "cancelled"; startsAt: Date; endsAt: Date },
  now: Date,
): SessionPhase {
  if (s.status !== "scheduled") return s.status;
  if (now < s.startsAt) return "upcoming";
  return now < s.endsAt ? "live" : "ended";
}

type StepSession = { phase: SessionPhase; startsAt: Date; endsAt: Date; homework: number };

/** The phase again at `now`, for a page that stays open while sessions start and end. */
export function phaseAt(s: StepSession, now: Date): SessionPhase {
  return s.phase === "held" || s.phase === "cancelled"
    ? s.phase
    : sessionPhase({ status: "scheduled", startsAt: s.startsAt, endsAt: s.endsAt }, now);
}

/** Whether Mona may be in this session's room at `now` (10 min early to 30 min late). */
export function teacherRoomOpen(s: StepSession, now: Date): boolean {
  if (s.phase === "held" || s.phase === "cancelled") return false;
  const w = roomWindow("teacher", s);
  return now >= w.opensAt && now <= w.closesAt;
}

/**
 * The one thing the class page puts first, in this order: a room that is open (or about to be),
 * a session waiting for attendance, homework for the last held session, then the next session.
 * Sessions come in date order.
 */
export type NextStep<S> =
  | { kind: "room"; session: S }
  | { kind: "attendance"; session: S }
  | { kind: "homework"; session: S }
  | { kind: "next"; session: S }
  | { kind: "none" };

export function nextStep<S extends StepSession>(sessions: S[], now: Date): NextStep<S> {
  const room =
    sessions.find((s) => teacherRoomOpen(s, now) && phaseAt(s, now) === "live") ??
    sessions.find((s) => teacherRoomOpen(s, now));
  if (room) return { kind: "room", session: room };
  const unmarked = sessions.find((s) => phaseAt(s, now) === "ended");
  if (unmarked) return { kind: "attendance", session: unmarked };
  const lastHeld = sessions.findLast((s) => s.phase === "held");
  if (lastHeld && lastHeld.homework === 0) return { kind: "homework", session: lastHeld };
  const next = sessions.find((s) => phaseAt(s, now) === "upcoming");
  return next ? { kind: "next", session: next } : { kind: "none" };
}
