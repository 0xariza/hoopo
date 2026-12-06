import { z } from "zod";
import { boardScene, learnerItem } from "./scene";

/**
 * What travels on the room's "board" text streams. The teacher sends the whole board; a learner
 * asks for it ("hello") and, when allowed, sends what they add. Anyone in the room can send
 * anything, so every message is checked, and only the teacher's boards are shown.
 */
export const boardMessage = z.discriminatedUnion("t", [
  z.object({ t: z.literal("scene"), scene: boardScene }),
  z.object({ t: z.literal("hello") }),
  z.object({ t: z.literal("add"), item: learnerItem }),
]);
export type BoardMessage = z.infer<typeof boardMessage>;

/** The world box the teacher sees, for learners who follow the teacher's view. */
export const viewBox = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  w: z.number().finite().positive(),
  h: z.number().finite().positive(),
});

/** The message, or null when it isn't JSON of that shape. */
export function parseMessage<T>(schema: z.ZodType<T>, text: string): T | null {
  try {
    const parsed = schema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
