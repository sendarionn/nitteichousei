"use client";

import { useId, useState } from "react";
import type { GoogleApi } from "./google.ts";

const SCOPE_NOTE = "予定の詳細は取得せず、空き状況のみを取得します。";

// カレンダー直上の連携UI。ボタンで連携先の選択肢を開閉する
// Google OAuth が未設定なら何も表示しない（連携なしで全操作を利用できる）
export function GoogleBar({ google, beforeLeave }: { google: GoogleApi; beforeLeave?: () => void }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  if (google.status === "loading" || google.status === "unconfigured") {
    return google.notice ? <p className="notice">{google.notice}</p> : null;
  }
  if (google.status === "connected") {
    return (
      <div className="google-bar">
        <div className="google-state">
          <span>Googleカレンダーの予定を表示中（本人のみ）</span>
          <button type="button" className="link" onClick={google.disconnect}>
            連携を解除
          </button>
        </div>
        <p className="hint google-scope">{SCOPE_NOTE}</p>
        {google.notice && <p className="notice">{google.notice}</p>}
      </div>
    );
  }
  return (
    <div className="google-bar">
      <button
        type="button"
        className="primary connect-toggle"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
      >
        自分のカレンダーから空き時間を抽出
      </button>
      {open && (
        <div id={panelId} className="connect-options" role="group" aria-label="連携先">
          <button type="button" className="secondary" onClick={() => google.connect(beforeLeave)}>
            Googleカレンダー
          </button>
          <button type="button" className="secondary" disabled>
            Outlook（未対応）
          </button>
        </div>
      )}
      <p className="hint google-scope">{SCOPE_NOTE}</p>
      {google.notice && <p className="notice">{google.notice}</p>}
    </div>
  );
}
