import { ApiError } from "@/lib/shared/api-types";
import { endpoint, service, validId } from "@/lib/server/compositions/http";
import { exportComposition } from "@/lib/composition/persistence/export";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request, { params }: {
    params: {
        id: string;
    };
}) {
    return endpoint(async (uid) => {
        const target = new URL(request.url).searchParams.get("target");
        if (target !== "B" && target !== "C")
            throw new ApiError("VALIDATION_ERROR");
        return exportComposition(await service.get(uid, validId(params.id)), target);
    });
}
