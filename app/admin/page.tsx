import type { Metadata } from "next";
import { AdminView } from "@/components/AdminView.tsx";

export const metadata: Metadata = { title: "主催者ページ - 日程調整", robots: { index: false, follow: false } };

// 主催者ページのURLは /admin#{管理トークン}。トークンはURLの # 以降に置き、サーバーへ送られるパスやアクセスログに残さない
export default function AdminPage() {
  return <AdminView />;
}
