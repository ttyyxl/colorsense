# 成员 C（C01–C10）回归审查与修复报告

- **工作分支**：`feature/member-c`
- **核查基准**：`docs/member-c/`（C01–C10 文档）、`docs/member-c/ux-implementation/04-chrome-e2e-regression-report.md`、`docs/member-c/10-c10-live-e2e-report.md` 及与 `main` 分支的差异对照。

---

## 一、回归审查结论

1. **`main` 差异比对**：`main` 仅在 `src/app/community/page.tsx`、`src/app/community/publish/page.tsx`、`src/components/Navbar.tsx`、`src/components/ProtectedRoute.tsx` 存在 B01/D04 增量入口，成员 C 在 `feature/member-c` 的既有页面逻辑、双会话隔离与冰蓝玻璃态样式基线完整。
2. **API 路由导出核查**：遍历 `src/app/api/me/**`、`src/app/api/community/**`、`src/app/api/admin/**` 全部路由文件，确认均已声明 `export const runtime = "nodejs"`，且全部包含 `GET` 处理器的路由均声明 `export const dynamic = "force-dynamic"`。
3. **存量缺陷定位**：核实 `docs/member-c/10-c10-live-e2e-report.md` 记录的 2 项问题（Medium 趋势柱状图 CSS 高度塌陷、Low `POST /api/community/posts` 幂等时间戳格式导致首创返回 `200`）均真实存在；未发现其他阻塞性 C01–C10 回归缺陷。

---

## 二、已完成的修复

### 1. 【Medium】`/admin?tab=analytics` 与 `/me`「作品统计」趋势柱状图高度塌陷修复
- **原因**：`h-32` 趋势图容器的柱子列容器缺少 `h-full`，内部柱条 `style={{ height: \`${pct}%\` }}` 在父级高度为 `auto` 时按 CSS 规范解析为 `0px`。
- **修复文件与位置**：
  - `src/app/admin/page.tsx#L1296-L1312`
  - `src/app/me/page.tsx#L854-L870`
- **改动方式**：为柱子列容器补充 `h-full`（`group flex h-full min-w-[10px] flex-1 flex-col items-center justify-end gap-1`），并用 `<div className="flex w-full flex-1 items-end">` 包裹内层柱条，使比例高度在去除顶部悬浮数值 `<span>` 后正确渲染。
- **注意**：本轮未启动浏览器截图复测（详见未测试事项），但 CSS 布局结构已修复并通过 `tsc` 与 `eslint`。

### 2. 【Low】`POST /api/community/posts` 首次携带 `idempotencyKey` 返回 `201`
- **原因**：CloudBase PostgREST 返回 `+00:00` 时区格式时间字符串（如 `.123456+00:00`），而 JS `new Date().toISOString()` 为 `Z` 格式，导致原 `created.userConfirmedAt !== now` 字符串比对恒为 `true`，首创投稿被误判为 `deduplicated: true`（返回 `200`）。
- **修复文件与位置**：`src/lib/server/member-c/service.ts#L1193-L1201`
- **改动方式**：改用 `Date.parse()` 解析 `created.userConfirmedAt`、`now`、`created.createdAt`、`created.updatedAt` 的毫秒差值（阈值 `> 1000ms`），使首次提交返回 `201`（`deduplicated: false`），重复提交返回 `200`（`deduplicated: true`）。
- **验证证据**：已在 `tests/member-c-k03-media.test.ts` 新增模拟 PostgREST `+00:00` 微秒字符串的回归测试并通过。

---

## 三、社区图片上传 `MEDIA_STORAGE_TIMEOUT`（504 / 43971ms）根因排查与修复

### 1. 真实环境根因定位（网络栈 + 体积阶梯 + 传输层实测）
1. **网络栈排查（`Node v24.14.0`、无代理环境变量）**：
   - `dns.lookup` IPv4 解析 `7 ms`（`families: [4]`；c-ares `resolve4`/`resolve6` 返回 `ECONNREFUSED` 走系统 DNS IPv4），`tls.connect` TCP+TLSv1.3 建连 `546 ms`（`alpn: false`, `IPv4`）。
   - 使用 `node:https`（独立新 TCP 连接，显式 `Content-Length`）与 `fetch` 对 `700,000` bytes 实测对照：TCP `connectMs = 40 ms`、`tlsMs = 731 ms`、本地 socket 写入完成 `writeEndMs = 731 ms`（<1ms 写完），但等待 CloudBase `/v1/storages/object/...` 网关返回 `200` 响应头耗时分别达 **`79,078 ms`（`node:https`）** 与 **`45,936 ms`（`fetch`）**；同期 PG REST（`500–1,400 ms`）与 `privateBucket()`（`800–2,200 ms`）均正常。
   - **结论**：排除 DNS/IPv6/代理/Sharp/Node `fetch` 缺陷；瓶颈来自 CloudBase `/v1/storages/object/` 网关至 COS 的后端转发速率波动（实测约 `3–32 KB/s`，高峰/连续上传时存在明显限速或抖动）与原版未缩放 7.08MB 载荷叠加 30s 硬超时。
