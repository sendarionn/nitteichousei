"use client";

import { useEffect, useState } from "react";

// 閲覧者のタイムゾーンがイベントと異なる場合だけ表示する
export function TzNote({ tz }: { tz: string }) {
  const [differs, setDiffers] = useState(false);
  useEffect(() => setDiffers(Intl.DateTimeFormat().resolvedOptions().timeZone !== tz), [tz]);
  return differs ? <p className="hint">時刻は {tz} で表示しています</p> : null;
}
