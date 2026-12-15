"use client";

import { useEffect, useRef, useState } from "react";
import { shareUrl, takeCreatedShare } from "./share.ts";
import { CheckIcon, ShareIcon } from "./icons.tsx";

export function ShareButton({ url }: { url: string }) {
  const [result, setResult] = useState<"copied" | "failed" | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const sharing = useRef(false);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const modal = dialog.current;
    takeCreatedShare(url)?.then((outcome) => {
      if (outcome === "unavailable" && modal?.isConnected) modal.showModal();
    });
  }, [url]);

  async function share() {
    if (sharing.current) return;
    window.clearTimeout(timer.current);
    setResult(null);
    sharing.current = true;
    const outcome = await shareUrl(url);
    sharing.current = false;
    if (outcome !== "unavailable") {
      dialog.current?.close();
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      setResult("copied");
    } catch {
      setResult("failed");
    }
    timer.current = window.setTimeout(() => setResult(null), 2500);
  }

  const button = (
    <button type="button" className="secondary share-button" data-copy={result} onClick={share}>
      {result === "copied" ? <CheckIcon /> : <ShareIcon />}
      <span aria-live="polite">
        {result === "copied" ? "コピーしました" : result === "failed" ? "コピーできませんでした" : "日程調整を共有"}
      </span>
    </button>
  );

  return (
    <>
      {button}
      <dialog ref={dialog} className="share-dialog" aria-labelledby="share-heading">
        <h2 id="share-heading">日程調整を作成しました</h2>
        {button}
        <form method="dialog">
          <button className="link">閉じる</button>
        </form>
      </dialog>
    </>
  );
}