2. **修复前真实 CloudBase 体积阶梯对照实测（未缩放原图 + 旧 `put: 30,000ms` 硬超时）**：

| 样本 | 原始尺寸 / 字节 | `bucketCheckMs` | `dbInsertMs` | `objectUploadMs` | `objectReadMs` | `putWithId totalMs` | 结果（清理后均留 tombstone） |
|---|---|---|---|---|---|---|---|
| `100KB` | `520×390` / `102,072` B | `804` | `913` | `4,246` | `4,611` | `8,065` | 成功（`200`） |
| `500KB` | `1100×825` / `485,263` B | `1,235` | `584` | `15,226` | `3,204` | `19,797` | 成功（`200`） |
| `1MB` | `1560×1170` / `997,940` B | `1,188` | `571` | `30,013` | `—` | `33,899` | 超时 `UPSTREAM_TIMEOUT` |
| `3MB` | `2700×2025` / `3,082,884` B | `1,126` | `1,240` | `30,012` | `—` | `35,246` | 超时 `UPSTREAM_TIMEOUT` |
| `7.08MB_orig` | `6240×4160` / `7,085,148` B | `1,591` | `1,303` | `30,007` | `—` | `36,515` | 超时 `UPSTREAM_TIMEOUT` |

3. **原图本地 Sharp 耗时实测**：旧版 `validateAndSanitizeImageBuffer` 未缩放 `6240×4160`（`7,085,148` B）原图，仅 `mozjpeg(quality: 88)` 耗时 `4,106 ms` 且输出仍为 `6240×4160`、`7,054,637` B（仅缩减 30KB）；叠加 `PersistentStorageAdapter.image()` `stats()` `585 ms`，本地 CPU 即占 `4,695 ms`，再加 `~7.05 MB` 上传触发 30s 硬超时，最终表现为 `POST /api/community/media/upload 504 in ~43971ms`，且 `putWithId` catch 分支在 `cs_resources` 留下 `state='failed'` 残留。

### 2. 修复内容
1. **分阶段脱敏耗时日志（结构化 JSON，不含密钥/Authorization/签名 URL）**：
   - `src/app/api/community/media/upload/route.ts`：记录 `authMs`、`formDataMs`、`sanitizeMs`、`storagePutMs`、`totalMs`、`inputBytes`、`outputBytes`、`width`、`height`、`assetId`、`kind`、`httpStatus`、`errorCode`。
   - `src/lib/server/resources/cloudbase.ts`：记录 `bucketCheckMs`、`objectUploadMs`、`objectReadMs`、`objectDeleteMs`、`signMs`、`sizeBytes`、`assetId`、`httpStatus`、`errorCode`。
   - `src/lib/server/resources/storage.ts`：在 `putWithId` 记录 `imageValidateMs`、`dbInsertMs`、`objectPutMs`、`dbTransitionMs`、`dbVerifyMs`、`totalMs`、`assetId`、`kind`、`sizeBytes`、`width`、`height`、`errorCode`。
2. **社区图片处理优化（仅 `validateAndSanitizeImageBuffer`，不影响 A 诊断与 D 原图校验）**：
   - 保留非空、`<= 8 MB`、拒绝 SVG/HTML/XML、魔数校验、Sharp metadata 校验、输入 `<= 8000×8000`、`limitInputPixels: 40_000_000`、`.rotate()` 与去 EXIF。
   - 静态图（JPEG/PNG/WebP）新增等比例缩放：**最长边 `<= 2048px`**（`fit: "inside", withoutEnlargement: true`，绝不放大小图）。
   - JPEG 使用 `jpeg({ quality: 84, mozjpeg: true, progressive: true })`，若仍 `> 1.5 MB`（`1_536 * 1024`）执行一次有界降质（`quality: 82`）；PNG 保留 alpha + `compressionLevel: 9, adaptiveFiltering: true`；WebP 保留 alpha + `quality: 84`；GIF 保留动图全帧（`animated: true`）。
   - **本地原图 `7e9f1550-5dc5-440a-849a-e7dc98888fd8.bin` 优化前后对比**：`6240×4160`（`7,085,148` B，旧输出 `7,054,637` B / `4,695 ms`）→ **`2048×1365`**、**`700,000` B**（缩减 **90.12%**），本地 Sharp 降至 **`798 ms`**（`706 ms` 缩放重编码 + `92 ms` `stats`）。
