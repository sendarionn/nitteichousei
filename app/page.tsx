import type { Metadata } from "next";
import Link from "next/link";
import { PopLogo } from "@/components/SiteChrome.tsx";
import { CreateForm } from "@/components/CreateForm.tsx";

export const metadata: Metadata = { title: "日程調整ツール" };

// アイコンは線のみのインラインSVG。色は文字色（currentColor）に従う
const iconProps = {
  viewBox: "0 0 24 24",
  width: 40,
  height: 40,
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.6,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
  focusable: false,
};

function CalendarAddIcon() {
  return (
    <PopLogo {...iconProps}>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M3 10h18M8 3v4M16 3v4M12 13v5M9.5 15.5h5" />
    </PopLogo>
  );
}

function LinkIcon() {
  return (
    <svg {...iconProps}>
      <path d="M10 14a4.5 4.5 0 0 0 6.4 0l3.2-3.2a4.5 4.5 0 0 0-6.4-6.4L11.8 5.8" />
      <path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3.2 3.2a4.5 4.5 0 0 0 6.4 6.4l1.4-1.4" />
    </svg>
  );
}

function CalendarCheckIcon() {
  return (
    <svg {...iconProps}>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M3 10h18M8 3v4M16 3v4M8.5 15.5l2.5 2.5 4.5-4.5" />
    </svg>
  );
}

function Arrow() {
  return (
    <svg className="steps-arrow" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable={false}>
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}

const STEPS = [
  { icon: <CalendarAddIcon />, label: "候補日時を選択" },
  { icon: <LinkIcon />, label: "共有・投票" },
  { icon: <CalendarCheckIcon />, label: "日時を確定" },
];

export default function LandingPage() {
  const contact = process.env.CONTACT_URL;
  return (
    <div className="landing">
      <h1>日程調整ツール</h1>
      <p className="landing-note">無料・登録不要</p>
      <ol className="steps">
        {STEPS.map((s, i) => (
          <li key={s.label}>
            {i > 0 && <Arrow />}
            <span className="step">
              {s.icon}
              <span>{s.label}</span>
            </span>
          </li>
        ))}
      </ol>
      <div className="landing-form">
        <CreateForm />
      </div>
      <footer className="landing-footer">
        <Link href="/privacy">プライバシーポリシー</Link>
        {contact && (
          <a href={contact} target="_blank" rel="noopener noreferrer">
            お問い合わせ
          </a>
        )}
      </footer>
    </div>
  );
}
