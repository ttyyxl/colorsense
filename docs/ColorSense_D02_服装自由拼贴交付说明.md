# ColorSense D02 服装自由拼贴交付说明

## 1. 交付范围与运行

本轮实现单画布选衣、分类/来源筛选、即时拼贴和未拥有提示；不含自由拖动/缩放/图层编辑、保存恢复、AI生成或发布。双画布和Moodboard保留为后续产品方向。

- 本地分支：feature/d02-outfit-studio，起点为D01提交dd63ac6。
- 运行：项目根目录执行 `npm run dev -- --hostname 127.0.0.1 --port 3000`，打开 `http://127.0.0.1:3000/studio`。
- 页面复用现有ProtectedRoute，未登录跳转原登录页；已有登录用户可直接进入。没有新增登录体系或问卷前置条件。
- Navbar仅增加桌面/移动端「搭配创作」入口，创作空间可返回原衣橱。
- 页面明确显示「当前为演示衣橱，尚未连接真实衣橱数据」。示例资产不映射到真实用户ID。
- 所有选择只在React状态中，刷新后清空；没有localStorage/sessionStorage、数据库写入或保存接口。

## 2. 文件清单

路径相对项目根目录。

| 新增 | 用途 |
|---|---|
| src/app/studio/page.tsx | 新路由，复用原登录保护 |
| src/components/composition/CompositionStudio.tsx | Provider加载/异常重试、状态、已选清单和冲突确认 |
| src/components/composition/CollagePreview.tsx | 固定布局的自由服装拼贴预览 |
| src/components/composition/WardrobePicker.tsx | 分类/来源筛选、横向素材带、选中状态 |
| src/components/composition/GarmentImage.tsx | 透明/非透明图片展示、加载失败降级 |
| src/lib/composition/selection.ts | 纯状态Reducer、筛选、固定布局与未来画布隔离 |
| src/lib/composition/demo-assets.ts | 独立WardrobeProvider接口和演示实现 |
| mocks/d02/wardrobe-assets.json、images.json | 补充单品投影与明确的本地演示图片映射 |
| public/mock/d02/*.svg | 19张本地服装示例，无人物，不是真实服装解析结果 |
| tests/d02-selection.test.ts | 7项Provider/状态/布局测试 |
| docs/artifacts/d02/desktop.png、mobile.png、missing-image.png | 桌面、移动、素材异常截图 |
| docs/artifacts/d02/browser-results.json | 浏览器8组验收结果与方法说明 |
| 本说明 | 边界、运行方式、验证与后续依赖 |

修改：src/components/Navbar.tsx仅增加入口；context.md仅追加D02记录，保留已有D01记录。D01公共类型、Mock和代码、A/B/C业务、数据库、环境变量、package和锁文件均不变。没有暂存、提交或推送D02。

## 3. 数据Provider与后续接入

页面组件不导入Mock JSON。数据与本地图片映射集中在demo-assets Provider中：

~~~ts
interface WardrobeProvider {
  load(signal: AbortSignal): Promise<WardrobeSnapshot>;
}
// Snapshot: mode、ownerUserId、assets、visuals
// assets直接复用D01 WardrobeAssetMock；visuals仅提供展示src/transparent信息。
~~~

以后A接口就绪，新增或替换Provider，将正式字段投影为同一Snapshot并传入 `<CompositionStudio provider={aProvider} />`，无需重写选衣和画布。真实Provider负责请求、鉴权、资源访问和字段映射；这里没有假定A已支持或已授权。

当前演示Provider统一导入D01上装/心愿下装，加D02补充数据，合计20个示例条目、7个类别。保留D01的mock-item-top/mock-item-bottom及资源引用；其他示例沿用同一Mock标识约定，不另建资源体系。每次读取经D01 Zod校验，支持AbortSignal，返回数据不修改原Fixture。

| 数据 | 约定/限制 |
|---|---|
| 分类 | top/bottom/outerwear/shoes/bag/accessories与A现有枚举一致；dress已在D01契约中，本轮只用Mock，不改A枚举 |
| itemId | 未来映射A的id；不复制维护A库存 |
| ownerUserId | 当前固定演示用户；真实模式必须由A/C可信结果提供，不采用前端伪造归属 |
| ownership | owned、wishlist、virtual、unknown；只有owned进入「已拥有」，wishlist显示「未拥有」，未知不猜为已拥有 |
| resourceId | 沿用D01引用；不把A的imageUrl直接假定为统一资源ID |
| visuals | 本地公开示例SVG映射；不是私有存储访问/签名URL方案，不能用于真实私图 |
| 图片异常 | 无资源引用或加载失败显示类别图形和「素材暂不可用」，保留卡片/布局，不出现破图 |

A正式拥有状态、连衣裙分类、统一资源访问尚待确认，因此本轮不调用/修改A衣橱API，也不借用本机私人图片。

## 4. 状态、交互及扩展边界

- category/filter独立于画布选择；切换分类或筛选不删除已选服装。
- 同类点击替换，其他类别保留；再次点击当前项不删除，不引入D03移除编辑。
- 选择连衣裙前如已有上下装，弹原生确认对话框；反向选择上下装同理。确认仅清理冲突类别，外套/鞋包/配饰保留；取消不改变组合。
- 横向素材带使用浏览器原生滚动、触摸和懒加载；桌面另有左右按钮。换分类/筛选重置素材带位置，不拦截页面纵向手势。
- canvasItems输出经原D01 CompositionItemSchema校验的元素。位置/大小/角度/层次为固定展示参数，没有编辑控件。
- 状态使用activeCanvasId与canvases映射；本轮只有canvas-1，每个画布可持有独立Selection。预留扩展不等于已经实现双画布/Moodboard；后续可基于该集合增加视图和独立画布切换，不改D01公共模型。
- 没有生成持久compositionId，没有保存/恢复或B/C正式业务调用；不会把当前预览伪装成D04交付。

## 5. 验证方法和结果

~~~powershell
node --import tsx --test tests/d02-selection.test.ts tests/d01-shared.test.ts tests/d01-contracts.test.ts
npm run test:offline
npm run lint
node scripts/check-d01-types.mjs
~~~

最终验证结果见下表。本轮没有安装依赖或执行生产构建。

| 检查 | 结果 |
|---|---|
| D02单元测试 | 7项通过 |
| D01单元测试回归 | 20项通过 |
| 项目原有离线测试 | 196项通过；单元测试合计223项通过、0失败 |
| ESLint | 通过 |
| 当前项目类型检查 | 通过，177个根文件；沿用D01脚本排除历史work副本 |
| 浏览器 | 8组通过，包括真实路由未登录跳转、选衣/筛选/冲突、空/异常Provider、图片失败、移动触摸横滑和纵向滚动、刷新清空 |

浏览器工具和桌面工具均因kernel初始化路径错误不可用，因此使用机器已安装Chrome无头模式，通过本地CDP验收。未安装Playwright或其他新依赖。

截图为**真实业务组件的隔离演示验收**：使用实际CompositionStudio、Reducer、Provider、图片和Next编译CSS，仅测试容器中的Next导航/useAuth展示依赖被隔离替代。没有真实用户会话、没有绕过生产认证；真实 `/studio` 的未登录跳转另外验证。已登录账号的端到端会话与A真实衣橱联调未执行，不能据此宣称已通过。

截图：

- [桌面1440px](artifacts/d02/desktop.png)
- [移动390px](artifacts/d02/mobile.png)
- [图片缺失/加载失败](artifacts/d02/missing-image.png)
- [浏览器检查记录](artifacts/d02/browser-results.json)

根tsconfig仍包含work目录的历史Firebase快照。当前类型检查沿用D01脚本显式排除该副本，不修改原配置或隐藏当前源码错误；全仓历史问题不归因D02。

## 6. D02验收对照

| # | 要求 | 结论与证据 |
|---|---|---|
| 1 | 进入创作空间 | 已实现/studio及导航；真实未登录跳转已验，登录后组件通过隔离验收，真实已登录会话待人工确认 |
| 2 | 类别切换 | 7类，沿用D01/A兼容键；dress仅Mock |
| 3 | 横向滑动选衣 | 桌面按钮/原生横滚、390px触摸滑动通过 |
| 4 | 替换当前类别 | Reducer及浏览器断言通过 |
| 5 | 保留其他类别 | 分类/来源变化、同类替换均保留；冲突替换只处理上下装/裙装 |
| 6 | 即时拼贴 | 上装+下装同时显示，外套鞋包配饰可加入，无AI请求 |
| 7 | 实体/心愿筛选 | 全部/已拥有/心愿清单按ownership精确筛选 |
| 8 | 未拥有标识 | 卡片、画布和已选清单均显示wishlist未拥有；unknown另标待确认 |
| 9 | 空数据/图片异常 | 空列表、Provider失败重试、缺引用、图片onError均有提示 |
| 10 | 桌面/移动 | 1440/390截图，移动无整页横向溢出；横滑与纵向滚动同时通过 |
| 11 | 复用D01 | 原类型/Schema/资源标识不变；布局元素校验通过 |
| 12 | 不侵入D03/D04 | 没有拖缩/调层/撤销/背景贴纸编辑/持久化/创作调用 |
| 13 | 保留A/B/C职责 | 不修改其业务，真实Provider接入和公开规则仍由各域提供 |

## 7. 尚未完成与下一阶段

真实A衣橱/资源权限、已登录账号端到端验收、双画布/Moodboard、D03编辑、D04保存恢复与B/C正式衔接均未实现。当前示例SVG是演示插画，不代表真实服装素材或抠图质量。

本轮在D02停止。D03/D04和后续数据接入须另行批准，不自动继续开发，不提交、不推送。
