"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { HomeIcon } from "./icons.tsx";

// ランディングページ（/）ではヘッダー・共通フッターを出さない。作成画面では見出しと重なるためヘッダーを出さない
export function SiteHeader() {
  const path = usePathname();
  if (path === "/" || path === "/new") return null;
  return (
    <header className="site-header">
      <Link href="/new" className="home-link">
        <HomeIcon />
        新しいイベントを作成
      </Link>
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
