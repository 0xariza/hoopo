/**
 * Sends a file in pieces, each answered by the server. A browser counts a byte as sent once the
 * system has it, and on a slow line that is long before it arrives: one big request stands at 100%
 * for most of its time. Here the progress is what the server has, a line that goes silent is
 * noticed, and after a lost connection the file goes on from where it was.
 */

/** The biggest piece, and the most the server takes at once. */
export const MAX_PART_BYTES = 1024 * 1024;
const MIN_PART_BYTES = 32 * 1024;
const FIRST_PART_BYTES = 64 * 1024;
/** A piece should take about this long: shorter wastes the line, longer makes the progress jump. */
const PART_MS = 1000;
/** Tries in a row that bring nothing further, before it is given up; the wait grows with each. */
const TRIES = 5;
const RETRY_MS = 1000;

/** Sends bytes `from` to `to`; how many the server has now, or null when it refuses the file. */
export type SendPart = (from: number, to: number) => Promise<number | null>;

/** True when the whole file arrived, false when it was refused; throws when the line stays lost. */
export async function sendInParts(
  size: number,
  send: SendPart,
  onProgress: (share: number) => void,
  signal: AbortSignal,
): Promise<boolean> {
  let from = 0;
  let part = FIRST_PART_BYTES;
  let failed = 0;
  while (from < size) {
    signal.throwIfAborted();
    const start = performance.now();
    const received = await send(from, Math.min(size, from + part)).catch(() => from);
    signal.throwIfAborted();
    if (received === null) return false;
    if (received > from) {
      failed = 0;
      // As much as this line carries in the time a piece should take, at most twice the last one.
      const fits = (part * PART_MS) / Math.max(1, performance.now() - start);
      part = Math.round(Math.min(MAX_PART_BYTES, part * 2, Math.max(MIN_PART_BYTES, fits)));
    } else {
      if (++failed === TRIES) throw new Error("upload");
      part = Math.max(MIN_PART_BYTES, Math.round(part / 2));
      await new Promise((done) => setTimeout(done, RETRY_MS * failed));
    }
    // Less than before when the server lost the pieces: it says where to go on from.
    from = received;
    onProgress(from / size);
  }
  return true;
}
