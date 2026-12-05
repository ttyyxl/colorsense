# 真实 Chrome 浏览器端到端回归测试报告

- 测试时间：`2026-12-05T16:14:53Z` ~ `2026-12-05T16:20:45Z`
- 运行环境：真实 Next.js `14.2.24`（`http://localhost:3000`）连接真实 CloudBase Auth 与 CloudBase PostgreSQL（PostgREST），通过 Chrome DevTools Protocol（CDP）驱动多独立 Chrome Profile 实测。
- 隐私与数据清理：全部截图在采集前对文本节点执行邮箱脱敏；测试结束后已通过 PostgREST 清理全部 `[QA-R2]` 帖子、评论、点赞、收藏、关注、通知、审计日志、临时账号 `qa_ux_r2_admin` / `qa_ux_r2_mod` 及 `uploads/community-media/` 测试图片文件，业务表行数精确恢复基线。

---

## 一、5 类测试角色与隔离环境

1. **未登录游客（Guest）**：全新临时 Profile（`9240` / `9245`）
2. **普通用户 A（作者）**：已登录独立 Profile `$env:TEMP\cs-qa-a`（`9231`）
3. **普通用户 B（读者/互动方）**：已登录独立 Profile `$env:TEMP\cs-qa-b`（`9232`）
4. **内容审核员（`qa_ux_r2_mod`）**：临时独立 Profile（`9241`）
5. **超级管理员（`qa_ux_r2_admin`）** & **双会话共存（User A + Admin）**：临时独立 Profile（`9242`）及 `cs-qa-a` 双会话共存复验。

---

## 二、全链路端到端验证结果汇总

| 测试项 | 验证场景与操作 | 实测结果 | 证据 / 观测值 |
|---|---|---|---|
| **1. 发帖页极简表单** | 登录用户 A 打开 `/community/publish` | **PASS** | 可见输入控件 `3` 个、默认复选框 `0` 个、文件输入 `1` 个；无硬编码色盘/标签/版本字段（`03`） |
| **2. 非法格式拦截** | 选择 `invalid.svg` 上传 | **PASS** | 前端提示“格式不支持”（`svgWarning: true`），页面无异常 |
| **3. 本地多图上传 + 重排 + 删除** | 通过 CDP `DOM.setFileInputFiles` 选入 `.jpg` / `.png` / `.webp` 3 张图，点第 2 张 `设为封面`，删除第 3 张 | **PASS** | 3 图 `4005ms` 全部上传成功；第 2 张切换为 `封面`；删除后剩余 `2` 张 |
| **4. 失败重试与表单内容保留** | CDP `Fetch` 拦截 `/api/community/media/upload` 返回 500，上传第 3 张图，解除拦截后点击 `重试上传` | **PASS** | 失败卡片显示 `重试上传`；标题、正文、Tag 原样保留；点击重试后恢复至 3 张成功 |
| **5. 草稿跨页面恢复与 UID 隔离** | 从 `/community/publish` 跳到 `/community` 再返回，随后切换至用户 B 访问发帖页 | **PASS** | 用户 A 完整恢复标题、正文、Tag 与 3 张已传图片；`localStorage` 无 `blob:`/`data:image`；用户 B 表单完全为空（`""`） |
| **6. 提交审核状态与草稿清理** | 点击 `发布作品（提交审核）` | **PASS** | `3730ms` 后显示 `作品已提交审核`（`05`），草稿立即清除（`draftClearedAfterSubmit: true`） |
| **7. 待审核媒体严格权限隔离** | 游客与用户 B 访问待审帖与直连请求 `/api/community/media/<id>`；作者本人打开详情 | **PASS** | 游客与用户 B 直连媒体均为 **`HTTP 403`**，访问详情显示中文提示（不暴露 `POST_NOT_FOUND`）；作者本人图片加载正常（`naturalWidth > 0`） |
| **8. 审核员边界与缩略图预览** | `qa_ux_r2_mod` 登录 `/admin`，切换至“内容审核”，驳回第 2 篇测试帖 | **PASS** | 不可见管理员账号 Tab，`/api/admin/accounts` 返回 `403`；待审缩略图渲染正常（`modThumbLoaded: true`）；驳回接口返回 `200`（`06`） |
| **9. 管理员预览与审批通过** | `qa_ux_r2_admin` 打开 `?adminPreview=1` 并审核通过第 1 篇测试帖 | **PASS** | 预览提示与 3 张图片正常加载（`adminPreviewOk: true`）；`POST /review` 返回 **`200`** |
| **10. 公开瀑布流与多图轮播** | 用户 B 打开 `/community` 与公开帖详情并点击下一张 | **PASS** | 桌面/移动端瀑布流展示作品与 `1/3` 角标（`07`、`08`）；详情页 `1 / 3` 切换为 `2 / 3` 正常（`09`） |
| **11. 一键收藏、点赞、关注、评论与刷新持久化** | 用户 B 执行点赞、收藏、关注、发评论并整页刷新 | **PASS** | `点赞 1`、`已收藏 1`（1 次点击完成）、`已关注`、评论全部入库且刷新后保持一致 |
| **12. 个人中心首屏与驳回反馈** | 作者 A 访问 `/me` | **PASS** | 首屏顶部直达我的作品（`meWorksTop: 483px`），明确显示 `[QA-R2] 请补充单品说明`，无 `待联调` 字样（`10`、`11`） |
| **13. 双会话隔离复验** | `cs-qa-a` 同时登录普通用户 A 与管理员 `qa_ux_r2_admin` | **PASS** | 桌面端与 `375px` 移动端社区顶栏均隐藏“管理后台”（`dualDesktopAdminBtn: false`, `dualMobileAdminBtn: false`）；后台退出不影响普通用户 A |
| **14. 服务重启后图片持久化** | 终止 `npm run dev` 后重新启动全新进程，游客刷新打开已公开帖子详情 | **PASS** | 刷新后 `/api/community/media/<id>` 返回 **`200`**，图片完整加载（`imgRenderedAfterRestart: true`，见 `13`） |
| **15. Console 与服务端 5xx 检查** | 汇总全部 5 类角色浏览器日志与接口响应 | **PASS** | 全部 5 类角色 **Console Error = 0**，**非预期 5xx = 0** |

---

## 三、服务重启持久化与双会话隔离截图证据

![双会话桌面端隐藏管理后台入口](./screenshots/12-dual-session-navbar-hidden.png)
![重启 dev 服务后刷新详情页图片仍正常加载](./screenshots/13-post-detail-after-server-restart.png)
