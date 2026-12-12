import { cookies } from "next/headers";
import { revoke, TOKEN_COOKIE } from "@/lib/google.ts";
import { json } from "@/lib/http.ts";

export async function POST() {
  const jar = await cookies();
  const token = jar.get(TOKEN_COOKIE)?.value;
  jar.delete(TOKEN_COOKIE);
  if (token) await revoke(token);
  return json({ ok: true });
}
