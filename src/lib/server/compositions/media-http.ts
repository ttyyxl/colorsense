import { z } from "zod";
import { runApi, apiSuccess, callUpstream } from "../../shared/api";
import { ApiError } from "../../shared/api-types";
import { requireAuthenticatedUser } from "../../shared/auth";
import { createResourceService } from "../resources";
import { repository, requireDatabaseReady } from "./repository";
import { validateAssets } from "./http";
import { compositionMediaService } from "./media";

const MAX_BODY = 17 * 1024 * 1024;
export async function parseMediaBody(request: Request) {
    const type = request.headers.get("content-type") ?? "";
    if (!type.startsWith("multipart/form-data;") || Number(request.headers.get("content-length")) > MAX_BODY)
        throw new ApiError("VALIDATION_ERROR");
    const reader = request.body?.getReader();
    if (!reader) throw new ApiError("VALIDATION_ERROR");
    const chunks: Uint8Array[] = []; let length = 0;
    for (;;) {
        const next = await reader.read(); if (next.done) break;
        length += next.value.length;
        if (length > MAX_BODY) { await reader.cancel(); throw new ApiError("VALIDATION_ERROR"); }
        chunks.push(next.value);
    }
    try {
        const form = await new Response(Buffer.concat(chunks), { headers: { "Content-Type": type } }).formData();
        const names = [...form.keys()];
        if (names.length !== 3 || ["metadata", "cover", "preview"].some(name => form.getAll(name).length !== 1)
            || names.some(name => !["metadata", "cover", "preview"].includes(name))) throw new Error();
        const metadata = form.get("metadata"), cover = form.get("cover"), preview = form.get("preview");
        if (typeof metadata !== "string" || Buffer.byteLength(metadata) > 131072 || !cover || !preview
            || typeof cover === "string" || typeof preview === "string"
            || [cover, preview].some(file => file.type !== "image/png" || file.size === 0 || file.size > 8388608)) throw new Error();
        return { metadata: JSON.parse(metadata) as unknown,
            images: { cover: new Uint8Array(await cover.arrayBuffer()), preview: new Uint8Array(await preview.arrayBuffer()) } };
    } catch { throw new ApiError("VALIDATION_ERROR"); }
}

const defaults = {
    user: requireAuthenticatedUser as () => Promise<{ uid: string } | null>, ready: requireDatabaseReady,
    service: compositionMediaService({ repo: repository, storage: createResourceService, validateAssets }),
};
export function mediaHandlers(deps = defaults) {
    async function actor() {
        const user = await deps.user(); if (!user) throw new ApiError("AUTH_REQUIRED");
        deps.ready(); return user;
    }
    return {
        save: (request: Request) => runApi(async ({ requestId }) => {
            const user = await actor(), body = await parseMediaBody(request);
            return apiSuccess(await callUpstream(() => deps.service.save(user.uid, body.metadata, body.images)), { requestId });
        }),
        status: (request: Request) => runApi(async ({ requestId }) => {
            const user = await actor(), url = new URL(request.url), entries = [...url.searchParams];
            if (new Set(entries.map(([key]) => key)).size !== entries.length) throw new ApiError("VALIDATION_ERROR");
            const query = Object.fromEntries(entries);
            return apiSuccess(await callUpstream(() => deps.service.status(user.uid, { ...query, compositionId: query.compositionId || null })), { requestId });
        }),
        read: (request: Request, id: string, role: string) => runApi(async () => {
            const user = await actor();
            const parsed = z.object({ id: z.uuid(), role: z.enum(["cover", "preview"]), revision: z.coerce.number().int().positive() })
                .safeParse({ id, role, revision: new URL(request.url).searchParams.get("revision") });
            if (!parsed.success) throw new ApiError("VALIDATION_ERROR");
            const bytes = await callUpstream(() => deps.service.read(user.uid, parsed.data.id, parsed.data.role, parsed.data.revision));
            return new Response(new Uint8Array(bytes), { headers: {
                "Content-Type": "image/png", "Content-Length": String(bytes.length), "Cache-Control": "private, no-store",
                "X-Content-Type-Options": "nosniff", "Content-Disposition": "inline",
            } });
        }),
    };
}
