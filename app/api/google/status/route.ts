import { cookies } from "next/headers";
import { googleConfigured, TOKEN_COOKIE } from "@/lib/google.ts";
import { json } from "@/lib/http.ts";

export async function GET() {
  const connected = googleConfigured() && Boolean((await cookies()).get(TOKEN_COOKIE)?.value);
  return json({ configured: googleConfigured(), connected });
}
