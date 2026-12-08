# 成员 C 回归修复与 D 组 K03 Storage 接入独立验收报告

- **核验角色**：ColorSense 成员 C 独立核验员（`verifier`）
- **核验分支**：`feature/member-c`
- **核验日期**：`2026-12-07`（本轮更新：媒体超时治理、图片等比缩放压缩与 4 条 `failed` 清理专项核验）
- **最终验收结论**：**`[blocked]`**
  - **判定依据**：
    1. **已独立实测通过部分**：全套静态检查与自动化测试（`tsc`、`lint`、`test:member-c` `39/39`、`test:offline` `196/196`、`git diff --check`）、代码与 D 驱动向后兼容性逐行审计、真实 CloudBase `colorsense-private` 私有桶校验（`public: false`）、4 条历史 `failed` 记录合法 tombstone 清理核查（`remainingFailedCount === 0`，D 记录 `30470ee4-4cde-4deb-aead-03e8c8e0f5e2` 未受影响）、真实 `6240×4160`（`7,085,148` B）原图及 `100KB`/`500KB`/`3MB` 等比缩放压缩 + K03 上传与 SHA-256 回读清理，以及 `RESOURCES_DB_READY=false` 进程内 Fail-Closed（`503 MEDIA_STORAGE_UNAVAILABLE`）与日志脱敏检查均**实测通过**；同时在真实 CloudBase 上再次观测到 `1MB`（压缩后 `835,503` B）样本触发网关上行抖动（`objectUploadMs=120,003ms` 超时后按 fail-closed 返回 `504` 并清理为 `deleted/deleted/v2`）。
    2. **阻塞原因（未完成真实网页端全链路）**：本地真实 Next.js + Edge CDP 脚本首轮因核验脚本 `waitFor` 辅助函数问题在浏览器阶段中断（`finally` 已执行 K03 `remove` 清理并记录 `httpStatus: 200`），修复脚本后重新申请 `BypassSandbox` 权限等待用户响应超过 60s 超时中止；同时本机缺少普通用户 CloudBase Auth QA 凭证与已登录 QA Chrome Profile（且 `chrome.exe` 未安装，本地仅存在 `msedge.exe`），严禁绕过鉴权或触碰真实用户数据，因此真实浏览器端到端链路（`/community`、`/community/publish`、`/admin?tab=analytics` 柱状图 DOM 高度、服务重启后浏览器 `/api/community/media/{id}` 回读及 `503` HTTP 实例响应）按 `verification-standard.md` 标为 **`BLOCKED`**。

---

## 一、核验范围与证据分级

1. **本轮独立实测范围**：
   - `git status -sb`、`git diff --stat` 与本次媒体超时治理改动文件逐行代码审计（`media-storage.ts`、`cloudbase.ts`、`storage.ts`、`pg.ts`、`upload/route.ts`、`MediaUploader.tsx`、`tests/member-c-media.test.ts`、`tests/member-c-k03-media.test.ts`、`01-member-c-regression-and-fixes.md`、`02-member-d-integration.md`）。
   - 独立复跑全部 5 项静态检查与离线自动化测试套件。
   - 真实 CloudBase（`colorsense-private` + `cs_resources`）核验：4 条历史 `failed` 记录状态核查、私有桶配置核查、多规格图片（`100KB`、`500KB`、`1MB`、`3MB`）与真实 `uploads/community-media/7e9f1550-5dc5-440a-849a-e7dc98888fd8.bin`（`6240×4160`）全链路上传/落库/回读/tombstone 清理、异常输入及 `RESOURCES_DB_READY=false` 进程内 Fail-Closed 校验。
2. **受阻/未完成实测范围**：
   - 真实本地 Next.js + Chromium/Edge CDP 网页端验收（`/community`、`/community/publish` 游客拦截、`/admin?tab=analytics` 柱状图真实 DOM 高度、独立 `RESOURCES_DB_READY=false` HTTP `503` 实例、重启 Next.js 进程后浏览器 `/api/community/media/{id}` 回读）以及普通用户 QA 发帖端到端（`BLOCKED` 原因见第四节）。
   - 5.4 私人资源转社区媒体接口联调（`NOT_RUN`，成员 D 尚未提供对应服务端接口）。
3. **历史基线证据参考（非本轮实测）**：
   - C01–C09 既有全链路回归与冰蓝玻璃态基线见 `docs/member-c/ux-implementation/04-chrome-e2e-regression-report.md`（`2026-12-05`）与 `docs/member-c/ui-style-unification/04-regression-test-report.md`；C10 上轮真实环境回归见 `docs/member-c/10-c10-live-e2e-report.md`（`2026-12-06`）。

