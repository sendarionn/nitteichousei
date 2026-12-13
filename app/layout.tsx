import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { connection } from "next/server";
import { SiteFooter, SiteHeader } from "@/components/SiteChrome.tsx";
import { ensureMetricsFlush } from "@/lib/metrics-store.ts";
import "./globals.css";

export const metadata: Metadata = { title: "日程調整" };
// 端末のライト・ダーク設定に追従する。配色は globals.css の prefers-color-scheme で切り替える
export const viewport: Viewport = { width: "device-width", initialScale: 1, colorScheme: "light dark" };

// CSP の nonce をリクエストごとに付けるため、全ページを動的に描画する（proxy.ts）
export default async function RootLayout({ children }: { children: React.ReactNode }) {
  await connection();
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  // 利用状況のカウンター（proxy で数えたページ閲覧を含む）の定期書き込みを始める
  ensureMetricsFlush();
  return (
    <html lang="ja" suppressHydrationWarning>
      <head>
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: initTheme }} />
      </head>
      <body>
        <SiteHeader />
        <main>{children}</main>
        <SiteFooter />
      </body>
    </html>
  );
}

// 描画前に html の属性だけを設定。ストレージが使えない場合も抽選する。
const initTheme = `(() => {
  const themes = ["lavender", "soda", "peach", "mint", "lemon", "berry", "apricot", "periwinkle"];
  let previous;
  try {
    previous = sessionStorage.getItem("pop-theme");
    const pending = sessionStorage.getItem("pop-google-return");
    sessionStorage.removeItem("pop-google-return");
    if (pending && performance.getEntriesByType("navigation")[0]?.type !== "reload") {
      const { path, theme, expires } = JSON.parse(pending);
      if (path === location.pathname && Date.now() < expires && themes.includes(theme)) {
        document.documentElement.dataset.theme = theme;
        return;
      }
    }
  } catch {}
  const choices = themes.filter(name => name !== previous);
  const theme = choices[Math.floor(Math.random() * choices.length)];
  document.documentElement.dataset.theme = theme;
  try { sessionStorage.setItem("pop-theme", theme); } catch {}
})();`;
