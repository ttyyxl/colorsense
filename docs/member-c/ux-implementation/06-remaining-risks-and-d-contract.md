# 遗留风险与成员 D 公共资源服务对接契约

---

## 一、明确标记的本地开发限制（不可混淆为生产能力）

1. **媒体存储为本地开发测试方案（`local_dev_only`）**：
   - `LocalDevCommunityMediaStorageAdapter`（[media-storage.ts](file:///d:/Donghua%20documents/machine%20learning/%E5%A4%A7%E4%BD%9C%E4%B8%9A/colorsense/src/lib/server/member-c/media-storage.ts)）将社区图片存储在运行实例本地磁盘 `uploads/community-media/`。
   - **已验证能力**：单机环境下重启 `npm run dev` 后文件与权限元数据可持久化读取（实测重启后返回 `200` 且正常渲染）。
   - **限制**：在无共享挂载卷的多副本容器、Serverless / Edge 函数或节点重建环境中，本地磁盘无法跨实例共享。**上线前必须切换为对象存储或成员 D 公共资源服务。**
2. **CloudBase Gateway 偶发鉴权抖动观察**：
   - 在高并发首轮冷编译压测期间，日志曾记录到 1 次 CloudBase PostgREST 网关（`tcloudbasegateway.com/v1/rdb/rest`）瞬时返回 `ACCESS_TOKEN_INVALID`（`500`）随后 1 秒内自愈；在第二次纯净 E2E 回归中未再复现（`server5xx: []`）。建议后续成员 D/基建层在通用 PostgREST 客户端考虑为幂等 `GET` 请求增加 1 次退避重试。
3. **未提交的草稿本地图片提醒**：
   - 若用户选中本地图片后尚在上传中（或上传失败未重试）即强行关闭浏览器，出于“禁止将大体积 Base64 / `blob:` 存入 `localStorage`”的安全策略，恢复草稿时仅还原文本、Tag 与已完成服务端上传的图片，并明确提示用户重选未上传完成的图片。

---

## 二、向成员 D（K02/K03 公共资源服务）平滑切换方式

当前所有上传与读取流量均收口于唯一接口 `CommunityMediaStorageAdapter`：

```ts
export interface CommunityMediaStorageAdapter {
  readonly storageMode: "local_dev_only" | "external";
  putObject(params: {
    assetId: string;
    ownerUid: string;
    payload: SanitizedImagePayload;
  }): Promise<CommunityMediaAssetMeta>;
  getObject(assetId: string): Promise<{ meta: CommunityMediaAssetMeta; buffer: Buffer } | null>;
  deleteObject(assetId: string): Promise<boolean>;
}
```

### 对接步骤（零前端/零数据库表变更）
1. 在 `media-storage.ts` 中新增 `MemberDCommunityMediaStorageAdapter implements CommunityMediaStorageAdapter`（`storageMode = "external"`）。
2. `putObject` 调用成员 D 的私密桶/公共资源上传接口，由 `POST /api/community/media/upload` 返回稳定受控站内路径 `/api/community/media/<assetId>`（或成员 D 统一受控资源 ID）。
3. `GET /api/community/media/[id]` 继续保留服务端“作者 / 审核员 / 公开作品 / 拉黑屏蔽”访问控制门禁；对于已审核公开作品可返回受控代理流或短时运行期凭证（**绝不将签名 Token 持久化写入 `cs_community_posts.media`**）。
4. 前端 `<CommunityMediaImage>`、`<MediaUploader>`、`community-draft.ts` 与 `cs_community_posts` 数据库结构均无需改动。
