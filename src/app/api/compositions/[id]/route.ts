import { UpdateSchema, DeleteSchema } from "@/lib/composition/persistence/contracts";
import { endpoint, body, service, validateAssets, validId } from "@/lib/server/compositions/http";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Context = {
    params: {
        id: string;
    };
};
export async function GET(_request: Request, { params }: Context) { return endpoint(uid => service.get(uid, validId(params.id))); }
export async function PATCH(request: Request, { params }: Context) { return endpoint(async (uid) => { const id = validId(params.id), input = await body(request, UpdateSchema), old = await service.get(uid, id); await validateAssets(input.snapshot, old.snapshot); return service.update(uid, id, input); }); }
export async function DELETE(request: Request, { params }: Context) { return endpoint(async (uid) => { const input = await body(request, DeleteSchema); return service.remove(uid, validId(params.id), input.revision); }); }
