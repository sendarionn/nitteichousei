import type { CalendarLinks as Links } from "@/lib/confirmed.ts";

export function CalendarLinks({ links }: { links: Links }) {
  return (
    <div>
      <h2>カレンダーに登録</h2>
      <ul className="cal-links">
        {links.map((l) => (
          <li key={l.label}>
            <a href={l.href} {...(l.download ? { download: "" } : { target: "_blank", rel: "noopener noreferrer" })}>
              {l.label}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
