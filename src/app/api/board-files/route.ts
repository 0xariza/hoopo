import { MAX_PART_BYTES } from "@/lib/board/send";
import { requireTeacher } from "@/server/auth/current";
import { boardPart, receiveBoardPart, type PartResult } from "@/server/boards/upload";

const answer = (result: PartResult) => Response.json(result, { status: result.ok ? 200 : 400 });

/**
 * One piece of a board page picture or clip, uploaded by the teacher (`sendInParts`): the piece is
 * the body, what it belongs to is in the address. A route, not a Server Action: Next runs actions
 * one at a time, so a PDF's pages would queue; fetches go up together. The session cookie is
 * SameSite=Lax, so another site can't post here as the teacher.
 */
export async function POST(request: Request) {
  const teacher = await requireTeacher();
  const part = boardPart.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!part.success || Number(request.headers.get("content-length")) > MAX_PART_BYTES)
    return answer({ ok: false, error: "invalid" });
  return answer(
    await receiveBoardPart(teacher, part.data, new Uint8Array(await request.arrayBuffer())),
  );
}
