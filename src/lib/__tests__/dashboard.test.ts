import { describe, expect, it } from "vitest";
import { incomeTrend, weekLoad } from "../dashboard";
import { fromTehranTime } from "../format";

const span = (date: string, time: string, minutes: number) => {
  const startsAt = fromTehranTime(date, time);
  return { startsAt, endsAt: new Date(startsAt.getTime() + minutes * 60_000) };
};

describe("weekLoad", () => {
  it("counts sessions per day from Saturday to Friday and sums the minutes", () => {
    const load = weekLoad(
      [
        span("2026-12-05", "10:00", 90), // Saturday
        span("2026-12-05", "18:00", 60),
        span("2026-12-07", "23:30", 60), // Monday, late evening in Tehran
        span("2026-12-11", "09:00", 30), // Friday
        span("2026-12-12", "09:00", 90), // next Saturday: not this week
      ],
      "2026-12-05",
    );
    expect(load.days.map((d) => d.key)).toEqual([
      "2026-12-05",
      "2026-12-06",
      "2026-12-07",
      "2026-12-08",
      "2026-12-09",
      "2026-12-10",
      "2026-12-11",
    ]);
    expect(load.days.map((d) => d.sessions)).toEqual([2, 0, 1, 0, 0, 0, 1]);
    expect(load.sessions).toBe(4);
    expect(load.minutes).toBe(240);
  });

  it("is an empty week with no sessions", () => {
    const load = weekLoad([], "2026-12-05");
    expect(load.sessions).toBe(0);
    expect(load.minutes).toBe(0);
    expect(load.days.every((d) => d.sessions === 0)).toBe(true);
  });
});

describe("incomeTrend", () => {
  const months = [{ key: "1405-07" }, { key: "1405-08" }, { key: "1405-09" }];

  it("lines up income by month and compares the last month with the one before", () => {
    const trend = incomeTrend(
      new Map([
        ["1405-08", 10_000_000],
        ["1405-09", 12_500_000],
        ["1405-01", 99],
      ]),
      months,
    );
    expect(trend.amounts).toEqual([0, 10_000_000, 12_500_000]);
    expect(trend.current).toBe(12_500_000);
    expect(trend.change).toBeCloseTo(0.25);
  });

  it("has no change when the month before had no income", () => {
    expect(incomeTrend(new Map([["1405-09", 5]]), months).change).toBeNull();
  });
});