---

## 二、代码与 D 驱动契约独立审查

### 2.1 本轮媒体超时治理与压缩优化核查（PASS）
1. **`src/lib/server/member-c/media-storage.ts`（`#L12-L252`）**：
   - `MAX_COMMUNITY_IMAGE_LONG_EDGE = 2048`、`TARGET_COMMUNITY_JPEG_MAX_BYTES = 1_536 * 1024`。
   - `validateAndSanitizeImageBuffer` 保留非空、`<= 8 MB`、拒绝 SVG/HTML/XML、魔数签名检测、Sharp `metadata()` 校验、`<= 8000×8000` 与 `limitInputPixels: 40_000_000`。
   - 静态图（JPEG/PNG/WebP）使用 `.rotate()` + `.resize({ width: 2048, height: 2048, fit: "inside", withoutEnlargement: true })`（等比缩放且绝不放大小图）；JPEG 使用 `mozjpeg: true, progressive: true, quality: 84`，超过 `1.5 MB` 时有界降质至 `82`；PNG/WebP 保留 alpha 通道；GIF 保留动图全帧（`animated: true`）；均不调用 `.withMetadata()`，彻底剥离 EXIF，并返回输出后真实 `width`/`height`/`sizeBytes`/`mimeType`。
   - 仅作用于成员 C 社区上传链路，完全不影响成员 A 诊断与成员 D `storage.ts` 原图验证。
2. **`src/lib/server/resources/cloudbase.ts`（`#L5-L291`）**：
   - 新增导出 `CLOUDBASE_OBJECT_STORE_TIMEOUTS_MS`：`{ bucketCheck: 15_000, put: 120_000, read: 30_000, remove: 15_000, sign: 15_000 }`。
   - 构造函数 `(config, request = fetch, timeouts?)` 保持原有参数与全部公开方法签名、`privateBucket()`（`public: false`）、`x-upsert: "false"`、`redirect: "error"`、`cache: "no-store"`、`UPSTREAM_TIMEOUT` 映射及零盲目重试策略 100% 向后兼容。
   - `read()` 通过 `AbortController` + `setTimeout(..., this.timeouts.read)` 覆盖请求头至 `reader.read()` 全流读取完成；`logStorageTiming` 输出结构化脱敏 JSON（不含 API Key、`Authorization` 或签名 URL token）。
3. **`src/lib/server/resources/storage.ts`（`#L13-L167`）**：
   - `putWithId` 增加脱敏分阶段计时日志 `resources.storage`（`imageValidateMs`、`dbInsertMs`、`objectPutMs`、`dbTransitionMs`、`dbVerifyMs`、`totalMs`），原图校验（`image()`）、SHA-256 校验与状态机完全未动。
4. **`src/lib/server/pg.ts`（`#L75-L105`）**：
   - 增加 `PG_FETCH_TIMEOUT_MS = 15_000`，为 PostgREST `fetch` 添加 `AbortSignal.timeout(options.timeoutMs ?? PG_FETCH_TIMEOUT_MS)`，在 `resources/repository.ts` 中经 `callUpstream` 映射为 `UPSTREAM_TIMEOUT`。
5. **`src/app/api/community/media/upload/route.ts`（`#L15-L152`）**：
   - 增加 `logUploadTiming` 记录 `authMs`、`formDataMs`、`sanitizeMs`、`storagePutMs`、`totalMs`、`inputBytes`、`outputBytes`、`width`、`height`、`httpStatus`、`errorCode`，无密钥或 token 泄露。
6. **`src/components/community/MediaUploader.tsx`（`#L106-L123`, `#L381-L387`）**：
   - 设置 `xhr.timeout = 150_000` 并提供明确 `xhr.ontimeout` 中文提示，不自动重传，保留表单内容与手动重试按钮。
7. **测试与文档核对**：
   - `tests/member-c-media.test.ts#L461-L581` 与 `tests/member-c-k03-media.test.ts#L736-L876` 真实覆盖大图等比缩放、透明 PNG/WebP、小图不放大、动图 GIF 保留多帧、EXIF 剥离、`CloudBaseObjectStore` 全操作超时（含流挂起读超时）、零重试与日志脱敏；无 `.skip` 或降级断言。
   - `docs/member-c/d-integration/01-member-c-regression-and-fixes.md` 与 `02-member-d-integration.md` 与当前源码及实测特征一致。

