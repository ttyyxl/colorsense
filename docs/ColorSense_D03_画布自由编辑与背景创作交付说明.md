# ColorSense D03 画布自由编辑与背景创作交付说明

交付日期：2026-12-06。分支：`feature/d02-outfit-studio`。运行：`npm run dev`，登录后访问 `/studio`。本轮没有提交、推送或切换分支。

## 1. 交付范围

在D02页面上增加本页画布编辑：点击选中、空白取消选中、鼠标/触摸Pointer Events拖动、等比缩放、图层调整、锁定/解锁、移除、撤销/重做、重置、背景设置及未保存提示。原有分类、来源筛选、横向选衣、未拥有标识和连衣裙替换确认保留。

没有人物、人台、全身照片或AI生图。演示衣橱提示保留，Mock不会变成真实用户资产。双画布和Moodboard需求保留，本轮仍为单画布。

## 2. 文件清单（相对于D02现状）

| 文件 | 本轮变化和用途 |
|---|---|
| `src/lib/composition/editor.ts` | 新增：画布文档、编辑Reducer、坐标换算、历史和图层规则 |
| `src/lib/composition/background.ts` | 新增：本地图片类型/大小校验、Object URL生命周期 |
| `src/components/composition/useCanvasBackground.ts` | 新增：当前背景预览URL创建与清理 |
| `src/components/composition/useUnsavedChanges.ts` | 新增：beforeunload和页面链接离开确认 |
| `src/components/composition/BackgroundSettings.tsx` | 新增：预设色、自定义色、本地图片选择和移除 |
| `src/components/composition/CollagePreview.tsx` | 修改D02文件：选中、拖动、缩放控制点、背景和失败降级 |
| `src/components/composition/CompositionStudio.tsx` | 修改D02文件：接入编辑状态、工具、图层列表、历史与提醒 |
| `tests/d03-editor.test.ts` | 新增：9项编辑和背景单元测试 |
| `docs/ColorSense_D03_画布自由编辑与背景创作交付说明.md` | 新增：本说明 |
| `docs/artifacts/d03/desktop.jpg` | 新增：真实登录页面桌面编辑区截图（裁掉账号导航） |
| `docs/artifacts/d03/mobile.jpg` | 新增：移动尺寸完整页面截图 |
| `docs/artifacts/d03/mobile-canvas.jpg` | 新增：移动尺寸画布截图 |
| `docs/artifacts/d03/browser-results.json` | 新增：实际浏览器验收记录 |
| `context.md` | 仅追加本轮开发记录，保留此前内容 |

上述D02文件原本尚未跟踪，所以Git仍将它们所在目录显示为未跟踪，不能把整个目录都算成本轮新增。`Navbar.tsx`已有D02导航改动未再次修改。三份前期审查/契约文档及D02交付说明哈希保持不变。D01公共类型、A/B/C业务、数据库、环境和依赖配置均未修改。

## 3. 交互与数据约定

- 使用D01 `OutfitComposition["items"][number]`，保留itemId、category、resourceId、x/y、width/height、scale、rotation、zIndex、visible、locked和ownership。D02选衣冲突规则继续复用。
- 坐标为1080×1350逻辑画布上的中心点；显示为百分比，Pointer像素差换算为逻辑坐标。改变显示宽度不改布局数据。width/height不变，通过统一scale保持比例（0.35–2.25）。中心点限制在画布内，素材可部分越界，由画布裁剪。
- 服装保留D02既有rotation；本轮不提供旋转编辑。选中后右下圆点可缩放，也可使用40px按钮加减缩放，适合移动端。
- 图层列表从前到后排列；支持置顶、置底、上/下移一层。锁定素材可选中/解锁；为避免误操作，锁定期间同时阻止拖动、缩放、移除、图层调整和同类替换。
- 文档使用`canvases`集合和`activeCanvasId`预留双画布；当前只启用canvas-1。compositionId为null，直至D04正式创建方案。ownerUserId来自现有Provider，不替换身份系统。
- canvasVersion沿用D01版本1。背景颜色是D侧本地扩展，`backgroundImagePreview`实际保存File引用；没有将File或blob URL冒充resourceId。D04需另行设计正式背景资源映射。
- 撤销最多30步；一次拖动/控制点缩放在Pointer结束时提交一次。取消手势不提交。分类、筛选和选中不计入历史；选衣、编辑、背景和锁定计入历史。新修改清空重做栈。
- 重置恢复进入本次创作时的空画布和默认背景，可以撤销重置。回到初始文档不再标记有改动；其他状态显示“当前作品尚未保存”。没有可用保存按钮或假保存行为。

