# ColorSense D成员公共基础交付说明 V1.0

交付日期：2026-12-05。面向 A/B/C。范围：D01 工具、契约和离线 Mock；未开发画布、业务数据库或发布服务。

## 1. 本次交付内容

- 成功/失败类型、10种错误码与HTTP映射、参数校验、异常边界、requestId、可选客户端解析。
- 复用现有verifyAuth()的鉴权入口、资源归属断言；没有新用户体系/角色/权限表。
- 公共资源模型、访问策略接口、StorageAdapter和内存Mock。默认拒绝越权，AI/公开/外发用途须服务端域策略明确授权。
- V2.0的7种任务状态、9种渠道状态、安全重试必要条件。
- 控制台结构化白名单日志，不输出原始异常、令牌、URL、图片或画像。
- D给B的OutfitComposition、给C的CompositionPublicationSnapshot、给C10的ChannelResultEvent，均有Zod校验、Mock和消费示例。

所有能力均需显式接入，不代表旧接口已统一升级。本次不修改A/B/C路由、数据库、配置或依赖。

## 2. 文件清单

路径相对 `D:/codex/colorsense/`。

| 新增文件 | 用途 |
|---|---|
| `src/lib/shared/api-types.ts` | 响应类型、ApiError、错误码/HTTP映射；可用于客户端 |
| `src/lib/shared/api.ts` | apiSuccess/apiFailure、parseJson、callUpstream、runApi；服务端 |
| `src/lib/shared/api-client.ts` | 配合原apiFetch解析新包络，不修改旧apiJson |
| `src/lib/shared/auth.ts` | requireAuthenticatedUser复用verifyAuth |
| `src/lib/shared/ownership.ts` | assertResourceOwner，显式映射uid/user_id |
| `src/lib/shared/resources.ts` | 资源元数据/引用/Zod、策略、StorageAdapter |
| `src/lib/shared/mock-storage.ts` | 非生产内存Adapter、字节复制、版本/删除检查，无URL |
| `src/lib/shared/states.ts` | 两组状态词及校验/重试必要条件 |
| `src/lib/shared/logger.ts` | 请求ID、级别、UTC时间、模块/错误上下文白名单 |
| `src/lib/shared/compositions.ts` | D方案/快照/事件、A只读Mock投影的类型与校验 |
| `examples/d01/consumers.ts` | B读取、D构造快照、C消费快照/渠道结果的纯函数 |
| `scripts/check-d01-types.mjs` | 当前项目无输出类型检查，明确排除work历史副本 |
| `tests/d01-shared.test.ts` | API、权限、Adapter、状态、日志、删除竞态 |
| `tests/d01-contracts.test.ts` | 全部Mock校验、引用一致、B/C消费负例 |
| `mocks/d01/api-success.json`、`api-error.json` | 公共响应样例 |
| `mocks/d01/resources.json` | 私有/授权/公开六份资源，无真实图片地址 |
| `mocks/d01/wardrobe-assets.json` | A待确认的只读投影，owned/wishlist |
| `mocks/d01/outfit-composition.json` | D给B的完整上装+下装拼贴 |
| `mocks/d01/publication-snapshot.json` | D给C的作品快照 |
| `mocks/d01/task-states.json`、`channel-states.json` | 所有任务/渠道状态样例 |
| `mocks/d01/channel-result-event.json`、`channel-result-authorized.json` | 导出无指标、模拟官方公开且授权指标两种事件 |
| 本说明 | 接入、测试及环境/迁移/部署约定 |

修改文件：context.md仅追加本次完成记录。原D01报告、全组契约/联调清单与业务文件保持不变；它们已有未跟踪状态保留。

## 3. A 如何接入

使用ResourceMetadata/ResourceReference传递资源，不把image_url或public/uploads解释为私有资源。引用只有{resourceId,version}；元数据另含ownerUserId/kind/mediaType/access/status/createdAt，不规定业务数据库字段/桶。

