import "server-only";
import { headers } from "next/headers";
import { parseAppUrl } from "./app-url.ts";

// カレンダー登録・OAuth用の絶対URLの起点
// 本番では https の APP_URL を必須とし、リクエストヘッダー（Host 等）からは決めない
export async function appOrigin(): Promise<string> {
  const production = process.env.NODE_ENV === "production";
  const fixed = parseAppUrl(process.env.APP_URL, production);
  if (fixed) return fixed;
  // 開発時のみ: リクエストのホストから決める
  const h = await headers();
  const host = h.get("host") ?? "localhost:3000";
  return `http://${host}`;
}