## 4. 背景限制

支持image/jpeg、image/png、image/webp，非空且不超过8MiB；原生文件选择器接受JPG/JPEG/PNG/WebP。还会在实际解码失败时显示提示并退回纯色。

背景仅使用浏览器Object URL，位于服装下方，无服务端上传和存储调用。替换、移除、撤销切换及组件卸载时清理旧URL；历史保留File引用，恢复时生成新URL，避免引用已释放地址。背景按cover裁切，不提供背景位置编辑。历史上限也限制保留的File数量；大图仍可能消耗浏览器内存。

## 5. 测试记录

2026-12-06执行：

```powershell
node --import tsx --test tests/d03-editor.test.ts tests/d02-selection.test.ts tests/d01-shared.test.ts tests/d01-contracts.test.ts
npm run test:offline
npm run lint
node scripts/check-d01-types.mjs
```

结果：相关测试36/36通过（含D03新增9项）；既有离线回归196/196通过；Lint通过；当前项目类型检查通过。类型脚本覆盖当前src/tests/examples/scripts并排除work/旧快照，不代表旧快照通过全仓库类型检查。没有执行生产构建或在线模型/生产服务测试。

实际浏览器验收使用本地Next `/studio`页面和现有登录，不使用D02隔离组件服务、不绕过登录。桌面1440×1100、移动尺寸390×844；已恢复临时viewport设置。移动尺寸验证由浏览器窗口模拟完成，未在真实手机硬件上验证多指手势。

| 验收项 | 结果及依据 |
|---|---|
| 拖动坐标 | 桌面x从400变562，撤销回400；移动尺寸x从400变509.756；单测验证逻辑换算 |
| 比例与缩放 | 按钮100%→110%，控制点100%→约121%；单测验证比例及上下限 |
| 图层排序 | 浏览器置底有效；单测覆盖置顶/置底/上移/下移及连续zIndex |
| 锁定与解锁 | 浏览器锁定后控件禁用，解锁恢复；单测验证不能拖动/缩放/删除/替换 |
| 删除撤销 | 移动尺寸页面移除后撤销，素材恢复 |
| 背景颜色撤销 | 单测验证；浏览器米白切雾蓝即时显示 |
| 背景图片预览 | 通过真实文件选择器选择测试PNG，blob预览已解码且位于素材下方 |
| 替换与URL释放 | 单测验证URL创建、幂等释放和恢复新URL；Hook切换/卸载cleanup |
| 损坏背景 | 实际选择损坏PNG显示降级提示，撤销恢复有效图片 |
| 重置 | 浏览器确认重置恢复空画布/默认色，再撤销恢复组合和背景 |
| 历史上限 | 单测60次修改仍最多30条，新增修改清空redo |
| 响应式坐标 | 单测等比显示尺寸换算一致；浏览器移动尺寸无横向页面溢出 |
| 移动交互 | 单画布拖动、按钮缩放、删除撤销、选衣、图层操作通过；真实触屏设备待补测 |
| 无上传及持久化 | D03新增代码无上传/数据库/Storage持久化调用，File仅本地预览；没有localStorage/sessionStorage |
| 未保存提醒 | 浏览器页面链接触发确认，取消后停留；beforeunload已注册，提示由浏览器决定 |
| D02保留 | 编辑后继续加入心愿下装，上装保留，未拥有标识正确；D02单测7项通过 |

![桌面编辑区](artifacts/d03/desktop.jpg)

![移动尺寸画布](artifacts/d03/mobile-canvas.jpg)

完整移动页面见[截图](artifacts/d03/mobile.jpg)，具体浏览器记录见[browser-results.json](artifacts/d03/browser-results.json)。

## 6. 尚未实现与已知限制

- 没有数据库保存、命名、刷新恢复、真实对象存储、B正式创作或C站内发布衔接；这些留在D04及后续。
- 仍为Mock衣橱，真实A接口未连接。背景File不能作为跨页面/跨设备资源使用。
- 浏览器可能限制离开提示，自定义确认只覆盖页面链接；浏览器前进/后退及程序化同站路由跳转不保证出现提示。刷新、关闭由beforeunload按浏览器支持处理。
- 移动尺寸验收不等于真实iOS/Android触屏验证；未开发多指缩放。
- 本轮没有截图导出、旋转编辑或双画布功能。现有非透明素材和失败素材仍复用D02降级展示。

D03交付到此停止。后续D04须单独批准持久化、背景资源正式存储、保存和恢复接口范围。
