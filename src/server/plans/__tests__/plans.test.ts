import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/db";
import { boardFiles, files } from "@/db/schema";
import type { BoardDoc } from "@/lib/board/scene";
import { createClass, createLearner, createTeacher, createUser, resetDb } from "@/test/factories";
import { readableBoardFile } from "../../boards/board";
import {
  copyPlan,
  createFolder,
  createPlan,
  deleteFolder,
  deletePlan,
  folderView,
  hasPlans,
  movePlan,
  planPagesForSession,
  readablePlanFile,
  savePlan,
  sessionPlan,
  teacherPlan,
  updateFolder,
  updatePlan,
} from "../plans";

beforeEach(() => resetDb(db));

/** Mona with a class session and Sara in it; Reza is another teacher. */
async function setup() {
  const mona = await createUser(db, { phone: "+989120000001", role: "teacher" });
  const reza = await createUser(db, { phone: "+989120000009", role: "teacher" });
  const teacher = await createTeacher(db, mona.id);
  const other = await createTeacher(db, reza.id);
  const saraUser = await createUser(db, { phone: "+989120000002" });
  const sara = await createLearner(db, { userId: saraUser.id });
  const cls = await createClass(db, {
    teacherId: teacher.id,
    slots: [{ weekday: 0, time: "08:00" }],
    startsOn: "2026-10-24",
    sessionCount: 2,
    studentIds: [sara.id],
  });
  return { mona, reza, teacher, other, saraUser, sessions: cls.sessions };
}

const label = (name: string) => ({ name, color: "teal" as const });

async function upload(ownerUserId: string) {
  const [file] = await db
    .insert(files)
    .values({ ownerUserId, originalName: "page.png", mime: "image/png", sizeBytes: 1 })
    .returning();
  return file.id;
}

const withImage = (fileId: string): BoardDoc => ({
  v: 2,
  pages: [
    { id: "a", name: "Warm-up", frames: [], items: [] },
    {
      id: "b",
      frames: [],
      items: [{ id: "i", kind: "image", fileId, x: 0, y: 0, w: 10, h: 10 }],
    },
  ],
});

describe("library", () => {
  it("nests folders, lists a folder's folders and plans, and gives its path", async () => {
    const { teacher } = await setup();
    const adults = (await createFolder(teacher.id, null, label("Adults")))!;
    const a2 = (await createFolder(teacher.id, adults, { name: "A2", color: "cinnamon" }))!;
    const grammar = (await createFolder(teacher.id, a2, label("Grammar")))!;
    await createPlan(teacher.id, a2, label("Travel"));
    const past = (await createPlan(teacher.id, grammar, label("Past simple")))!;

    const top = await folderView(teacher.id, null);
    expect(top).toMatchObject({ path: [], folders: [{ name: "Adults", folders: 1 }], plans: [] });

    const view = await folderView(teacher.id, a2);
    expect(view?.path.map((f) => f.name)).toEqual(["Adults", "A2"]);
    expect(view?.folders).toEqual([
      { id: grammar, name: "Grammar", color: "teal", folders: 0, plans: 1 },
    ]);
    expect(view?.plans).toMatchObject([{ name: "Travel", pages: 1, uses: 0 }]);

    const plan = await teacherPlan(teacher.id, past);
    expect(plan?.path.map((f) => f.name)).toEqual(["Adults", "A2", "Grammar"]);
    expect(plan?.doc.pages).toHaveLength(1);
  });

  it("keeps each teacher to their own folders and plans", async () => {
    const { teacher, other } = await setup();
    expect(await hasPlans(teacher.id)).toBe(false);
    const mine = (await createFolder(teacher.id, null, label("Mine")))!;
    const plan = (await createPlan(teacher.id, mine, label("Plan")))!;
    expect(await hasPlans(teacher.id)).toBe(true);
    expect(await hasPlans(other.id)).toBe(false);

    expect(await folderView(other.id, mine)).toBeNull();
    expect(await folderView(other.id, null)).toMatchObject({ folders: [], plans: [] });
    expect(await createFolder(other.id, mine, label("In yours"))).toBeNull();
    expect(await createPlan(other.id, mine, label("In yours"))).toBeNull();
    expect(await teacherPlan(other.id, plan)).toBeNull();
    expect(await savePlan(other.id, plan, withImage(plan))).toBe(false);
    expect(await updatePlan(other.id, plan, label("Taken"))).toBe(false);
    expect(await updateFolder(other.id, mine, label("Taken"))).toBe(false);
    expect(await movePlan(other.id, plan, null)).toBe(false);
    expect(await copyPlan(other.id, plan, "Copy")).toBeNull();
    expect(await deletePlan(other.id, plan)).toBe(false);
    expect(await deleteFolder(other.id, mine)).toBe("notFound");
    // A plan can't move into someone else's folder either.
    const theirs = (await createFolder(other.id, null, label("Theirs")))!;
    expect(await movePlan(teacher.id, plan, theirs)).toBe(false);
  });

  it("renames, moves, copies and deletes plans; deletes only empty folders", async () => {
    const { teacher } = await setup();
    const box = (await createFolder(teacher.id, null, label("Box")))!;
    const plan = (await createPlan(teacher.id, box, label("Plan")))!;

    expect(await deleteFolder(teacher.id, box)).toBe("notEmpty");
    expect(await updatePlan(teacher.id, plan, { name: "Renamed", color: "red" })).toBe(true);
    const copy = (await copyPlan(teacher.id, plan, "Renamed (copy)"))!;
    expect((await teacherPlan(teacher.id, copy))?.plan).toMatchObject({
      name: "Renamed (copy)",
      color: "red",
      folderId: box,
    });
    expect(await movePlan(teacher.id, plan, null)).toBe(true);
    expect(await movePlan(teacher.id, copy, null)).toBe(true);
    expect((await folderView(teacher.id, null))?.plans).toHaveLength(2);

    expect(await deleteFolder(teacher.id, box)).toBe("ok");
    expect(await deletePlan(teacher.id, plan)).toBe(true);
    expect(await teacherPlan(teacher.id, plan)).toBeNull();
  });
});

