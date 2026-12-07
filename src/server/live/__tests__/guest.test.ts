import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/db";
import { sessions } from "@/db/schema";
import { fromTehranTime } from "@/lib/format";
import { createClass, createTeacher, createUser, resetDb } from "@/test/factories";
import {
  currentSession,
  guestCode,
  guestRoom,
  isGuestIdentity,
  newGuestIdentity,
  sessionOfCode,
} from "../guest";
import { recordRoomEnd } from "../room";

beforeAll(() => {
  process.env.LIVEKIT_API_SECRET = "secret-secret-secret-secret-secret";
});
beforeEach(() => resetDb(db));

const at = (time: string) => fromTehranTime("2026-10-24", time);

/** A Saturday 08:00–09:30 class, two sessions. */
async function setup() {
  const mona = await createUser(db, { phone: "+989120000001", role: "teacher" });
  const teacher = await createTeacher(db, mona.id);
  const cls = await createClass(db, {
    teacherId: teacher.id,
    slots: [{ weekday: 0, time: "08:00" }],
    startsOn: "2026-10-24",
    sessionCount: 2,
  });
  return { cls, first: cls.sessions[0], monaUserId: mona.id };
}

describe("guest link code", () => {
  const id = "0b7f3c1e-6a2d-4c8e-9f10-2b3c4d5e6f70";

  it("carries its session and only works when signed with our secret", () => {
    const code = guestCode(id);
    expect(code).toMatch(/^[\w-]{38}$/);
    expect(sessionOfCode(code)).toBe(id);
    // Same session, same link: the teacher can copy it again.
    expect(guestCode(id)).toBe(code);

    const forged = code.slice(0, 22) + "A".repeat(16);
    expect(sessionOfCode(forged)).toBeNull();
    expect(
      sessionOfCode(
        guestCode("1b7f3c1e-6a2d-4c8e-9f10-2b3c4d5e6f70").slice(0, 22) + code.slice(22),
      ),
    ).toBeNull();
    expect(sessionOfCode(id)).toBeNull();
    expect(sessionOfCode("short")).toBeNull();
  });

  it("gives every guest an identity that is never a user id", () => {
    const a = newGuestIdentity();
    expect(isGuestIdentity(a)).toBe(true);
    expect(newGuestIdentity()).not.toBe(a);
    expect(isGuestIdentity(id)).toBe(false);
  });
});

describe("guestRoom", () => {
  it("opens with the learners and stays open until the teacher's room closes", async () => {
    const { first } = await setup();
    const code = guestCode(first.id);

    expect(await guestRoom(code, at("07:54"))).toMatchObject({ ok: false, error: "tooEarly" });
    const open = await guestRoom(code, at("07:55"));
    expect(open).toMatchObject({ ok: true, room: { role: "student", room: `s_${first.id}` } });
    // Past the planned end (09:30) the class may still be going: the guest stays welcome.
    expect(await guestRoom(code, at("09:45"))).toMatchObject({ ok: true });
    expect(await guestRoom(code, at("10:01"))).toMatchObject({ ok: false, error: "ended" });
  });

  it("stops when the teacher ends the class, marks it held or cancels it", async () => {
    const { first } = await setup();
    const code = guestCode(first.id);

    await recordRoomEnd(first.id, at("08:50"));
    expect(await guestRoom(code, at("08:55"))).toMatchObject({ ok: false, error: "ended" });

    await db
      .update(sessions)
      .set({ roomEndedAt: null, status: "held" })
      .where(eq(sessions.id, first.id));
    expect(await guestRoom(code, at("08:55"))).toMatchObject({ ok: false, error: "closed" });
  });

  it("refuses a code that isn't ours, or a session that doesn't exist", async () => {
    await setup();
    expect(await guestRoom("x".repeat(38), at("08:00"))).toMatchObject({ error: "notFound" });
    expect(
      await guestRoom(guestCode("0b7f3c1e-6a2d-4c8e-9f10-2b3c4d5e6f70"), at("08:00")),
    ).toMatchObject({
      error: "notFound",
    });
  });
});

describe("currentSession (the class's share link)", () => {
  it("is the session going on now, also when it runs over, then the next one", async () => {
    const { cls, first } = await setup();
    expect(await currentSession(cls.id, at("07:00"))).toBe(first.id);
    expect(await currentSession(cls.id, at("08:30"))).toBe(first.id);
    // Planned end 09:30; the teacher may stay until 10:00.
    expect(await currentSession(cls.id, at("09:50"))).toBe(first.id);
    expect(await currentSession(cls.id, at("10:01"))).toBe(cls.sessions[1].id);
  });

  it("moves on once the teacher ends the class", async () => {
    const { cls, first } = await setup();
    await recordRoomEnd(first.id, at("08:40"));
    expect(await currentSession(cls.id, at("08:45"))).toBe(cls.sessions[1].id);
  });
});
