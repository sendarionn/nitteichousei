import { DbUnavailableError } from "./db-errors.ts";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

// 本番のDB接続はTLSでサーバー証明書とホスト名を検証する（sslmode=verify-full）
// - require 等は現在の pg では verify-full と同じだが、次のメジャー版で検証が弱くなるため明示する
// - disable・no-verify・libpq互換モードは拒否する（ローカルホストへの検証用接続を除く）
export function secureDbUrl(url: URL, production: boolean): URL {
  if (!production || LOCAL_HOSTS.has(url.hostname)) return url;
  const mode = url.searchParams.get("sslmode");
  if (mode === "disable" || mode === "no-verify" || url.searchParams.get("uselibpqcompat") === "true") {
    throw new DbUnavailableError("insecure DATABASE_URL");
  }
  const out = new URL(url);
  out.searchParams.set("sslmode", "verify-full");
  return out;
}
