import { connection } from "next/server";
import { isCronRequest } from "@/server/auth/cron";
import { runBillingSweepForAll } from "@/server/billing/sweep";

/**
 * Daily finance job, called by the VPS's host cron (infra/billing.sh): last month's drafts and the
 * due reminders for every teacher. A 500 when any teacher failed, so the cron log shows it.
 */
export async function POST(request: Request) {
  await connection();
  if (!isCronRequest(request.headers.get("authorization"))) {
    return new Response(null, { status: 401 });
  }
  const result = await runBillingSweepForAll();
  return Response.json(result, { status: result.failed ? 500 : 200 });
}
