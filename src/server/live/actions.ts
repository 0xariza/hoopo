"use server";

import { z } from "zod";
import { requireTeacher, requireUser } from "../auth/current";
import {
  closeRoom,
  ensureRoom,
  guestCount,
  joinToken,
  MAX_GUESTS,
  liveKitUrl,
  muteTrack,
  removeFromRoom,
  roomParticipants,
  setAttributes,
  setScreenShare,
} from "./livekit";
import { teacherLevelCheck, visitorLevelCheck } from "./level-check";
import { guestRoom, isGuestIdentity, newGuestIdentity } from "./guest";
import { recordRemoval, recordRoomEnd, roomFor, type RoomError, type RoomInfo } from "./room";

/** Error keys map to messages under `Classroom.errors`. */
export type LiveError = RoomError | "unavailable" | "failed" | "full" | "name";
export type JoinResult =
  { ok: true; url: string; token: string; identity: string } | { ok: false; error: LiveError };
export type ModerationResult = { ok: true } | { ok: false; error: LiveError };

const sessionId = z.uuid();
/** Someone in the room: a user (their id) or a guest. */
const identity = z.union([z.uuid(), z.string().refine(isGuestIdentity)]);
const guestName = z.string().trim().min(1).max(40);

async function connect(
  identity: string,
  room: Pick<RoomInfo, "room" | "name" | "role" | "closesAt"> & { guest?: boolean },
  capacity: number,
): Promise<JoinResult> {
  try {
    await ensureRoom(room.room, capacity);
    return { ok: true, url: liveKitUrl(), token: await joinToken(identity, room), identity };
  } catch (error) {
    console.error("LiveKit join failed", error);
    return { ok: false, error: "unavailable" };
  }
}

/** A LiveKit token for this session's room, if the join rule (PLAN §4) lets this user in now. */
export async function joinRoomAction(id: string): Promise<JoinResult> {
  const user = await requireUser();
  const parsed = sessionId.safeParse(id);
  if (!parsed.success) return { ok: false, error: "notFound" };
  const access = await roomFor(user, parsed.data);
  if (!access.ok) return { ok: false, error: access.error };
  return connect(user.id, access.room, access.room.capacity);
}

/**
 * A guest's way into a session, with no login: the code from the class's share link and the name
 * they typed. At most `MAX_GUESTS` at a time; each join is a new guest identity.
 */
export async function joinGuestAction(code: string, name?: string): Promise<JoinResult> {
  const parsed = guestName.safeParse(name);
  if (!parsed.success) return { ok: false, error: "name" };
  const access = await guestRoom(String(code));
  if (!access.ok) return { ok: false, error: access.error };
  try {
    if ((await guestCount(access.room.room)) >= MAX_GUESTS) return { ok: false, error: "full" };
  } catch (error) {
    console.error("LiveKit guest count failed", error);
    return { ok: false, error: "unavailable" };
  }
  const room = { ...access.room, name: parsed.data, guest: true };
  return connect(newGuestIdentity(), room, access.room.capacity);
}

/** The visitor's way into their level check, with no login: the code from their link. */
export async function joinLevelCheckAction(code: string): Promise<JoinResult> {
  const access = await visitorLevelCheck(String(code));
  if (!access.ok) return { ok: false, error: access.error };
  return connect(access.room.visitorIdentity, access.room, 1);
}

/** The teacher's way into one of their booked level checks. */
export async function teacherJoinLevelCheckAction(slotId: string): Promise<JoinResult> {
  const teacher = await requireTeacher();
  const access = await teacherLevelCheck(teacher.teacherId, String(slotId));
  if (!access.ok) return { ok: false, error: access.error };
  return connect(teacher.id, access.room, 1);
}

/** The teacher's moderation runs only while they may be in that room themselves. */
async function moderate(
  id: string,
  run: (session: string) => Promise<unknown>,
): Promise<ModerationResult> {
  const teacher = await requireTeacher();
  const parsed = sessionId.safeParse(id);
  if (!parsed.success) return { ok: false, error: "notFound" };
  const access = await roomFor(teacher, parsed.data);
  if (!access.ok) return { ok: false, error: access.error };
  try {
    await run(parsed.data);
    return { ok: true };
  } catch (error) {
    console.error("LiveKit moderation failed", error);
    return { ok: false, error: "failed" };
  }
}

