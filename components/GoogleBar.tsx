"use client";

import type { GoogleApi } from "./google.ts";

// 連携ボタンと状態表示。Google OAuth が未設定なら何も表示しない
export function GoogleBar({ google, label, beforeLeave }: { google: GoogleApi; label: string; beforeLeave?: () => void }) {
  if (google.status === "loading" || google.status === "unconfigured") {
    return google.notice ? <p className="notice">{google.notice}</p> : null;
  }
  return (
    <div className="google-bar">
      {google.status === "connected" ? (
        <>
          <span>Googleカレンダーの予定を表示中（本人のみ）</span>
          <button type="button" className="link" onClick={google.disconnect}>
            連携を解除
          </button>
        </>
      ) : (
        <button type="button" className="secondary" onClick={() => google.connect(beforeLeave)}>
          {label}
        </button>
      )}
      {google.notice && <p className="notice">{google.notice}</p>}
    </div>
  );
}
