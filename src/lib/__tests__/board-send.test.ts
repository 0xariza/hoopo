import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_PART_BYTES, sendInParts } from "../board/send";

const KB = 1024;
beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

/** A server on a line of `speed` bytes a second; `lose` says which pieces (by order) get lost. */
function line(speed: number, lose: (n: number) => "sent" | "answer" | null = () => null) {
  const server = { has: 0, pieces: [] as [number, number][] };
  const send = async (from: number, to: number) => {
    const lost = lose(server.pieces.push([from, to]));
    await new Promise((done) => setTimeout(done, ((to - from) / speed) * 1000));
    if (lost === "sent") throw new Error("lost");
    if (from === server.has) server.has = to;
    if (lost === "answer") throw new Error("lost");
    return server.has;
  };
  return { server, send };
}
/** Runs the send to its end, whatever it waits for. */
async function run(
  size: number,
  send: (from: number, to: number) => Promise<number | null>,
  signal = new AbortController().signal,
) {
  const shares: number[] = [];
  const done = sendInParts(size, send, (s) => shares.push(s), signal).catch((e: Error) => e);
  await vi.runAllTimersAsync();
  return { result: await done, shares };
}

describe("sendInParts", () => {
  it("sends every byte once, in order, and reports only what the server has", async () => {
    const { server, send } = line(400 * KB);
    const { result, shares } = await run(2000 * KB, send);
    expect(result).toBe(true);
    let at = 0;
    for (const [from, to] of server.pieces) {
      expect(from).toBe(at);
      at = to;
    }
    expect(at).toBe(2000 * KB);
    expect(shares).toEqual([...shares].sort((a, b) => a - b));
    expect(shares.at(-1)).toBe(1);
  });

  it("fits the pieces to the line: about a second each, never over the server's limit", async () => {
    const slow = line(50 * KB);
    await run(1000 * KB, slow.send);
    const [from, to] = slow.server.pieces.at(-2)!;
    expect((to - from) / KB).toBeCloseTo(50, 0);
    const fast = line(100_000 * KB);
    await run(10_000 * KB, fast.send);
    const sizes = fast.server.pieces.map(([a, b]) => b - a);
    expect(Math.max(...sizes)).toBe(MAX_PART_BYTES);
  });

  it("goes on after a lost piece or a lost answer, without starting over", async () => {
    const { server, send } = line(400 * KB, (n) => (n === 2 ? "sent" : n === 4 ? "answer" : null));
    const { result } = await run(2000 * KB, send);
    expect(result).toBe(true);
    expect(server.has).toBe(2000 * KB);
    expect(server.pieces.filter(([from]) => from === 0)).toHaveLength(1);
  });

  it("starts over when the server lost the pieces", async () => {
    const { server, send } = line(400 * KB);
    let calls = 0;
    const { result } = await run(1000 * KB, (from, to) => {
      if (++calls === 3) server.has = 0;
      return send(from, to);
    });
    expect(result).toBe(true);
    expect(server.has).toBe(1000 * KB);
  });

  it("gives up when nothing gets through, and stops at once when refused or taken away", async () => {
    const dead = line(400 * KB, () => "sent");
    expect((await run(1000 * KB, dead.send)).result).toBeInstanceOf(Error);
    expect(dead.server.pieces).toHaveLength(5);

    const no = vi.fn(async () => null);
    expect((await run(1000 * KB, no)).result).toBe(false);
    expect(no).toHaveBeenCalledTimes(1);

    const stop = new AbortController();
    const taken = vi.fn(async () => {
      stop.abort();
      return 10;
    });
    expect((await run(1000 * KB, taken, stop.signal)).result).toBeInstanceOf(Error);
    expect(taken).toHaveBeenCalledTimes(1);
  });
});
