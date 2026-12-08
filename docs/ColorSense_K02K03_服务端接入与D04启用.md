# K02/K03服务端接入与D04启用

2026-12-07；`feature/d02-d04-integration`。真实驱动已实现，使用[CloudBase官方PG Storage HTTP API](https://docs.cloudbase.net/http-api/storage-pg/pg-storage-api)及现有PostgREST，无新增依赖。**本轮只有离线/协议测试，未连接真实云环境上传、执行SQL或启用开关。**

## 服务端消费

```ts
import { createResourceService } from "@/lib/server/resources";
const storage = createResourceService();
// user必须是当前verifyAuth()/C统一认证的服务端结果，不是body.userId。
const result = await storage.put({ kind: "outfit_cover", mediaType: "image/png", bytes },
  { user, purpose: "view" });
const ref = { resourceId: result.resource.resourceId, version: result.resource.version };
const metadata = await storage.getMetadata(ref.resourceId, user);
const loaded = await storage.read(ref, { user, purpose: "view" });
await storage.remove(ref, user);
```

保持原D01 `StorageAdapter.put/read/remove` 消费契约。结果为 `mode: real`；只有对象和元数据都确认成功才 `persisted: true`。resourceId为UUID；putWithId可复用C服务端生成的assetId。同ID内容/归属冲突拒绝覆盖；成功重放会核对真实对象。

`getMetadata`仅供已验证所有者，返回D01字段及ownerUid（ownerUserId同值）、storageKey、bucketId、mimeType、sizeBytes、width/height、checksum、state、updatedAt。真实字节保存在私有Bucket；业务归属以cs_resources.owner_uid为准，不能把服务端Key上传时的平台storage.objects.owner_id当成终端用户身份。

文件限非空8MiB内JPEG/PNG/WebP/GIF，验证MIME、尺寸和解码，不改变原始字节。默认private；公开/授权写入及发布用途需显式域策略，普通读取按D01规则检查权限、状态及版本。资源ID和storageKey都不等于访问授权。

失败保留uploading/failed记录，不冒充上传成功。删除先使资源不可读再清理对象；清理失败可重试，tombstone保留，便于再次清理超时迟到对象。uploading状态5分钟内拒绝并发删除；崩溃遗留超过5分钟可由所有者/维护者核实后remove。没有自动清理队列。

必要时 `createSignedUrl(ref, context, 60)` 返回短时URL和expiresAt，限制1–300秒，不写入元数据/帖子。已发出的URL是短时持有凭据，未到期前不可依赖D元数据变更立即撤销；C优先继续代理二进制。

## C接入

服务端入口 `createCommunityResourceService()`：put({resourceId,ownerUid,bytes,mimeType})、getMetadata(id)、read(id)、remove(id)。仅限community_image，不能访问D私人搭配等其他资源种类。ownerUid必须来自C已验证身份，不从客户端传值或resourceId推断。

**这是C受信后端能力，不是用户API。** read/getMetadata/清理可在C媒体代理内部使用；发送内容给客户端前，C必须完成作者/审核员/公开状态/屏蔽等检查。普通模块用上面的StorageAdapter权限入口，不能把此能力直接透传成“凭id读图”的HTTP接口。

可编译的完整wrapper示例：[examples/resources/member-c.ts](../examples/resources/member-c.ts)，直接符合C既有CommunityMediaStorageAdapter类型，返回external、原assetId、真实owner和Buffer。D没有注册此示例或切换C默认Adapter。C自行维护接入及业务权限；现有upload/媒体代理/投稿API路径、帖子媒体引用无需改变。POST/PATCH媒体ownerUid校验仍需C提供实际修复和测试证据。

## 配置、迁移及最短验收

仅更新 `.env.example` 模板，未修改真实环境或凭据：复用NEXT_PUBLIC_CLOUDBASE_ENV_ID、服务端CLOUDBASE_APIKEY；新增服务端CLOUDBASE_STORAGE_BUCKET和RESOURCES_DB_READY（默认false）。不需要新增腾讯云SDK、SecretId/SecretKey或公开COS URL。

1. 维护者确认目标环境支持PG Storage、实际REST角色及迁移创建者。确认已有的私有Bucket ID、public=false、MIME/大小限制，以及storage.buckets/objects的RLS只允许预期的受信后端访问此Bucket；**public=false字段检查不能代替RLS审查**。不自动建Bucket或修改平台策略。可手动使用[存储只读检查](../db/checks/20261207_k02_storage_readonly_preflight.sql)；不存在平台表则暂停确认能力。
2. 备份、审查并手动执行[资源迁移](../db/migrations/20261207_k02_create_cs_resources.sql)。仅新增D的cs_resources，与cs_compositions及C表独立；RLS开启、撤销默认宽泛ACL，仅给已确认存在的service_role SELECT/INSERT/UPDATE，检查继承超范围权限。service_role已知BYPASSRLS，应用权限检查仍必须执行。回滚只删D元数据；**先通过Storage API处理对象，不能先删元数据造成清理依据丢失**。
3. 维护者确认配置和迁移后再设置RESOURCES_DB_READY=true并重启/重新部署服务。工厂无配置时直接拒绝，绝不回退Mock或本地盘。私有Bucket错误会在每次操作时拒绝；本轮没有设置该开关。
4. 用受控测试图片执行put→getMetadata→新实例read→错误用户拒绝→remove→旧引用拒绝，核对真实Storage对象及PG记录；C决定接入wrapper，再验其上传/代理/审核链路。不要把离线real模式替身当作此步骤通过。
5. D04已取得第1/2/3/11条预检；仍需手动补齐[原只读脚本](../db/checks/20261206_d041_compositions_readonly_preflight.sql)第4–10条：schema、表存在性、列、约束、索引、策略、ACL。SQL编辑器角色不能代替实际PostgREST角色，角色成员关系也不能证明实际执行身份。
6. 核对表尚不存在及实际角色/权限后，备份并手动执行原D04 up SQL；若已有同名表，先比对结构，不盲目重跑或加IF NOT EXISTS。现有Repository字段与迁移一致；create取服务端uid，读/更新/软删除均带归属，更新/删除再带revision，意外跨用户响应也拒绝。
7. 维护者迁移确认后决定COMPOSITIONS_DB_READY=true，重启/重新部署Next；若更换NEXT_PUBLIC环境ID还需重建前端。**本轮不设置开关。** capabilities新增只读字段探测：关闭开关时零DB调用；开启后按已验证用户只读查询完整D04列。readable只证明可读，不证明写权限/约束通过；错误不返回原始SQL或密钥。
8. 真实D04验收：账号A保存→列表/读取→更新原ID→旧revision冲突→账号B不能读/改/删A作品→A退出重登恢复→软删除后不可读。封面/本地背景尚未接入D04持久化，capabilities.storage仍为unavailable；本轮公共存储交付不冒充已完成这部分或B/C创作链路。

## 文件与测试

新增：src/lib/server/resources/{types,cloudbase,repository,storage,index}.ts；examples/resources/member-c.ts；tests/resource-storage.test.ts；两份20261207_k02资源迁移/回滚；存储只读检查；本说明；src/lib/server/compositions/readiness.ts。

修改：D04 capabilities、CompositionPersistence的阻塞提示、.env.example模板及context.md追加记录。D01资源/Mock类型、pg.ts、D04 Repository/SQL、A/B/C及既有三份文档均未改。无Git提交/推送、SQL执行、真实配置变更或新增截图。

执行：D01–D04.1及resources相关 **94/94（本轮20组）**、npm run test:offline **196/196**、npm run lint、node scripts/check-d01-types.mjs（320根文件，noEmit/incremental=false）全部通过。测试使用可控对象/元数据替身和fake fetch，覆盖真实HTTP协议与实际PostgREST请求；**真实CloudBase上传/迁移/多用户验收未运行**。首轮发现真实Adapter对完整ResourceMetadata引用兼容不足，已修正被测代码为与Mock相同的id/version投影，未修改D01或放宽权限断言。
