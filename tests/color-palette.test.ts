import test from "node:test";
import assert from "node:assert/strict";
import { hexToChineseName, parseColorToHex, toUniquePalette } from "../src/lib/color-name.ts";
import { composePersonalizedPalette } from "../src/lib/ai.ts";

const HEX_PATTERN = /^#[0-9a-f]{6}$/;

test("parseColorToHex accepts hex, hsl and named colors", () => {
  assert.equal(parseColorToHex("#ABC"), "#aabbcc");
  assert.equal(parseColorToHex("#FFB5A7"), "#ffb5a7");
  assert.equal(parseColorToHex("white"), "#ffffff");
  assert.equal(parseColorToHex("black"), "#000000");
  const hsl = parseColorToHex("hsla(210, 65%, 80%, 1)");
  assert.ok(hsl && HEX_PATTERN.test(hsl));
  assert.equal(parseColorToHex("雾霾蓝"), null);
  assert.equal(parseColorToHex("bg-red-500"), null);
});

test("hexToChineseName returns readable season-neutral labels", () => {
  assert.equal(hexToChineseName("#FFB5A7"), "浅红色系");
  assert.equal(hexToChineseName("#000000"), "纯黑色");
  assert.equal(hexToChineseName("#FFFFFF"), "纯白色");
  assert.equal(hexToChineseName("#999999"), "中灰色调");
});

test("composePersonalizedPalette keeps favorite colors and always returns 6 valid hex values", () => {
  const favorite = "hsla(210, 65%, 80%, 1)";
  const palette = composePersonalizedPalette("summer", [favorite, "#123456"], ["#FFB5A7", "#浅蓝色"]);

  assert.equal(palette.length, 6);
  assert.equal(new Set(palette).size, 6);
  for (const hex of palette) assert.ok(HEX_PATTERN.test(hex), `invalid hex ${hex}`);
  assert.ok(palette.includes(parseColorToHex(favorite) as string));
  assert.ok(palette.includes("#123456"));
});

test("composePersonalizedPalette differs by season when the user has no favorite colors", () => {
  const spring = composePersonalizedPalette("spring", [], []);
  const winter = composePersonalizedPalette("winter", [], []);

  assert.equal(spring.length, 6);
  assert.equal(winter.length, 6);
  assert.notDeepEqual(spring, winter);
});

test("composePersonalizedPalette falls back to season palette when model colors are unusable", () => {
  const palette = composePersonalizedPalette("autumn", [], ["雾霾蓝", "焦糖色", "not-a-color"]);
  assert.equal(palette.length, 6);
  assert.deepEqual(palette, toUniquePalette(["#C47B4E", "#A85C3A", "#8B7355", "#6B8C5A", "#C4A046", "#7B4E6B"]));
});