| access | 读取规则 |
|---|---|
| private | 本人可查看/用于画布；其他用户不能通过策略绕过 |
| authorized | 本人可查看/用于画布；其他已登录用户须服务端用途策略明确放行 |
| public | 可匿名查看；用于他人画布、AI/公开/外发仍须用途授权 |

所有expired/revoked/deleted资源拒绝读取。AI/公开/外发即使本人也须本域/C策略许可，读图权不等于发布权。不存在/失效/版本不符分别是NOT_FOUND/RESOURCE_UNAVAILABLE/CONFLICT。policy必须来自服务端C规则和资源域检查，不能采用前端authorized:true。

~~~ts
import { MockStorageAdapter } from "@/lib/shared/mock-storage";
import { requireAuthenticatedUser } from "@/lib/shared/auth";
const user = await requireAuthenticatedUser(); // Next服务端请求内
const storage = new MockStorageAdapter(); // 每个实例独立，生产调用拒绝
const written = await storage.put({
  kind: "garment_cutout", mediaType: "image/png",
  bytes: new Uint8Array([1, 2, 3]), // 测试字节，不是真PNG/真实上传
}, { user, purpose: "canvas" });
const ref = { resourceId: written.resource.resourceId, version: written.resource.version };
const read = await storage.read(ref, { user, purpose: "canvas" });
// written.mode==="mock"，persisted===false，无URL，不落盘
~~~

A继续维护衣橱、拥有状态、解析/MGT、素材授权及迁移。Mock实例重建即丢数据，不是集中业务库。真实Adapter仍需验证身份/归属、C策略及实际存储。本次不迁移A的本地公开上传。

## 4. B 如何接入

~~~ts
// 从项目根使用别名导入；Mock导入示意位于examples/d01文件内
import mock from "../../mocks/d01/outfit-composition.json";
import { consumeCompositionForB } from "./consumers";
const input = consumeCompositionForB(mock.data, verifiedUser, 1);
// composition保留坐标/层级/owned和wishlist；missingItemIds提示空素材引用
// resourceIds只是引用，AI调用前仍须A/Adapter实时检查ai_reference用途授权
~~~

verifiedUser必须是B服务端已有verifyAuth()结果，不能从body构造。未验证时才调用requireAuthenticatedUser，避免重复鉴权。可执行消费函数见examples/d01/consumers.ts。

OutfitComposition使用items，含自由布局x/y/width/height/scale/rotation/zIndex/visible/locked/ownership。原点左上，x/y为元素中心，尺寸为基础框，scale正比例，rotation顺时针角度。不含人物照片/人体锚点；B仍负责AI人物模式、场景上身、试穿、Prompt和额度。

version为内容版本，canvas.canvasVersion为格式版本。期望版本不符拒绝；删除/失权时后续D读取业务置空resourceId、保留布局和缺失提示，不能伪造可访问素材。当前示例只校验数据/归属/版本，不检测云端实时失权。资源版本从资源域元数据取得，不假定等于方案版本。

草稿封面/预览可null，发布快照必须有效且重验。后续双画布用两份独立方案，本次没有UI/持久化。

## 5. C 如何接入

~~~ts
import snapshotMock from "../../mocks/d01/publication-snapshot.json";
import eventMock from "../../mocks/d01/channel-result-event.json";
import { consumeSnapshotForC, consumeChannelResultForC } from "./consumers";
const snapshot = consumeSnapshotForC(snapshotMock.data, verifiedUser);
const event = consumeChannelResultForC(eventMock.data, verifiedUser);
// C继续校验素材/公开权限、创建帖子和审核；示例不执行这些操作
~~~

快照含compositionId/ownerUserId/title/coverResourceId/previewResourceId/itemsSummary/compositionVersion/source/createdAt；source固定D_COMPOSITION，没有C帖子ID或审核状态。标题来自用户搭配名称，D不生成B文案。

事件publicationId是D外部分发记录ID，不是C帖子ID；userId映射已验证uid。外部ChannelState不能覆写C审核状态。exported不算published；unknown先查询，failed也须核验幂等及未公开后才可重试。

