import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CalendarLinks } from "@/components/CalendarLinks.tsx";
import { ResultsTable } from "@/components/ResultsTable.tsx";
import { TzNote } from "@/components/TzNote.tsx";
import { OwnResponseDelete } from "@/components/OwnResponseDelete.tsx";
import { VoteForm } from "@/components/VoteForm.tsx";
import { calendarLinks, confirmedSlot } from "@/lib/confirmed.ts";
import { getPublicEvent } from "@/lib/events.ts";
import { emailEnabled } from "@/lib/mail.ts";
import { appOrigin } from "@/lib/origin.ts";
import { formatDuration, formatRangeLong } from "@/lib/time.ts";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const ev = await getPublicEvent((await params).id);
  return { title: ev ? `${ev.title} - 日程調整` : "日程調整", robots: { index: false, follow: false } };
}

export default async function EventPage({ params }: Props) {
  const ev = await getPublicEvent((await params).id);
  if (!ev) notFound();
  const slot = confirmedSlot(ev);

  return (
    <>
      <h1>{ev.title}</h1>
      {ev.description && <p className="description">{ev.description}</p>}
      <p className="meta">所要時間 {formatDuration(ev.durationMinutes)}</p>
      <TzNote tz={ev.timezone} />

      {ev.status === "confirmed" && slot ? (
        <>
          <section className="confirmed">
            <p className="label">開催日時（確定）</p>
            <p className="confirmed-when">{formatRangeLong(new Date(slot.start), new Date(slot.end), ev.timezone)}</p>
          </section>
          <CalendarLinks links={calendarLinks(ev, await appOrigin())} />
          <section>
            <h2>投票結果</h2>
            <p className="muted">投票は締め切られました</p>
            <ResultsTable ev={ev} />
            <OwnResponseDelete eventId={ev.id} />
          </section>
        </>
      ) : (
        <>
          <VoteForm ev={ev} mailEnabled={emailEnabled()} />
          <section>
            <h2>投票状況</h2>
            <ResultsTable ev={ev} />
          </section>
        </>
      )}
    </>
  );
}
