# 社区与个人中心视觉风格统一实施总结

## 一、改动范围与文件清单

本轮视觉统一共修改 **7 个目标 UI 文件**，完整覆盖社区首页、发布页、作品详情页、用户公开主页、个人中心及社区公共多媒体组件：

1. `src/components/community/CommunityMediaImage.tsx`
   - 将图片加载骨架屏与缺图兜底占位从暖米色调整为 `bg-[#eef6ff]/80`、`text-[#667694]` / `text-[#8f9bb2]`。
   - 新增可选 `loading?: "lazy" | "eager"` 属性（默认 `"eager"`），修复 Chromium 在 CSS `columns-*` 多列瀑布流中对零高容器内 `loading="lazy"` 图片跳过触发加载的渲染缺陷。
2. `src/components/community/MediaUploader.tsx`
   - 统一拖拽上传区虚线边框为 `#81bfe9`，占位图标容器与进度条轨道/进度条采用 `#eef6ff` 与 `#578af4`。
   - `+` 角标采用 `bg-[#578af4]`，“封面”角标采用 `bg-[#181698]/90`，预览图卡边框使用 `border-[#81bfe9]/28`。
   - 灯箱预览遮罩统一为 `bg-[#181698]/75 backdrop-blur-sm`，保留全部多图拖拽、排序、封面切换、删除与 `min-h-[40px]` 触控热区。
3. `src/app/community/page.tsx`
   - 外层容器统一采用 `home-dashboard-shell`，顶部搜索栏、信息流 Tab、筛选抽屉采用白色微玻璃态与 `#181698` / `#578af4` / `#81bfe9` 色彩规范。
   - 瀑布流作品卡片统一采用 `glass-card rounded-[20px]`；封面容器增加 `min-h-[160px] bg-[#eef6ff]/65`，防止图片加载前或异常兜底时容器高度塌陷至 `0px`。
4. `src/app/community/publish/page.tsx`
   - 外层容器使用 `home-dashboard-shell`，单页极简表单容器采用 `glass-card-strong rounded-[24px]`。
   - 桌面端提交按钮与移动端底部吸底栏 CTA 统一为首页蓝主色调（`#578af4` 系），“更多设置”折叠区底色调整为 `#eef6ff`，标签胶囊与输入控件统一冰蓝描边风格。
5. `src/app/community/posts/[id]/page.tsx`
   - 外层容器使用 `home-dashboard-shell`，左图右文详情主卡采用 `glass-card-strong rounded-[24px]`。
   - 媒体轮播区背景调整为 `#eef6ff/55`，左右切换按钮及作者头像使用 `#181698`，缩略图选中高亮、关注按钮、复刻与评论发送按钮使用 `#578af4`。
   - 保留已点赞 `rose`、已收藏 `amber`、举报/删除警示色；收藏备注编辑弹窗与举报弹窗遮罩统一为 `bg-[#181698]/28 backdrop-blur-sm`。
6. `src/app/community/users/[id]/page.tsx`
   - 外层使用 `home-dashboard-shell`，作者信息头卡采用 `glass-card-strong rounded-[24px]`，公开作品网格卡片采用 `glass-card rounded-[20px]`。
7. `src/app/me/page.tsx`
   - 外层使用 `home-dashboard-shell`，个人中心档案头卡使用 `glass-card-strong rounded-[24px]`，6 项统计 KPI 方块使用 `bg-[#eef6ff]/70`，工具快捷入口与一级 Tab 使用 `#181698` / `#81bfe9` 微玻璃胶囊。
   - 我的作品与收藏卡片使用 `glass-card rounded-[20px]`，保留审核状态与反馈条的 `emerald` / `amber` / `rose` 语义区分；编辑资料与确认删除弹窗保持白色微玻璃风格。

## 二、严格边界遵守声明

- **未修改首页与公共基础样式**：`src/app/page.tsx`、`src/components/home/*`、`src/app/globals.css`、`src/components/Navbar.tsx` 均保持原样，未因视觉统一反向改动原有首页。
- **未修改业务、后端与数据结构**：未修改任何后端 API 路由、PostgreSQL 表结构、迁移脚本、双会话隔离逻辑（`src/lib/server/*`、`src/lib/client/admin*`、`src/lib/client/community-draft.ts`）以及成员 A/B/D 模块代码。
- **功能与响应式布局完整保留**：桌面端瀑布流列数（`columns-2 md:columns-3 lg:columns-4`）、发布页单页 4 区结构、详情页左图右文与灯箱/轮播、草稿恢复与账号隔离、全部触控热区及审批链路均完整保留。

## 三、旧样式残留排查

对上述 7 个目标文件执行了全文不区分大小写正则检索（匹配 `#FAF8F4`、`#0F2940`、`#f4f1eb`、`#ebe5d9`、`#fffaf2`、`#fbf8f3`、`#d4cdc2`、`#e6dfd3`、`#d9d1c3`、`#5c6f82`、`#8595a4`、`#1e3d59`），结果均为空（0 处残留）。
