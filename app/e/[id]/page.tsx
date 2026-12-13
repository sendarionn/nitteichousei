import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CalendarLinks } from "@/components/CalendarLinks.tsx";
import { ResultsTable } from "@/components/ResultsTable.tsx";
import { TzNote } from "@/components/TzNote.tsx";
import { OwnResponseDelete } from "@/components/OwnResponseDelete.tsx";
import { VoteForm } from "@/components/VoteForm.tsx";
import { calendarLinks, confirmedSlot } from "@/lib/confirmed.ts";
import { getPublicEvent } from "@/lib/events.ts";
import { appOrigin } from "@/lib/origin.ts";
import { formatDuration, formatEventRangeLong } from "@/lib/time.ts";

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
      <p className="meta">所要時間 {ev.allDay ? "終日" : formatDuration(ev.durationMinutes)}</p>
      <TzNote tz={ev.timezone} />

      <div className="event-phases">
        {ev.status === "confirmed" && slot ? (
          <>
            <section className="phase-card confirmed">
              <h2 className="phase-title">開催日時（確定）</h2>
              <p className="confirmed-when">{formatEventRangeLong(new Date(slot.start), new Date(slot.end), ev.timezone, ev.allDay)}</p>
            </section>
            <CalendarLinks links={calendarLinks(ev, await appOrigin())} source="vote" />
            <section className="phase-card">
              <h2 className="phase-title">投票結果</h2>
              <ResultsTable ev={ev} />
              <OwnResponseDelete eventId={ev.id} />
            </section>
          </>
        ) : (
          <VoteForm ev={ev} />
        )}
      </div>
    </>
  );
}
