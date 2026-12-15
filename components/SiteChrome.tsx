"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { AdPlaceholder } from "./AdPlaceholder.tsx";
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
  const eventPage = path.startsWith("/e/");
  return (
    <>
      {path !== "/" && (
        <footer className="site-footer">
          {!eventPage && <NewEventLink />}
          <Link href="/privacy">プライバシーポリシー</Link>
        </footer>
      )}
      {(path === "/" || eventPage) && <AdPlaceholder />}
    </>
  );
}
