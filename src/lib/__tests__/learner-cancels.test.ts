import { describe, expect, it } from "vitest";
import { freeLearnerCancels } from "../learner-cancels";

const s = (id: string, day: string, cancelledBy: string | null, status = "cancelled") => ({
  id,
  startsAt: new Date(`${day}T12:00:00Z`),
  status,
  cancelledBy,
});

describe("freeLearnerCancels", () => {
  it("frees the earliest learner cancel of each Jalali month only", () => {
    const free = freeLearnerCancels([
      s("azar-late", "2026-12-15", "learner"),
      s("azar-early", "2026-11-25", "learner"),
      s("dey", "2026-12-23", "learner"), // 2 Dey: a new month
      s("teacher", "2026-11-23", "teacher"),
      s("held", "2026-11-24", null, "held"),
    ]);
    expect([...free].sort()).toEqual(["azar-early", "dey"]);
  });

  it("ignores teacher cancels when picking the free one", () => {
    expect(freeLearnerCancels([s("t", "2026-11-25", "teacher")]).size).toBe(0);
  });
});
