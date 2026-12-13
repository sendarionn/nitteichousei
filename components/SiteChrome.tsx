"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

// ランディングページ（/）ではヘッダー・共通フッターを出さない
export function SiteHeader() {
  if (usePathname() === "/") return null;
  return (
    <header className="site-header">
      <Link href="/new">新しいイベントを作成</Link>
    </header>
  );
}

export function SiteFooter() {
  if (usePathname() === "/") return null;
  return (
    <footer className="site-footer">
      <Link href="/privacy">プライバシーと削除</Link>
    </footer>
  );
}
