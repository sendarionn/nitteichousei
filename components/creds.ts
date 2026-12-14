"use client";

export type OwnResponse = {
  participantId: string;
  revision: number;
  name: string;
  answered: boolean;
  available: string[];
};

// 初期Cookieの発行をタブ間で直列化する。旧編集URLは読み込まない。
export async function restoreVote(eventId: string): Promise<OwnResponse | null> {
  if (location.hash.startsWith("#edit=")) history.replaceState(history.state, "", location.pathname + location.search);
  const key = `nc:p:${eventId}`;
  const restore = async () => {
    let legacy: string | undefined;
    try {
      legacy = JSON.parse(localStorage.getItem(key) ?? "null")?.token;
    } catch { /* ストレージを使えない場合もCookieで続行する */ }
    const read = async (old?: string) => {
      const headers = new Headers({ "x-vote-session": "1" });
      if (old && /^[0-9A-Za-z]{32}$/.test(old)) headers.set("x-legacy-edit-token", old);
      const res = await fetch(`/api/events/${eventId}/responses`, { headers, cache: "no-store" });
      if (!res.ok) throw new Error("回答を取得できませんでした");
      return (await res.json()).own as OwnResponse | null;
    };
    const own = await read(legacy);
    if (legacy && own && (await read())?.participantId === own.participantId) {
      try { localStorage.removeItem(key); } catch { /* Cookieを優先 */ }
    }
    return own;
  };
  return navigator.locks ? navigator.locks.request(key, restore) : restore();
}
