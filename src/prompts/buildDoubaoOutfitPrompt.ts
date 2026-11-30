import type { OutfitInspirationRequest } from "@/lib/outfit-types";
import type { UserStyleProfilePromptContext } from "@/lib/user-profile-types";
import type { WardrobeItemSummary } from "@/lib/wardrobe-types";
import { WARDROBE_CATEGORY_LABELS, WARDROBE_CATEGORIES, SEASON_TAG_LABELS, WARDROBE_THICKNESS_LABELS, type WardrobeCategory } from "@/lib/wardrobe-types";

export function buildDoubaoOutfitUserPrompt(
  input: OutfitInspirationRequest,
  wardrobe?: WardrobeItemSummary[],
): string {
  const weather = input.weather;
  const profile = input.profile.rawProfile?.promptContext?.promptFields;

  let userProfileText = "";
  if (profile) {
    userProfileText = `\n\n用户个人档案信息：\n` +
      `- 性别: ${profile.gender}\n` +
      `- 年龄段: ${profile.ageRange}\n` +
      `- 日常场景: ${profile.dailyScene}\n` +
      `- 肤色: ${profile.skinTone}\n` +
      `- 瞳色: ${profile.eyeColor}\n` +
      `- 发色: ${profile.hairColor}\n` +
      `- 脸型轮廓: ${profile.faceContour.join(", ")}\n` +
      `- 五官细节: ${profile.facialDetails.join(", ")}\n` +
      `- 皮肤与毛发对比: ${profile.skinHairContrast.join(", ")}\n` +
      `- 风格倾向: ${profile.styleTendency.join(", ")}\n` +
      `- 穿搭偏好: ${profile.stylePreferences.join(", ")}\n` +
      `- 妆容偏好: ${profile.makeupPreferences.join(", ")}\n` +
      (profile.favoriteColors && profile.favoriteColors.length > 0 ?
        `- 喜欢的颜色: ${profile.favoriteColors.join(", ")}\n` : "");
  }

  // --- 我的衣橱区块（非空时注入，并切换为结构化单品输出契约） ---
  const closet = (wardrobe ?? []).filter((item) => (WARDROBE_CATEGORIES as readonly string[]).includes(item.category));
  const hasCloset = closet.length > 0;

  let closetText = "";
  if (hasCloset) {
    const byCategory = new Map<WardrobeCategory, WardrobeItemSummary[]>();
    for (const item of closet) {
      const list = byCategory.get(item.category) ?? [];
      list.push(item);
      byCategory.set(item.category, list);
    }

    const lines: string[] = [];
    for (const category of WARDROBE_CATEGORIES) {
      const list = byCategory.get(category);
      if (!list || list.length === 0) continue;
      lines.push(
        `- ${WARDROBE_CATEGORY_LABELS[category]}：` +
          list
            .map((item) => {
              const parts = [`${item.name}（itemId=${item.itemId}，主色 ${item.colorHex}`];
              // seasonTag 的语义是「适穿天气」（什么时候能穿），不是色彩季型；可多选如「春秋季」
              parts.push(`适穿${item.seasonTag.map((tag) => SEASON_TAG_LABELS[tag]).join("")}`);
              if (item.material) {
                parts.push(`材质 ${item.material}${item.thickness ? `（${WARDROBE_THICKNESS_LABELS[item.thickness as keyof typeof WARDROBE_THICKNESS_LABELS]}` : ""}）`);
              }
              parts.push(")");
              return parts.join("，");
            })
            .join("；"),
      );
    }

    closetText =
      `\n\n# 我的衣橱（用户已有的真实单品）\n` +
      lines.join("\n") +
      `\n`;
  }

  const itemContract = hasCloset
    ? `- looks: 穿搭方案数组，输出 2-3 套彼此有明显差异的方案（风格倾向或核心单品组合不同，不要只替换一件单品）；每套方案是一个 JSON 对象，包含：\n` +
      `  theme: 穿搭主题（小红书风格，可带 emoji）\n` +
      `  color_palette: 6 个推荐颜色的 HEX 色值数组\n` +
      `  item_recommendations: object，包含 top, bottom, outerwear, shoes, bag, accessories 六个槽位\n` +
      `  前五个槽位各输出一个 JSON 对象：{"name": "单品名称与简短描述", "hex": "#RRGGBB 或 #RGB", "from_wardrobe": true|false, "wardrobe_item_id": "衣橱 itemId 或空字符串"}\n` +
      `  accessories 是数组，可以放 0-3 件配饰（项链、耳环、围巾、帽子、腰带等可叠加的都算），每件同样是上述对象；该方案不需要配饰时返回空数组 []\n` +
      `  规则：优先从上方「我的衣橱」挑选真实单品（from_wardrobe=true，并填入该单品的 itemId 作为 wardrobe_item_id，name 用衣橱里的原名）；\n` +
      `  只有衣橱里缺少、或不适合当前场景的单品，才推荐新单品（from_wardrobe=false，wardrobe_item_id 填空字符串）。\n` +
      `  hex 表示该单品的主体颜色；若某类单品不适用（如夏季不需要外套），name 填"无"，from_wardrobe 填 false。\n` +
      `  makeup_advice: 妆容建议 (string)\n` +
      `  reason: 推荐理由 (string，80 字以内，结合天气、场景与用户色彩季型)\n`
    : `- looks: 穿搭方案数组，输出 2-3 套彼此有明显差异的方案；每套方案是一个 JSON 对象，包含：\n` +
      `  theme, color_palette（6 个 HEX 色值）, item_recommendations（object，包含 top, bottom, outerwear, shoes, bag 五个纯字符串槽位，以及 accessories 字符串数组——0-3 件配饰，不需要时为 []）, makeup_advice, reason（80 字以内）\n`;

  return `请根据以下信息，为用户生成一份个性化的今日 OOTD 穿搭建议报告：\n\n` +
    `# 用户输入\n` +
    `- 用户色彩季型：${input.season}（个人色彩诊断结果，仅用于选色倾向，不代表穿着季节）\n` +
    `- 场景：${input.scene === "daily" ? "日常" : "旅行"}\n` +
    `- 具体场合：${input.occasion}\n` +
    `- 今日心情：${input.mood}\n` +
    (weather ?
      `- 天气：${weather.city}，温度 ${weather.temperature}，天气状况 ${weather.condition}\n` : "") +
    (userProfileText ? userProfileText : "") +
    (closetText ? closetText : "") +
    `\n# 任务要求\n` +
    `请严格按照 JSON 格式输出，最外层是一个对象，只包含 looks 一个字段：\n` +
    `{ "looks": [ {方案1}, {方案2}, ... ] }\n` +
    `每套方案的字段如下：\n` +
    `- theme: 穿搭主题 (string)\n` +
    `- color_palette: 6个推荐颜色的HEX色值数组 (string[])\n` +
    itemContract +
    `- makeup_advice: 妆容建议 (string)\n` +
    `- reason: 推荐理由 (string)\n` +
    `\n请注意：选衣时按「适穿天气」和材质薄厚匹配天气（如高温天优先轻薄单品），「用户色彩季型」只用于配色倾向，两者不要混用；\n` +
    `输出必须是纯 JSON，不要包含 Markdown 代码块标记。`;
}
