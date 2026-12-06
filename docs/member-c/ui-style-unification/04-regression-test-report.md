# 社区与个人中心视觉风格统一回归测试报告

## 一、测试基线与验证环境

- **验证时间**：2026-12-05（本地代码与构建基于工作区最新变更）
- **本地服务与数据库**：Next.js 14.2.24 Dev / Production Build + CloudBase PostgreSQL
- **真实浏览器**：Chrome DevTools Protocol（双已登录独立用户会话 + 游客会话 + 独立管理员会话）

## 二、自动化静态检查、单元测试与构建验证

全部静态检查、单元测试与生产构建均在最终一次代码编辑后重新执行并通过：

| 检查项 | 执行命令 | 结果 |
|---|---|---|
| TypeScript 类型检查 | `npx --no-install tsc --noEmit` | 退出码 `0`（0 错误） |
| ESLint 代码规范检查 | `npm run lint` | 退出码 `0`（0 错误） |
| 成员 C 专项测试 | `npm run test:member-c` | **29 / 29 通过**（0 失败，0 跳过） |
| 全仓库离线核心测试 | `npm run test:offline` | **196 / 196 通过**（0 失败，0 跳过） |
| 生产环境全量构建 | `npm run build` | 退出码 `0`（48/48 静态页面及全部动态/API 路由编译通过） |
| Diff 行尾/空白 hygiene | `git diff --check` | 退出码 `0` |

## 三、真实 Chrome 视觉与端到端业务回归（`task-1026`）

### 1. 业务链路回归（14 项全通）

| 检查项目 | 验证方式 | 结果 |
|---|---|---|
| 社区筛选抽屉 | 游客态 `/community` 点击“筛选”展开“全部季型” | 通过 (`filterOpened: true`) |
| 本地多图上传与封面切换 | 用户 A `/community/publish` 上传 JPG/PNG/WebP 3 图并点击“设为封面” | 通过 (`threeUploaded: true`) |
| 草稿跨页恢复 | 用户 A 跳转 `/community` 再返回 `/community/publish`，3 图与标题内容保留 | 通过 (`draftRestored: true`) |
| 草稿跨账号隔离 | 用户 B 打开 `/community/publish` 标题/正文均为空 | 通过 (`userBDraftClean: true`) |
| 投稿进入审核 | 用户 A 提交作品，出现“作品已提交审核”提示并获取 `postId` | 通过 (`submittedOk: true`) |
| 管理员审核放行 | 临时管理员登录 `/admin/login` 放行帖子（`POST /review`） | 通过 (`approveStatus: 200`) |
| 瀑布流封面加载 | 用户 B 访问 `/community`，`[QA-UI]` 卡片 `img.complete && img.naturalWidth > 0` | 通过 (`waterfallLoaded: true`) |
| 详情轮播切换 | 用户 B 打开 `/community/posts/[id]`，显示 `1 / 3` 并切换至 `2 / 3` | 通过 (`carouselSwitch: true`, `carouselNext: true`) |
| 点赞 / 收藏 / 关注 / 评论 | 用户 B 依次完成点赞、收藏、关注作者、发表评论 | 通过 (`favOk`, `followOk`, `commentOk` 均为 `true`) |
| 公开主页与个人中心 | 用户 B 访问作者公开主页；用户 A 在 `/me` 查看公开作品、反馈与互动数据 | 通过（截图与图片加载校验均通过） |
| 双会话隔离 | 用户 A 在同浏览器并发登录管理员后台后返回 `/community`，Navbar 不显示管理后台入口 | 通过 (`dualDesktopAdminHidden: true`) |
| Console / 5xx 错误监控 | 4 个浏览器上下文全流程监听 `console` / `Runtime.exceptionThrown` / HTTP 5xx | 0 console 错误，0 个 5xx 响应 |

### 2. 多视口响应式与触控检查

所有检查视口均无横向滚动条溢出（`horizontalOverflow: false`）：

- 1440×900（桌面）：`/`、`/community`、`/community/publish`、`/community/posts/[id]`、`/community/users/[id]`、`/me`（除 `/community/posts/[id]` 桌面端保留紧凑型 `#tag` 胶囊 `24px`、`编辑收藏分类 / 备注` 行内文字链 `16px` 及评论区 `回复`/`删除` `32px` 次级辅助控件外，其余页面 `smallTargetCount: 0`）。
- 1280×800（笔记本）：`/community` 正常，`smallTargetCount: 0`。
- 768×1024（平板）：`/community` 正常，`smallTargetCount: 0`。
- 375×812（移动端）：`/`、`/community`（游客/已登录）、`/community/publish`、`/me` 均无横向溢出且 `smallTargetCount: 0`。

## 四、视觉回归中发现并修复的问题记录

1. **瀑布流封面图偶发折叠问题（已修复并复测通过）**
   - **现象**：首轮 Chrome 截图审查中，`/community` 瀑布流卡片在 CSS `columns-*` 布局下出现封面图容器高度 `0px`（`complete: false, naturalWidth: 0`），导致“1/3”角标与封面图未显示。
   - **根因**：`CommunityMediaImage.tsx` 默认对图片设置 `loading="lazy"`，同时 `/community/page.tsx` 的图片外层 `div` 在图片解码前无最小高度（`0px`），Chromium 的懒加载交叉观察器在 CSS 多列容器内对 `0px` 高度元素的可见性判定异常。
   - **修复**：在 `CommunityMediaImage.tsx` 将 `loading` 默认值调整为 `"eager"`（保留 prop 可配置），并在 `src/app/community/page.tsx` 为封面图外层补充 `min-h-[160px]`。修复后复跑 `task-1026`，`waterfallLoaded: true`，桌面端与移动端封面图均完整渲染。

## 五、测试数据与环境清理验证

验收结束后已执行完整清理脚本与环境收尾：

- 停止本地 Next.js 开发服务器进程（`task-868`）。
- 删除本次验收创建的 `[QA-UI]` 测试帖子、关联互动事件、本地测试上传媒体以及临时管理员账号 `qa_ux_ui_admin`。
- CloudBase PostgreSQL 清理后复核计数恢复基线：`cs_community_posts: 2`、`cs_admin_accounts: 1`、`cs_post_likes: 0`、`cs_post_comments: 0`、`cs_post_favorites: 1`、`cs_community_reports: 0`、`cs_moderation_actions: 1`、`cs_moderation_appeals: 0`、`cs_user_blocks: 0`、`cs_user_follows: 0`、`cs_notifications: 0`、`cs_engagement_events: 3`。
