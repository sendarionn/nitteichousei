import type { Metadata, Viewport } from "next";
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
  // 利用状況のカウンター（proxy で数えたページ閲覧を含む）の定期書き込みを始める
  ensureMetricsFlush();
  return (
    <html lang="ja">
      <body>
        <SiteHeader />
        <main>{children}</main>
        <SiteFooter />
      </body>
    </html>
  );
}
