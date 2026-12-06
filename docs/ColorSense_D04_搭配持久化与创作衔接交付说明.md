# ColorSense D04 搭配持久化与创作衔接交付说明

日期：2026-12-06。分支：`feature/d02-outfit-studio`。

**状态：D侧代码、SQL和离线测试已交付；真实CloudBase保存/重新登录恢复尚未验收。须先由项目维护者执行SQL并确认配置，不能将本报告视为D04最终云端验收通过。** 对象存储、A授权素材及B/C正式对接仍有明确阻塞。

## 1. 依据及范围

已核对V2.0中D04“保存名称、单品引用、槽位、布局/画布版本/封面及旋转；重新编辑/恢复；删除失权提示；衔接B/C”的职责，及D01审查/交付、全组契约和未签署的联调清单。按最新D03.2保留浅蓝品牌、玻璃卡片、左侧画布与横向图层、右侧自然高度工具及底部衣橱，不恢复侧栏内部滚动。

A仍维护衣橱与素材；B仍维护生成任务/文案；C仍维护身份、社区和公开规则。D仅新增自己的搭配记录、接口、快照和界面。不使用cs_outfit_records存储D的自由拼贴。

## 2. 新增和修改文件

| 文件 | 用途 |
|---|---|
| `src/lib/composition/persistence/contracts.ts` | 新增D04请求、布局及保存记录Zod契约 |
| `src/lib/composition/persistence/mapping.ts` | 编辑文档与持久快照双向映射、资源失效占位、保存基线 |
| `src/lib/composition/persistence/client.ts` | 复用apiFetch携带CloudBase Token，解析D01错误及记录 |
| `src/lib/composition/persistence/export.ts` | D→B无媒体布局与D→C待联调投稿草案 |
| `src/lib/server/compositions/repository.ts` | 复用pg.ts的REST查询、幂等创建、revision条件更新、软删除 |
| `src/lib/server/compositions/http.ts` | 复用鉴权和公共响应，限制请求128KiB、素材校验、15秒请求等待边界 |
| `src/app/api/compositions/route.ts` | POST创建及GET列表 |
| `src/app/api/compositions/[id]/route.ts` | GET、PATCH、DELETE |
| `src/app/api/compositions/[id]/export/route.ts` | B/C导出 |
| `src/app/api/compositions/capabilities/route.ts` | 鉴权后的配置/联调状态查询，不访问数据库 |
| `src/components/composition/CompositionPersistence.tsx` | 保存弹窗、布局预览、我的搭配、打开/更新及联调状态 |
| `db/migrations/20261206_d04_create_cs_compositions.sql` | D04独立建表SQL，仅文件，未执行 |
| `db/migrations/20261206_d04_create_cs_compositions.rollback.sql` | 对应人工回滚，仅文件，未执行 |
| `mocks/d04/saved-composition.json` | 明确标记Mock的保存记录契约样例 |
| `mocks/d04/export-b.json` | B待联调布局样例，媒体引用已去除 |
| `mocks/d04/export-c-draft.json` | C投稿草案样例，不是正式发布回执 |
| `tests/d04-persistence.test.ts` | 15组新增D04离线单元测试 |
| `scripts/check-d04-unauthenticated.mjs` | 本机Next未登录HTTP检查，不连接数据库 |
| 本说明、`docs/artifacts/d04/` | 交付记录、截图及实际未登录HTTP结果 |
| `src/lib/composition/editor.ts` | 修改：新增加载/保存基线动作；保持原编辑动作语义，保存ID贯穿撤销历史 |
| `src/components/composition/CompositionStudio.tsx` | 修改：接入工具栏保存/列表、作品名称、恢复和失效提示 |
| `context.md` | 仅追加本轮记录 |

D02/D03尚未提交的文件仍可能被Git整体显示为未跟踪，不能把所有未跟踪文件算作本轮新增。原三份前期报告/契约、Navbar、D01类型、公共pg.ts/auth-server.ts、package及环境配置未修改。未读取或输出.env.local秘密值，未安装依赖，未切换分支、暂存、提交、推送、合并或执行SQL。

## 3. 表结构及API

新增表仅 `public.cs_compositions`：id UUID、user_id、client_request_id、name、snapshot JSONB、cover_resource_id、canvas_schema_version、revision、status、created_at、updated_at。唯一约束(user_id,client_request_id)；按用户和更新时间建立活动作品索引。没有额外历史表。

RLS启用，撤销PUBLIC权限，不添加匿名/客户端读取策略；只给既有服务端service_role表级SELECT/INSERT/UPDATE。实际角色权限与RLS行为须在CloudBase环境中由维护者确认，不能凭离线测试宣称已生效。

