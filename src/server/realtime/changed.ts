import "server-only";
import { refresh } from "next/cache";
import { getCurrentUser } from "../auth/current";
import { publish } from "./bus";
import { teacherIdsOf } from "./worlds";

/**
 * Server Actions call this after a change instead of `refresh()`: it refreshes the caller's page
 * and tells the other open pages of the same teacher's world to reload.
 */
export async function changed(): Promise<void> {
  refresh();
  await announce();
}

/** For actions that redirect (the redirect already shows fresh data to the caller). */
export async function announce(): Promise<void> {
  const user = await getCurrentUser();
  if (user) publish(await teacherIdsOf(user));
}
