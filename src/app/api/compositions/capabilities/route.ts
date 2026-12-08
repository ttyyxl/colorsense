import { runApi, apiSuccess } from "@/lib/shared/api";
import { requireAuthenticatedUser } from "@/lib/shared/auth";
import { checkCompositionReadiness } from "@/lib/server/compositions/readiness";
import { createResourceService } from "@/lib/server/resources";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET() { return runApi(async ({ requestId }) => {
    const user = await requireAuthenticatedUser();
    let storageConfigured = false;
    try { createResourceService(); storageConfigured = true; } catch { /* Configuration check only; no Storage call. */ }
    return apiSuccess({ ...await checkCompositionReadiness(user.uid), storageConfigured,
        storage: storageConfigured ? "configured" : "unavailable", B: "pending_integration", C: "pending_integration" }, { requestId });
}); }
