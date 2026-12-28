import type { BoardDoc } from "./scene";

/**
 * A board's newest writing on this device, kept until the server has it (2026-12-28), and `known`:
 * the versions the server may have from here, the one the writing started from and each one sent
 * since (an answer can get lost on the way). null: a board without a version, or none yet.
 */
export type Draft = { doc: BoardDoc; known: (string | null)[]; at: number };

/** The board as a version of its own: each change gets one, so a saved board says which it is. */
export const stamp = (doc: BoardDoc): BoardDoc => ({ ...doc, rev: crypto.randomUUID() });

export const versionOf = (doc: BoardDoc | null) => doc?.rev ?? null;

/**
 * What to do with the writing found on this device when the board opens. saved: the server has it.
 * newer: it continues the server's board. ask: the board was changed elsewhere since, so only the
 * teacher can say which one to keep.
 */
export function compareDraft(draft: Draft, server: BoardDoc | null): "saved" | "newer" | "ask" {
  if (draft.doc.rev && draft.doc.rev === server?.rev) return "saved";
  return draft.known.includes(versionOf(server)) ? "newer" : "ask";
}
