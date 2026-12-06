# ColorSense D03.2 横向图层管理与布局重构交付说明

日期：2026-12-06。分支：`feature/d02-outfit-studio`。未暂存、提交、推送、合并或进入D04。

## 1. 本轮完成

桌面工作区改为“左侧画布＋其下方横向图层卡片 / 右侧当前素材编辑与背景”。底部衣橱继续位于整个工作区之后。手机和平板按画布、图层卡片、素材工具及背景、衣橱排列。

已添加单品列表已从右侧移除，右侧只保留当前选中素材的名称/类别、原有缩放、旋转、图层顺序、锁定/解锁、移除与背景设置。位置仍通过画布拖动调整，没有借布局任务新增坐标输入功能。

图层卡片尺寸统一，包含缩略图、名称、类别、选中和锁定状态。管理按钮保留在当前素材工具区，避免堆满每张卡片。没有选中时提供提示，背景入口仍可用。

## 2. 修改文件

| 文件 | 变化 |
|---|---|
| `src/components/composition/CompositionStudio.tsx` | 修改：左侧包装画布及图层条，移除侧栏全量列表；面板引用及选中后返回顶部 |
| `src/components/composition/StudioTools.module.css` | 修改：移除旧纵向列表样式；侧栏最大高度、单一纵向滚动及固定标题 |
| `src/components/composition/LayerStrip.tsx` | 新增：横向卡片、滚轮/箭头滚动、选中项横向可见性 |
| `src/lib/composition/layer-view.ts` | 新增：从既有items和Provider资产投影前后图层顺序 |
| `tests/d032-layers.test.ts` | 新增：数量投影、排序和选中/锁定/删除/历史同步测试 |
| `docs/ColorSense_D03.2_横向图层管理与布局重构交付说明.md` | 新增：本说明 |
| `docs/artifacts/d032/` | 新增：真实页面分屏截图及layout-results.json |
| `context.md` | 仅追加本轮记录 |

保留此前全部未提交工作。三份前期报告/契约和Navbar哈希与前期一致；D01类型、A/B/C业务、数据库、环境、依赖和旧交付文档未改动。已有D02/D03文件未跟踪，因此Git仍将其所在目录整体显示为未跟踪，不能将这些全部计为D03.2新增。

## 3. 状态与组件职责

- `editorReducer`及`currentCanvas(state).items`仍是唯一画布状态来源，未创建第二套图层状态，也未修改Reducer业务语义。
- `layerEntries`按zIndex从高至低排序副本，使用itemId连接Provider单品；坐标、旋转、缩放及锁定字段直接读取当前items。
- 卡片点击派发现有focus；画布选择、添加、删除、层级操作、锁定、撤销和重做导致重新投影，卡片同步更新。
- 选中卡片时让侧栏回到顶部，显示对应素材工具；重复点击当前卡片也能从背景区回到素材工具。横向条只调整自己的scrollLeft，不通过scrollIntoView引起额外页面跳动。
- `WardrobePicker`、`CollagePreview`、`BackgroundSettings`及D01公共工具保留原实现。

## 4. 滚动与响应式

卡片使用单行flex、固定132px宽、shrink-0、overflow-x:auto和轻量滚动吸附；缩略图及卡片高度固定，名称截断但保留title。列表保留细滚动条，并提供左右箭头和文字提示。桌面普通垂直滚轮在条内可横移，到边界后允许页面继续纵向滚动；Shift/横向滚轮及触控板使用原生行为。触摸横滑使用原生浏览器滚动，无服装拖动事件绑定在图层条上。

右侧仅一个滚动容器：桌面max-height=min(740px,100dvh−110px)，平板/手机max-height=min(620px,72dvh)，overflow-y:auto。顶部标题sticky，背景等超出内容能在同一个面板内访问。没有给每个小工具再添加滚动条。

卡片数量不会增加侧栏内容。没有选中时侧栏可收缩，选中后工具高度不随单品数量变化；背景展开时受最大高度限制。

## 5. 数量规则确认与限制

用户已明确选择：**保留同类替换及连衣裙互斥规则，8/15件列为真实页面验收限制。**