describe("plans in sessions", () => {
  it("copies a plan's pages with new ids, opens its images to the session, and notes the use", async () => {
    const { mona, teacher, saraUser, sessions } = await setup();
    const image = await upload(mona.id);
    const plan = (await createPlan(teacher.id, null, label("Past simple")))!;
    await savePlan(teacher.id, plan, withImage(image));
    // Before: only Mona reads the image, as the plan's.
    expect(await readablePlanFile(mona.id, image)).not.toBeNull();
    expect(await readableBoardFile(saraUser.id, image)).toBeNull();

    const first = await planPagesForSession(teacher.id, sessions[0].id, plan);
    expect(first?.name).toBe("Past simple");
    expect(first?.pages.map((p) => p.name)).toEqual(["Warm-up", undefined]);
    expect(first?.pages.map((p) => p.id)).not.toContain("a");
    expect(await readableBoardFile(saraUser.id, image)).not.toBeNull();

    // The same plan in another session (and twice in one): new ids again, the image linked once each.
    const second = await planPagesForSession(teacher.id, sessions[1].id, plan);
    const again = await planPagesForSession(teacher.id, sessions[0].id, plan);
    expect(again?.pages[0].id).not.toBe(first?.pages[0].id);
    expect(second).not.toBeNull();
    expect(await db.select().from(boardFiles).where(eq(boardFiles.fileId, image))).toHaveLength(2);

    expect((await folderView(teacher.id, null))?.plans[0].uses).toBe(2);
    expect(await sessionPlan(teacher.id, sessions[0].id)).toEqual({
      id: plan,
      name: "Past simple",
      folderId: null,
    });
    // Deleting the plan forgets the uses; the sessions keep their images.
    await deletePlan(teacher.id, plan);
    expect(await sessionPlan(teacher.id, sessions[0].id)).toBeNull();
    expect(await readableBoardFile(saraUser.id, image)).not.toBeNull();
  });

  it("never opens another user's file, and refuses others' sessions and plans", async () => {
    const { reza, teacher, other, saraUser, sessions } = await setup();
    const theirs = await upload(reza.id);
    const plan = (await createPlan(teacher.id, null, label("Plan")))!;
    await savePlan(teacher.id, plan, withImage(theirs));

    expect(await planPagesForSession(teacher.id, sessions[0].id, plan)).not.toBeNull();
    expect(await readableBoardFile(saraUser.id, theirs)).toBeNull();
    expect(await readablePlanFile(saraUser.id, theirs)).toBeNull();

    expect(await planPagesForSession(other.id, sessions[0].id, plan)).toBeNull();
    const otherPlan = (await createPlan(other.id, null, label("Theirs")))!;
    expect(await planPagesForSession(teacher.id, sessions[0].id, otherPlan)).toBeNull();
    expect(await sessionPlan(other.id, sessions[0].id)).toBeNull();
  });
});
