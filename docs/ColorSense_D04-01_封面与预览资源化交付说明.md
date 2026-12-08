# D04-01 封面与预览资源化交付说明

2026-12-07；分支feature/d02-d04-integration。本轮为代码实施及隔离测试，**未执行SQL、迁移、真实CloudBase业务写入、K03云端测试或生产部署**。没有修改.env.local、数据库结构、Storage策略、D01公共类型或A/B/C业务模块。

## 已实现闭环

现有演示衣橱/纯色背景 → 冻结布局 → 客户端导出540×675封面和1080×1350完整预览PNG → 服务端认证/校验 → K03私有上传 → 作品JSONB及封面投影一起保存 → 重开布局 → 作品鉴权代理读取图片。

原Canvas坐标、旋转、缩放、图层、锁定、历史、同类替换及独立投稿流程保留。导出使用浏览器原生Canvas2D，按1080×1350逻辑坐标绘制后等比生成封面，不截图工具栏或控制柄，不新增依赖。素材加载/解码、导出字体检查、跨域或PNG编码失败时明确报错，不继续上传不完整图片。

首批只接受现有演示素材。演示标识及未拥有标识保留，不把素材当真实用户衣橱。用户有本地背景文件时必须主动确认省略；导出的图片和持久化JSON均使用纯色，原本地文件仍标记未保存，不伪装为背景持久化。

## 新增API及安全边界

| API | 请求/行为 |
|---|---|
| POST /api/compositions/save-with-media | multipart三字段：metadata JSON、cover PNG、preview PNG。单图≤8MiB，总请求≤17MiB，JSON≤128KiB；流式计数，拒绝重复/额外字段。新建/更新由metadata中的compositionId、revision决定 |
| GET /api/compositions/save-with-media | 使用operationId、clientRequestId和可选compositionId回查；返回committed及作品，或unconfirmed。unconfirmed不表示确定失败，不触发重传 |
| GET /api/compositions/:id/media/cover?revision=N | 本人作品的已绑定封面字节 |
| GET /api/compositions/:id/media/preview?revision=N | 本人作品的已绑定完整预览字节 |

身份由现有requireAuthenticatedUser取得，不接受客户端ownerUid。客户端输入不能包含任意media/resourceId；原有JSON保存入口也拒绝客户端绑定媒体。每张资源UUID由D服务端按owner、稳定操作ID、请求内容摘要及角色确定，同一操作重试不会另建一套候选ID。

读取先验证作品归属，再验证资源owner、kind、private属性、version、active/ready、PNG及尺寸，通过K03 read获取字节后再检查作品revision及引用。错误角色/版本拒绝，跨用户作品以NOT_FOUND响应。响应为private,no-store及nosniff，不返回storageKey、Bucket对象URL或服务Key。

前端apiFetch携带用户Token取得Blob再显示，退出或更换版本会释放Object URL。图片失效、缺失或加载失败显示占位，不替换成其他图片，布局仍可打开。旧作品无媒体时不发资源请求，显示“尚无封面和预览”。作品列表保留布局示意，打开后可展开查看真正保存的私人图片。

## 快照、投影与兼容

保留canvasSchemaVersion=1；不新增preview_resource_id列。D04本域snapshot增加可选media：schemaVersion、operationId、requestHash、cover/preview的{resourceId,version}。已有cover结构保留旧unavailable分支，同时接受540×675的ready PNG引用；校验其与media.cover一致，两个角色必须不同资源ID。

cs_compositions.cover_resource_id与snapshot.cover.resourceId在同一次INSERT/PATCH中写入；读取拒绝投影与快照不一致的记录。旧快照没有media且cover为空时原样兼容，默认值不伪造媒体引用。resource version与作品revision、画布格式版本分开保存。

原有B/C导出仍剥离未获对应用途授权的私人媒体；新封面保存不等于AI参考授权或社区投稿。已保存版本的投稿确认、C图片上传、审核状态和幂等保持原边界。

## 超时、并发、失败与取消

- 保留原有client_request_id新建幂等及revision CAS；媒体操作另带稳定operationId和内容摘要，重放内容不同时返回冲突。
- 新媒体入口不复用原JSON入口15秒Promise.race，避免超时后误判底层写入已停止。上游仍使用现有K03超时；客户端等待上限120秒，停止等待后只回查，不自动再POST。
- 提交已成功但回执丢失时，服务端及客户端均可按原操作回查。更新冲突不会覆盖最新作品；并发请求的未绑定资源保留。
- 导出前冻结布局、名称和PNG；同次重试保留原快照，不混入等待期间的新编辑。只有实际提交确认后才设置已保存基线；后续编辑仍为dirty。
- 取消导出/上传等待不代表服务器事务回滚。结果未知时提示回查，保留候选；用户主动结束等待前有确认提示，不自动创建新作品或删除图片。
- 没有finally删除，也没有自动删除旧图、孤立资源队列或全桶清理。K03候选进入failed/长时间uploading后可能需要人工复核，不能绕过其不可覆盖规则；刷新页面丢失本地等待上下文时，须从本人作品列表核实，再另行处理保留资源。