现有真实页面最多同时6件（上装、下装、外套、鞋履、包袋、配饰；连衣裙替换上下装）。本轮未增加同类多实例，不伪造8件/15件真实页面截图。

- 真实页面已验收0、1、4、6件。
- 0/1/4/8/15数量的单元测试使用独立fixture，验证图层投影数量、排序及不修改布局数据；**不代表真实页面已经支持8/15件或完成其浏览器布局验收**。
- 真实高数量截图为6件，后续如改变业务规则，再补8/15件的实际页面验收。

## 6. 测试结果

实际执行：

```powershell
node --import tsx --test tests/d032-layers.test.ts tests/d031-rotation.test.ts tests/d03-editor.test.ts tests/d02-selection.test.ts tests/d01-shared.test.ts tests/d01-contracts.test.ts
npm run test:offline
npm run lint
node scripts/check-d01-types.mjs
```

相关 **43/43通过**，现有离线回归 **196/196通过**，Lint通过，当前项目类型检查通过（200个根文件，排除work历史快照）。未执行生产构建或在线服务调用。

真实Next `/studio`页面验收：

| 项目 | 结果 |
|---|---|
| 0件 | 空画布、图层空提示及背景入口可用 |
| 1/4/6件 | 侧栏选中工具未展开背景时高度均约709.28px，不随件数增加 |
| 画布→卡片 | 点击画布上装，卡片aria-pressed立即为true |
| 卡片→工具 | 点击上装卡片选中上装；锁定后卡片显示已锁定，解锁同步消失 |
| 层级 | 上装置顶后成为列表第一张（mock-item-top） |
| 删除及历史 | 6→5件，撤销→6件，重做→5件，再撤销→6件 |
| 旋转/缩放/拖动 | 上装+15°至10°、scale=1.1；拖动x从400变443.548；卡片保持选中 |
| 背景与内部滚动 | 展开背景并访问恢复默认；内容1095px、面板clientHeight738px，scrollTop约356.8，背景不裁切 |
| 卡片返回工具 | 手机面板从背景scrollTop约480.8，点击同一卡片回到0 |
| 日志 | 本轮浏览器错误日志为空 |

四档尺寸，6件卡片均保持一行，底部衣橱均在工作区之后：

| 宽度 | 页面scrollWidth | 侧栏外框高度（展开背景） | 图层条可视/内容宽 | 结论 |
|---|---|---|---|---|
| 1180 | 1165 | 740px | 730/832px | 横向图层滚动，页面无横向溢出 |
| 1440 | 1425 | 740px | 901/901px | 卡片完整单行，页面无横向溢出 |
| 820 | 805 | 620px | 690/832px | 上下布局、原尺寸控件 |
| 390 | 375 | 约607.67px | 292/832px | 原生横向条，右箭头可滚至scrollLeft540 |

详细记录：[layout-results.json](artifacts/d032/layout-results.json)。移动为浏览器视口模拟，未在真实手机硬件验证触摸。临时viewport已恢复。

## 7. 实际截图

长图/超视口裁剪接口在本轮截图时超时，因此改为实际页面的分屏截图；未用静态示意图替代，也没有拼造8件截图。

整体工作区上部：[desktop-1440.jpg](artifacts/d032/desktop-1440.jpg)。

画布下部与横向图层卡片（真实6件）：

![画布与图层](artifacts/d032/canvas-layers.jpg)

右侧编辑工具：[panel-top.jpg](artifacts/d032/panel-top.jpg)。面板内部滚到底部查看背景：[panel-background.jpg](artifacts/d032/panel-background.jpg)。

1180桌面：[截图](artifacts/d032/desktop-1180.jpg)。1440图层：[截图](artifacts/d032/desktop-1440-layers.jpg)。平板：[截图](artifacts/d032/tablet.jpg)。

手机画布、横向图层和下方工具：

![手机图层](artifacts/d032/mobile.jpg)

手机点击卡片返回工具顶部：[mobile-tools.jpg](artifacts/d032/mobile-tools.jpg)。

## 8. 阶段边界

没有保存、数据库、真实上传、localStorage/sessionStorage持久化或B/C业务对接。背景仍仅本地预览，未修改资源归属或D01契约。保留原未保存提示及浏览器限制。D03.2交付到此停止，等待人工验收。
