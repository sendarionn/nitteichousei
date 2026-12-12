import "server-only";

export type Mail = { to: string; subject: string; text: string };

export function mailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY && process.env.MAIL_FROM);
}

// メールアドレスの受付と確定通知を行うか
// 送信設定がある場合、または開発環境（本文をサーバーログに出力して確認する）の場合のみ有効
// 本番で送信設定がない場合は、メールアドレスを保存せず、送信もログ出力もしない
export function emailEnabled(): boolean {
  return mailConfigured() || process.env.NODE_ENV !== "production";
}

export async function sendMail(mail: Mail): Promise<"sent" | "logged" | "failed" | "disabled"> {
  if (!mailConfigured()) {
    if (process.env.NODE_ENV === "production") return "disabled";
    console.log(`[mail:dev] to=${mail.to}\nsubject: ${mail.subject}\n${mail.text}\n[/mail:dev]`);
    return "logged";
  }
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: process.env.MAIL_FROM, to: [mail.to], subject: mail.subject, text: mail.text }),
    });
    if (!res.ok) {
      console.error(`[mail] send failed status=${res.status}`); // 宛先・本文は出力しない
      return "failed";
    }
    return "sent";
  } catch (e) {
    console.error(`[mail] send failed: ${(e as Error).name}`);
    return "failed";
  }
}