externalPostId/publishedAt可选，但声称published时校验要求两者都有。metrics仅在官方实际提供且获权时出现，带source/observedAt；无数据省略，不能填0伪装实测。所有Mock外层mock:true，模拟数字不可入真实统计。按平台/分发ID区分，不与站内浏览相加；多账号/渠道细分后续D10再兼容扩展。

## 6. 公共工具示例

新包络为{success:true,data,meta}或{success:false,error:{code,message,retryable},meta}。meta含requestId/apiVersion，HTTP头同步X-Request-Id，响应no-store。

~~~ts
// 未来Route Handler显式接入；本次没有替换任何路由
import { z } from "zod";
import { runApi, parseJson, apiSuccess, ApiError } from "@/lib/shared/api";
import { requireAuthenticatedUser } from "@/lib/shared/auth";
import { assertResourceOwner } from "@/lib/shared/ownership";

async function example(request: Request) {
  return runApi(async ({ requestId }) => {
    const user = await requireAuthenticatedUser();
    const body = await parseJson(request, z.strictObject({ resourceId: z.string().min(1) }));
    const resource = await loadFromYourOwnDomain(body.resourceId);
    if (!resource) throw new ApiError("NOT_FOUND");
    assertResourceOwner(user, resource.user_id); // 社区历史行可映射resource.uid
    return apiSuccess({ id: body.resourceId }, { requestId });
  });
}
~~~

loadFromYourOwnDomain是必须替换的本域查询占位，不是本次提供函数。归属字段必须来自服务端可信数据，不用body.ownerUserId。已经verifyAuth的调用者直接传结果，不再重复鉴权。

错误HTTP映射：AUTH_REQUIRED 401、FORBIDDEN 403、NOT_FOUND 404、VALIDATION_ERROR 400、CONFLICT 409、RESOURCE_UNAVAILABLE 410、RATE_LIMITED 429、UPSTREAM_TIMEOUT 504、UPSTREAM_ERROR 502、INTERNAL_ERROR 500。

callUpstream只捕获异常、不自动重试。fetch非2xx不会抛异常，调用者须检查response.ok并抛ApiError("UPSTREAM_ERROR")；超时需传AbortSignal.timeout。未知异常不透传原文。

旧apiJson保持原样，新接口用原apiFetch（保留Token）加新解析器：

~~~ts
import { apiFetch } from "@/lib/client/api";
import { readSharedApiResponse } from "@/lib/shared/api-client";
import { OutfitCompositionSchema } from "@/lib/shared/compositions";
const response = await apiFetch(yourOwnConfirmedEndpoint); // 提供方确认路径，本次无新路由
const composition = await readSharedApiResponse(response, OutfitCompositionSchema);
~~~

日志示例：createLogger()("warn","storage.failure",{requestId,module:"D",code:"FORBIDDEN"})。ID用createRequestId；已有合法req_UUID可显式透传，默认不接受任意客户端头。级别debug/info/warn/error/silent，事件/上下文白名单，不序列化headers、error.message/stack、URL或嵌套对象。

任务用TASK_STATES/isTaskState，渠道用CHANNEL_STATES/isChannelState；failed/unknown在两组都存在，须结合业务对象区分。canRetryChannel只是必要条件，不执行任务；超时不等于未完成，unknown须查结果。本次没有任务队列/定时器/自动重试。

## 7. 测试方法与结果

根目录执行：

~~~powershell
node --import tsx --test tests/d01-shared.test.ts tests/d01-contracts.test.ts
node scripts/check-d01-types.mjs
npm run lint
npm run test:offline
~~~

新增测试20项全部通过；当前项目类型检查通过（189个根文件）；lint通过；现有离线测试196项全部通过，共216项测试通过、0失败。覆盖API/参数、跨用户/用途授权、版本/删除竞态、Mock生产禁用、日志泄露负例、引用一致、B/C消费、未拥有/缺失提示及渠道指标。