const sources = z.enum(["microphone", "camera"]);

/** Turns off someone's microphone or camera. They can turn it back on themselves. */
export async function muteAction(id: string, who: string, source: "microphone" | "camera") {
  const target = identity.safeParse(who);
  const kind = sources.safeParse(source);
  if (!target.success || !kind.success) return { ok: false, error: "failed" } as const;
  return moderate(id, async (session) => {
    const [person] = (await roomParticipants(session)).filter((p) => p.identity === target.data);
    const sid = kind.data === "microphone" ? person?.micSid : person?.cameraSid;
    if (sid) await muteTrack(session, target.data, sid);
  });
}

/** Turns off every learner's microphone. */
export async function muteAllAction(id: string) {
  return moderate(id, async (session) => {
    const learners = (await roomParticipants(session)).filter((p) => p.role !== "teacher");
    await Promise.all(
      learners.flatMap((p) => (p.micSid ? [muteTrack(session, p.identity, p.micSid)] : [])),
    );
  });
}

/**
 * Removes a learner from the room for the rest of this session. A guest is only put out: the
 * share link still works for them until the class ends.
 */
export async function removeAction(id: string, who: string) {
  const target = identity.safeParse(who);
  if (!target.success) return { ok: false, error: "failed" } as const;
  return moderate(id, async (session) => {
    if (!isGuestIdentity(target.data)) await recordRemoval(session, target.data);
    await removeFromRoom(session, target.data);
  });
}

/**
 * Ends the class for everyone: closes the room, so learners and guests are disconnected and can't
 * come back to this session; the share link stops working. The teacher can still come back in.
 */
export async function endClassAction(id: string) {
  return moderate(id, async (session) => {
    await recordRoomEnd(session);
    await closeRoom(session);
  });
}

/**
 * Gives a learner the turn to speak (and lowers their hand), or takes it back. Only one learner
 * holds the turn at a time.
 */
export async function setTurnAction(id: string, who: string, on: boolean) {
  const target = identity.safeParse(who);
  if (!target.success) return { ok: false, error: "failed" } as const;
  return moderate(id, async (session) => {
    if (on) {
      const others = (await roomParticipants(session)).filter(
        (p) => p.identity !== target.data && p.turn,
      );
      await Promise.all(others.map((p) => setAttributes(session, p.identity, { turn: "" })));
    }
    await setAttributes(session, target.data, on ? { hand: "", turn: "1" } : { turn: "" });
  });
}

/** Lets one learner write on the class board, or takes it back (the `write` attribute tells the room). */
export async function setWriteAction(id: string, who: string, on: boolean) {
  const target = identity.safeParse(who);
  if (!target.success) return { ok: false, error: "failed" } as const;
  return moderate(id, async (session) => {
    const learners = (await roomParticipants(session)).filter((p) => p.role !== "teacher");
    if (!learners.some((p) => p.identity === target.data)) return;
    await setAttributes(session, target.data, { write: on ? "1" : "" });
  });
}

/**
 * Lets a learner share their screen, or takes it back. Only one learner may at a time: allowing
 * one takes it back from the other (and stops their share).
 */
export async function setShareAction(id: string, who: string, on: boolean) {
  const target = identity.safeParse(who);
  if (!target.success) return { ok: false, error: "failed" } as const;
  return moderate(id, async (session) => {
    const learners = (await roomParticipants(session)).filter((p) => p.role !== "teacher");
    // Not a learner in the room (Mona herself, or gone): Mona's own rights never change here.
    if (!learners.some((p) => p.identity === target.data)) return;
    if (on) {
      const others = learners.filter((p) => p.identity !== target.data && p.share);
      await Promise.all(others.map((p) => setScreenShare(session, p.identity, false)));
    }
    await setScreenShare(session, target.data, on);
  });
}
