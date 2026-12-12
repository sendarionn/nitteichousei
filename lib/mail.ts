import "server-only";

export type Mail = { to: string; subject: string; text: string };

export function mailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY && process.env.MAIL_FROM);
}

// RESEND_API_KEY と MAIL_FROM があれば Resend で送信し、なければサーバーログに出力する
export async function sendMail(mail: Mail): Promise<"sent" | "logged" | "failed"> {
  if (!mailConfigured()) {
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
      console.error(`[mail] send failed status=${res.status}`);
      return "failed";
    }
    return "sent";
  } catch (e) {
    console.error("[mail] send failed", e);
    return "failed";
  }
}