## 实际文件清单

修改：

| 文件 | 用途 |
|---|---|
| src/lib/composition/persistence/contracts.ts | 旧/新封面、可选版本化media及绑定校验 |
| src/lib/composition/persistence/export.ts | 新媒体仍不向B/C开放授权，保持旧Mock文案兼容 |
| src/lib/server/compositions/repository.ts | 封面投影与快照同写、读时一致性检查 |
| src/lib/server/compositions/http.ts | 旧JSON接口拒绝自选媒体引用 |
| src/components/composition/CompositionPersistence.tsx | 冻结导出、媒体保存/回查、取消及恢复图片；保留原投稿流程 |
| src/components/composition/CompositionStudio.tsx | 更新保存状态说明，不改编辑交互 |
| src/app/api/compositions/capabilities/route.ts | 新增仅构造检查的storageConfigured；与数据库可读性分开，不把配置就绪当成云端写入已验收 |
| context.md | 仅追加本轮D开发记录 |

新增：

| 文件 | 用途 |
|---|---|
| src/lib/composition/persistence/media-contracts.ts | D04媒体请求、查询、尺寸约定 |
| src/lib/composition/persistence/render-image.ts | 浏览器PNG导出、素材及字体检查、临时URL释放 |
| src/lib/composition/persistence/media-client.ts | multipart保存、原操作回查、结果未知处理；既有认证客户端按需加载 |
| src/lib/server/compositions/media.ts | K03与作品保存编排、确定性候选ID、读取授权 |
| src/lib/server/compositions/media-http.ts | 鉴权、受限multipart读取、回查和字节代理 |
| src/app/api/compositions/save-with-media/route.ts | 新保存及回查入口 |
| src/app/api/compositions/[id]/media/[role]/route.ts | 仅cover/preview的作品私图入口 |
| src/components/composition/SavedCompositionImages.tsx | 私图Blob显示、失效占位和释放 |
| tests/d0401-media.test.ts | 17项契约、API、并发/未知结果及客户端回归 |
| tests/d0401-render-browser.test.mjs | 本机无头Chrome真实PNG尺寸/像素测试，仅合成素材 |
| 本说明 | 交付及验收边界 |

## 测试记录

以下均为本轮实际执行，不使用真实账号、CloudBase凭证或业务数据：

```powershell
node --import tsx --test tests/d01-shared.test.ts tests/d01-contracts.test.ts tests/d02-selection.test.ts tests/d03-editor.test.ts tests/d031-rotation.test.ts tests/d032-layers.test.ts tests/d04-persistence.test.ts tests/d041-community.test.ts tests/resource-storage.test.ts tests/d0401-media.test.ts
node --test tests/d0401-render-browser.test.mjs
npm run lint
node scripts/check-d01-types.mjs
```

- D模块定向回归111/111通过：包含新增17项。覆盖旧null快照、跨用户拒绝、伪造owner/resource字段、PNG尺寸/格式/请求限制、两图版本绑定、更新/重复提交、延迟提交/回执丢失、CAS竞争、候选保留、读取期间revision变化、B/C权限不扩大等。
- 本机Chrome检查1/1通过：实际生成540×675和1080×1350 PNG；验证高层红色覆盖低层蓝色、旋转与缩放后的像素范围；缺图、跨域、字体失败和取消拒绝；成功/失败路径临时Object URL全部释放。只访问临时本机合成测试页，未打开真实/studio或连接CloudBase。无Chrome环境会明确skip，不能把skip当通过。
- ESLint和适用TypeScript检查通过；类型检查noEmit/incremental=false。最终代码再核对的结果以执行输出为准。

检查中修复：浏览器测试隔离规则误拦本机地址；新增客户端测试在Node26下静态加载浏览器SDK失败，改为在实际认证请求时按需加载现有客户端；旧导出Mock文案兼容通过代码条件保留。没有放宽原断言或修改原Mock。

## 未执行及人工验收

没有进行真实D04作品/图片写入、已登录/studio端到端人工保存、生产部署或CloudBase策略调整。真实业务链路仍待用户单独批准后验收：演示搭配编辑→保存→退出重登→查看私有图片→旧作品恢复→资源失效占位→双账号拒绝与并发结果核实。

本轮不包含背景图片持久化、真实衣橱Provider、B的生图/任务、C工厂接线及社区公开。后续若需要云端写入验收或清理候选资源，须先明确测试账号、资源清单及清理范围，不能直接重跑K03脚本或清空Bucket。
