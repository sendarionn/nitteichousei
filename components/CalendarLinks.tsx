import type { CalendarLinks as Links } from "@/lib/confirmed.ts";

const attrs = (l: Links[number]) => (l.download ? { download: "" } : { target: "_blank", rel: "noopener noreferrer" });

export function CalendarLinks({ links }: { links: Links }) {
  const main = links.filter((l) => l.primary);
  const rest = links.filter((l) => !l.primary);
  return (
    <div>
      <h2>カレンダーに登録</h2>
      {main.map((l) => (
        <a key={l.label} className="primary cal-add" href={l.href} {...attrs(l)}>
          {l.label}
        </a>
      ))}
      <ul className="cal-links">
        {rest.map((l) => (
          <li key={l.label}>
            <a href={l.href} {...attrs(l)}>
              {l.label}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
