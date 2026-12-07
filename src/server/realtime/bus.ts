import "server-only";
import { EventEmitter } from "node:events";

/**
 * "Something changed" signals for open pages. A signal carries no data, only whose data changed
 * (a teacher's world: the teacher and their learners); each page then reloads its own data with
 * its own login. In memory: the app runs as one Node server (infra/compose.yaml). Kept on
 * globalThis because route handlers and Server Actions can load separate copies of this module.
 */
const store = globalThis as unknown as { hoopoBus?: EventEmitter };
const bus = (store.hoopoBus ??= new EventEmitter().setMaxListeners(0));

/** Every open page of everyone. */
export const EVERYONE = "*";

/** Tells the open pages of these teachers and their learners to reload. */
export function publish(teacherIds: string[]): void {
  for (const id of new Set(teacherIds)) bus.emit(id);
}

/** Calls `onChange` when any of these teachers' worlds (or everyone's) changes; returns the unsubscribe. */
export function subscribe(teacherIds: string[], onChange: () => void): () => void {
  const channels = [...new Set([...teacherIds, EVERYONE])];
  for (const c of channels) bus.on(c, onChange);
  return () => {
    for (const c of channels) bus.off(c, onChange);
  };
}
