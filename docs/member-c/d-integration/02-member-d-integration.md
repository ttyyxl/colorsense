# 成员 C × 成员 D K02/K03 社区媒体存储接入说明

- **工作分支**：`feature/member-c`
- **来源分支**：`feature/d02-d04-integration`（仅精确提取 K02/K03 公共资源能力与 DDL，未合并分支，未引入任何 D04/B01 业务代码）

---

## 一、精确引入的 K02/K03 公共文件

- **共享契约与工具（`src/lib/shared/`）**：`api-types.ts`、`logger.ts`、`api.ts`、`ownership.ts`、`resources.ts`
- **服务端资源与对象存储（`src/lib/server/resources/`）**：`types.ts`、`cloudbase.ts`、`repository.ts`、`storage.ts`、`index.ts`
- **数据库脚本（仅作为参考资产引入，本轮未对真实 CloudBase 执行任何 DDL）**：
  - `db/migrations/20261207_k02_create_cs_resources.sql`
  - `db/migrations/20261207_k02_create_cs_resources.rollback.sql`
  - `db/checks/20261207_k02_storage_readonly_preflight.sql`
- **环境变量模板**：`.env.example` 补充 `CLOUDBASE_STORAGE_BUCKET=colorsense-private`、`RESOURCES_DB_READY=false` 及可选开关注释（未修改 `.env.local`）。

---

## 二、K03 存储适配与安全边界实现

### 1. `K03CommunityMediaStorageAdapter` 与工厂 Fail-Closed（`src/lib/server/member-c/media-storage.ts`）
- `CommunityMediaAssetMeta` 新增 `lifecycleState` 与 `resourceStatus`；`CommunityMediaStorageAdapter` 新增只读元数据方法 `getMetadata(assetId, options?)`，`LocalDevCommunityMediaStorageAdapter` 同步实现（仅读 `.meta.json`）。
- `K03CommunityMediaStorageAdapter`（`storageMode = "external"`）复用 `createCommunityResourceService()`：
  - 将 `resolveService()` 置于 `NOT_FOUND`/`FORBIDDEN` 捕获块之外，缺少 `RESOURCES_DB_READY=true` / `CLOUDBASE_STORAGE_BUCKET` / `CLOUDBASE_APIKEY` 时严格映射为 `503 MEDIA_STORAGE_UNAVAILABLE`，绝不降级为 `404` 或静默回退本地磁盘/Mock。
  - 跨 `kind`（如 `outfit_cover`）触发的 `FORBIDDEN` 在 `getMetadata` / `getObject` / `deleteObject` 中返回 `null` / `false`，防止泄露其他业务域资源存在性。
  - `RESOURCE_UNAVAILABLE` 在 `getObject` 中进一步核查记录是否非 `active`/`ready`：若已删除/未就绪返回 `null`，若为校验和异常、Bucket 异常或配置缺失则抛出 `503 MEDIA_STORAGE_UNAVAILABLE`。
  - 保留 `validateAndSanitizeImageBuffer` 作为上传前唯一魔数检查 + Sharp 去 EXIF 重编码前置处理。
- `getCommunityMediaStorage()` 工厂：除测试注入覆盖外，仅当 `NODE_ENV !== "production"` 且 `COMMUNITY_MEDIA_STORAGE_MODE=local_dev_only` 时才返回本地磁盘适配器；其余情况一律强制返回 `K03CommunityMediaStorageAdapter`。
- **历史本地媒体只读回退与迁移脚本**：
  - 当显式设置 `COMMUNITY_MEDIA_LEGACY_LOCAL_READ_FALLBACK=true`（默认关闭）且 K03 健康查询返回 `NOT_FOUND` 时，`getMetadata` / `getObject` 允许只读回退 `LocalDevCommunityMediaStorageAdapter`；写入与删除绝不回退。
  - 新增 `scripts/migrate-community-media-to-k03.ts`（默认 `--dry-run`，需显式 `--execute` 才上传），扫描 `uploads/community-media/*.meta.json` 并关联核对 `cs_community_posts` 引用状态。