| API | 行为 |
|---|---|
| POST `/api/compositions` | `{name,snapshot,clientRequestId}`，服务端生成UUID及用户归属；相同幂等键和内容返回原记录 |
| GET `/api/compositions` | 当前用户最近100条active作品，按更新时间倒序 |
| GET `/api/compositions/[id]` | 当前用户单个active作品 |
| PATCH `/api/compositions/[id]` | `{name,snapshot,revision}`，同一记录条件更新，revision+1 |
| DELETE `/api/compositions/[id]` | `{revision}`，条件软删除为deleted，不删除其他表/素材 |
| GET `/api/compositions/[id]/export?target=B` | 拥有者可读的D01兼容无媒体演示布局和授权说明 |
| GET `/api/compositions/[id]/export?target=C` | 拥有者可读的待联调发布草案，不创建帖子 |
| GET `/api/compositions/capabilities` | 仅返回数据库启用/存储及B/C接入状态，无密钥、无DB查询 |

业务接口先调用D01 requireAuthenticatedUser→现有verifyAuth，再检查数据库启用状态；使用D01成功/错误包络及requestId。未登录401，其他用户/已删除作品读取404，版本冲突409，数据无效400，上游异常502/超时504，不返回原始SQL异常。

数据库只有服务器访问；每条作品查询均带user_id，更新再带id/revision/active条件。请求体不接受userId/ownerUserId。Demo素材的sourceOwnerUserId表示演示目录归属，不能作为已验证身份；作品ownerUserId始终来自Token验证结果。

请求超过15秒不继续等待且不自动重试。现有pg.ts未提供取消底层写入的接口，超时后写入可能仍完成；创建保留相同clientRequestId重试/查询，更新用revision核实结果，不能因超时换键重复创建。

## 4. 保存、恢复及字段

保存弹窗包含名称、当前布局/本地背景预览、取消及确认。首次创建成功接收服务端ID；后续用PATCH更新原ID，展示最近保存时间与revision。保存中的按钮防重复点击，服务器唯一约束处理并发创建。未知网络结果保留幂等键，内容变化发生冲突时提示先刷新列表核实。

记录基本字段：compositionId、ownerUserId、name、createdAt、updatedAt、revision、status。

`snapshot`包含：

- canvasWidth=1080、canvasHeight=1350、canvasSchemaVersion=1；背景色、backgroundResourceId及backgroundPersistence；canvasConfig记录逻辑中心点坐标和canvas-1。
- items包括D01原itemId、category、resourceId、x/y、width/height、scale、rotation、zIndex、visible、locked、ownership；D04额外保存slot、name、source和sourceOwnerUserId。
- source为demo/wardrobe，slot遵循原category，同类替换与连衣裙互斥不变。当前最多6件。未连接A前，服务器只接受经目录校验的demo新素材及当前作品已存在的原引用。
- cover.resourceId/mediaType当前为空，status=unavailable；1080×1350为预期渲染尺寸，不是已上传媒体的证据。DB cover_resource_id也为空。真实对象存储接入后需要另行完善正式媒体字段及资源版本策略。

全部请求及读取记录经Zod校验，不兼容画布版本拒绝加载并保留当前画布。PostgreSQL REST返回的时区时间统一转为ISO UTC。存储的坐标保持1080×1350逻辑系，不存窗口临时像素。

我的搭配展示名称、更新时间、件数、版本和“已保存布局”；缩略图是本地布局示意，明确不是已持久化封面。点击打开GET记录，恢复全部编辑字段与纯色背景，清空上一作品历史，从打开状态继续编辑。切换/新建时有未保存修改会确认。原“重置本次创作初始状态”含义保留，不被保存基线替换。保存后Undo/Redo也保留服务端作品ID。

## 5. 素材权限及异常

本轮不修改A接口或表，不复制A原图进数据库。新素材标识、类别、拥有状态、resourceId和来源归属必须与服务端演示目录一致；不能把任意私人resourceId标成demo绕过检查。真实wardrobe新素材在A授权接口未确认前拒绝。

恢复时按当前Provider状态检查单品，不存在、deleted、revoked、expired或引用不匹配时，仍保留原布局元素，生成占位并移除旧视觉引用，显示具体提示，不自动换成其他服装。失效元素可编辑布局或主动移除，不能从原引用绕过权限读图。

映射层可表达not_found、forbidden、expired、network_error、integration_unavailable。network_error由未来授权Resolver提供明确结果，不能把图片onError猜成403或删除；真实A资源网络/权限端到端尚未联调。仅提供“available”的外部结果不能覆盖Provider已有撤权事实。

