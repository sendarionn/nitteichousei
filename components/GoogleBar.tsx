"use client";

import type { GoogleApi } from "./google.ts";

const SCOPE_NOTE = "予定の詳細は取得せず、空き状況のみを取得します。";

// カレンダー直上の連携UI。ボタンからそのままGoogleの認証へ進む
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
          <button type="button" className="link" onClick={google.disconnect}>
            連携を解除
          </button>
        </div>
      ) : (
        <button type="button" className="primary connect-button" onClick={() => google.connect(beforeLeave)}>
          自分のGoogleカレンダーから空き時間を抽出
        </button>
      )}
      <p className="hint google-scope">{SCOPE_NOTE}</p>
      {google.notice && <p className="notice">{google.notice}</p>}
    </div>
  );
}
