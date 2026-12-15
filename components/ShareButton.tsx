"use client";

import { useEffect, useRef, useState } from "react";
import { CheckIcon, ShareIcon } from "./icons.tsx";

export function ShareButton({ url }: { url: string }) {
  const [result, setResult] = useState<"copied" | "failed" | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const sharing = useRef(false);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  async function share() {
    if (sharing.current) return;
    window.clearTimeout(timer.current);
    setResult(null);
    const data = { url };
    if (navigator.share && (!navigator.canShare || navigator.canShare(data))) {
      sharing.current = true;
      try {
        await navigator.share(data);
        return;
      } catch (error) {
        // 共有を取り消した場合はクリップボードを変更しない。
        if (error instanceof Error && error.name === "AbortError") return;
      } finally {
        sharing.current = false;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setResult("copied");
    } catch {
      setResult("failed");
    }
    timer.current = window.setTimeout(() => setResult(null), 2500);
  }

  return (
    <button type="button" className="secondary share-button" data-copy={result} onClick={share}>
      {result === "copied" ? <CheckIcon /> : <ShareIcon />}
      <span aria-live="polite">
        {result === "copied" ? "コピーしました" : result === "failed" ? "コピーできませんでした" : "日程調整を共有"}
      </span>
    </button>
  );
}
