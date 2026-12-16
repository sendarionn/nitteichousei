"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { PlusCircleIcon } from "./icons.tsx";

export function NewEventLink() {
  return (
    <Link href="/" className="home-link">
      <PlusCircleIcon />
      新しい日程調整を作成
    </Link>
  );
}

export function SiteFooter() {
  const path = usePathname();
  if (path === "/") return null;
  return (
    <footer className="site-footer">
      {!path.startsWith("/e/") && <NewEventLink />}
      <Link href="/privacy">プライバシーポリシー</Link>
    </footer>
  );
}