### 2.2 对 D 驱动的影响范围与配合需求
- **D 驱动影响范围**：仅涉及 `src/lib/server/resources/cloudbase.ts`（分段超时预算、全流读取超时、脱敏计时日志）、`src/lib/server/resources/storage.ts`（`putWithId` 脱敏计时日志）及 `src/lib/server/pg.ts`（15s 请求超时），对 A/B/D 调用契约 100% 向后兼容，未放宽权限或修改原图存储语义。
- **是否需要 D 配合**：本轮超时治理与社区缩放优化**无需 D 改动现有接口**；仅在后续联调 5.4「私人资源转社区媒体」时需 D 按 `02-member-d-integration.md` 第四节提供 `promoteToCommunityImage` 能力。同时建议 D 知悉本地至 CloudBase `/v1/storages/object/` 网关存在显著带宽抖动（`objectUploadMs` 在 `700KB–1.2MB` 区间观测到 `50s–120s+` 波动）。
- **是否需要用户调整配置或执行 SQL**：本轮**无需执行任何 DDL SQL**（`cs_resources` 及成员 C 表结构已就绪）；部署/生产运行需确保配置 `CLOUDBASE_STORAGE_BUCKET=colorsense-private` 与 `RESOURCES_DB_READY=true`（本地开发未修改 `.env.local`）。

---

## 三、独立复跑的静态检查与自动化测试结果

以下 5 项命令均由本轮 `verifier` 独立执行并观察到真实退出码与用例统计：

| 序号 | 命令 | 退出码 | 用例/结果详情 | 证据级别 |
|---|---|---:|---|---|
| 1 | `npx --no-install tsc --noEmit` | `0` | TypeScript 类型检查零错误通过 | 本轮实测 |
| 2 | `npm run lint` | `0` | ESLint 检查零错误通过 | 本轮实测 |
| 3 | `npm run test:member-c` | `0` | **`39/39` 通过**（`0` 失败、`0` 跳过、`0` cancelled；含新增图片缩放/压缩/动图与 `CloudBaseObjectStore` 超时单测） | 本轮实测（内存 Store/Mock fetch） |
| 4 | `npm run test:offline` | `0` | **`196/196` 通过**（`0` 失败、`0` 跳过、`0` cancelled） | 本轮实测（离线核心套） |
| 5 | `git diff --check` | `0` | 无空白字符或冲突标记异常 | 本轮实测 |

---

## 四、真实 CloudBase 独立验收结果

### 4.1 Bucket 与 4 条历史 `state='failed'` 记录清理核查（PASS）
1. **私有桶校验**：请求 CloudBase Storage API `/v1/storages/bucket/colorsense-private` 返回 HTTP **`200`**，`id: "colorsense-private"`，**`public: false`**。
2. **4 条历史 `failed` 记录核查**：查询 `cs_resources` 确认以下 4 条此前因 30s 超时遗留的记录均已通过 K03 `remove` 转为 tombstone（非 SQL 删除），且无任何 `cs_community_posts` 引用（`activePostRefs === 0`）：
   - `f34b308e-6fc2-4247-a430-fbecd4a542f6`：`status="deleted"`, `state="deleted"`, `version=2`, `updated_at="2026-12-07T21:21:39.451+08:00"`
   - `ff3ffddb-d2eb-490a-8b3e-fd2704bbf318`：`status="deleted"`, `state="deleted"`, `version=2`, `updated_at="2026-12-07T21:21:46.732+08:00"`
   - `13fc7d6a-d19d-45d3-a352-a881aeb402f4`：`status="deleted"`, `state="deleted"`, `version=2`, `updated_at="2026-12-07T21:21:53.954+08:00"`
   - `e4718eb0-7a38-49ef-a1d9-8057726ecfff`：`status="deleted"`, `state="deleted"`, `version=2`, `updated_at="2026-12-07T21:22:00.958+08:00"`
3. **剩余 `failed` 与 D 记录保护**：`cs_resources` 中 `kind='community_image'` 且 `state='failed'` 剩余数量 **`REMAINING_FAILED_COUNT === 0`**；D 记录 `30470ee4-4cde-4deb-aead-03e8c8e0f5e2` 完全未动（`kind="outfit_cover"`, `status="deleted"`, `state="deleted"`, `version=2`, `updated_at="2026-12-07T15:15:50.451+08:00"`）。

### 4.2 多规格图片 + `6240×4160`（7.08MB）原图真实 CloudBase 上传与回读实测
通过 `validateAndSanitizeImageBuffer` + `K03CommunityMediaStorageAdapter`（`ownerUid="qa-verifier-k03-test"`）对真实 CloudBase `colorsense-private` 与 `cs_resources` 逐张实测，并在每张完成后立即调用 `deleteObject()` 合法清理：

