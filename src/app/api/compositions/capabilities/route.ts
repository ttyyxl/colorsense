import { runApi, apiSuccess } from "@/lib/shared/api";
import { requireAuthenticatedUser } from "@/lib/shared/auth";
import { isDatabaseConfigured } from "@/lib/server/pg";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET() { return runApi(async ({ requestId }) => { await requireAuthenticatedUser(); return apiSuccess({ databaseReady: process.env.COMPOSITIONS_DB_READY === "true" && isDatabaseConfigured(), storage: "unavailable", B: "pending_integration", C: "pending_integration" }, { requestId }); }); }
