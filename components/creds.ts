"use client";

export const ANONYMOUS = "匿名";

export type OwnResponse = {
  participantId: string;
  revision: number;
  name: string;
  answered: boolean;
  available: string[];
};

// 初期Cookieの発行をタブ間で直列化する。旧編集URLは読み込まない。
export async function restoreVote(eventId: string, version: number): Promise<OwnResponse> {
  if (location.hash.startsWith("#edit=")) history.replaceState(history.state, "", location.pathname + location.search);
  const key = `nc:p:${eventId}`;
  const endpoint = `/api/events/${eventId}/responses`;
  const restore = async (): Promise<OwnResponse> => {
    let legacy: string | undefined;
    try {
      legacy = JSON.parse(localStorage.getItem(key) ?? "null")?.token;
    } catch { /* ストレージを使えない場合もCookieで続行する */ }
    const read = async (old?: string) => {
      const headers = new Headers({ "x-vote-session": "1" });
      if (old && /^[0-9A-Za-z]{32}$/.test(old)) headers.set("x-legacy-edit-token", old);
      const res = await fetch(endpoint, { headers, cache: "no-store" });
      if (!res.ok) throw new Error("回答を取得できませんでした");
      return (await res.json()).own as OwnResponse | null;
    };
    const own = await read(legacy);
    if (legacy && own && (await read())?.participantId === own.participantId) {
      try { localStorage.removeItem(key); } catch { /* Cookieを優先 */ }
    }
    if (own?.answered) return own;

    // GETやリンクのプレビューでは登録しない。旧形式の名前のみの回答も初回表示で全候補不参加にする。
    const res = await fetch(own ? `${endpoint}/${own.participantId}` : endpoint, {
      method: own ? "PUT" : "POST",
      headers: {
        "Content-Type": "application/json",
        "x-event-version": String(version),
        "x-response-revision": String(own?.revision ?? 0),
      },
      body: JSON.stringify({ name: own?.name ?? ANONYMOUS, available: [] }),
    });
    if (res.status === 409) {
      const latest = await read();
      if (latest?.answered) return latest;
    }
    if (!res.ok) {
      const message = (await res.json().catch(() => null))?.error;
      throw new Error(res.status === 403 ? "Cookieを有効にして再読み込みしてください" : message || "回答を保存できませんでした");
    }
    const data = await res.json();
    return {
      participantId: own?.participantId ?? data.participantId,
      revision: data.revision,
      name: own?.name ?? ANONYMOUS,
      available: [],
      answered: true,
    };
  };
  return navigator.locks ? navigator.locks.request(key, restore) : restore();
}
