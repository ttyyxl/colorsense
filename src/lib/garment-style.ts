/**
 * 把 hex 色值转成低透明度的水洗色；兼容 3 位缩写（#abc → #aabbcc）。
 * 用于搭配面板底色，保证视觉足够柔和。
 */
export function washHex(hex: string, alpha = "1F") {
  const value = hex.startsWith("#") ? hex.slice(1) : hex;
  if (value.length === 3) {
    return `#${value[0]}${value[0]}${value[1]}${value[1]}${value[2]}${value[2]}${alpha}`;
  }
  return `#${value}${alpha}`;
}
