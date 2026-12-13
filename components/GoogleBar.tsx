"use client";

import type { GoogleApi } from "./google.ts";

// カレンダー内の連携UI。ボタンからそのままGoogleの認証へ進む
// Google OAuth が未設定なら何も表示しない（連携なしで全操作を利用できる）
export function GoogleBar({ google, beforeLeave }: { google: GoogleApi; beforeLeave?: () => void }) {
  if (google.status === "loading" || google.status === "unconfigured") {
    return google.notice ? <p className="notice">{google.notice}</p> : null;
  }
  return (
    <div className="google-bar">
      {google.status === "connected" ? (
        <div className="google-state">
          <span>Googleカレンダーの予定を表示中（本人のみ）</span>
          <button type="button" className="secondary connect-button disconnect-button" onClick={google.disconnect}>
            Googleカレンダーとの連携を解除
          </button>
        </div>
      ) : (
        <button type="button" className="primary connect-button" onClick={() => google.connect(beforeLeave)}>
          Googleカレンダーから空き時間を抽出
        </button>
      )}
      {google.notice && <p className="notice">{google.notice}</p>}
    </div>
  );
}
