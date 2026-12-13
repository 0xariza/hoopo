import { uploadBoardImageAction } from "@/server/boards/actions";
import { uploadPlanImageAction } from "@/server/plans/actions";

/**
 * A board page picture or clip, uploaded by the teacher. A route, not a Server Action: Next runs
 * actions one at a time, so a PDF's pages would queue; fetches go up together. The session cookie
 * is SameSite=Lax, so another site can't post here as the teacher.
 */
export async function POST(request: Request) {
  const form = await request.formData();
  const id = String(form.get("id") ?? "");
  const result = await (
    form.get("target") === "plan" ? uploadPlanImageAction : uploadBoardImageAction
  )(id, form);
  return Response.json(result, { status: result.ok ? 200 : 400 });
}