## 6. 对象存储：明确未完成

已检查D01 StorageAdapter、MockStorageAdapter和项目存储调用。仓库目前只有Mock StorageAdapter；已安装CloudBase浏览器SDK不等于确认了可用桶、服务端上传凭据或私有访问策略。本轮没有实例化Mock作为持久存储，没有新供应商，也没有把本地public、blob、Base64或浏览器Storage用作永久存储。

因此：

- 继续完成真实PG REST的JSON保存代码，但默认关闭至迁移确认。
- 封面未持久化，列表只提供示意。界面成功反馈限定为“布局JSON已保存”，不宣称整套媒体已保存。
- 纯色背景可保存；本地File不可持久化。用户必须显式勾选“仅保存布局和纯色背景”才允许提交含本地图片的作品。
- JSON记录backgroundPersistence=unavailable，backgroundResourceId=null；本地File不进入数据库，保存后此File仍保持未保存状态。重新打开时提示背景图片未保存，使用原纯色背景。
- Schema拒绝blob/data URL和伪造背景资源。真实背景资源有效/失效恢复需真实存储实现后再验收，当前不冒充已完成。

存储待确认：CloudBase桶/环境映射、现有服务端SDK或安全上传方式、私有对象读写策略、D01资源元数据/版本维护、C授权用途规则、临时访问机制、撤权/删除及清理约定。未确认前保持unavailable，不提供假的签名URL。

## 7. 与A/B/C衔接

A：仍用独立Demo Provider。需确认K04/K05真实单品映射、来源/拥有状态、删除/过期/撤权、资源版本与授权解析接口。未擅自接管衣橱、推理或迁移。

B：检查了 `/outfit`、`/api/outfit-inspiration` 和已有生成接口，未发现确认的D拼贴消费入口。当前已有穿搭灵感/生成接口不能等同B正式D04消费契约。D导出提供D01 OutfitComposition结构，version取revision；Demo资源不具备AI用途授权，所以resourceId/封面/预览设为空，assetAuthorization明确false，readiness=pending_integration。真实非Demo未授权资源拒绝导出。界面不跳转伪造AI结果。

C：现有 `/api/community/posts` 主要接受content/tags等，不具备已确认的资源快照/审核状态投稿协议。D不调用它猜测发图路径。D输出source/type/id/version、D_COMPOSITION、封面/媒体空引用、captionSnapshot、private requestedVisibility及itemsSummary的投稿草案，明确pending_integration。

D01正式CompositionPublicationSnapshot要求有效封面及预览；当前草案不冒充满足该正式类型。页面“提交站内发布”禁用。未来接通C后必须增加明确用户提交确认、读取C返回的真实投稿/审核/公开状态，不能把提交回执当公开成功。本轮没有任何C帖子写入或D05外部分发。

离线联调样例见mocks/d04三份JSON。B可用现有D01解析器读取export-b.data.composition的布局，不能把assetAuthorization=false的素材交给生图服务；C只能评审export-c-draft的数据映射，不得将其当发布成功回执。

## 8. 自动化测试及真实证据

实际执行：

```powershell
node --import tsx --test tests/d04-persistence.test.ts tests/d032-layers.test.ts tests/d031-rotation.test.ts tests/d03-editor.test.ts tests/d02-selection.test.ts tests/d01-shared.test.ts tests/d01-contracts.test.ts
npm run test:offline
npm run lint
node scripts/check-d01-types.mjs
# Next本地服务启动后，仅检查未登录拦截，不访问数据库：
node scripts/check-d04-unauthenticated.mjs
```

- D01–D04相关58/58通过，其中D04新增15组；既有离线196/196通过；Lint和当前项目类型检查通过（排除work历史快照，不把旧副本错误归因本轮）。
- D04的保存/改名/更新、幂等并发、revision冲突、用户隔离、软删除、布局恢复和继续编辑、素材失效、失败/超时、C/B降级测试使用隔离Repository替身。**不是CloudBase数据库测试。**
- 6个实际本地Next HTTP未登录请求返回401/AUTH_REQUIRED，见[证据](artifacts/d04/http-unauthenticated.json)。不带Token，不触发数据库操作。
- 实际登录 `/studio` 的配置检查显示数据库尚未启用；保存弹窗有预览和名称，确认按钮禁用，取消后仍未保存。我的搭配显示配置阻塞，不伪造列表。手机本地背景确认提示可见。
- **真实CloudBase证据：本轮无数据库连接、写入、SQL执行或重新登录恢复证据。** 按指令必须等待维护者手动迁移后才能执行完整联调；不得用本轮Mock测试代替。