| 样本 | 输入尺寸 / 字节 | 压缩后尺寸 / 字节 | `sanitizeMs` | `bucketCheckMs` | `dbInsertMs` | `objectUploadMs` | `putWithIdTotalMs` | `objectReadMs`（K03 / 直连） | 结果与核对 |
|---|---|---|---:|---:|---:|---:|---:|---|---|
| `100KB` | `520×390` / `116,750` | `520×390` / `86,582` | `71` | `1,138` | `872` | `11,372` | `15,592` | `2,294` / `4,416` | **PASS**：`ready`/`active`、尺寸/字节/SHA-256 与 COS 直连回读一致；已清理 `deleted/deleted/v2` |
| `500KB` | `1100×825` / `586,352` | `1100×825` / `407,388` | `426` | `1,133` | `528` | `93,737` | `97,671` | `25,464` / `4,076` | **PASS**：`ready`/`active`、尺寸/字节/SHA-256 与 COS 直连回读一致；已清理 `deleted/deleted/v2` |
| `1MB` | `1560×1170` / `1,298,969` | `1560×1170` / `835,503` | `595` | `833` | `601` | `120,003` | `123,379` | `—` | **网关超时（Fail-Closed）**：网关瞬时限速触发 `504 MEDIA_STORAGE_TIMEOUT`（零自动重试）；已清理 `deleted/deleted/v2` |
| `3MB` | `2700×2025` / `4,218,964` | `2048×1536` / `1,196,895` | `1,161` | `1,213` | `1,410` | `50,336` | `56,093` | `4,814` / `5,782` | **PASS**：`ready`/`active`、尺寸/字节/SHA-256 与 COS 直连回读一致；已清理 `deleted/deleted/v2` |
| `7.08MB_orig` | `6240×4160` / `7,085,148` | **`2048×1365`** / **`700,000`** | `870` | `1,093` | `1,023` | `59,465` | `64,581` | `23,645` / `4,502` | **PASS**：体积缩减 **90.12%**，`ready`/`active`、尺寸/字节/SHA-256 与 COS 直连回读一致；已清理 `deleted/deleted/v2` |

### 4.3 异常输入、Fail-Closed 与日志脱敏校验（PASS）
- **SVG / 非法载荷**：`validateAndSanitizeImageBuffer` 抛出 `MemberCError`（`400 UNSUPPORTED_MEDIA_TYPE`）。
- **> 8 MB 载荷**：`validateAndSanitizeImageBuffer` 抛出 `MemberCError`（`413 MEDIA_TOO_LARGE`）。
- **`RESOURCES_DB_READY=false` Fail-Closed**：`K03CommunityMediaStorageAdapter.putObject`、`getMetadata`、`getObject` 均抛出 `MemberCError`（`503 MEDIA_STORAGE_UNAVAILABLE`），绝不静默回退本地磁盘。
- **本地目录与日志安全**：`uploads/community-media/` 测前/测后完全一致（仅保留既有 `7e9f1550-5dc5-440a-849a-e7dc98888fd8.bin` 与 `.meta.json`，零新增本地文件）；本次采集的 23 条 `resources.storage` / `cloudbase.storage` 结构化 JSON 日志中 `containsApiKey === false`、`containsBearer === false`。
- **测后库表核查**：`cs_users: 5 -> 5`、`cs_community_posts: 1 -> 1`、`cs_admin_accounts: 1 -> 1`、`remainingFailedCount: 0`、`cs_resources: 21 -> 26`（仅新增上述 5 条已清理的 K03 测试 tombstone）。

---

## 五、真实本地 Next.js + Edge CDP 网页端核验与阻塞说明

1. **已观测事实**：
   - 启动真实本地 Next.js 服务过程中，已执行 `700,000` bytes（`2048×1365`）压缩原图写入真实 CloudBase（`assetId="54353b27-a611-4c60-b364-a1343f6d6142"`、`objectUploadMs=73,774ms`、`totalMs=80,868ms`、`httpStatus=200`），且在脚本异常退出时 `finally` 已成功调用 K03 `remove` 完成清理（`objectDeleteMs=3,495ms`、`httpStatus=200`）并执行临时管理员清理。
