"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { HomeIcon } from "./icons.tsx";

export function SiteFooter() {
  if (usePathname() === "/") return null;
  return (
    <footer className="site-footer">
      <Link href="/" className="home-link">
        <HomeIcon />
        新しいイベントを作成
      </Link>
      <Link href="/privacy">プライバシーポリシー</Link>
    </footer>
  );
}
