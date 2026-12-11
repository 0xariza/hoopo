import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { and, asc, eq, gt, isNull } from "drizzle-orm";
import { db } from "@/db";
import { classes, sessions, teachers } from "@/db/schema";
import { roomWindow } from "@/lib/room-window";
import {
  learnerCount,
  roomName,
  TEACHER_LATE_MINUTES,
  type RoomError,
  type RoomInfo,
} from "./room";

/** A guest's LiveKit identity: never a user id, so attendance and billing never see them. */
export const newGuestIdentity = () => `guest_${randomBytes(12).toString("base64url")}`;
export const isGuestIdentity = (identity: string) => /^guest_[\w-]{16}$/.test(identity);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** 22 characters of session id, then 16 of signature. */
const CODE = /^[\w-]{38}$/;

function signature(sessionId: string) {
  const secret = process.env.LIVEKIT_API_SECRET;
  if (!secret) throw new Error("LIVEKIT_API_SECRET is not set");
  return createHmac("sha256", secret)
    .update(`guest-link:${sessionId.toLowerCase()}`)
    .digest()
    .subarray(0, 12);
}

/**
 * The code in a session's share link (`/j/<code>`). It is signed, not stored: the same session
 * always gives the same link, and it stops working when the session's room does (`guestRoom`).
 */
export function guestCode(sessionId: string) {
  const id = Buffer.from(sessionId.replaceAll("-", ""), "hex").toString("base64url");
  return id + signature(sessionId).toString("base64url");
}

/** The session a share-link code belongs to, or null when the code is not one we signed. */
export function sessionOfCode(code: string): string | null {
  if (!CODE.test(code)) return null;
  const hex = Buffer.from(code.slice(0, 22), "base64url").toString("hex");
  const sessionId = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  if (!UUID.test(sessionId)) return null;
  const given = Buffer.from(code.slice(22), "base64url");
  const wanted = signature(sessionId);
  return given.length === wanted.length && timingSafeEqual(given, wanted) ? sessionId : null;
}

export type GuestAccess =
  | { ok: true; room: RoomInfo }
  | { ok: false; error: RoomError; /** With `tooEarly`. */ opensAt?: Date };

/**
 * A guest's way into a session, with no login (PLAN decisions log): from when learners may come in
 * until the teacher ends the class from the room, marks it held or cancels it. If the teacher
 * forgets, the link stops when the teacher's own room window closes.
 */
export async function guestRoom(code: string, now = new Date()): Promise<GuestAccess> {
  const sessionId = sessionOfCode(String(code));
  if (!sessionId) return { ok: false, error: "notFound" };
  const [s] = await db
    .select({
      status: sessions.status,
      kind: sessions.kind,
      startsAt: sessions.startsAt,
      endsAt: sessions.endsAt,
      roomEndedAt: sessions.roomEndedAt,
      classId: sessions.classId,
      nameFa: classes.nameFa,
      nameEn: classes.nameEn,
      level: classes.level,
      capacity: learnerCount,
      teacherUserId: teachers.userId,
    })
    .from(sessions)
    .innerJoin(classes, eq(classes.id, sessions.classId))
    .innerJoin(teachers, eq(teachers.id, sessions.teacherId))
    .where(eq(sessions.id, sessionId));
  if (!s) return { ok: false, error: "notFound" };
  if (s.status !== "scheduled") return { ok: false, error: "closed" };
  if (s.roomEndedAt) return { ok: false, error: "ended" };
  const { opensAt } = roomWindow("student", s);
  const { closesAt } = roomWindow("teacher", s);
  if (now < opensAt) return { ok: false, error: "tooEarly", opensAt };
  if (now > closesAt) return { ok: false, error: "ended" };
  return {
    ok: true,
    room: {
      sessionId,
      classId: s.classId,
      room: roomName(sessionId),
      role: "student",
      name: "",
      nameFa: s.nameFa,
      nameEn: s.nameEn,
      level: s.level,
      kind: s.kind,
      capacity: s.capacity,
      startsAt: s.startsAt,
      endsAt: s.endsAt,
      closesAt,
      teacherUserId: s.teacherUserId,
    },
  };
}

/**
 * The session the class's share link is for: the one going on now (until the teacher's room
 * closes, so a class that runs over keeps its link), else the next one. Make-ups count too.
 * Sessions the teacher ended, marked held or cancelled are skipped.
 */
export async function currentSession(classId: string, now = new Date()) {
  const [s] = await db
    .select({ id: sessions.id })
    .from(sessions)
    .where(
      and(
        eq(sessions.classId, classId),
        eq(sessions.status, "scheduled"),
        isNull(sessions.roomEndedAt),
        gt(sessions.endsAt, new Date(now.getTime() - TEACHER_LATE_MINUTES * 60_000)),
      ),
    )
    .orderBy(asc(sessions.startsAt))
    .limit(1);
  return s?.id ?? null;
}

/**
 * The class's share link (`/j/<code>`) for its current (or else next) session: learners go to
 * their room, anyone else joins as a guest until the class ends. Null when no session is left.
 */
export async function classShareUrl(classId: string, now = new Date()) {
  const sessionId = await currentSession(classId, now);
  return sessionId ? `${process.env.APP_URL}/j/${guestCode(sessionId)}` : null;
}
