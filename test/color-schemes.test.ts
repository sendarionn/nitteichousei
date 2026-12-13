import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const css = readFileSync(new URL("../app/theme-palettes.css", import.meta.url), "utf8");
const schemes = ["monochrome", "green", "blue", "teal", "viridis", "cividis", "batlow"];

function block(selector: string) {
  const start = css.indexOf(selector);
  assert.notEqual(start, -1, `${selector} がありません`);
  const open = css.indexOf("{", start);
  return css.slice(open + 1, css.indexOf("}", open));
}

function colors(body: string) {
  return Object.fromEntries([...body.matchAll(/--([\w-]+):\s*(#[\da-f]{3,6})/gi)].map((m) => [m[1], m[2]]));
}

function luminance(hex: string) {
  let value = hex.slice(1);
  if (value.length === 3) value = [...value].map((v) => v + v).join("");
  const [r, g, b] = [0, 2, 4]
    .map((i) => Number.parseInt(value.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

test("全カラースキームのライト・ダークで文字と主要な境界のコントラストを満たす", () => {
  for (const scheme of schemes) {
    for (const theme of ["light", "dark"] as const) {
      const selector = theme === "light" ? `:root[data-scheme="${scheme}"]` : `:root[data-theme="dark"][data-scheme="${scheme}"]`;
      const vars = colors(block(selector));
      const checks: [string, string, number][] = [
        ["fg", "bg", 4.5],
        ["muted", "bg", 4.5],
        ["soft", "bg", 4.5],
        ["on-fg", "fg", 4.5],
        ["line-strong", "bg", 3],
        ...[1, 2, 3, 4].map((level) => [`heat-${level}-fg`, `heat-${level}-bg`, 4.5] as [string, string, number]),
      ];
      for (const [front, back, minimum] of checks) {
        assert.ok(vars[front] && vars[back], `${scheme}/${theme}: ${front} または ${back} がありません`);
        assert.ok(contrast(vars[front], vars[back]) >= minimum, `${scheme}/${theme}: ${front}/${back} のコントラストが不足しています`);
      }
    }
  }
});
