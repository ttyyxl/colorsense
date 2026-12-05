# 社区与个人中心视觉设计基线分析（以首页 `/` 为基准）

## 一、基准来源与分析范围

本轮视觉统一工作严格以 ColorSense 原有首页（`/`）及其全局设计 Token、公共导航栏为唯一视觉基准，分析对象包括：

- 全局样式 Token：`src/app/globals.css`
- 首页入口与核心组件：`src/app/page.tsx`、`src/components/home/HomeDashboard.tsx`、`src/components/home/HeroBanner.tsx`、`src/components/home/DashboardQuickActions.tsx`、`src/components/home/FooterGradient.tsx`、`src/components/home/PaletteExplorer.tsx`、`src/components/home/SeasonPreviewStack.tsx`、`src/components/home/MobileActionBar.tsx`
- 公共导航栏：`src/components/Navbar.tsx`（已有组件，本轮保持不改）

## 二、首页 `/` 视觉设计语言提炼

### 1. 背景与光影层次

- **全局基底色**：`--background: #f4f8fe`（冷调冰蓝浅底）。
- **页面主壳层**：`.home-dashboard-shell`（结合 `.home-dashboard-watercolor` 的柔和冰蓝水彩渐变背景层次，从浅雾蓝顶部平滑过渡到淡紫蓝/冰蓝底部，桌面与移动端均无生硬色块边界）。
- **顶部导航与底部尾注**：顶部栏采用半透明白色玻璃态悬浮，底部尾注保留柔和浅蓝半透明收口。

### 2. 核心色彩 Token

| 视觉角色 | CSS 变量 / 色值 | 使用场景 |
|---|---|---|
| 主文字 / 深靛蓝主强调 | `--foreground` / `--color-primary-deep` (`#181698`) | `h1`/卡片标题、激活态主胶囊 Tab、高对比文字、作者头像强调底色 |
| 品牌主交互蓝 | `--color-primary` (`#578af4`) | 主 CTA 按钮渐变起点（`#578af4` → `#181698` 或冰蓝悬浮阴影）、高亮链接、上传进度条 |
| 边框与浅蓝高亮 | `--color-primary-muted` (`#81bfe9`) | 输入框边框、按钮次级描边（`border-[#81bfe9]/28` ~ `/45`）、焦点高亮 |
| 柔冰蓝填充底色 | `#eef6ff` | 标签胶囊、KPI 数据块、图片加载骨架屏、辅助说明面板（`bg-[#eef6ff]/65` ~ `/90`） |
| 辅助文字与次级标签 | `#667694` | 副标题、正文辅助说明、作者名、非激活态按钮文字 |
| 弱化元数据文字 | `#8f9bb2` | 字数计数、空状态辅助说明、次级时间戳 |
| 浅蓝点缀色 | `--color-primary-light` (`#addce6`) | 水彩渐变辅助晕染 |

### 3. 容器、卡片与玻璃拟态规范

- **一级内容主容器**：`.glass-card-strong`（半透明白底 + `backdrop-blur` + 细边框与柔和阴影），配合 `rounded-[24px]` 大圆角，用于发布页主卡片、作品详情左图右文卡片、用户公开主页头卡、个人中心档案头卡。
- **二级列表与瀑布流卡片**：`.glass-card` 配合 `rounded-[20px]`，Hover 时轻量上浮（`hover:-translate-y-0.5`）并带冷靛蓝投影（`rgba(24,22,152,0.16)`）。
- **弹窗遮罩与对话框**：使用轻冷色半透明磨砂遮罩（`bg-[#181698]/28 backdrop-blur-sm`；灯箱预览为 `bg-[#181698]/75 backdrop-blur-sm`），内部弹窗面板采用白色玻璃卡片。

### 4. 旧社区视觉体系与首页基线的差异及映射表

| UI 元素 | 重构前社区旧风格 | 统一后首页 `/` 视觉 Token |
|---|---|---|
| 页面外壳背景 | `#FAF8F4`（暖米色） | `.home-dashboard-shell`（冰蓝水彩渐变 `#f4f8fe` 系） |
| 主标题 / 深色文字 | `#0F2940` / `#1e3d59`（暖深海蓝） | `#181698`（首页深靛蓝） |
| 次级辅助文字 | `#5c6f82` / `#8595a4` | `#667694` / `#8f9bb2` |
| 次级底色 / 骨架屏 | `#f4f1eb` / `#ebe5d9` / `#fffaf2` | `#eef6ff`（配合 `/55`~`/90` 透明度） |
| 边框与分割线 | `#d4cdc2` / `#e6dfd3` / `#d9d1c3` | `#81bfe9`（配合 `/24`~`/45` 透明度） |
| 主操作按钮 / 激活 Tab | `#0F2940` 实心暖深蓝 | 主行动按钮 `#578af4`（或渐变 `#578af4` → `#181698`）；激活 Tab `#181698` |
| 内容卡片容器 | 暖白实底卡片 + 米色边框 | `.glass-card`（`rounded-[20px]`）与 `.glass-card-strong`（`rounded-[24px]`） |

### 5. 语义警示色保留原则

为确保删除、举报、驳回、报错等关键业务语义清晰可辨，以下语义色彩保持独立区分，不强行替换为蓝色：

- **危险 / 报错 / 驳回 / 已点赞**：`rose-*`（如 `text-rose-600`、`bg-rose-50`、`border-rose-200`）。
- **警告 / 待审核 / 审核反馈 / 已收藏**：`amber-*`（如 `bg-amber-50`、`text-amber-700`、`border-amber-200`）。
- **成功 / 已公开**：`emerald-*`（如 `bg-emerald-50`、`text-emerald-700`）。
