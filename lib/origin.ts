import "server-only";
import { headers } from "next/headers";

// カレンダー登録・OAuth用の絶対URLの起点
export async function appOrigin(): Promise<string> {
  const env = process.env.APP_URL;
  if (env) return env.replace(/\/$/, "");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  return `${proto}://${host}`;
}
