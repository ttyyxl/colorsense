/**
 * 颜色值解析与中文命名的共享工具。
 * 同时服务于 Seedream 图卡标签与穿搭色板提示词，避免两处命名不一致。
 */

/** 把 hex 色值转换成简短的中文颜色名称，例如 #6FA8C9 → “中青色系”。 */
export function hexToChineseName(hex: string): string {
  const h = hex.replace("#", "").trim();
  if (h.length !== 6) return hex;
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  if ([r, g, b].some((value) => Number.isNaN(value))) return hex;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2 / 255;
  const s = max === min ? 0 : (max - min) / (1 - Math.abs(2 * l - 1)) / 255;

  let hue = 0;
  if (max !== min) {
    if (max === r) hue = ((g - b) / (max - min)) % 6;
    else if (max === g) hue = (b - r) / (max - min) + 2;
    else hue = (r - g) / (max - min) + 4;
    hue *= 60;
    if (hue < 0) hue += 360;
  }

  const tone = l > 0.7 ? "浅" : l < 0.35 ? "深" : "中";
  if (s < 0.12) {
    if (l > 0.85) return "纯白色";
    if (l < 0.15) return "纯黑色";
    return `${tone}灰色调`;
  }

  let family = "中性色";
  if (hue < 15 || hue >= 345) family = "红色系";
  else if (hue < 45) family = "橙色系";
  else if (hue < 70) family = "黄色系";
  else if (hue < 160) family = "绿色系";
  else if (hue < 200) family = "青色系";
  else if (hue < 260) family = "蓝色系";
  else if (hue < 300) family = "紫色系";
  else family = "玫红色系";

  return `${tone}${family}`;
}

function hslToHex(hue: number, saturation: number, lightness: number): string {
  const s = saturation / 100;
  const l = lightness / 100;
  const k = (n: number) => (n + hue / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const channel = (value: number) =>
    Math.round(255 * value)
      .toString(16)
      .padStart(2, "0");
  return `#${channel(f(0))}${channel(f(8))}${channel(f(4))}`;
}

/**
 * 把用户档案中的颜色值统一转成小写 #rrggbb。
 * 支持 #rgb、#rrggbb、hsl()/hsla() 与 white/black，无法识别时返回 null。
 */
export function parseColorToHex(value: string): string | null {
  const input = value.trim().toLowerCase();
  if (!input) return null;

  if (input === "white") return "#ffffff";
  if (input === "black") return "#000000";

  if (input.startsWith("#")) {
    const body = input.slice(1);
    if (/^[0-9a-f]{3}$/.test(body)) {
      return `#${body[0]}${body[0]}${body[1]}${body[1]}${body[2]}${body[2]}`;
    }
    if (/^[0-9a-f]{6}$/.test(body)) return `#${body}`;
    return null;
  }

  const hsl = input.match(/^hsla?\(\s*([\d.]+)\s*,\s*([\d.]+)%\s*,\s*([\d.]+)%/);
  if (hsl) {
    const hue = Number(hsl[1]) % 360;
    const saturation = Math.min(100, Math.max(0, Number(hsl[2])));
    const lightness = Math.min(100, Math.max(0, Number(hsl[3])));
    if ([hue, saturation, lightness].some((part) => Number.isNaN(part))) return null;
    return hslToHex(hue, saturation, lightness);
  }

  return null;
}

/** 生成去重后的合法 hex 色板，最多 limit 个。 */
export function toUniquePalette(values: string[], limit = 6): string[] {
  const seen = new Set<string>();
  const palette: string[] = [];
  for (const value of values) {
    const hex = parseColorToHex(value);
    if (!hex || seen.has(hex)) continue;
    seen.add(hex);
    palette.push(hex);
    if (palette.length >= limit) break;
  }
  return palette;
}