根命令node node_modules/typescript/bin/tsc --noEmit --incremental false未通过：根tsconfig包含work/colorsense-runtime-20261118旧Firebase副本，存在缺模块/旧用户和穿搭类型错误。修复本次测试NODE_ENV只读错误后重新诊断，剩余90项全部位于该历史副本，当前文件诊断为0。check-d01-types显式排除work，仍检查当前源码/测试/示例，不改tsconfig或放宽断言。局部通过不等于全仓类型通过。

未执行真实云鉴权、对象存储、模型/平台或端到端发布验收。

## 8. 未完成、待确认及公共接入规范

**真实存储未接入**：桶/签名或代理访问、回执、持久资源索引、删除/撤销时效未确认。已有SDK不代表配置可用；无云Adapter/假URL，不修改A上传。当前Adapter为字节读写接口，真实URL交付需核实能力后扩展。

**字段待确认**：A的dress（旧枚举没有）、拥有/有效状态、资源ID；B的原素材/预览/布局选择和版本；C的uid/user_id映射、用途/公开/审核规则。此次items、kind/access/source按本轮要求落地；历史契约仍含elements及旧错误码的建议写法，未自动同步或宣称已全组冻结，接入时逐项确认映射。

**环境**：不读取/修改.env.local；不新增未经核实的存储变量。

| 变量 | 接入边界 |
|---|---|
| NEXT_PUBLIC_CLOUDBASE_ENV_ID/PUBLISHABLE_KEY/REGION | 既有浏览器公开配置 |
| CLOUDBASE_APIKEY | 既有CloudBase PG REST服务端秘密 |
| INFERENCE_SERVICE_URL、NEXT_PUBLIC_API_BASE_URL | 既有FastAPI地址；两目录路由不同，A/D确认活跃入口 |
| DOUBAO_*、ARK_*、VISION_*、FUSION_* | 既有模型配置/开关由相应域管理，不借D01开启收费调用 |
| D01_LOG_LEVEL（新增可选） | 新日志工具实际读取；debug/info/warn/error/silent，默认info |
| NODE_ENV | 既有Next约定；production拒绝Mock Adapter |
| 对象存储 | 待能力确认，不虚构桶、凭证或变量名 |

本地/集成/生产身份、数据和资源隔离，Mock不能作生产回退。当前交付离线联调材料和检查表，没有搭建云联调环境。

**迁移**：各域自管migration，建议YYYYMMDDHHmm_成员_目的.sql及rollback说明；执行前备份/验证恢复路径，记录版本和前后对账。未经确认和批准不执行生产迁移；本次无SQL变更，D不代写其他域迁移。

**Git**：建议codex/成员-任务-简述功能分支，遵守最终团队策略。主分支保护由仓库权限/PR设置，本次未擅自配置。合并前检查范围、秘密、权限负例、类型/测试、迁移回滚及消费者兼容。保护未提交修改；本次不切分支、不提交/推送。

**部署检查模板（不选择新平台、不实际部署）**：

1. 确认Next Node运行目标、FastAPI活跃目录/模型版本、CloudBase环境，保存当前版本和回滚包。
2. 分离公开配置与服务端秘密，验证服务端可达Auth/PG/FastAPI，不将密钥写入镜像/日志。
3. A/B提供本域健康/错误/超时说明；inference_service有health/segment/color-to-season，colorsense-api路由不同。C确认身份，D协调服务认证/网络边界，CORS不是认证。
4. 真实存储确认前，不把public或Mock用作生产私图；在集成环境验证归属、用途、删除、失效及备份。
5. 发布前检查域内单测、Mock联调、真实身份/资源负例、任务未知查询；发布后核对健康、requestId追踪和错误率。
6. 确认DB/对象备份保留、RPO/RTO、负责人及实际恢复演练；无法证明恢复不能宣称有灾备。代码回滚/迁移由各域协调，禁止盲删资源。

## 9. 下一阶段

A/B/C可先使用公共工具和Mock并行开发。D先确认最小字段/资源能力，再经用户批准进入D02–D04：无人物自由拼贴/双画布、编辑图层、保存恢复和B/C衔接。本次到D01停止，不自动开发该阶段。
