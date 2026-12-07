import { describe, expect, it } from "vitest";
import {
  formatJalaliMonth,
  jalaliMonthKey,
  recentJalaliMonths,
  formatDate,
  formatDayParts,
  formatTime,
  formatToman,
  formatCompact,
  fromTehranTime,
  tehranDateKey,
  toLatinDigits,
} from "../format";

// 2026-10-13 14:30 UTC = 18:00 Tehran = Tuesday 21 Mehr 1405
const d = new Date("2026-10-13T14:30:00Z");

describe("formatDate", () => {
  it("uses the Jalali calendar and Persian digits for fa", () => {
    expect(formatDate(d, "fa")).toBe("سه‌شنبه ۲۱ مهر ۱۴۰۵");
  });
  it("uses the Gregorian calendar for en", () => {
    expect(formatDate(d, "en")).toBe("Tue 13 Oct 2026");
  });
  it("uses the Tehran date, not UTC", () => {
    // 21:00 UTC on 13 Oct is already 14 Oct (Wednesday) in Tehran
    expect(formatDate(new Date("2026-10-13T21:00:00Z"), "en")).toBe("Wed 14 Oct 2026");
  });
  it("handles the Jalali new year (Nowruz)", () => {
    // 1 Farvardin 1406 = 21 March 2027
    expect(formatDate(new Date("2027-03-21T08:00:00Z"), "fa", { weekday: false })).toBe(
      "۱ فروردین ۱۴۰۶",
    );
  });
});

describe("formatTime", () => {
  it("formats Tehran time in both locales", () => {
    expect(formatTime(d, "fa")).toBe("۱۸:۰۰");
    expect(formatTime(d, "en")).toBe("18:00");
  });
});

describe("formatDayParts", () => {
  it("splits a Tehran date into calendar-chip labels", () => {
    expect(formatDayParts(d, "fa")).toEqual({ weekday: "سه‌شنبه", day: "۲۱", month: "مهر" });
    expect(formatDayParts(d, "en")).toEqual({ weekday: "Tue", day: "13", month: "October" });
  });
});

describe("tehranDateKey", () => {
  it("returns the Tehran day, not the UTC day", () => {
    expect(tehranDateKey(d)).toBe("2026-10-13");
    expect(tehranDateKey(new Date("2026-10-13T21:00:00Z"))).toBe("2026-10-14");
  });
});

describe("fromTehranTime", () => {
  it("converts Tehran wall-clock time to the instant", () => {
    expect(fromTehranTime("2026-10-13", "18:00").toISOString()).toBe("2026-10-13T14:30:00.000Z");
  });
  it("round-trips with the formatters", () => {
    const t = fromTehranTime("2027-03-21", "09:30");
    expect(tehranDateKey(t)).toBe("2027-03-21");
    expect(formatTime(t, "en")).toBe("09:30");
  });
});

describe("formatToman", () => {
  it("groups digits per locale", () => {
    expect(formatToman(5_000_000, "fa")).toBe("۵٬۰۰۰٬۰۰۰ تومان");
    expect(formatToman(5_000_000, "en")).toBe("5,000,000 Toman");
  });
});

describe("formatCompact", () => {
  it("shortens big amounts in both locales", () => {
    expect(formatCompact(18_400_000, "fa")).toBe("۱۸٫۴\u00a0میلیون");
    expect(formatCompact(18_400_000, "en")).toBe("18.4m");
    expect(formatCompact(750_000, "fa")).toBe("۷۵۰\u00a0هزار");
  });
});

describe("toLatinDigits", () => {
  it("normalizes Persian and Arabic digits", () => {
    expect(toLatinDigits("۰۹۱۲۳۴۵۶۷۸۹")).toBe("09123456789");
    expect(toLatinDigits("٠١٢٣٤٥٦٧٨٩")).toBe("0123456789");
    expect(toLatinDigits("abc 12")).toBe("abc 12");
  });
});

describe("Jalali months", () => {
  it("keys an instant by its Tehran month, across the month boundary", () => {
    expect(jalaliMonthKey(fromTehranTime("2026-09-22", "23:59"))).toBe("1405-06");
    expect(jalaliMonthKey(fromTehranTime("2026-09-23", "00:00"))).toBe("1405-07");
  });

  it("lists recent months oldest first, each starting at 00:00 Tehran on the 1st", () => {
    const months = recentJalaliMonths(fromTehranTime("2026-10-14", "12:00"), 3);
    expect(months.map((m) => m.key)).toEqual(["1405-05", "1405-06", "1405-07"]);
    expect(months[2].date).toEqual(fromTehranTime("2026-09-23", "00:00"));
  });

  it("crosses into the previous year", () => {
    const months = recentJalaliMonths(fromTehranTime("2026-04-01", "12:00"), 2);
    expect(months.map((m) => m.key)).toEqual(["1404-12", "1405-01"]);
  });

  it("names the month in both locales", () => {
    const mehr = fromTehranTime("2026-10-14", "12:00");
    expect(formatJalaliMonth(mehr, "fa")).toBe("مهر");
    expect(formatJalaliMonth(mehr, "en")).toBe("Mehr");
  });
});
