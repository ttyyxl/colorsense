# ColorSense D04.1 接口适配与数据库安全修正交付说明

2026-12-06；feature/d02-outfit-studio @ 70935fc。**代码和离线测试交付，真实CloudBase迁移、媒体投稿及浏览器验收未执行。** 本说明更新此前“等待通用资源Integration”的方案，改为用户批准的C正式上传→投稿→回查流程。

## 文件范围

| 文件 | 本轮变更 |
|---|---|
| src/lib/composition/persistence/community-upload.ts | 新增：multipart上传、回执/URL校验、投稿HTTP三项成功判断；使用现有apiFetch用户Token |
| src/lib/composition/persistence/community.ts | 修改：上传编排、固定作品版本幂等键、回执/六状态、详情/个人投稿回查 |
| src/lib/server/compositions/community.ts | 修改：验证作品归属/版本，复用C实际schema生成投稿模板；不接收前端作者/图片URL |
| src/lib/composition/persistence/client.ts | 修改：接入新流程，回查复用C的fetchPostDetail/fetchMyPosts |
| src/app/api/compositions/[id]/community-payload/route.ts | 修改：明确仅准备当前用户投稿模板，无社区写入 |
| src/components/composition/CompositionPersistence.tsx | 修改：选择成品图、临时预览、独立确认、状态回查及结果提示 |
| src/lib/server/compositions/repository.ts | 修改：保留所有user_id条件，再校验返回记录归属；空UID拒绝，跨用户与不存在统一隐藏 |
| db/migrations/20261206_d04_create_cs_compositions.sql | 修改：D表默认权限撤销、最小服务角色权限、RLS和执行前/后安全检查 |
| db/migrations/20261206_d04_create_cs_compositions.rollback.sql | 修改：对应说明；仍仅DROP D表，无CASCADE，不恢复宽泛授权 |
| src/lib/composition/persistence/export.ts / mocks/d04/export-c-draft.json | 修改：同步内部草案提示；B导出和D快照不变 |
| tests/d041-community.test.ts | 修改：以正式C上传协议、实际REST过滤及新SQL权限边界重组为16组测试 |
| 本说明 / context.md | 更新简短交付记录；context仅追加 |

三份用户提供的C迁移与仓库文件逐字节一致，只读取参考。未修改A/B/C业务、C迁移、共享pg.ts/鉴权、D01类型、D04快照、D02/D03编辑与CSS、Navbar、环境或依赖；未暂存、提交、推送或执行SQL。

## D→C流程与业务边界

1. 先保存私人搭配。D服务端复用verifyAuth及现有CloudBase PostgreSQL REST；owner始终来自已验证身份，不来自请求体。私人保存不会调用C、不送审、不公开。
2. “投稿社区”展示已保存版本的布局。用户另选本搭配的成品图（JPG/PNG/WebP/GIF，非空且不超过8MiB），加载预览后明确确认内容和发布权。这里不自动导出画布、不公开D私人资源、不自动上传本地背景；Object URL在关闭/替换时释放。
3. D准备接口验证owner、active、revision和固定幂等键；sourceType=canvas_snapshot、sourceId=compositionId、sourceVersion=String(revision)。caption→content，单品→outfitItems，其余C数组由正式schema给出默认值。Demo不申报真实wardrobeItemId或owned资产。
4. 通过现有apiFetch携带当前用户CloudBase Token，POST /api/community/media/upload，multipart字段file。仅使用C成功回执的asset.url，核对其与回传asset.id一致，不拼接URL、不采用任意地址或D私人资源ID。C仍负责真实图片内容、尺寸净化及媒体权限。
5. POST /api/community/posts。同时检查response.ok、success===true和id非空，再校验作者、来源、版本、帖子ID及真实status。兼容HTTP200/201，保留deduplicated提示，pending_review仅显示“待审核”。
6. “回查投稿状态”有ID时调用C详情，否则调用/api/me/posts并匹配当前用户/来源/版本。明确显示pending_review/published/rejected/hidden/removed/deleted；C当前隐藏已删除帖，404或列表缺项只能显示不可确认，不推断已删除，也不自动重发。

