"use client";

import { useEffect, useState } from "react";

const SCHEMES = ["Monochrome", "Green", "Blue", "Teal", "Viridis", "Cividis", "Batlow"] as const;
type Scheme = (typeof SCHEMES)[number];
type Theme = "auto" | "light" | "dark";
const SCHEME_KEY = "nc:color-scheme";
const THEME_KEY = "nc:theme";

const slug = (scheme: Scheme) => scheme.toLowerCase();

export function ThemeCompare({ enabled }: { enabled: boolean }) {
  const [scheme, setScheme] = useState<Scheme>("Green");
  const [theme, setTheme] = useState<Theme>("auto");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const storedScheme = localStorage.getItem(SCHEME_KEY);
    const storedTheme = localStorage.getItem(THEME_KEY);
    const nextScheme = SCHEMES.find((v) => v === storedScheme) ?? "Green";
    const nextTheme: Theme = storedTheme === "light" || storedTheme === "dark" ? storedTheme : "auto";
    setScheme(nextScheme);
    setTheme(nextTheme);
    document.documentElement.dataset.scheme = slug(nextScheme);
    document.documentElement.dataset.theme = nextTheme;
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    document.documentElement.dataset.scheme = slug(scheme);
    document.documentElement.dataset.theme = theme;
    localStorage.setItem(SCHEME_KEY, scheme);
    localStorage.setItem(THEME_KEY, theme);
  }, [ready, scheme, theme]);

  if (!enabled) return null;
  const move = (delta: number) => {
    const index = SCHEMES.indexOf(scheme);
    setScheme(SCHEMES[(index + delta + SCHEMES.length) % SCHEMES.length]);
  };

  return (
    <aside className="theme-compare" aria-label="配色比較">
      <div className="theme-scheme">
        <button type="button" onClick={() => move(-1)} aria-label="前のカラースキーム">←</button>
        <output aria-live="polite">{scheme}</output>
        <button type="button" onClick={() => move(1)} aria-label="次のカラースキーム">→</button>
      </div>
      <label>
        <span>テーマ</span>
        <select value={theme} onChange={(e) => setTheme(e.target.value as Theme)}>
          <option value="auto">自動</option>
          <option value="light">ライト</option>
          <option value="dark">ダーク</option>
        </select>
      </label>
    </aside>
  );
}
