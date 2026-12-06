# ColorSense D03.2 工具箱自然高度调整交付说明

日期：2026-12-06。分支保持 `feature/d02-outfit-studio`。本说明取代此前D03.2关于“侧栏独立纵向滚动和高度上限”的方案，其余职责与功能保留。

## 修改内容及文件

- `src/components/composition/StudioTools.module.css`：删除桌面/移动端max-height、overflow-y:auto、scrollbar-gutter；移除滚动区固定标题，保留普通标题间距。原Grid的align-items:start保留，面板自然高度，不强行与左侧拉齐。
- `src/components/composition/CompositionStudio.tsx`：删除侧栏滚动引用、选中后的scrollTo及专门供滚动区使用的tabIndex；图层点击仍派发原focus操作。
- `context.md`：追加本轮记录，旧内容保留。
- 本说明及 `docs/artifacts/d032-natural/`：新增实际页面截图和results.json测量记录。

未修改LayerStrip、衣橱、画布算法、背景处理、旋转/缩放/锁定/历史、D01契约、A/B/C业务、数据库、环境或依赖。三份前期文档及此前未提交工作保留。未切换分支、暂存、提交、推送，未进入D04。

## 布局

左侧为画布和原有横向图层卡片，右侧为当前素材编辑与背景，底部为完整工作区之后的衣橱。右侧以实际内容自然展开，长内容随页面纵向滚动，不裁剪背景工具。

背景保留原有details折叠入口；展开时全部内容在正常文档流中，包括颜色、自定义颜色、图片选择、预览说明和恢复默认。手机不限制面板高度，也不添加内部滚动容器。

## 真实页面验收

使用实际运行的 `/studio` 页面，背景均展开，分别测量未选中和选中状态：

| 宽度 | 未选中面板高度 | 选中面板高度 | max-height / overflow-y | 页面scrollWidth |
|---|---|---|---|---|
| 1180 | 725px | 1095px | none / visible | 1165px |
| 1440 | 725px | 1095px | none / visible | 1425px |
| 390 | 717px | 1087px | none / visible | 375px |

以上面板scrollHeight均等于clientHeight，无独立纵向滚动条。页面文档高度大于视口高度，正常纵向滚动可访问全部工具；恢复默认背景按钮在三档宽度下均可访问。截图分为上部素材工具和下部背景设置，不表示必须全部放在首屏。

手机加入4件后，图层条内容宽552px、可视宽292px；右箭头可将scrollLeft滚至约258.4px，横向滑动保留，页面没有横向溢出。临时viewport已恢复。手机为浏览器视口模拟，未增加真实硬件触屏测试。

详细测量：[results.json](artifacts/d032-natural/results.json)。

## 测试

实际执行：

```powershell
node --import tsx --test tests/d032-layers.test.ts tests/d031-rotation.test.ts tests/d03-editor.test.ts tests/d02-selection.test.ts tests/d01-shared.test.ts tests/d01-contracts.test.ts
npm run lint
node scripts/check-d01-types.mjs
```

43/43相关测试通过；Lint通过；当前项目类型检查通过（200根文件，排除work历史快照）。这次为局部布局删减，没有新增依赖或与实现重复的CSS单元测试，也未重复运行无关生产构建。

## 实际截图

选中服装的上部素材工具：

![桌面工具](artifacts/d032-natural/desktop-tools.jpg)

1440下部背景与页面正常滚动：

![背景工具自然展开](artifacts/d032-natural/background-1440.jpg)

其他尺寸：[1180背景](artifacts/d032-natural/background-1180.jpg)、[390背景](artifacts/d032-natural/background-390.jpg)。

手机画布下方横向图层条：

![手机图层](artifacts/d032-natural/mobile-layers.jpg)

本轮完成后停止，等待人工验收；不进入D04。
