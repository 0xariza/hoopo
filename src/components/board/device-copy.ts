"use client";

import type { Draft } from "@/lib/board/draft";

/**
 * The writing the server doesn't have yet, by board, in this browser's own database: a board can
 * be bigger than localStorage takes. Every call fails where the browser allows no storage.
 */
const STORE = "drafts";
let opening: Promise<IDBDatabase> | undefined;

const database = () =>
  (opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("hoopo-board", 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch((e) => {
    opening = undefined;
    throw e;
  }));

const done = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error);
  });

export async function readDraft(id: string): Promise<Draft | undefined> {
  const request: IDBRequest<Draft | undefined> = (await database())
    .transaction(STORE)
    .objectStore(STORE)
    .get(id);
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function writeDraft(id: string, draft: Draft) {
  const tx = (await database()).transaction(STORE, "readwrite");
  tx.objectStore(STORE).put(draft, id);
  await done(tx);
}

/** Forgets the writing; with `rev` only if it is still that version (another tab may have more). */
export async function dropDraft(id: string, rev?: string) {
  const tx = (await database()).transaction(STORE, "readwrite");
  const store = tx.objectStore(STORE);
  const request: IDBRequest<Draft | undefined> = store.get(id);
  request.onsuccess = () => {
    if (!rev || request.result?.doc.rev === rev) store.delete(id);
  };
  await done(tx);
}
