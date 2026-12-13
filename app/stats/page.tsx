import type { Metadata } from "next";
import { StatsDashboard } from "@/components/StatsDashboard.tsx";

export const metadata: Metadata = { title: "利用統計 - 日程調整", robots: { index: false, follow: false } };

// 匿名の利用統計（公開・閲覧専用）。一般のページからはリンクしない
export default function StatsPage() {
  return <StatsDashboard />;
}
