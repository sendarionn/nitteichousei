import "server-only";
import { calendarLinks, confirmedSlot } from "./confirmed.ts";
import { emailEnabled, sendMail } from "./mail.ts";
import { formatRangeLong } from "./time.ts";
import type { PublicEvent } from "./types.ts";

export function confirmationMail(ev: PublicEvent, origin: string, name: string) {
  const slot = confirmedSlot(ev)!;
  const when = formatRangeLong(new Date(slot.start), new Date(slot.end), ev.timezone);
  const lines = [
    `${name} さん`,
    "",
    `「${ev.title}」の日程が確定しました`,
    "",
    `日時: ${when}（${ev.timezone}）`,
    `詳細: ${origin}/e/${ev.id}`,
    "",
    "カレンダーに登録:",
    ...calendarLinks(ev, origin)
      .filter((l) => l.label !== "その他（ICSファイル）")
      .map((l) => `- ${l.label === "Appleカレンダー" ? "Appleカレンダー・その他（ICSファイル）" : l.label}: ${l.href}`),
  ];
  return { subject: `【日程確定】${ev.title}`, text: lines.join("\n") };
}

export async function notifyConfirmed(ev: PublicEvent, origin: string, recipients: { name: string; email: string }[]) {
  if (!emailEnabled()) return { total: 0, failed: 0 };
  const results = await Promise.all(
    recipients.map((r) => {
      const m = confirmationMail(ev, origin, r.name);
      return sendMail({ to: r.email, ...m });
    }),
  );
  return { total: results.length, failed: results.filter((r) => r === "failed").length };
}