![保存入口与配置阻塞](artifacts/d04/save-blocked.jpg)

![我的搭配及B/C状态](artifacts/d04/library-blocked.jpg)

手机背景限制：[截图](artifacts/d04/mobile-background-warning.jpg)。UI记录：[browser-results.json](artifacts/d04/browser-results.json)。

## 9. 维护者执行SQL与启用步骤

以下均未由本轮执行：

1. 备份当前库，确认是目标测试环境；不要先在生产试运行。
2. CloudBase PostgreSQL控制台确认当前数据库/schema，确认 `public.cs_compositions` 尚不存在；如已存在，先核对结构，不能覆盖。确认REST服务实际service_role及RLS访问方式；本SQL不会修改其他表或全局角色权限。
3. 人工执行 `db/migrations/20261206_d04_create_cs_compositions.sql` 整份事务。若role/schema/平台权限与现状不同，暂停并让数据库维护者确认，不能为了通过而开放匿名策略。
4. 确认public表已通过当前CloudBase REST暴露给服务端管理员角色；按平台需要刷新schema cache。RLS必须继续阻止匿名/普通客户端直读。离线文件不能证明该环境行为。
5. 在服务器现有配置中确认 NEXT_PUBLIC_CLOUDBASE_ENV_ID 与服务端 CLOUDBASE_APIKEY，**不把管理员密钥配置为NEXT_PUBLIC变量**。只有SQL执行及REST权限确认后，再由维护者新增服务端 `COMPOSITIONS_DB_READY=true` 并重启Next进程。代理不会自动改.env.local或部署配置。
6. 登录后“检查配置”应启用保存；先只用Demo素材和纯色背景执行第10节联调。

关闭标记或缺少既有DB配置时，capabilities返回databaseReady=false，业务保存/读写接口不会进入PG请求。该标记代表维护者确认，不是自动检测表结构；未执行SQL不能仅为按钮可用而打开它。

## 10. 迁移后必须补做的CloudBase联调

| 步骤 | 应保留的真实证据 |
|---|---|
| 首次保存两件Demo服装 | POST成功requestId、服务端compositionId、库中同用户1条记录、revision1；封面状态仍unavailable |
| 快速重复点击/同键重试 | 同一作品ID，库中无重复行；变更同键内容返回冲突 |
| 改名、移动、缩放、旋转、锁定、调层后更新 | PATCH原ID、revision+1，字段与UI一致 |
| 退出页面、注销、重新登录 | 我的搭配读到该作品；完整布局、拥有状态、来源和纯色背景恢复 |
| 继续编辑再保存再打开 | 原ID持续更新，无布局丢失 |
| 两个标签页同时编辑 | 旧revision写入409，不覆盖新版本；刷新/打开后可继续 |
| 第二个真实测试用户访问该ID | GET/PATCH/DELETE/export均拒绝或404；列表不出现他人作品 |
| 未登录、无效请求、DB断开 | 401/400/502等清晰提示，失败不标已保存；保留请求ID，不记录Token |
| 本地背景显式仅存布局 | JSON不含blob/Base64，刷新后明确背景未持久化，不是假恢复 |
| 软删除 | status=deleted及revision更新，列表/GET不再可见，不影响A衣橱 |

真实A素材失权/网络、CloudBase背景/封面有效及失效、B正式消费、C正式投稿和审核回执在相应接口/存储就绪后补测，当前明确未完成。

## 11. 回滚

未执行迁移前无需回滚。迁移后若需撤回：先由维护者关闭COMPOSITIONS_DB_READY并停写，导出cs_compositions全部数据及索引/权限定义，再评估执行 `20261206_d04_create_cs_compositions.rollback.sql`。该脚本会删除D04表和所有作品，必须显式确认后人工执行；本轮未执行。恢复数据按维护者备份方案操作，不删除A/B/C表，不使用reset/clean代替数据回滚。

## 12. 当前验收结论与待确认

已完成D侧代码、独立迁移/回滚、界面、错误/归属/幂等/CAS、JSON恢复与缺失占位、无媒体B导出及C草案、Mock和离线测试。尚未完成真实CloudBase验收、真实对象存储及A/B/C正式联调。

需A确认授权素材Resolver和失效状态；需B确认消费路径与素材授权/输入要求；需C确认投稿协议、资源公开授权及状态回执；需环境维护者确认SQL、REST权限、启用标记及存储配置。

**D04最终目标尚不能标记完成。下一步先由维护者执行SQL并确认启用条件，再进行真实保存—退出—重登录—恢复验收。** 本轮停止，不进入D05，不提交或推送Git。
