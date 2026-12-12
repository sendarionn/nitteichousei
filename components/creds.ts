"use client";

export type Creds = { participantId: string; token: string };

const key = (eventId: string) => `nc:p:${eventId}`;

export function loadCreds(eventId: string): Creds | null {
  try {
    const raw = localStorage.getItem(key(eventId));
    return raw ? (JSON.parse(raw) as Creds) : null;
  } catch {
    return null;
  }
}

export function saveCreds(eventId: string, c: Creds) {
  localStorage.setItem(key(eventId), JSON.stringify(c));
}

export function clearCreds(eventId: string) {
  localStorage.removeItem(key(eventId));
}

export function editUrl(eventId: string, c: Creds) {
  return `${window.location.origin}/e/${eventId}#edit=${c.participantId}.${c.token}`;
}

// 編集用URL（#edit=参加者ID.トークン）から取り出し、URLからは消す
export function takeCredsFromHash(): Creds | null {
  const m = window.location.hash.match(/^#edit=([0-9A-Za-z]+)\.([0-9A-Za-z]+)$/);
  if (!m) return null;
  window.history.replaceState(null, "", window.location.pathname + window.location.search);
  return { participantId: m[1], token: m[2] };
}