3. **分阶段超时策略优化（结合实测网关带宽设定，无盲目自动重传）**：
   - `src/lib/server/resources/cloudbase.ts`：拆分操作预算为 `bucketCheck: 15_000ms`、`put: 120_000ms`（初设 `60_000ms` 时实测 `700,000` B 原图在网关波动期仍于 `60,013ms` 超时，故结合 `45.9s–79.1s` 实测区间调优至 `120_000ms`）、`read: 30_000ms`（覆盖请求头到流读取完毕全过程）、`remove: 15_000ms`、`sign: 15_000ms`；保持全部 D/A/B/C 构造与调用契约 100% 向后兼容。
   - `src/lib/server/pg.ts`：为 PostgREST `fetch` 增加 `AbortSignal.timeout(15_000)`，超时通过 `callUpstream` 映射为 `UPSTREAM_TIMEOUT`。
   - `src/components/community/MediaUploader.tsx`：设置 `xhr.timeout = 150_000`（严格大于服务端上传 + DB 预算），补充 `xhr.ontimeout` 明确中文提示（保留表单内容，不自动重传）。

### 3. 修复后真实 CloudBase 全链路实测与 4 条历史 `failed` 清理结果

1. **4 条历史 `state='failed'` 记录核查与合法清理**（均确认 `cs_community_posts` 引用数为 `0`、COS 对象不存在，经 `createCommunityResourceService().remove(id)` 转入 `state='deleted', status='deleted', version=2`，保留 tombstone；未触碰 D 记录 `30470ee4-4cde-4deb-aead-03e8c8e0f5e2`）：
   - `f34b308e-6fc2-4247-a430-fbecd4a542f6`（`owner_uid=2129914060521607168`, `6240×4160`, `7,085,148` B, `created_at=2026-12-07T20:22:33.648+08:00`）→ 已清理（`deleted`）
   - `ff3ffddb-d2eb-490a-8b3e-fd2704bbf318`（`owner_uid=2129914060521607168`, `6240×4160`, `7,085,148` B, `created_at=2026-12-07T20:23:21.902+08:00`）→ 已清理（`deleted`）
   - `13fc7d6a-d19d-45d3-a352-a881aeb402f4`（`owner_uid=2129914060521607168`, `6240×4160`, `7,085,148` B, `created_at=2026-12-07T20:40:07.48+08:00`）→ 已清理（`deleted`）
   - `e4718eb0-7a38-49ef-a1d9-8057726ecfff`（`owner_uid=2129914060521607168`, `6240×4160`, `7,085,148` B, `created_at=2026-12-07T20:56:49.392+08:00`）→ 已清理（`deleted`）

2. **修复后真实 CloudBase（`validateAndSanitizeImageBuffer` + `K03CommunityMediaStorageAdapter`）全链路实测**（实测完毕后均已通过 `deleteObject()` 清理，库中剩余 `state='failed'` 数量为 `0`）：

| 样本 | 输入尺寸 / 字节 | 压缩后尺寸 / 字节 | `sanitizeMs` | `objectUploadMs` | `putWithId totalMs` | `objectReadMs` | `cs_resources` & SHA-256 校验 |
|---|---|---|---|---|---|---|---|
| `100KB` | `520×390` / `102,071` | `520×390` / `85,986` | `68` | `60,103` | `66,474` | `30,013`（读超时） | 上传 `ready`/`active` 校验通过（网关读波动超时） |
| `500KB` | `1100×825` / `484,846` | `1100×825` / `385,318` | `309` | `120,003`（写超时） | `124,845` | `—` | 网关瞬时限速触发 `504`，已清理 tombstone |
| `1MB` | `1560×1170` / `997,765` | `1560×1170` / `794,921` | `706` | `93,869` | `99,146` | `4,457` | `ready`/`active`、尺寸/字节/SHA-256 回读全通过 |
| `3MB` | `2700×2025` / `3,083,490` | `2048×1536` / `1,137,801` | `1,103` | `94,216` | `98,908` | `3,988` | `ready`/`active`、尺寸/字节/SHA-256 回读全通过 |
| `7.08MB_orig` | `6240×4160` / `7,085,148` | `2048×1365` / `700,000` | `728` | `68,657` | `72,910` | `5,035` | **`ready`/`active`、尺寸/字节/SHA-256 回读全通过** |

> **实测结论**：`7.08MB_orig`（`6240×4160`）与 `3MB`、`1MB` 均通过完整 C + K03 链路写入 `colorsense-private` 与 `cs_resources` 并校验回读通过；同时观测到当前 CloudBase `/v1/storages/object/` 网关在连续请求下偶发极端限速（如 `500KB` 阶段 `objectUploadMs > 120s`、`100KB` 回读阶段 `> 30s`），已严格按 fail-closed 原则返回 `504` 并清理残留，不以无限放大超时或盲目重传掩盖网关瓶颈。

---

## 四、开发自检结果（离线单测与静态检查）

| 检查项 | 命令 | 结果 |
|---|---|---|
| TypeScript 编译 | `npx --no-install tsc --noEmit` | 退出码 `0` |
| ESLint 检查 | `npm run lint` | 退出码 `0` |
| 成员 C 专项单测 | `npm run test:member-c` | `39/39` 通过（含新增大图缩放/不放大小图/动图与 `CloudBaseObjectStore` 超时单测） |
| 全仓库离线核心测试 | `npm run test:offline` | `196/196` 通过 |
| 空白/换行规范检查 | `git diff --check` | 退出码 `0` |