### 2. 媒体归属校验、代理顺序与安全删除
- **`src/lib/server/member-c/service.ts`**：
  - 新增 `validateOwnedCommunityMedia`（`#L979-L1010`），在 `submitPost`（非幂等重放创建前）与 `updatePostByAuthor`（`patch.media !== undefined` 时）校验所有 `/api/community/media/*` URL 的 UUID 合法性、K03 活跃就绪状态（`400 INVALID_MEDIA_ID` / `400 MEDIA_NOT_FOUND`）与上传归属权（`403 MEDIA_OWNERSHIP_FORBIDDEN`）。
  - 新增 `deleteCommunityMediaAsset`（`#L1012-L1075`）：校验 UUID、查询含非活跃态元数据（`404 MEDIA_NOT_FOUND`）、校验上传者归属（`403 MEDIA_FORBIDDEN`）、拦截任何非 `deleted` 帖子引用（`409 MEDIA_IN_USE`）、拦截关联已删帖仍存在 `open` 举报或 `open` 申诉的证据留存（`409 MEDIA_RETENTION_REQUIRED`），通过后调用 `storage.deleteObject` 删除私有桶对象并保留 K03 tombstone。
  - 确认 `hidden` / `rejected` / `removed` / 作者软删（`deleted`）均不自动物理删除图片。
- **`src/app/api/community/media/[id]/route.ts`**：
  - 重构 `GET`：先调用 `storage.getMetadata(mediaId)` 完成全部公开/屏蔽/作者/审核员 ACL 检查，仅在 `allowed === true` 后才调用 `storage.getObject(mediaId)` 拉取字节。
  - 新增 `DELETE`：通过 `requireMemberCUser()` 强制普通用户会话（管理员单会话返回 `401 USER_SESSION_REQUIRED`），调用 `deleteCommunityMediaAsset` 返回 `200`。
- **`src/lib/server/member-c/errors.ts`**：对未转换的 `ApiError` 在 `errorResponsePayload` 中安全映射为静态状态码与中文消息，不透传堆栈或密钥。

---

## 三、真实 CloudBase 开发自检结果

通过进程级临时环境变量（`$env:CLOUDBASE_STORAGE_BUCKET='colorsense-private'`、`$env:RESOURCES_DB_READY='true'`，未改动 `.env.local`）实测：

1. **迁移脚本 `--dry-run`**：成功连接真实 CloudBase PG（`k03Ready: true`），检出本地遗留媒体 `7e9f1550-5dc5-440a-849a-e7dc98888fd8`（`7085148` bytes，未被 `cs_community_posts` 引用，`k03ExistingState: null`，动作 `would_migrate_unreferenced`），未上传、未删除。
2. **K03 端到端冒烟测试**（临时测试资产 `81ad58a5-e345-4b39-b203-efbd1412cd96`，合成 `ownerUid: qa-k03-smoke-test`）：
   - `putObject` 写入 `public.cs_resources`（`state: "ready"`, `status: "active"`）与私有桶 `colorsense-private`。
   - `getMetadata` 与 `getObject` 回读成功（`100` bytes PNG，SHA-256 校验通过）。
   - `deleteObject` 返回 `true` 后，活跃 `getMetadata` 与 `getObject` 均返回 `null`，`getMetadata(..., { includeInactive: true })` 确认保留 tombstone（`state: "deleted"`, `status: "deleted"`）。
   - 只读探测 D 原有记录 `30470ee4-4cde-4deb-aead-03e8c8e0f5e2` 返回 `FORBIDDEN`（跨 `kind` 隔离生效且原有数据完全未动）。

---

## 四、未完成项与需要成员 D 配合的契约（5.4 私人资源转社区媒体）

- **现状**：`feature/d02-d04-integration` 中 `prepareCommunityPayload` 当前返回 `readiness: "upload_required"`（`media: []`），`exportComposition` 返回 `readiness: "pending_integration"`，且 `createCommunityResourceService()` 对非 `community_image` 资源强制拒绝访问。成员 D 尚未提供“将私人 `outfit_cover` / `outfit_canvas` / `ai_generated_image` 授权转为社区媒体”的服务端能力。
- **需要成员 D 配合的契约**：
  1. **接口/方法能力**：提供受控服务端方法（如 `promoteToCommunityImage({ sourceResourceId, sourceVersion, ownerUid, targetAssetId, userConfirmed })` 或导出服务端签发/转存接口），仅允许在 `userConfirmed === true` 且服务端 `assertResourceOwner(user, source.ownerUserId)` 校验通过后执行。
  2. **跨表/跨桶隔离语义**：源资源（`outfit_cover` 等 `private` 资源）保持原有 `cs_resources` 行只读不变，应生成全新 `kind: "community_image"`、`resourceId` 独立的资产记录与 `d-resources/<newId>/v1.<ext>` 对象，保证社区删帖/撤回/审核处置与画布私人资产生命周期解耦。
  3. **错误与权限契约**：非所有者返回 `FORBIDDEN`（映射 `403`）、源资源非 `active`/`ready` 返回 `RESOURCE_UNAVAILABLE`（映射 `409`/`410`）、版本不匹配返回 `CONFLICT`（`409`）；严禁通过前端传入签名 URL 或绕过 `validateOwnedCommunityMedia` 归属校验。
  4. **公共环境配置（上线前）**：确认生产/共享测试环境已配置 `CLOUDBASE_STORAGE_BUCKET=colorsense-private` 与 `RESOURCES_DB_READY=true`；如不再需要兼容历史本地图片，保持 `COMMUNITY_MEDIA_LEGACY_LOCAL_READ_FALLBACK` 为关闭状态，或按需组织一次性迁移评估。

