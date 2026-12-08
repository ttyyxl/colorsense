import { createHash } from "node:crypto";
import sharp from "sharp";
import { ApiError } from "../../shared/api-types";
import { SnapshotSchema, type Snapshot } from "../../composition/persistence/contracts";
import { MediaSaveSchema, MediaStatusSchema, MEDIA_SIZES, type MediaRole } from "../../composition/persistence/media-contracts";
import { compositionService, fromRow, type CompositionRepository } from "./repository";
import type { PersistentStorageAdapter } from "../resources/storage";

type Storage = Pick<PersistentStorageAdapter, "putWithId" | "getMetadata" | "read">;
const digest = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");
function resourceId(uid: string, operation: string, hash: string, role: MediaRole) {
    // Deterministic per owner/operation/content/role; retries cannot allocate different candidates.
    const b = Buffer.from(digest(JSON.stringify(["D04-media-v1", uid, operation, hash, role])).slice(0, 32), "hex");
    b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    const s = b.toString("hex");
    return `${s.slice(0,8)}-${s.slice(8,12)}-${s.slice(12,16)}-${s.slice(16,20)}-${s.slice(20)}`;
}
async function validatePng(bytes: Uint8Array, role: MediaRole) {
    if (!bytes.length || bytes.length > 8388608) throw new ApiError("VALIDATION_ERROR");
    try {
        const image = sharp(bytes, { limitInputPixels: 40000000 }), meta = await image.metadata(), size = MEDIA_SIZES[role];
        if (meta.format !== "png" || meta.width !== size.width || meta.height !== size.height || (meta.pages ?? 1) !== 1)
            throw new Error("Invalid PNG");
        await image.stats();
    } catch { throw new ApiError("VALIDATION_ERROR"); }
}
export function compositionMediaService(deps: {
    repo: CompositionRepository; storage: () => Storage;
    validateAssets: (snapshot: Snapshot, previous?: Snapshot) => Promise<void>;
}) {
    const compositions = compositionService(deps.repo);
    const authenticated = (uid: string) => { if (!uid.trim()) throw new ApiError("AUTH_REQUIRED"); };
    async function status(uid: string, raw: unknown) {
        authenticated(uid);
        const parsed = MediaStatusSchema.safeParse(raw);
        if (!parsed.success) throw new ApiError("VALIDATION_ERROR");
        const input = parsed.data;
        const saved = input.compositionId ? await compositions.get(uid, input.compositionId)
            : await deps.repo.byRequest(uid, input.clientRequestId).then(row => {
                if (!row) return null;
                if (row.user_id !== uid) throw new ApiError("NOT_FOUND");
                return fromRow(row);
            });
        if (saved?.status === "active" && saved.snapshot.media?.operationId === input.operationId)
            return { state: "committed" as const, saved };
        return { state: "unconfirmed" as const }; // Not evidence that an in-flight write failed.
    }
    async function save(uid: string, raw: unknown, images: Record<MediaRole, Uint8Array>) {
        authenticated(uid);
        const parsed = MediaSaveSchema.safeParse(raw);
        if (!parsed.success) throw new ApiError("VALIDATION_ERROR");
        const input = parsed.data;
        const prior = input.compositionId ? await compositions.get(uid, input.compositionId) : null;
        await deps.validateAssets(input.snapshot, prior?.snapshot);
        if (input.snapshot.items.some(item => item.source !== "demo")) throw new ApiError("FORBIDDEN");
        await validatePng(images.cover, "cover"); await validatePng(images.preview, "preview");
        const requestHash = digest(JSON.stringify([input, digest(images.cover), digest(images.preview)]));
        const target = { operationId: input.operationId, clientRequestId: input.clientRequestId, compositionId: input.compositionId };
        const existing = await status(uid, target);
        if (existing.state === "committed") {
            if (existing.saved.snapshot.media?.requestHash !== requestHash) throw new ApiError("CONFLICT");
            return existing.saved;
        }
        if (prior && prior.revision !== input.revision) throw new ApiError("CONFLICT");
        if (!input.compositionId && await deps.repo.byRequest(uid, input.clientRequestId)) throw new ApiError("CONFLICT");
        const storage = deps.storage(), context = { user: { uid }, purpose: "view" as const };
        const cover = await storage.putWithId(resourceId(uid, input.operationId, requestHash, "cover"),
            { bytes: images.cover, kind: "outfit_cover", mediaType: "image/png", access: "private" }, context);
        const preview = await storage.putWithId(resourceId(uid, input.operationId, requestHash, "preview"),
            { bytes: images.preview, kind: "outfit_canvas", mediaType: "image/png", access: "private" }, context);
        if (!cover.persisted || !preview.persisted || cover.mode !== "real" || preview.mode !== "real") throw new ApiError("UPSTREAM_ERROR");
        const ref = (r: typeof cover) => ({ resourceId: r.resource.resourceId, version: r.resource.version });
        const snapshot = SnapshotSchema.parse({ ...input.snapshot,
            cover: { ...ref(cover), mediaType: "image/png", width: 540, height: 675, status: "ready" },
            media: { schemaVersion: 1, operationId: input.operationId, requestHash, cover: ref(cover), preview: ref(preview) },
        });
        // No finally cleanup: a timeout/CAS failure does not prove candidates are unreferenced.
        try {
            return input.compositionId ? await compositions.update(uid, input.compositionId, { name: input.name, snapshot, revision: input.revision! })
                : await compositions.create(uid, { name: input.name, snapshot, clientRequestId: input.clientRequestId });
        } catch (error) {
            const outcome = await status(uid, target).catch(() => null);
            if (outcome?.state === "committed" && outcome.saved.snapshot.media?.requestHash === requestHash) return outcome.saved;
            throw error;
        }
    }
    async function read(uid: string, compositionId: string, role: MediaRole, revision: number) {
        authenticated(uid);
        const saved = await compositions.get(uid, compositionId);
        if (saved.revision !== revision) throw new ApiError("CONFLICT");
        const ref = saved.snapshot.media?.[role];
        if (!ref) throw new ApiError("NOT_FOUND");
        const storage = deps.storage(), user = { uid }, metadata = await storage.getMetadata(ref.resourceId, user);
        if (metadata.ownerUserId !== uid || metadata.ownerUid !== uid) throw new ApiError("FORBIDDEN");
        const size = MEDIA_SIZES[role];
        if (metadata.kind !== (role === "cover" ? "outfit_cover" : "outfit_canvas") || metadata.access !== "private"
            || metadata.version !== ref.version || metadata.status !== "active" || metadata.state !== "ready"
            || metadata.mediaType !== "image/png" || metadata.width !== size.width || metadata.height !== size.height)
            throw new ApiError("RESOURCE_UNAVAILABLE");
        const loaded = await storage.read(ref, { user, purpose: "view" });
        const current = await compositions.get(uid, compositionId);
        if (current.revision !== revision || JSON.stringify(current.snapshot.media?.[role]) !== JSON.stringify(ref)) throw new ApiError("CONFLICT");
        return loaded.bytes;
    }
    return { save, status, read };
}
