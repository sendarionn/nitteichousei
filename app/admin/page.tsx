import type { Metadata } from "next";
import { AdminView } from "@/components/AdminView.tsx";

export const metadata: Metadata = { title: "管理 - 日程調整", robots: { index: false, follow: false } };

// 管理URLは /admin#{管理トークン}。トークンはURLの # 以降に置き、サーバーへ送られるパスやアクセスログに残さない
export default function AdminPage() {
  return <AdminView />;
}
