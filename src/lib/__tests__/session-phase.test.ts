import { describe, expect, it } from "vitest";
import { nextStep, phaseAt, teacherRoomOpen, type SessionPhase } from "../session-phase";

const MIN = 60_000;
const base = new Date("2026-12-06T14:30:00Z");
const at = (minutes: number) => new Date(base.getTime() + minutes * MIN);

/** A 90-minute session starting `start` minutes after `base`. */
function session(id: string, start: number, phase: SessionPhase, homework = 0) {
  return { id, phase, startsAt: at(start), endsAt: at(start + 90), homework };
}

describe("phaseAt", () => {
  it("moves a scheduled session along with the clock and leaves held or cancelled alone", () => {
    const s = session("a", 0, "upcoming");
    expect(phaseAt(s, at(-1))).toBe("upcoming");
    expect(phaseAt(s, at(0))).toBe("live");
    expect(phaseAt(s, at(90))).toBe("ended");
    expect(phaseAt({ ...s, phase: "held" }, at(-60))).toBe("held");
    expect(phaseAt({ ...s, phase: "cancelled" }, at(30))).toBe("cancelled");
  });
});

describe("teacherRoomOpen", () => {
  it("opens 10 minutes before the start and closes 30 minutes after the end", () => {
    const s = session("a", 0, "upcoming");
    expect(teacherRoomOpen(s, at(-11))).toBe(false);
    expect(teacherRoomOpen(s, at(-10))).toBe(true);
    expect(teacherRoomOpen(s, at(120))).toBe(true);
    expect(teacherRoomOpen(s, at(121))).toBe(false);
  });

  it("stays shut for held and cancelled sessions", () => {
    expect(teacherRoomOpen(session("a", 0, "held"), at(5))).toBe(false);
    expect(teacherRoomOpen(session("a", 0, "cancelled"), at(5))).toBe(false);
  });
});

describe("nextStep", () => {
  it("puts the room first from 10 minutes before the start", () => {
    const list = [session("1", -2000, "held", 2), session("2", 8, "upcoming")];
    expect(nextStep(list, at(0))).toEqual({ kind: "room", session: list[1] });
    expect(nextStep(list, at(-20))).toEqual({ kind: "next", session: list[1] });
  });

  it("prefers the live session's room over one that just ended", () => {
    const list = [session("1", -100, "ended"), session("2", 5, "upcoming")];
    expect(nextStep(list, at(5))).toEqual({ kind: "room", session: list[1] });
  });

  it("asks for attendance once the room has closed", () => {
    const list = [session("1", -200, "ended"), session("2", 2000, "upcoming")];
    expect(nextStep(list, at(0))).toEqual({ kind: "attendance", session: list[0] });
  });

  it("asks for homework when the last held session has none", () => {
    const list = [
      session("1", -4000, "held", 0),
      session("2", -2000, "held", 0),
      session("3", 2000, "upcoming"),
    ];
    expect(nextStep(list, at(0))).toEqual({ kind: "homework", session: list[1] });
    list[1].homework = 1;
    expect(nextStep(list, at(0))).toEqual({ kind: "next", session: list[2] });
  });

  it("skips cancelled sessions and has nothing left after the last one", () => {
    const list = [session("1", -2000, "held", 1), session("2", 2000, "cancelled")];
    expect(nextStep(list, at(0))).toEqual({ kind: "none" });
  });
});
