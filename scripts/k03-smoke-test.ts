import { randomUUID, createHash } from "node:crypto";
import { createRequire } from "node:module";
import sharp from "sharp";
import { createResourceService } from "../src/lib/server/resources";
import { storageKey, type StoredResource } from "../src/lib/server/resources/types";
import { ApiError } from "../src/lib/shared/api-types";

const { loadEnvConfig } = createRequire(import.meta.url)("@next/env") as typeof import("@next/env");

// Default is preparation only. Real operations require separate human approval.
async function main() {
    const args = process.argv.slice(2);
    let execute = false, confirmed = false, ownerUid = "";
    const seen = new Set<string>();
    for (let i = 0; i < args.length; i++) {
        const flag = args[i];
        if (seen.has(flag)) throw new Error("INVALID_ARGUMENTS");
        seen.add(flag);
        if (flag === "--execute") execute = true;
        else if (flag === "--confirm-test-account") confirmed = true;
        else if (flag === "--test-owner-uid" && args[i + 1] && !args[i + 1].startsWith("--")) ownerUid = args[++i].trim();
        else throw new Error("INVALID_ARGUMENTS");
    }
    if (execute && (!confirmed || !ownerUid)) throw new Error("CONFIRMED_TEST_ACCOUNT_REQUIRED");
    if (!execute && (confirmed || ownerUid)) throw new Error("INVALID_ARGUMENTS");

    const originalFetch = globalThis.fetch;
    let requests = 0;
    globalThis.fetch = async (input, init) => {
        if (!execute) throw new Error("NETWORK_DISABLED_IN_PREPARATION");
        requests++;
        return originalFetch(input, init);
    };
    try {
        loadEnvConfig(process.cwd(), true, { info() {}, error() {} });
        const envId = process.env.NEXT_PUBLIC_CLOUDBASE_ENV_ID?.trim();
        if (!(envId === "colorsense-dev" || envId?.startsWith("colorsense-dev-"))
            || process.env.CLOUDBASE_STORAGE_BUCKET?.trim() !== "colorsense-private")
            throw new Error("APPROVED_ENVIRONMENT_REQUIRED");
        const service = createResourceService(); // Keep the actual readiness/configuration gate.
        const bytes = await sharp({ create: { width: 16, height: 16, channels: 4, background: "#8fc8ef" } }).png().toBuffer();
        const image = await sharp(bytes).metadata();
        if (image.format !== "png" || image.width !== 16 || image.height !== 16 || bytes.length === 0 || bytes.length > 8388608)
            throw new Error("LOCAL_IMAGE_VALIDATION_FAILED");
        await sharp(bytes).stats();
        const resourceId = randomUUID(), key = storageKey(resourceId, "image/png");
        const checksum = createHash("sha256").update(bytes).digest("hex");
        console.log(JSON.stringify({ mode: execute ? "execute" : "prepare", resourceId, initialized: service.mode === "real",
            syntheticPngValidated: true, sizeBytes: bytes.length, plannedStateFlow: "uploading -> ready -> deleting -> deleted" }));
        if (!execute) {
            console.log(JSON.stringify({ prepared: true, networkRequests: requests, cloudOperationsExecuted: false,
                testAccountRequiredBeforeExecution: true }));
            return;
        }

        // This is an operator-confirmed test account, not a fabricated or authenticated user.
        // The script does not verify login; the operator must confirm this UID in CloudBase before approval.
        const user = { uid: ownerUid };
        const context = { user, purpose: "view" as const };
        const scoped = (row: StoredResource) => {
            if (row.resourceId !== resourceId || row.ownerUserId !== ownerUid || row.ownerUid !== ownerUid
                || row.kind !== "outfit_cover" || row.access !== "private" || row.bucketId !== "colorsense-private"
                || row.storageKey !== key || row.checksum !== checksum) throw new Error("RESOURCE_SCOPE_MISMATCH");
        };
        let cleanupComplete = false;
        try {
            const saved = await service.putWithId(resourceId, { kind: "outfit_cover", mediaType: "image/png", access: "private", bytes }, context);
            if (!saved.persisted || saved.mode !== "real" || saved.resource.resourceId !== resourceId) throw new Error("UPLOAD_NOT_CONFIRMED");
            const row = await service.getMetadata(resourceId, user);
            scoped(row);
            if (row.state !== "ready" || row.status !== "active" || row.version !== 1 || row.sizeBytes !== bytes.length
                || row.width !== 16 || row.height !== 16) throw new Error("METADATA_MISMATCH");
            console.log(JSON.stringify({ resourceId, uploadAndMetadataVerified: true }));
            const loaded = await service.read(saved.resource, context);
            if (!Buffer.from(loaded.bytes).equals(bytes)) throw new Error("READBACK_MISMATCH");
            console.log(JSON.stringify({ resourceId, readbackVerified: true }));
        } finally {
            // Inspect only this run's UUID; never list a bucket or clean other resources.
            try {
                const row = await service.getMetadata(resourceId, user);
                scoped(row);
                const deletedVersion = ["deleting", "deleted"].includes(row.state) ? row.version : row.version + 1;
                await service.remove({ resourceId, version: row.version }, user);
                const deleted = await service.getMetadata(resourceId, user);
                scoped(deleted);
                if (deleted.state !== "deleted" || deleted.status !== "deleted" || deleted.version !== deletedVersion)
                    throw new Error("CLEANUP_NOT_CONFIRMED");
                cleanupComplete = true;
            } catch {
                // Missing metadata after an uncertain write is not proof that no late object can exist.
                console.error(JSON.stringify({ resourceId, cleanupComplete: false, manualReviewRequired: true,
                    note: "Retain this ID; inspect with the approved owner. Do not rerun upload with a new ID." }));
            }
            if (!cleanupComplete) throw new Error("CLEANUP_PENDING");
            console.log(JSON.stringify({ resourceId, cleanupComplete, tombstoneRetained: true }));
        }
        console.log(JSON.stringify({ passed: true, networkRequests: requests }));
    } finally {
        globalThis.fetch = originalFetch;
    }
}

main().catch(error => {
    const known = new Set(["INVALID_ARGUMENTS", "CONFIRMED_TEST_ACCOUNT_REQUIRED", "APPROVED_ENVIRONMENT_REQUIRED",
        "LOCAL_IMAGE_VALIDATION_FAILED", "RESOURCE_SCOPE_MISMATCH", "UPLOAD_NOT_CONFIRMED", "METADATA_MISMATCH",
        "READBACK_MISMATCH", "CLEANUP_NOT_CONFIRMED", "CLEANUP_PENDING", "NETWORK_DISABLED_IN_PREPARATION"]);
    // Never print arbitrary upstream messages, request headers, environment values, or stack traces.
    console.error(JSON.stringify({ passed: false, errorCode: error instanceof ApiError ? error.code
        : error instanceof Error && known.has(error.message) ? error.message : "CHECK_FAILED_DETAILS_SUPPRESSED" }));
    process.exitCode = 1;
});
