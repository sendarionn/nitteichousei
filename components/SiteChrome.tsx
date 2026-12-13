"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { HomeIcon } from "./icons.tsx";

// トップ兼作成ページ（/）ではヘッダーを出さない
export function SiteHeader() {
  const path = usePathname();
  if (path === "/") return null;
  return (
    <header className="site-header">
      <Link href="/" className="home-link">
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

// fill-mode: both で終了後も同じアニメーションを再利用する。
export function PopLogo(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      {...props}
      className="pop-logo"
      onClick={(event) => {
        for (const animation of event.currentTarget.getAnimations()) {
          animation.currentTime = 0;
          animation.play();
        }
      }}
    />
  );
}
