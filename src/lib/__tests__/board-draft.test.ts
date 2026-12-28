import { describe, expect, it } from "vitest";
import { compareDraft, stamp, versionOf, type Draft } from "../board/draft";
import { boardDoc, emptyBoard } from "../board/scene";

const start = stamp(emptyBoard("p1"));
const sent = stamp(start);
const written = stamp(sent);
const draft: Draft = { doc: written, known: [versionOf(start), versionOf(sent)], at: 0 };

describe("writing kept on the device", () => {
  it("gives every change its own version, which a save keeps", () => {
    expect(new Set([start.rev, sent.rev, written.rev]).size).toBe(3);
    expect(boardDoc.parse(written)).toEqual(written);
  });

  it("continues the board it started from", () => {
    expect(compareDraft(draft, start)).toBe("newer");
  });

  it("continues a save whose answer got lost", () => {
    expect(compareDraft(draft, sent)).toBe("newer");
  });

  it("is nothing new when the server has it", () => {
    expect(compareDraft(draft, written)).toBe("saved");
  });

  it("asks when the board was changed elsewhere since", () => {
    expect(compareDraft(draft, stamp(start))).toBe("ask");
    expect(compareDraft(draft, null)).toBe("ask");
  });

  it("continues a board that had no version, or was not made yet", () => {
    const first: Draft = { doc: written, known: [null], at: 0 };
    expect(compareDraft(first, null)).toBe("newer");
    expect(compareDraft(first, emptyBoard("p1"))).toBe("newer");
    expect(compareDraft(first, start)).toBe("ask");
  });
});
