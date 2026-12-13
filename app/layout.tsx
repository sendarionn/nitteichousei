import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { connection } from "next/server";
import "./globals.css";

export const metadata: Metadata = { title: "日程調整" };
export const viewport: Viewport = { width: "device-width", initialScale: 1 };

// CSP の nonce をリクエストごとに付けるため、全ページを動的に描画する（proxy.ts）
export default async function RootLayout({ children }: { children: React.ReactNode }) {
  await connection();
  return (
    <html lang="ja">
      <body>
        <header className="site-header">
          <Link href="/">新しいイベントを作成</Link>
        </header>
        <main>{children}</main>
        <footer className="site-footer">
          <Link href="/privacy">プライバシーと削除</Link>
        </footer>
      </body>
    </html>
  );
}