2. **受阻与未完成项（`BLOCKED`）**：
   - **阻塞原因 1（网页端实机脚本执行受阻）**：首轮网页核验脚本因内置 `waitFor` 辅助表达式缺陷在 CDP 阶段退出（退出码 `1`）；修复脚本后重新申请非沙盒（`BypassSandbox: true`）执行权限时等待人工确认超过 60s 超时中止。遵守核验安全纪律未尝试绕过或替代执行。
   - **阻塞原因 2（普通用户 QA 登录态缺失）**：本机 `%TEMP%` 无既有已登录 QA Profile，环境变量亦未配置普通用户 QA 邮箱/密码凭证，严禁触碰既有真实用户账号或伪造登录。
   - 因此以下网页端实测项维持 **`BLOCKED`**：`/community` 与 `/community/publish` 游客拦截浏览器实测、`/admin?tab=analytics` 柱状图真实 DOM 高度截图、独立 `RESOURCES_DB_READY=false` 服务实例 `503` HTTP 响应、以及重启 Next.js 服务前后浏览器端 `/api/community/media/{id}` 回读与测后 `cs_admin_accounts` 最终复核输出。

---

## 六、独立发现的问题与后续建议

- **Critical / High**：未发现代码级或安全边界缺陷。
- **Medium（外部基础设施与环境观测）**：
  1. **CloudBase 对象网关上行限速抖动**：本轮实测中 `700KB` 原图成功（`59.5s`）、`1.2MB`（`3MB` 样本）成功（`50.3s`），但 `835KB`（`1MB` 样本）偶发触发 `120,003ms` 写超时（`504`）；建议上线/联调评估服务端直传签名 URL（K03 `sign`）或与 CloudBase 侧排查 `/v1/storages/object/` 网关带宽限制。
  2. **网页端 CDP 复验阻塞**：待用户方便授权非沙盒执行及提供普通用户 QA 测试凭证后，补跑本地 Next.js + Edge/Chrome CDP 网页端复验。
- **Low（延续既有观察项）**：
  1. `src/app/api/community/media/[id]/route.ts#L46` 与 `src/lib/server/member-c/service.ts#L1036` 依赖 `store.listPosts({})`（`pg-store.ts` 默认 `limit = 300`），当前全站帖子数 `1` 篇无影响，长期建议改为按媒体 URL 过滤查询。

---

## 七、相关文件路径及行号索引

- [src/lib/server/member-c/media-storage.ts](file:///d:/Donghua%20documents/machine%20learning/%E5%A4%A7%E4%BD%9C%E4%B8%9A/colorsense/src/lib/server/member-c/media-storage.ts#L10-L252)
- [src/lib/server/resources/cloudbase.ts](file:///d:/Donghua%20documents/machine%20learning/%E5%A4%A7%E4%BD%9C%E4%B8%9A/colorsense/src/lib/server/resources/cloudbase.ts#L5-L291)
- [src/lib/server/resources/storage.ts](file:///d:/Donghua%20documents/machine%20learning/%E5%A4%A7%E4%BD%9C%E4%B8%9A/colorsense/src/lib/server/resources/storage.ts#L13-L167)
- [src/lib/server/pg.ts](file:///d:/Donghua%20documents/machine%20learning/%E5%A4%A7%E4%BD%9C%E4%B8%9A/colorsense/src/lib/server/pg.ts#L75-L105)
- [src/app/api/community/media/upload/route.ts](file:///d:/Donghua%20documents/machine%20learning/%E5%A4%A7%E4%BD%9C%E4%B8%9A/colorsense/src/app/api/community/media/upload/route.ts#L15-L152)
- [src/components/community/MediaUploader.tsx](file:///d:/Donghua%20documents/machine%20learning/%E5%A4%A7%E4%BD%9C%E4%B8%9A/colorsense/src/components/community/MediaUploader.tsx#L104-L128)
- [tests/member-c-media.test.ts](file:///d:/Donghua%20documents/machine%20learning/%E5%A4%A7%E4%BD%9C%E4%B8%9A/colorsense/tests/member-c-media.test.ts#L461-L581)
- [tests/member-c-k03-media.test.ts](file:///d:/Donghua%20documents/machine%20learning/%E5%A4%A7%E4%BD%9C%E4%B8%9A/colorsense/tests/member-c-k03-media.test.ts#L736-L876)
- [docs/member-c/d-integration/01-member-c-regression-and-fixes.md](file:///d:/Donghua%20documents/machine%20learning/%E5%A4%A7%E4%BD%9C%E4%B8%9A/colorsense/docs/member-c/d-integration/01-member-c-regression-and-fixes.md)
- [docs/member-c/d-integration/02-member-d-integration.md](file:///d:/Donghua%20documents/machine%20learning/%E5%A4%A7%E4%BD%9C%E4%B8%9A/colorsense/docs/member-c/d-integration/02-member-d-integration.md)
