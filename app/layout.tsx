import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import { SiteFooter, SiteHeader } from "@/components/SiteChrome.tsx";
import { ThemeCompare } from "@/components/ThemeCompare.tsx";
import "./globals.css";
import "./theme-palettes.css";

export const metadata: Metadata = { title: "日程調整" };
// 端末のライト・ダーク設定に追従する。配色は globals.css の prefers-color-scheme で切り替える
export const viewport: Viewport = { width: "device-width", initialScale: 1, colorScheme: "light dark" };

// CSP の nonce をリクエストごとに付けるため、全ページを動的に描画する（proxy.ts）
export default async function RootLayout({ children }: { children: React.ReactNode }) {
  await connection();
  return (
    <html lang="ja">
      <body>
        <SiteHeader />
        <main>{children}</main>
        <SiteFooter />
        <ThemeCompare enabled={process.env.NODE_ENV !== "production" || process.env.COLOR_COMPARE_UI === "1"} />
      </body>
    </html>
  );
}