---

## 五、媒体上传超时治理（2026-12-07 补充）与对 D 驱动的影响范围

1. **修改对 D 公共驱动（`src/lib/server/resources/*` & `src/lib/server/pg.ts`）的影响评估**：
   - `src/lib/server/resources/cloudbase.ts`：保持 `CloudBaseObjectStore` 原有构造函数前两个参数 `(config, request)` 与全部公开方法签名、`privateBucket()` (`public: false`)、`x-upsert: "false"`、`redirect: "error"`、`cache: "no-store"`、`UPSTREAM_TIMEOUT` 映射及零自动重试策略 100% 向后兼容；新增可选第 3 参数 `timeouts`（默认 `bucketCheck: 15_000ms`、`put: 120_000ms`、`read: 30_000ms`、`remove: 15_000ms`、`sign: 15_000ms`）与脱敏 JSON 耗时日志。
   - `src/lib/server/resources/storage.ts`：仅在 `putWithId` 增加脱敏分阶段耗时日志，不改动原图校验（`image()`）、SHA-256 校验、状态机流转及与 A/B/D 共享的资源契约。
   - `src/lib/server/pg.ts`：为 PostgREST `fetch` 增加显式 `AbortSignal.timeout(15_000)`，防止数据库请求无限挂起。
   - `src/lib/server/member-c/media-storage.ts`：仅优化社区上传前置处理 `validateAndSanitizeImageBuffer`（静态图最长边 `<= 2048px` 等比缩放与分格式压缩，实测 `6240×4160`、`7,085,148` bytes 原图收敛至 `2048×1365`、`700,000` bytes），完全不影响 A 诊断与 D 其他资源原始尺寸。
2. **真实 CloudBase 清理与联调验证状态**：
   - 已核查并合法清理 `cs_resources` 中 `kind='community_image'` 且 `state='failed'` 的 4 条历史残留（`f34b308e-...`、`ff3ffddb-...`、`13fc7d6a-...`、`e4718eb0-...`，均未被帖子引用，清理后均转为 `state='deleted', status='deleted', version=2` 并保留 tombstone，库中剩余 `failed` 数为 `0`；D 记录 `30470ee4-4cde-4deb-aead-03e8c8e0f5e2` 完全未动）。
   - 修复后完整 C + K03 链路已实测 `6240×4160`（7.08MB）原图缩至 `2048×1365`（700KB）并真实上传 `colorsense-private`、落库 `ready`/`active` 与 SHA-256 回读成功（`objectUploadMs=68,657ms`、`objectReadMs=5,035ms`），随后合法 `deleteObject()` 清理；完整阶段数据见 `01-member-c-regression-and-fixes.md`。
3. **环境与数据库配置/SQL 说明**：
   - 本轮未执行任何 DDL SQL，也未直接 `DELETE cs_resources` 行；本机 `.env.local` 经布尔检查确认 4 项关键环境变量均已配置。
   - 无需成员 D 额外改动接口，但需成员 D 知悉：从当前本地网络访问 CloudBase `/v1/storages/object/` 网关存在显著上行抖动（实测 `node:https` 写 `700KB` 耗时 `79,078ms`、`fetch` 耗时 `45,936ms`–`68,657ms`，高峰期偶发 `3–10 KB/s`），若后续生产/部署走同网关链路，建议 D 侧一并关注对象存储直传签名 URL（K03 `sign`）或网关上行带宽配额优化。
