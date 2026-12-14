import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TzNote } from "@/components/TzNote.tsx";
import { CopyField } from "@/components/CopyField.tsx";
import { VoteForm } from "@/components/VoteForm.tsx";
import { getPublicEvent } from "@/lib/events.ts";
import { appOrigin } from "@/lib/origin.ts";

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
            note="URLを知っている人は誰でも投票・集計の確認ができます"
          />
        </section>
        <VoteForm key={ev.id} ev={ev} origin={origin} />
      </div>
    </>
  );
}
