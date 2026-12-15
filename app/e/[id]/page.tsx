import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TzNote } from "@/components/TzNote.tsx";
import { NewEventLink } from "@/components/SiteChrome.tsx";
import { ShareButton } from "@/components/ShareButton.tsx";
import { VoteForm } from "@/components/VoteForm.tsx";
import { getPublicEvent } from "@/lib/events.ts";
import { appOrigin } from "@/lib/origin.ts";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const ev = await getPublicEvent((await params).id);
  return {
    title: ev ? `${ev.title} - 日程調整` : "日程調整",
    robots: { index: false, follow: false },
    openGraph: ev ? { title: ev.title, siteName: "日程調整", type: "website" } : undefined,
    twitter: ev ? { card: "summary", title: ev.title } : undefined,
  };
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
        <VoteForm key={ev.id} ev={ev} origin={origin} />
      </div>
      <div className="event-actions">
        <ShareButton url={`${origin}/e/${ev.id}`} />
        <NewEventLink />
      </div>
    </>
  );
}
