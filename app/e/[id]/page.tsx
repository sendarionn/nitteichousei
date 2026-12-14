import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CalendarLinks } from "@/components/CalendarLinks.tsx";
import { ResultsTable } from "@/components/ResultsTable.tsx";
import { TzNote } from "@/components/TzNote.tsx";
import { OwnResponseDelete } from "@/components/OwnResponseDelete.tsx";
import { CopyField } from "@/components/CopyField.tsx";
import { ReopenSchedule } from "@/components/Schedule.tsx";
import { VoteForm } from "@/components/VoteForm.tsx";
import { calendarLinks, confirmedSlot } from "@/lib/confirmed.ts";
import { getPublicEvent } from "@/lib/events.ts";
import { appOrigin } from "@/lib/origin.ts";
import { formatEventRangeLong } from "@/lib/time.ts";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const ev = await getPublicEvent((await params).id);
  return { title: ev ? `${ev.title} - 日程調整` : "日程調整", robots: { index: false, follow: false } };
}

export default async function EventPage({ params }: Props) {
  const ev = await getPublicEvent((await params).id);
  if (!ev) notFound();
  const origin = await appOrigin();
  const slot = confirmedSlot(ev);

  return (
    <>
      <header className="event-heading">
        <h1>{ev.title}</h1>
        <TzNote tz={ev.timezone} />
      </header>

      <div className="event-phases">
        <section className="phase-card">
          <h2 className="phase-title">共有URL</h2>
          <CopyField
            label="共有URL"
            value={`${origin}/e/${ev.id}`}
            note="URLを知っている人は誰でも投票・日程の確定・確定解除ができます"
          />
        </section>
        {ev.status === "confirmed" && slot ? (
          <>
            <section className="phase-card confirmed">
              <h2 className="phase-title">開催日時（確定）</h2>
              <p className="confirmed-when">{formatEventRangeLong(new Date(slot.start), new Date(slot.end), ev.timezone, ev.allDay)}</p>
            </section>
            <CalendarLinks links={calendarLinks(ev, origin)} source="vote" />
            <section className="phase-card">
              <h2 className="phase-title">投票結果</h2>
              <ResultsTable ev={ev} />
              <OwnResponseDelete eventId={ev.id} version={ev.version} />
            </section>
            <ReopenSchedule key={ev.version} ev={ev} />
          </>
        ) : (
          <VoteForm key={`${ev.id}:${ev.version}`} ev={ev} />
        )}
      </div>
    </>
  );
}
