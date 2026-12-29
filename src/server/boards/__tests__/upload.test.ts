import { existsSync } from "node:fs";
import { mkdtemp, readdir, readFile, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/db";
import { files } from "@/db/schema";
import { MAX_FILE_BYTES } from "@/server/files/limits";
import { createPlan } from "@/server/plans/plans";
import { createClass, createLearner, createTeacher, createUser, resetDb } from "@/test/factories";
import { readableBoardFile } from "../board";
import { receiveBoardPart, type BoardPart } from "../upload";

const FILE = "7f0c0a0e-6d1c-4b43-9a55-1f2f3a4b5c6d";
const bytes = new Uint8Array(1000).map((_, i) => i % 251);
const dir = () => process.env.UPLOAD_DIR!;

beforeEach(async () => {
  await resetDb(db);
  process.env.UPLOAD_DIR = await mkdtemp(join(tmpdir(), "hoopo-uploads-"));
});

/** Mona's class with Sara in it; Reza teaches elsewhere. */
async function setup() {
  const teacherOf = async (phone: string) => {
    const user = await createUser(db, { phone, role: "teacher" });
    return { id: user.id, teacherId: (await createTeacher(db, user.id)).id };
  };
  const mona = await teacherOf("+989120000001");
  const reza = await teacherOf("+989120000009");
  const sara = await createUser(db, { phone: "+989120000002" });
  const learner = await createLearner(db, { userId: sara.id });
  const cls = await createClass(db, {
    teacherId: mona.teacherId,
    slots: [{ weekday: 0, time: "08:00" }],
    startsOn: "2026-10-24",
    sessionCount: 1,
    studentIds: [learner.id],
  });
  const part: BoardPart = {
    target: "session",
    targetId: cls.sessions[0].id,
    fileId: FILE,
    name: "p42.webp",
    type: "image/webp",
    size: bytes.length,
    from: 0,
  };
  const send = (from: number, to: number, change: Partial<BoardPart> = {}, who = mona) =>
    receiveBoardPart(who, { ...part, from, ...change }, bytes.slice(from, to));
  return { mona, reza, sara, send };
}

describe("a board file in pieces", () => {
  it("is there for the learners once it is whole, byte for byte", async () => {
    const { sara, send } = await setup();
    expect(await send(0, 400)).toEqual({ ok: true, received: 400 });
    expect(await readableBoardFile(sara.id, FILE)).toBeNull();
    expect(await send(400, 1000)).toEqual({ ok: true, received: 1000 });
    expect((await readableBoardFile(sara.id, FILE))?.sizeBytes).toBe(1000);
    expect(new Uint8Array(await readFile(join(dir(), FILE)))).toEqual(bytes);
    expect(await readdir(join(dir(), "parts"))).toEqual([]);
  });

  it("answers where to go on when a piece comes twice, too early, or after the end", async () => {
    const { send } = await setup();
    await send(0, 400);
    expect(await send(0, 400)).toEqual({ ok: true, received: 400 });
    expect(await send(700, 1000)).toEqual({ ok: true, received: 400 });
    await send(400, 1000);
    expect(await send(400, 1000)).toEqual({ ok: true, received: 1000 });
    expect(await db.select().from(files)).toHaveLength(1);
    expect(new Uint8Array(await readFile(join(dir(), FILE)))).toEqual(bytes);
  });

  it("refuses another teacher's board, other kinds of files, and too much", async () => {
    const { reza, send } = await setup();
    expect(await send(0, 400, {}, reza)).toEqual({ ok: false, error: "notFound" });
    expect(await send(0, 400, { type: "application/pdf" })).toEqual({
      ok: false,
      error: "file_type",
    });
    expect(await send(0, 400, { size: MAX_FILE_BYTES + 1 })).toEqual({
      ok: false,
      error: "file_size",
    });
    expect(await send(0, 400, { size: 300 })).toEqual({ ok: false, error: "invalid" });
    expect(existsSync(join(dir(), "parts"))).toBe(false);
  });

  it("never touches another teacher's file with the same id", async () => {
    const { mona, reza, send } = await setup();
    await send(0, 1000);
    const targetId = (await createPlan(reza.teacherId, null, { name: "Unit 1", color: "teal" }))!;
    const theirs = { target: "plan", targetId } as const;
    await expect(send(0, 1000, { ...theirs, name: "x.webp" }, reza)).rejects.toThrow();
    const [file] = await db.select().from(files).where(eq(files.id, FILE));
    expect(file).toMatchObject({ ownerUserId: mona.id, originalName: "p42.webp" });
  });

  it("throws away pieces left for more than a day", async () => {
    const { send } = await setup();
    await send(0, 400);
    const [left] = await readdir(join(dir(), "parts"));
    const old = new Date(Date.now() - 25 * 60 * 60 * 1000);
    await utimes(join(dir(), "parts", left), old, old);
    await send(0, 400, { fileId: "7f0c0a0e-6d1c-4b43-9a55-000000000000" });
    expect(await readdir(join(dir(), "parts"))).not.toContain(left);
  });
});
