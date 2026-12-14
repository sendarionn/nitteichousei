"use client";

import { useEffect, useState } from "react";

// 旧リンクのフラグメントを共有URLに変換するだけで、権限は付与しない。
export default function LegacyRedirect() {
  const [message, setMessage] = useState("日程調整ページに移動しています…");
  useEffect(() => {
    const token = location.hash.slice(1);
    if (!/^[0-9A-Za-z]{32}$/.test(token)) return setMessage("イベントが見つかりません");
    const controller = new AbortController();
    fetch("/api/admin", { headers: { "x-admin-token": token }, signal: controller.signal })
      .then(async (r) => {
        if (r.status === 404) return setMessage("イベントが見つかりません");
        if (!r.ok) throw new Error();
        const { id } = await r.json();
        if (!controller.signal.aborted) location.replace(`/e/${id}`);
      })
      .catch(() => {
        if (!controller.signal.aborted) setMessage("移動できませんでした。しばらく待って再読み込みしてください");
      });
    return () => controller.abort();
  }, []);
  return <p role="status">{message}</p>;
}
