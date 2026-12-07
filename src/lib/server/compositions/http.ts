import { z } from "zod";
import { parseJson, apiSuccess, runApi, callUpstream } from "../../shared/api";
import { ApiError } from "../../shared/api-types";
import { requireAuthenticatedUser } from "../../shared/auth";
import { demoWardrobeProvider } from "../../composition/demo-assets";
import { type Snapshot } from "../../composition/persistence/contracts";
import { compositionService, repository, requireDatabaseReady } from "./repository";
export const service = compositionService(repository);
export async function body<T>(request: Request, schema: z.ZodType<T>): Promise<T> {
    const reader = request.body?.getReader();
    if (!reader)
        throw new ApiError("VALIDATION_ERROR");
    let size = 0;
    const chunks: Uint8Array[] = [];
    for (;;) {
        const { done, value } = await reader.read();
        if (done)
            break;
        size += value.length;
        if (size > 131072) {
            await reader.cancel();
            throw new ApiError("VALIDATION_ERROR");
        }
        chunks.push(value);
    }
    const text = Buffer.concat(chunks).toString("utf8");
    return parseJson(new Request("http://local.invalid", { method: "POST", body: text }), schema);
}
export function endpoint(handler: (uid: string, requestId: string) => Promise<unknown>, guards = { user: requireAuthenticatedUser as () => Promise<{
        uid: string;
    } | null>, ready: requireDatabaseReady }) {
    return runApi(async ({ requestId }) => {
        const user = await guards.user();
        if (!user)
            throw new ApiError("AUTH_REQUIRED");
        guards.ready();
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
            return apiSuccess(await callUpstream(() => Promise.race([handler(user.uid, requestId), new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new DOMException("Upstream timeout", "TimeoutError")), 15000); })])), { requestId });
        }
        finally {
            if (timer)
                clearTimeout(timer);
        }
    });
}
export function validId(value: string) { if (!z.uuid().safeParse(value).success)
    throw new ApiError("VALIDATION_ERROR"); return value; }
export async function validateAssets(snapshot: Snapshot, previous?: Snapshot) {
    // Existing JSON APIs cannot attach caller-selected media. Only the media save orchestrator binds uploads.
    if (snapshot.media || snapshot.cover.status !== "unavailable") throw new ApiError("FORBIDDEN");
    const catalog = await demoWardrobeProvider.load(new AbortController().signal);
    for (const item of snapshot.items) {
        const asset = catalog.assets.find(a => a.itemId === item.itemId);
        if (item.source === "demo" && asset && asset.category === item.category && asset.resourceId === item.resourceId && asset.ownership === item.ownership && asset.ownerUserId === item.sourceOwnerUserId && asset.name === item.name)
            continue;
        // 已失效元素只保留原引用，允许调整布局，不从旧引用直接读取原图。
        const old = previous?.items.find(i => i.itemId === item.itemId);
        if (old && old.category === item.category && old.resourceId === item.resourceId && old.source === item.source && old.sourceOwnerUserId === item.sourceOwnerUserId && old.name === item.name && old.ownership === item.ownership)
            continue;
        throw new ApiError("FORBIDDEN");
    }
}
