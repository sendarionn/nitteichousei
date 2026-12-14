import "server-only";
import { cookies } from "next/headers";
import { TOKEN_RE } from "./validate.ts";
import { newSecretToken } from "./tokens.ts";
import { RETENTION_DAYS } from "./retention.ts";

export async function voteToken() {
  const token = (await cookies()).get("nc_vote")?.value;
  return token && TOKEN_RE.test(token) ? token : "";
}

// Cookie の送信先をこのイベントの回答APIに限定する。
export async function setVoteToken(id: string, token = newSecretToken()) {
  (await cookies()).set("nc_vote", token, {
    path: `/api/events/${id}/responses`,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: RETENTION_DAYS * 86400,
  });
}
