import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AdminPanel } from "@/components/AdminPanel.tsx";
import { CalendarLinks } from "@/components/CalendarLinks.tsx";
import { CopyField } from "@/components/CopyField.tsx";
import { ResultsTable } from "@/components/ResultsTable.tsx";
import { TzNote } from "@/components/TzNote.tsx";
import { calendarLinks, confirmedSlot } from "@/lib/confirmed.ts";
import { getEventByAdminToken } from "@/lib/events.ts";
import { appOrigin } from "@/lib/origin.ts";
import { formatDuration, formatRangeLong } from "@/lib/time.ts";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "管理 - 日程調整", robots: { index: false } };

type Props = { params: Promise<{ token: string }>; searchParams: Promise<{ created?: string }> };

export default async function AdminPage({ params, searchParams }: Props) {
  const { token } = await params;
  const ev = await getEventByAdminToken(token);
  if (!ev) notFound();
  const created = (await searchParams).created === "1";
  const origin = await appOrigin();
  const slot = confirmedSlot(ev);

  return (
    <>
      <p className="eyebrow">主催者用管理ページ</p>
      <h1>{ev.title}</h1>
      {ev.description && <p className="description">{ev.description}</p>}
      <p className="meta">
        所要時間 {formatDuration(ev.durationMinutes)} ・ 回答 {ev.participants.length}人
      </p>
      <TzNote tz={ev.timezone} />

      {created && <p className="done">投票ページを作成しました</p>}
      <section>
        <CopyField label="投票URL（参加者に共有）" value={`${origin}/e/${ev.id}`} />
        <CopyField
          label="管理URL（主催者のみ）"
          value={`${origin}/a/${token}`}
          note="再表示できないため、ブックマークするか控えてください。知っている人は誰でも日程を確定できます"
        />
      </section>

      {ev.status === "confirmed" && slot ? (
        <>
          <section className="confirmed">
            <p className="label">開催日時（確定）</p>
            <p className="confirmed-when">{formatRangeLong(new Date(slot.start), new Date(slot.end), ev.timezone)}</p>
            <p className="muted">投票の受付を終了しました ・ 通知対象 {ev.emailCount}人</p>
          </section>
          <CalendarLinks links={calendarLinks(ev, origin)} />
          <section>
            <h2>投票結果</h2>
            <ResultsTable ev={ev} />
          </section>
        </>
      ) : (
        <>
          <section>
            <h2>投票結果</h2>
            <ResultsTable ev={ev} />
          </section>
          <AdminPanel ev={ev} token={token} />
        </>
      )}
    </>
  );
}
