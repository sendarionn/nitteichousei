import type { Metadata, Viewport } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = { title: "日程調整" };
export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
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
