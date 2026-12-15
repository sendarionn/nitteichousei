import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");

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

test("Slateのライト・ダークでコントラストとヒートマップの明度順を満たす", () => {
  const rootStart = css.indexOf(":root {");
  const light = colors(css.slice(rootStart, css.indexOf("}", rootStart)));
  const mediaStart = css.indexOf("@media (prefers-color-scheme: dark)");
  const darkRoot = css.indexOf(":root {", mediaStart);
  const dark = colors(css.slice(darkRoot, css.indexOf("}", darkRoot)));

  for (const [name, vars] of [["light", light], ["dark", dark]] as const) {
    for (const [front, back, minimum] of [
      ["fg", "bg", 4.5], ["muted", "bg", 4.5], ["on-fg", "fg", 4.5], ["line-strong", "bg", 3],
      ["fg", "remove-bg", 4.5], ["soft", "busy-label", 4.5], ["fg", "range-bg", 4.5],
      ...[1, 2, 3, 4].map((level) => [`heat-${level}-fg`, `heat-${level}-bg`, 4.5]),
    ] as [string, string, number][]) {
      assert.ok(contrast(vars[front], vars[back]) >= minimum, `${name}: ${front}/${back} のコントラストが不足しています`);
    }
    const levels = [1, 2, 3, 4].map((level) => luminance(vars[`heat-${level}-bg`]));
    assert.ok(levels.every((value, i) => i === 0 || (name === "light" ? value < levels[i - 1] : value > levels[i - 1])), `${name}: ヒートマップの明度順が不正です`);
  }
});
