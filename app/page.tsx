import type { Metadata } from "next";
import Link from "next/link";
import { googleConfigured } from "@/lib/google.ts";
import { appOrigin } from "@/lib/origin.ts";
import { CreateForm } from "@/components/CreateForm.tsx";

export const metadata: Metadata = { title: "日程調整ツール" };

export default async function LandingPage() {
  const contact = process.env.CONTACT_URL;
  return (
    <div className="landing">
      <h1>日程調整ツール</h1>
      <div className="landing-form">
        <CreateForm origin={await appOrigin()} googleEnabled={googleConfigured()} />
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
