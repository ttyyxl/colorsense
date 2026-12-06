# 社区媒体存储、安全校验与权限隔离说明

---

## 一、架构设计与运行边界声明

> **重要边界声明**：当前上线的 `LocalDevCommunityMediaStorageAdapter`（`storageMode: "local_dev_only"`）**仅适用于本地开发与单机联调测试**，**不能作为跨实例或 Serverless 生产环境的多节点持久化方案**。正式生产级存储应通过下文适配层切换至成员 D 的公共资源服务（K02/K03）。

### 1.1 存储目录与适配器隔离
- 适配器定义：[src/lib/server/member-c/media-storage.ts](file:///d:/Donghua%20documents/machine%20learning/%E5%A4%A7%E4%BD%9C%E4%B8%9A/colorsense/src/lib/server/member-c/media-storage.ts)
- 默认本地存储路径：`<cwd>/uploads/community-media/<uuid>.bin` 与 `<uuid>.meta.json`（已在 `.gitignore` 忽略）。
- **核心原则**：文件**不写入 `public/`**，因此无法通过 Next.js 静态资源目录绕过服务端权限检查直接访问未审核图片。
- 数据库与草稿中**仅存储稳定的站内受控资源路径** `/api/community/media/<uuid>`，严禁写入本地绝对路径、`blob:` URL、`data:` Base64 或带签名的临时 URL/Token。

---

## 二、上传阶段安全防线（`POST /api/community/media/upload`）

1. **严格普通用户鉴权**：调用 `requireMemberCUser()`，拦截未登录游客（`401 UNAUTHORIZED`）与仅持管理员 Cookie 的会话（`401 USER_SESSION_REQUIRED`）。
2. **文件大小限制**：客户端预校验与服务端双重限制单张 `<= 8 MB`，超出返回 `413 MEDIA_TOO_LARGE`。
3. **声明 MIME + 文件魔数（Magic Bytes）双重识别**：
   - 显式拒绝 `image/svg+xml` 以及头部含 `<svg`、`<?xml`、`<!doctype`、`<html`、`<script` 的文本伪造载荷。
   - 仅放行真实 JPEG（`FF D8 FF`）、PNG（`89 50 4E 47 0D 0A 1A 0A`）、GIF（`GIF87a`/`GIF89a`）、WebP（`RIFF....WEBP`）。
4. **真实解码重编码与 EXIF 隐私剥离**：
   - 使用 `sharp` 解码并限制像素上限（`40,000,000` 像素，单边 `<= 8000 px`），损坏或伪造文件直接报错 `400`。
   - 对静态图执行 `.rotate()` 自动纠偏并重新编码（不使用 `.withMetadata()`），**彻底清除拍摄设备型号、GPS 定位等 EXIF 敏感元数据**（已在 `tests/member-c-media.test.ts` 实测验证 `metadata.exif === undefined`）。

---

## 三、读取阶段访问控制矩阵（`GET /api/community/media/[id]`）

接口对 `id` 执行严格 UUID 正则校验与 `path.resolve` 路径前缀校验，拒绝任何 `../` 路径穿越请求（`400 INVALID_MEDIA_ID`）；所有响应均强制附带 `X-Content-Type-Options: nosniff`。

| 媒体绑定状态 | 匿名游客 | 作者本人 | 其他已登录用户 | 已拉黑作者的用户 | 管理员 / 审核员 | Cache-Control |
|---|---|---|---|---|---|---|
| **未关联帖子的上传草稿** | `403` | **`200`** | `403` | `403` | **`200`** | `private, no-store` |
| **`pending_review`（待审核）** | `403` | **`200`** | `403` | `403` | **`200`** | `private, no-store` |
| **`rejected` / `hidden` / `removed`** | `403` | **`200`** | `403` | `403` | **`200`** | `private, no-store` |
| **`published`（审核已公开）** | **`200`** | **`200`** | **`200`** | `403` | **`200`** | `public, max-age=300` |
| **`deleted`（已删除）** | `404` | `404` | `404` | `404` | **`200`（审计）** | `private, no-store` |

---

## 四、草稿隔离保护（`src/lib/client/community-draft.ts`）
- 键名按登录用户 UID 严格隔离：`cs:publish:draft:v1:${uid}`。
- 仅保存纯文本字段与已上传成功的受控站内路径 `/api/community/media/<uuid>`；所有 `blob:` / `data:` / `file:` URL 在保存与读取双端清洗过滤。
- 若刷新前存在尚未上传完成的本地文件，`hadPendingLocalFiles: true` 会在恢复草稿时明确提示用户“上次离开前有未完成上传的本地图片，请重新从本地选择后再提交”。
- 实测用户 A 刷新恢复后切换至用户 B 登录态，用户 B 看不到任何用户 A 的草稿数据；用户 A 提交审核成功后立即清除本地草稿。
