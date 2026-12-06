# ColorSense D03.1 旋转与视觉精修交付说明

日期：2026-12-06。分支保持 `feature/d02-outfit-studio`。未暂存、提交、推送或进入D04。

## 完成内容

- 选中服装时显示右上旋转控制点；围绕素材中心连续旋转，顺时针为正。Pointer Events及指针捕获避免与服装移动混淆。
- 角度滑块实时预览，支持键盘；快捷按钮±15°、±45°，以及“角度归零”（默认角度为0°，不是D02初始摆放的倾角）。
- 手柄拖动、滑块拖动在结束时各提交一次撤销历史；取消手势不提交。锁定时不能旋转。撤销、重做、重置沿用D03机制和30步上限。
- 顶部工具栏增加统一图标、按钮尺寸、禁用、Hover/Active/Focus样式；保留明确禁用的保存入口。选中后才显示缩放、旋转、图层和锁定/移除工具。
- 图层列表按前后顺序排列，高亮当前项，显示锁定标识；删除仍在选中素材工具区。
- 背景面板增加颜色状态预览、统一色块和文件选择入口；图片真实预览继续在画布内显示，未改变D03本地File和Object URL生命周期。
- 样式通过Studio组件内的CSS Module限定范围；Navbar、全局设计和其他页面均未改动。

## 本轮实际文件清单

| 文件 | 变化 |
|---|---|
| `src/lib/composition/editor.ts` | 修改：rotation变换、角度规范和中心点计算、D侧背景资源字段预留 |
| `src/components/composition/CollagePreview.tsx` | 修改：旋转手柄、临时预览和单次手势提交 |
| `src/components/composition/CompositionStudio.tsx` | 修改：旋转工具接入、顶部工具栏与图层视觉 |
| `src/components/composition/BackgroundSettings.tsx` | 修改：背景状态、色块和文件入口视觉 |
| `src/components/composition/RotationControls.tsx` | 新增：滑块、±15°/45°和归零 |
| `src/components/composition/StudioTools.module.css` | 新增：局部工具交互样式 |
| `tests/d031-rotation.test.ts` | 新增：4组单元测试，覆盖本轮旋转及背景资源预留 |
| `docs/ColorSense_D03.1_旋转与视觉精修交付说明.md` | 新增：本说明 |
| `docs/artifacts/d031/desktop.jpg` | 新增：桌面画布、旋转、顶部工具栏截图 |
| `docs/artifacts/d031/background.jpg` | 新增：背景面板截图 |
| `docs/artifacts/d031/mobile.jpg` | 新增：移动尺寸完整页面截图 |
| `docs/artifacts/d031/mobile-tools.jpg` | 新增：移动旋转工具截图 |
| `context.md` | 只追加本轮记录 |

D02/D03仍为未提交文件，Git会将其中一些修改显示为未跟踪，不能将其整个目录视为D03.1新增。此前三份报告/契约、Navbar及既有记录保留；三份文档和Navbar哈希与本轮开始一致。D01公共类型、A/B/C模块、数据库、环境和依赖配置未修改。

## D04兼容性

直接复用D01的CompositionItem，已有itemId、category、resourceId、x/y、width/height、scale、rotation、zIndex、visible、locked、ownership保持。rotation单位为度，写入时规范到 `[-180, 180)`（180°等价于-180°）；不修改原图、宽高、比例、坐标或其他素材图层。

D04可直接从文档items读取服装布局快照、旋转、图层和锁定状态。D侧CanvasDocument新增可选 `backgroundResourceId: string | null`，初始化和本地预览时均为空，未来只能由真实存储接入赋予D01资源ID。本轮没有生成新资源ID、上传、数据库保存或恢复。`backgroundImagePreview`仍为临时File，不能直接持久化或传给B/C；D04需把授权后的背景正式资源引用映射到保存格式。

## 运行和测试

运行 `npm run dev`，登录后访问 `/studio`。

实际执行并通过：

```powershell
node --import tsx --test tests/d031-rotation.test.ts tests/d03-editor.test.ts tests/d02-selection.test.ts tests/d01-shared.test.ts tests/d01-contracts.test.ts
npm run lint
node scripts/check-d01-types.mjs
```

相关测试 **40/40通过**；Lint通过；当前项目类型检查196个根文件通过。该类型脚本排除work/历史快照，不代表全仓历史副本通过。本轮没有重复运行生产构建或与改动无关的完整离线套件。

| 验证要求 | 证据 |
|---|---|
| 自由角度正确 | 单测中心点atan2计算及跨±180°；真实手柄55°→88.9676° |
| ±15°、±45° | 单测正负方向；浏览器-5°→10°→55° |
| 默认归零 | 浏览器与单测均验证0° |
| 锁定不能旋转 | 单测拒绝；页面滑块和快捷按钮禁用、手柄隐藏 |
| 撤销与重做 | 单测；浏览器55°撤销至10°再重做至55° |
| 连续手势单次历史 | 手柄一次撤销回55°；移动尺寸滑块59°→107°后一次撤销回59° |
| 比例不变 | 单测比较所有非rotation字段保持一致 |
| 其他素材不变 | 单测比较第二件素材完整对象、坐标和图层 |
| 桌面交互 | 1440×1100，真实Next页面验证手柄、快捷按钮、滑块键盘和锁定 |
| 移动尺寸交互 | 390×844，按钮15°→60°，滑块键盘至59°，指针拖动至107°，撤销正常 |
| D02/D03回归 | D02全部7项和D03全部9项单测通过；原背景和图层行为保留 |
| 响应式/日志 | 移动document scrollWidth与viewport均为390；浏览器错误日志为空；已恢复viewport |

移动尺寸在真实浏览器中模拟，未在真实iOS/Android硬件上验证触摸和多指手势。

## 截图

桌面画布、旋转和顶部工具栏（裁掉账号导航）：

![桌面旋转工具栏](artifacts/d031/desktop.jpg)

背景设置：

![背景设置](artifacts/d031/background.jpg)

移动旋转工具：

![移动工具](artifacts/d031/mobile-tools.jpg)

完整移动页面：[mobile.jpg](artifacts/d031/mobile.jpg)。

## 限制及未实现

- 不包含云端保存、作品库、刷新恢复、真实背景上传和B/C正式衔接。
- 仍使用清晰标注的演示衣橱；保存按钮禁用，不产生假保存。
- 素材部分移出画布时控制点可能被裁剪，仍可通过角度滑块/按钮旋转。没有新增多指旋转。
- D03未保存提醒的浏览器支持限制继续适用；同站程序化导航和浏览器前进/后退不能保证拦截。

本轮交付结束，等待验收，不自行进入D04。
