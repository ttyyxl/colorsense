# ColorSense 成员 C 社区推荐算法专项评估报告

> **重要声明**：本报告所有离线精度、多样性、覆盖率与偏差指标均基于固定随机种子（`seed = 20261205`）生成的隔离模拟数据集测算，**仅用于离线机制验证、特征边界排查与算法结构诊断，不等同于真实用户线上推荐效果**。

---

## 一、评估范围与代码依据

本次评估直接复用项目现有真实代码，未对 `src/` 下任何生产代码或既有测试做修改，所有结论均以代码实查与可复现运行结果为依据：

- 核心排序与过滤引擎：[ranking.ts](file:///d:/Donghua%20documents/machine%20learning/%E5%A4%A7%E4%BD%9C%E4%B8%9A/colorsense/src/lib/member-c/ranking.ts)
- 服务端信息流编排与权限校验：[service.ts](file:///d:/Donghua%20documents/machine%20learning/%E5%A4%A7%E4%BD%9C%E4%B8%9A/colorsense/src/lib/server/member-c/service.ts)
- 领域类型与帖子状态定义：[types.ts](file:///d:/Donghua%20documents/machine%20learning/%E5%A4%A7%E4%BD%9C%E4%B8%9A/colorsense/src/lib/member-c/types.ts)
- 四季型基准色盘定义：[seasons.ts](file:///d:/Donghua%20documents/machine%20learning/%E5%A4%A7%E4%BD%9C%E4%B8%9A/colorsense/src/lib/seasons.ts)
- 隔离模拟数据生成器：[member-c-recommendation-fixture.ts](file:///d:/Donghua%20documents/machine%20learning/%E5%A4%A7%E4%BD%9C%E4%B8%9A/colorsense/tests/member-c-recommendation-fixture.ts)
- 可复现评估测试套件：[member-c-recommendation-eval.test.ts](file:///d:/Donghua%20documents/machine%20learning/%E5%A4%A7%E4%BD%9C%E4%B8%9A/colorsense/tests/member-c-recommendation-eval.test.ts)
- 原始指标导出运行器：[member-c-recommendation-eval-runner.ts](file:///d:/Donghua%20documents/machine%20learning/%E5%A4%A7%E4%BD%9C%E4%B8%9A/colorsense/tests/member-c-recommendation-eval-runner.ts)
- 原始评估数据产物：[raw-results.json](file:///d:/Donghua%20documents/machine%20learning/%E5%A4%A7%E4%BD%9C%E4%B8%9A/colorsense/docs/member-c/recommendation-eval/raw-results.json)

---

## 二、现有推荐算法真实机制解析

### 2.1 V1 与 V2 权重及重排机制（`ranking.ts`）

| 特征维度 | 源码位置 | V1 权重 | V2 权重 | 核心计算逻辑 |
| :--- | :--- | :---: | :---: | :--- |
| 季型与色盘相似度 (`seasonPaletteSimilarity`) | `ranking.ts` L72–L121 | `0.30` | `0.28` | 仅当 `viewer.seasonType` 与 `viewer.colorPalette` 均空时返回 `null`；适配季型命中 `+1.0`，未标季型历史帖中性 `+0.45`，跨季型探索 V2 `+0.25` / V1 `+0.15`；色盘取帖内各 hex 与用户色盘最大 RGB 距离相似度均值 |
| 用户偏好匹配 (`preferenceMatch`) | `ranking.ts` L123–L160 | `0.25` | `0.27` | 将 `stylePreferences` 与 `dailyScene` 在 `title/content/tags/scenes/styles` 拼接串中做子串匹配；`favoriteColors` 仅用 `hexToRgb` 做 `#RRGGBB` 相似度 `>= 0.78` 匹配；分母封顶 `min(total, 4)` |
| 内容完整度 (`contentQuality`) | `ranking.ts` L162–L178 | `0.15` | `0.17` | 标题 `>=3` (`+0.2`)、正文 `>=20` (`+0.25`)、图数 (`>=2` `+0.25`, `1` `+0.18`, `legacy` 纯文 `+0.12`)、标签 (`+0.1`)、色盘 (`+0.1`)；**V1 奖励 `scenes/styles` (`+0.1`)，V2 改为奖励 `outfitItems.length > 0` (`+0.1`)** |
| 互动热度 (`engagementHeat`) | `ranking.ts` L180–L193 | `0.20` | `0.18` | `1.5*like + 2.5*comment + 3.0*favorite + 4.0*recreation + 0.05*min(view,500)` 对数归一 (`log1p(raw)/log1p(120)`) 并乘时间重力 `0.45 + 0.55 / (1 + ageHours/48)^0.75` |
| 时间新鲜度 (`freshness`) | `ranking.ts` L195–L202 | `0.10` | `0.10` | 指数衰减 `exp(-ageDays / 14)`；无效时间回退 `0.5` |
| 缺失特征重归一化 | `ranking.ts` L218–L231 | 启用 | 启用 | 若 `sSeason === null` 或 `sPref === null`，仅对非 `null` 维度的权重重新归一化后加权求和 |
| 多样性与探索重排 (`diversityAdjustment`) | `ranking.ts` L392–L409 | 无 (`0`) | 启用 | 按初排顺序统计作者出现次数 `seen`，第 2 篇起施加 `-min(0.18, seen * 0.06)` 阻尼；若用户有有效季型且帖子显式适配其他季型，追加 `+0.025` 跨季型探索增益 |

### 2.2 信息流编排、权限隔离与代码边界（`service.ts` & `types.ts`）

1. **五类信息流路由**：`rankAndFilterPosts`（`ranking.ts` L324–L420）中，`same_season` 严格按 `post.adaptedSeasons.includes(viewer.seasonType)` 过滤（L333–L337），**绝不**将 `authorSeason` 当成帖子适配季型；`following` 仅在 `query.feed === "following"` 时使用 `followingSet`（L338–L340），未登录访问在 `service.ts` L312–L314 抛出 `401 UNAUTHORIZED`；`hot` 默认优先 30 天时间窗并按 `computeEngagementHeat` 排序（L355–L383）。
2. **状态与双向屏蔽隔离**：`service.ts` L316–L318 先通过 `getBlockedPeerSet(viewer?.uid)`（L78–L89，双向收集主动拉黑与被拉黑 UID）并结合 `listPosts({ statuses: ["published"] })` 完成可见池过滤。`types.ts` L6–L12 定义 `PostStatus` 为 `pending_review | published | rejected | hidden | removed | deleted`（服务端无 `draft` 状态）。
3. **实际链路中的关键机制细节（实查确认）**：
   - **时间基准差异**：`MemberCService.listCommunityFeed`（`service.ts` L355）调用 `rankAndFilterPosts` 时未透传 `nowMs`，使用默认 `Date.now()`；而离线评测需显式传入 `FIXED_NOW_MS` 以保证完全可复现。
   - **未建模个人历史互动**：`service.ts` L324–L368 仅在分页切片后查询 `likedSet`/`favoritedSet` 用于渲染 `viewerState`（L366–L367），既未排除用户已赞/已藏/已评/已复刻帖子，也未将历史偏好注入 `ViewerRankingContext`。
   - **低置信度色盘透传边界**：`service.ts` L337–L345 中，`viewerSeason` 受 `hasValidSeasonResult` 门控置 `null`，但 `colorPalette` 直接取 `viewerDiagnosis?.colorPalette ?? []`（L345），导致低置信度诊断若残留 `colorPalette` 仍会参与色盘相似度计算。
   - **偏好字段未去重拼接**：`service.ts` L346–L350 将 `profile.optionalInfo.stylePreferences`、`persona.positioning`、`persona.visualPreferences` 直接数组拼接，未做去重。
   - **中文色名匹配割裂**：`ranking.ts` L41–L50 与 L245–L263 在筛选过滤（`matchesColorFilter`）中支持中文色名映射 `COLOR_KEYWORD_HEX_MAP`，但排序函数 `computePreferenceMatch`（L152–L157）仅调用 `colorSimilarity`（要求 `#RRGGBB` Hex），中文色名 `favoriteColors` 在排序中恒为不命中。

---

## 三、模拟数据构建与相关性标签设计

### 3.1 固定种子模拟数据规模（`seed = 20261205`，`FIXED_NOW = 2026-12-06T00:00:00.000Z`）

- **用户分布（100 名 + 游客 `null`）**：
  - `full_profile`（60 名，4 季型各 15 名）：完整有效诊断 + 问卷 + 创作者人设 + Hex 偏好色。
  - `cold_start`（10 名）：无诊断、无问卷偏好、无人设。
  - `diag_only`（8 名）：仅有效季型诊断，无风格/色彩/场景偏好。
  - `pref_only`（8 名）：无季型诊断，仅问卷与人设偏好。
  - `low_conf_diag`（6 名）：`hasValidSeasonResult: false`（`UNCERTAIN`），其中 3 名含残留 `colorPalette`、3 名 `colorPalette: []`。
  - `cn_color_pref`（4 名）：有效诊断与风格偏好，但 `favoriteColors` 使用中文色名（如 `"雾霾蓝"`、`"奶油白"`）。
  - `high_active`（4 名）：高频互动且深度参与关注（583 条关注边）与单向/双向屏蔽（10 条屏蔽关系）。
- **帖子分布（1,000 篇）**：
  - **895 篇 `published`**：单季型正常帖 `440` 篇（含约 1/3 `authorSeason !== adaptedSeasons[0]` 样本）、多季型 `95` 篇、未标季型/`legacy` `85` 篇、高热度低匹配爆款 `45` 篇（集中于头部高产作者、高基线计数与泛/偏离色盘）、低热度高匹配垂类 `120` 篇、AI 生成帖 `100` 篇、`10` 篇异常脏数据帖（非法 hex、无效日期、空标题/空正文、纯空白、空数组、极端高计数 `9,999,999`/`500,000`、全零计数、`publishedAt=null`+无效 `createdAt`、未来时间戳、带空格 hex）。
  - **105 篇非公开帖**：`pending_review`（25）、`rejected`（20）、`hidden`（20）、`removed`（20）、`deleted`（19），以及 1 篇异常脏状态 `"draft"`。
- **互动记录（10,000 条）与零泄漏切分**：
  - 组成：`view=4,500`、`like=2,500`、`favorite=1,300`、`comment=1,100`、`recreation=600`。
  - 按每名用户交互时间顺序前 80% 划为**观测训练集（`train = 7,959` 条）**，注入 `InMemoryMemberCStore` 并同步累加到帖子计数；后 20% 划为**留出测试集（`heldout = 2,041` 条）**，**绝不写入 store 或帖子计数**，确保 `computeEngagementHeat` 不发生未来信息泄漏。

### 3.2 两套相关性标签及客观局限性

| 标签体系 | 构造依据 | 客观局限性披露 |
| :--- | :--- | :--- |
| **画像潜在相关性标签（Profile-Affinity Ground Truth）** | 由用户潜在口味 `LatentUserTaste`（季型、色盘、风格、场景）与帖子元数据计算 `0/1/2/3` 分级（二值正例阈值 `grade >= 2`），**完全排除**热度、内容质量、新鲜度与作者阻尼 | **存在特征维度重叠**：`LatentUserTaste` 与排序公式中的 `seasonPaletteSimilarity`、`preferenceMatch` 共享季型/色盘/风格/场景语义。因此该标签上 `full_profile` 高分主要证明特征对齐保真度与信息缺失分群的退化表现，**不能直接等同于真实用户满意度** |
| **历史互动留出标签（Held-out Interaction Ground Truth）** | 取时间留出的 `2,041` 条交互，按动作强度赋分（`recreation/favorite=3`、`comment/like=2`、`view=1`，二值正例 `grade >= 2`），生成过程包含潜在口味、关注偏好、爆款流行度吸引与随机噪声 | 受合成噪声及用户交互稀疏性影响，绝对数值受限于采样密度（100 用户对 895 帖）；但可客观暴露当前**未建模个人历史行为**与**已互动帖子重复推荐**对真实行为预测的短板 |

---

## 四、评估指标定义与不适用指标说明

### 4.1 核心指标定义

- **Precision@K / Recall@K**：以 `grade >= 2` 为相关正例，在 Top-K 内计算命中率与召回比例（Recall 与 NDCG 仅对至少拥有 1 条正例的评估用户求均值；本次实验中 100 名用户在两套标签下均具备正例，`EvaluatedUsers = 100`）。
- **NDCG@K**：采用分级增益 `DCG@K = sum_{i=1..K} (2^{rel_i} - 1) / log2(i + 1)`，除以全候选集理想排序 `IDCG@K`。
- **覆盖率（Coverage@K）**：`Catalog Coverage` 为全量用户 Top-K 覆盖的唯一 `published` 帖子占 895 篇比例；`Author Coverage` 为覆盖作者占 96 名有公开帖作者比例；`Season Coverage` 统计 4 季型覆盖度。
- **多样性（Diversity@K）**：`Unique Authors`（人均 Top-K 独立作者数）、`Max Author Share`（单作者最高占比均值）、`Season Shannon Entropy`（按 `adaptedSeasons[0] ?? "untagged"` 计算信息熵，单位 bits）、`Cross-Season Exploration Ratio`（有季型用户的 Top-K 中显式适配其他季型帖子占比）。
- **热门偏差（Popularity Bias）**：全目录 `published` 帖子热度第 90 百分位为 `0.3789`（目录均值为 `0.284669`）。`High-Heat Low-Match Intrusion Rate` 定义为 `heat >= 0.3789 && profileGrade === 0` 占 Top-K 槽位比例；`Exposure Gini` 为 895 篇帖子被推荐曝光次数的基尼系数。
- **已互动重复率（Observed Repeat Rate@K）**：活跃用户 Top-K 中出现其 `train` 阶段已互动帖子的比例。
- **越权检查与耗时**：经 `MemberCService.listCommunityFeed` 实测非公开状态与双向屏蔽泄漏数为 `0`；分别对 `rankAndFilterPosts`（传 `FIXED_NOW_MS`）与 `MemberCService.listCommunityFeed`（`limit=20`）预热 10 次后统计 100 名用户耗时（mean / p50 / p95 / p99）。

### 4.2 不适用指标及原因

1. **真实线上 CTR / 曝光点击率**：项目暂无真实线上曝光与点击埋点日志，离线仿真交互不等同于真实点击率。
2. **页面停留时长与跳出率**：离线数据结构仅含离散交互事件，未采集真实阅读时长与滑动深度。
3. **真实复刻转化率（浏览 → 采纳 → AI 生图完成）**：跨成员 A/B/C 真实生产闭环尚未大流量运行。
4. **基于协同过滤的跨群体隐式兴趣发现率（Serendipity）**：现行 V1/V2 均为内容与规则特征排序，未引入协同过滤或隐语义矩阵，离线仿真也非真实长周期共现日志。

---

## 五、离线实测结果分析

### 5.1 V1 vs V2 总体对照表（K = 5, 10, 20）

| 指标 | V1 @5 | V2 @5 | V1 @10 | V2 @10 | Δ(V2−V1) @10 | V1 @20 | V2 @20 |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| Profile Precision | 0.8480 | 0.8580 | 0.8570 | 0.8650 | **+0.0080** | 0.8600 | 0.8765 |
| Profile Recall | 0.0171 | 0.0174 | 0.0347 | 0.0350 | +0.0003 | 0.0696 | 0.0709 |
| Profile NDCG | 0.8196 | 0.8334 | 0.8232 | 0.8387 | **+0.0155** | 0.8294 | 0.8464 |
| Held-out Precision | 0.1300 | 0.1160 | 0.1100 | 0.1080 | -0.0020 | 0.0945 | 0.0800 |
| Held-out Recall | 0.0545 | 0.0494 | 0.0928 | 0.0978 | +0.0050 | 0.1663 | 0.1436 |
| Held-out NDCG | 0.1035 | 0.0988 | 0.1115 | 0.1105 | -0.0010 | 0.1368 | 0.1214 |
| Catalog Coverage | 0.1162 | 0.1084 | 0.2056 | 0.1933 | **-0.0123** | 0.3520 | 0.3419 |
| Author Coverage | 0.5521 | 0.5833 | 0.7500 | 0.8229 | **+0.0729** | 0.9479 | 0.9688 |
| Unique Authors (人均) | 4.2900 | 4.8400 | 7.8500 | 9.4700 | **+1.6200** | 14.8000 | 18.5600 |
| Max Author Share | 0.3100 | 0.2280 | 0.2270 | 0.1240 | **-0.1030** | 0.1485 | 0.0700 |
| Season Entropy (bits) | 0.2579 | 0.2796 | 0.2798 | 0.3381 | **+0.0582** | 0.3840 | 0.3944 |
| Cross-Season Ratio | 0.0000 | 0.0211 | 0.0000 | 0.0105 | **+0.0105** | 0.0033 | 0.0105 |
| High-Heat Low-Match Intrusion | 0.0940 | 0.0940 | 0.0910 | 0.0940 | +0.0030 | 0.0965 | 0.0945 |
| Exposure Gini | 0.9423 | 0.9463 | 0.8968 | 0.9049 | +0.0081 | 0.8192 | 0.8267 |
| Recommended Mean Heat | 0.4994 | 0.4751 | 0.4630 | 0.4345 | **-0.0285** | 0.4232 | 0.4001 |
| Observed Repeat Rate | 0.1780 | 0.1780 | 0.1870 | 0.1920 | +0.0050 | 0.2030 | 0.2110 |

**关键观测**：
1. **V2 作者去中心化成效显著**：Top-10 人均独立作者数从 `7.85` 升至 `9.47`（Top-20 从 `14.80` 升至 `18.56`），单作者最大占比减半（`0.2270 -> 0.1240`），作者覆盖率提升 `+7.29%`，推荐均值热度如期下降（`0.4630 -> 0.4345`）。
2. **V2 出现意料之外的“目录覆盖微降与基尼系数微升”权衡**：Top-10 Catalog Coverage 从 `20.56%` 降至 `19.33%`，Exposure Gini 从 `0.8968` 微升至 `0.9049`。根因在于 V2 将 `contentQuality` 的 `+0.1` 结构加分唯一绑定 `outfitItems.length > 0`（`ranking.ts` L174），导致同类用户被作者阻尼推离高产作者第 2 篇帖后，高度收敛到“每位作者恰好 1 篇含 `outfitItems` 的高分帖”，作者更分散而帖子长尾覆盖反而略微收缩。
3. **行为预测（Held-out）整体偏低**：无论 V1 还是 V2，Held-out NDCG@10 均仅在 `0.11` 左右，且 Top-10 已互动帖子重复推荐率高达 `18.7%–19.2%`（活跃用户达 `22.5%–25%`）。

### 5.2 分群与多信息流实测对比（K = 10，V2 为主）

| 用户分群（人数） | 算法 | Profile P@10 | Profile NDCG@10 | Held-out R@10 | Unique Authors@10 | High-Heat Low-Match@10 | Observed Repeat@10 |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `full_profile` (60) | V2 | 1.0000 | 0.9993 | 0.1063 | 10.00 | 0.0000 | 0.2417 |
| `cold_start` (10) | V1 / V2 | 0.13 / 0.12 | 0.0904 / 0.0892 | 0.0000 / 0.0833 | 4.00 / 7.00 | **0.6200 / 0.6500** | 0.0000 |
| `diag_only` (8) | V1 / V2 | 0.7250 / 0.7625 | 0.4314 / 0.5220 | 0.1258 / 0.1079 | 4.25 / 8.25 | 0.0000 / **0.0875** | 0.1125 / 0.1250 |
| `pref_only` (8) | V1 / V2 | 0.8750 / 0.9375 | 0.8946 / 0.9447 | 0.0730 / 0.0819 | 8.75 / 9.88 | **0.1250 / 0.0500** | 0.1375 / 0.1500 |
| `low_conf_diag` (6) | V1 / V2 | 0.6000 / 0.6167 | 0.5047 / 0.5478 | 0.0618 / 0.0903 | 6.33 / 8.67 | **0.3167 / 0.3000** | 0.0667 / 0.1000 |
| `cn_color_pref` (4) | V2 | 1.0000 | 1.0000 | 0.0208 | 10.00 | 0.0000 | 0.2500 |
| `high_active` (4) | V2 | 1.0000 | 1.0000 | 0.1063 | 10.00 | 0.0000 | 0.2250 |
| `guest` (1, 无口味真值) | V1 / V2 | — | — | — | 4.00 / 7.00 | 1.0000 *(Top10 全高热)* | 0.0000 |

- **5 信息流对比（K=10）**：
  - `recommended` (V2)：Profile P@10 `0.8650`、NDCG@10 `0.8387`、Unique Authors `9.47`、High-Heat Low-Match `0.0940`、Repeat `0.1920`。
  - `same_season`（76 名有有效诊断用户非空）：Profile P@10 `0.8961`、Held-out R@10 `0.1430`、High-Heat Low-Match `0.0000`、Repeat `0.0039`（因严格按时间倒序且不含热度排序，几乎无爆款偏置与重复，但无法覆盖 24 名无有效诊断用户）。
  - `hot`：Profile P@10 仅 `0.1550`、Unique Authors 仅 `4.00`、High-Heat Low-Match 高达 `0.6630`、Exposure Gini `0.9888`。
  - `latest`：Profile P@10 `0.3180`、Unique Authors `7.99`、High-Heat Low-Match `0.1970`。
  - `following`（90 名有关注关系用户非空）：Profile P@10 `0.3156`、Held-out R@10 `0.0646`、Observed Repeat `0.0889`。

### 5.3 专项边界诊断、权限审计与性能基准

1. **中文色名 vs Hex `favoriteColors` 边界（实测确认）**：
   - 在剥离风格/场景词仅保留颜色偏好的探针测试中，`cnOnlyColorProbePrefMatch = 0`，而 `hexOnlyColorProbePrefMatch = 1`（`raw-results.json` L594–L595）。
   - 同时发现：当用户同时填写了问卷 `stylePreferences` 与创作者 `persona` 时，`service.ts` L346–L350 的无去重拼接使文本命中数触发 `min(total, 4)` 上限（`cnColorPrefMeanPrefScore = 0.93125`），部分掩盖了中文色名完全失效的缺陷。
2. **低置信度诊断色盘透传验证**：`low_conf_diag` 中携带残留色盘的 3 名用户 Top-10 `seasonPaletteSimilarity` 均值为 `0.90256`，而空色盘 3 名用户为 `0`（`raw-results.json` L597–L599），实证 `service.ts` L345 未受 `hasValidSeasonResult` 约束。
3. **个人历史不变性**：`high_active` 样本用户 `user-097` 在完整保留 vs 彻底清空 `store` 中个人点赞/收藏/评论/事件（保持帖子计数不变）后，前 50 条推荐顺序完全一致，`maxScoreDelta = 0`（L601–L604）。
4. **脏数据容错**：10 篇异常脏数据帖在 V1/V2 与多视角下 `nanOrInfiniteCount = 0`、`outOfRangeScoreCount = 0`（L606–L609）。需附带指出代码审读发现：若数据库意外出现负计数值且 `rawEngagement < -1`，`Math.log1p` 将产生 `NaN`（现有链路依赖 PG 非负计数约束，建议后续补充 `Math.max(0, ...)` 防护）。
5. **权限与屏蔽安全审计（严格 0 越权）**：覆盖 `101` 个视角（100 用户 + 游客）× 5 个信息流共 `504` 次 `MemberCService.listCommunityFeed` 全链路调用（游客访问 `following` 准确返回 `401`），**`unauthorizedNonPublicCount = 0`、`unauthorizedBlockedPeerCount = 0`、`unauthorizedExposureCount = 0`**（L612–L618）。
6. **响应耗时基准（100 名用户样本，单位 ms）**：

| 链路 | Mean | P50 | P95 | P99 | Max |
| :--- | :---: | :---: | :---: | :---: | :---: |
| `rankAndFilterPosts` (V1, `FIXED_NOW_MS`) | 7.0691 | 6.3730 | 11.0988 | 14.4941 | 76.5083 |
| `rankAndFilterPosts` (V2, `FIXED_NOW_MS`) | 6.7546 | 6.9846 | 10.5026 | 12.1894 | 12.4928 |
| `MemberCService.listCommunityFeed` (V1, `limit=20`) | 10.6679 | 10.2136 | 15.5785 | 17.9225 | 18.6664 |
| `MemberCService.listCommunityFeed` (V2, `limit=20`) | 11.6265 | 11.6689 | 16.8865 | 20.8479 | 24.4314 |

在 1,000 帖量级内存集合下，V2 全链路 P99 耗时约 `20.8ms`（但当前 `listCommunityFeed` 每次全量拉取 `published` 帖子并在 JS 内存重排，当帖子规模扩展至 `10^4–10^5` 级时将形成线性瓶颈，需配合数据库召回截断或候选集预筛）。

---

## 六、问题诊断与分级优化建议（P0 / P1 / P2）

| 优先级 | 问题定位与实测证据 | 建议改进方案 |
| :---: | :--- | :--- |
| **P0** | **未建模个人互动历史且无已读/已互动降权**：`observedRepeatRate@10` 达 `19.2%`（高活跃/完整画像用户 `22.5%–25%`），`heldoutNdcg@10` 仅 `0.1105` | 在 `service.ts` 传入用户近 N 天已赞/已藏/已复刻帖子集合与正向互动标签画像：对已复刻/已收藏帖子施加曝光降权或折叠，并将历史互动色盘/风格作为隐式短期兴趣补充到 `ViewerRankingContext` |
| **P0** | **冷启动与无诊断分群爆款霸榜严重**：`cold_start` 高热低匹配入侵率高达 `65%`、`low_conf_diag` 达 `30%`、`guest` Top-10 全落入高热区 | 对 `sSeason === null && sPref === null` 的冷启动流引入多样性配额（如四季型均衡插槽 + 长尾高质量垂类探索桶），避免权重重归一化后纯按 `heat + quality + freshness` 退化为变相热门流 |
| **P1** | **中文色名 `favoriteColors` 在排序中失效且偏好拼接未去重**：中文色名探针 `preferenceMatch = 0` vs Hex `1.0`；`service.ts` L346–L350 重复拼接放大文本权重 | 在 `ranking.ts` 中复用 `COLOR_KEYWORD_HEX_MAP`（或统一颜色解析器）支持中文色名转前缀/典型 RGB；在 `service.ts` L346–L350 对 `stylePreferences` 使用 `Set` 去重 |
| **P1** | **低置信度诊断 `colorPalette` 绕过门控透传**：`hasValidSeasonResult: false` 时 `viewerSeason` 为 `null`，但 `colorPalette` 仍贡献 `0.90256` 季型色盘分 | `service.ts` L345 应统一受 `viewerDiagnosis?.hasValidSeasonResult` 控制（`hasValidSeasonResult ? viewerDiagnosis.colorPalette : []`），避免低置信度误判污染排序 |
| **P1** | **V2 全局曝光集中度仍高**：`catalogCoverage@10` 略降（`20.56% -> 19.33%`）、`exposureGini@10` 达 `0.9049` | 平滑 `contentQuality` 对 `outfitItems` 的二值台阶奖励（与 `scenes/styles` 并存或分层），并可在多页/全局层增加轻微随机扰动或长尾加权 |
| **P2** | **边界防御与工程可测性**：`computeEngagementHeat` 未防护负计数；`listCommunityFeed` 未提供可选 `nowMs`；`outfitItems.name` 未参与 `preferenceMatch` | `computeEngagementHeat` 增加 `Math.max(0, rawEngagement)`；`listCommunityFeed` 支持可选只读测试时间参数 `nowMs`；评估将 `outfitItems.name` 纳入 `preferenceMatch` 文本检索域 |

---

## 七、下一阶段优化结论

**结论：建议开展下一阶段算法精细化优化（可规划为 V2.1 / V3 专项迭代），但当前 V2 具备可上线基线稳定性，不构成阻塞。**

- **当前可交付性**：V2 在权限与屏蔽隔离（`0` 越权）、脏数据容错（`0` NaN/崩溃）、同作者刷屏抑制（Top-10 单作者占比 `-10.3%`、独立作者 `+1.62`）与响应延迟（P99 `20.8ms`）上表现稳健。
- **开展下阶段优化的必要性**：实测清晰暴露了“无个人历史反馈导致 `19.2%` 重复曝光”、“冷启动/游客 `65%–100%` 高热集中”以及“中文色名偏好与低置信度色盘门控不一致”三类明确可量化短板。建议下一阶段优先落地 **P0 + P1** 改进，并在真实运行态补齐社区卡片曝光/点击埋点，以真实 A/B 实验替代离线仿真评估。