同一作品版本使用稳定键D:<compositionId>:v<revision>，刷新/多窗口也不会换键。当前组件内复用首次上传URL和相同载荷；刷新后若重新上传造成同键载荷差异，C返回409并提示回查，不换键创建重复帖。未知结果不自动重试。该设计不增加任务表或浏览器持久化；需要修改已投稿内容时使用C现有流程或保存新的D版本。

## SQL已修正，尚未执行

用户已确认service_role存在且rolbypassrls=true。原C客户端使用服务端CLOUDBASE_APIKEY访问同一CloudBase REST，D继续复用，不建立第二套身份或连接。

D SQL现在：
- 仅处理public.cs_compositions；从PUBLIC、anon、authenticated、service_role撤销本表全部默认权限，再仅向已确认存在的service_role授予SELECT/INSERT/UPDATE。软删除只需UPDATE。
- 保持RLS开启，无面向普通用户的无条件策略。service_role已确认BYPASSRLS，不依靠RLS隔离其不同用户；每次业务查询继续强制user_id，并校验返回归属。
- 不授予DELETE/TRUNCATE/MAINTAIN等权限，不修改全局默认权限/共享角色/其他成员表，不使用序列或额外UUID扩展。
- 事务先检查既有service_role的BYPASSRLS/schema USAGE，并拒绝以anon/authenticated/service_role作为迁移创建者；授权后检查角色继承/所有权是否仍导致额外权限，超范围则整笔中止。支持MAINTAIN的版本另行检查该权限。
- 回滚仅删除D表及其附属对象，不使用CASCADE、不删除或更改C对象。

**执行前仍需维护者确认实际PostgREST角色和迁移创建者，不能用SQL编辑器current_user或成员关系代替REST角色。** 只给已确认存在的service_role本表最小权限，不代表已经证明实际凭据使用它，也未猜测其他角色或写策略。

用户下一步：使用现有[只读检查](../db/checks/20261206_d041_compositions_readonly_preflight.sql)核对目标测试库、真实REST角色/迁移创建者、schema权限及D表不存在；若已有同名表，先比较结构，不能直接重跑建表。确认后备份，再由维护者人工审核执行修订up；不要在生产试验。最后安排双用户CRUD、旧revision冲突、软删除、重登录恢复及C联调。代码未改COMPOSITIONS_DB_READY或环境文件，当前不宣称实库权限已经通过。

## 测试与待完成

实际执行命令：
- node --import tsx --test tests/d01-shared.test.ts tests/d01-contracts.test.ts tests/d02-selection.test.ts tests/d03-editor.test.ts tests/d031-rotation.test.ts tests/d032-layers.test.ts tests/d04-persistence.test.ts tests/d041-community.test.ts
- npm run test:offline
- npm run lint
- node scripts/check-d01-types.mjs

结果：相关74/74（原D01–D04的58组保留，加本轮16组），离线196/196，Lint通过，当前项目类型检查312根文件通过，无生成类型缓存。SQL仅静态检查，HTTP和DB请求均为隔离替身；实际Repository请求已验证owner过滤、服务端插入owner和revision条件，不是真实CloudBase测试。

测试调整说明：原通用资源Integration被正式C上传协议替代，相关测试改为新链路而非放宽授权。初次直接在Node26单测导入浏览器CloudBase SDK失败，因此HTTP边界使用D纯函数配合apiFetch，未修改SDK或依赖；另纠正REST插入测试替身，按现有pg.ts真实的单元素数组请求解析，未放宽user_id断言。

仍待C：POST/PATCH ownerUid校验的实际修复与跨用户引用测试证据；当前没有这些证据，不能宣称风险已解决。C默认媒体storageMode为local_dev_only，生产持久化由其既有媒体适配方案与部署安排确认，不将当前磁盘存储称作CloudBase对象存储。真实浏览器、双用户云端和投稿审核验收均待人工执行。未进入D05。
