import { readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as nextEnv from "@next/env";
import {
  K03CommunityMediaStorageAdapter,
  LocalDevCommunityMediaStorageAdapter,
  type CommunityMediaAssetMeta,
} from "../src/lib/server/member-c/media-storage";
import { isDatabaseConfigured, pgSelect } from "../src/lib/server/pg";
import { createCommunityResourceService } from "../src/lib/server/resources";

const loadEnvConfig =
  nextEnv.loadEnvConfig ??
  (nextEnv as unknown as { default?: { loadEnvConfig?: typeof nextEnv.loadEnvConfig } }).default?.loadEnvConfig;

function loadProjectEnv() {
  if (typeof loadEnvConfig === "function") {
    const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
    loadEnvConfig(projectRoot, process.env.NODE_ENV !== "production", {
      info: () => {},
      error: (...args: unknown[]) => console.error(...args),
    });
  }
}

interface PostReferenceSummary {
  postId: string;
  uid: string;
  status: string;
}

async function loadPostReferences(): Promise<Map<string, PostReferenceSummary[]>> {
  const refMap = new Map<string, PostReferenceSummary[]>();
  if (!isDatabaseConfigured()) {
    return refMap;
  }

  const rows = await pgSelect<{
    id: string;
    uid: string;
    status: string;
    cover_url?: string | null;
    media?: Array<{ url?: string }> | null;
  }>("cs_community_posts", {
    select: "id,uid,status,cover_url,media",
    limit: 2000,
  });

  for (const row of rows) {
    const urls = new Set<string>();
    if (typeof row.cover_url === "string" && row.cover_url.startsWith("/api/community/media/")) {
      urls.add(row.cover_url.trim());
    }
    if (Array.isArray(row.media)) {
      for (const item of row.media) {
        if (typeof item?.url === "string" && item.url.startsWith("/api/community/media/")) {
          urls.add(item.url.trim());
        }
      }
    }
    for (const url of urls) {
      const assetId = url.slice("/api/community/media/".length).split("?")[0]?.toLowerCase();
      if (!assetId) continue;
      const list = refMap.get(assetId) ?? [];
      list.push({ postId: row.id, uid: row.uid, status: row.status });
      refMap.set(assetId, list);
    }
  }
  return refMap;
}

async function main() {
  loadProjectEnv();

  const args = new Set(process.argv.slice(2));
  const execute = args.has("--execute");
  const rootDir = path.resolve(process.cwd(), "uploads", "community-media");
  const localAdapter = new LocalDevCommunityMediaStorageAdapter(rootDir);

  let entries: string[] = [];
  try {
    entries = await readdir(rootDir);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code;
    if (code === "ENOENT") {
      console.log(JSON.stringify({ mode: execute ? "execute" : "dry-run", found: 0, items: [] }, null, 2));
      return;
    }
    throw error;
  }

  const metaFiles = entries.filter((name) => name.endsWith(".meta.json")).sort();
  const postRefs = await loadPostReferences().catch((error) => {
    console.warn("[migrate-community-media] 无法读取 cs_community_posts 引用（仅记录警告）:", error instanceof Error ? error.message : String(error));
    return new Map<string, PostReferenceSummary[]>();
  });

  const k03Ready =
    process.env.RESOURCES_DB_READY === "true" &&
    Boolean(process.env.NEXT_PUBLIC_CLOUDBASE_ENV_ID?.trim()) &&
    Boolean(process.env.CLOUDBASE_APIKEY?.trim()) &&
    Boolean(process.env.CLOUDBASE_COMMUNITY_STORAGE_BUCKET?.trim());

  if (execute && !k03Ready) {
    console.error("[migrate-community-media] 缺少 K02/K03 运行环境（RESOURCES_DB_READY=true / CLOUDBASE_COMMUNITY_STORAGE_BUCKET / CLOUDBASE_APIKEY），拒绝执行上传。");
    process.exit(1);
  }

  const k03Adapter = k03Ready
    ? new K03CommunityMediaStorageAdapter({ service: () => createCommunityResourceService() })
    : null;

  const summary: Array<{
    assetId: string;
    ownerUid: string;
    mimeType: string;
    sizeBytes: number;
    referencingPosts: PostReferenceSummary[];
    k03ExistingState: string | null;
    action: string;
  }> = [];

  for (const filename of metaFiles) {
    const assetId = filename.slice(0, -".meta.json".length).toLowerCase();
    const loaded = await localAdapter.getObject(assetId);
    if (!loaded) {
      summary.push({
        assetId,
        ownerUid: "unknown",
        mimeType: "unknown",
        sizeBytes: 0,
        referencingPosts: postRefs.get(assetId) ?? [],
        k03ExistingState: null,
        action: "skip_missing_bin_or_invalid_meta",
      });
      continue;
    }

    const meta: CommunityMediaAssetMeta = loaded.meta;
    const refs = postRefs.get(assetId) ?? [];
    let existing: CommunityMediaAssetMeta | null = null;
    if (k03Adapter) {
      existing = await k03Adapter.getMetadata(assetId, { includeInactive: true }).catch(() => null);
    }

    if (existing) {
      summary.push({
        assetId,
        ownerUid: meta.ownerUid,
        mimeType: meta.mimeType,
        sizeBytes: meta.sizeBytes,
        referencingPosts: refs,
        k03ExistingState: `${existing.resourceStatus ?? "unknown"}/${existing.lifecycleState ?? "unknown"}`,
        action: "skip_already_in_k03",
      });
      continue;
    }

    if (!execute) {
      summary.push({
        assetId,
        ownerUid: meta.ownerUid,
        mimeType: meta.mimeType,
        sizeBytes: meta.sizeBytes,
        referencingPosts: refs,
        k03ExistingState: null,
        action: refs.length > 0 ? "would_migrate_referenced" : "would_migrate_unreferenced",
      });
      continue;
    }

    const migrated = await k03Adapter!.putObject({
      assetId: meta.id,
      ownerUid: meta.ownerUid,
      payload: {
        buffer: loaded.buffer,
        mimeType: meta.mimeType,
        extension: meta.extension,
        width: meta.width,
        height: meta.height,
        sizeBytes: meta.sizeBytes,
      },
    });

    summary.push({
      assetId: migrated.id,
      ownerUid: migrated.ownerUid,
      mimeType: migrated.mimeType,
      sizeBytes: migrated.sizeBytes,
      referencingPosts: refs,
      k03ExistingState: `${migrated.resourceStatus ?? "active"}/${migrated.lifecycleState ?? "ready"}`,
      action: "migrated",
    });
  }

  console.log(
    JSON.stringify(
      {
        mode: execute ? "execute" : "dry-run",
        k03Ready,
        found: metaFiles.length,
        items: summary,
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  console.error("[migrate-community-media] 执行失败:", error instanceof Error ? error.message : String(error));
  process.exit(1);
});
