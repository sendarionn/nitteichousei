import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { OpsDashboard } from "@/components/OpsDashboard.tsx";
import { OpsLogin } from "@/components/OpsLogin.tsx";
import { isOpsSession, opsConfigured } from "@/lib/ops-auth.ts";

export const metadata: Metadata = { title: "運営ダッシュボード", robots: { index: false, follow: false } };

// 運営者専用。OPS_PASSWORD が未設定なら存在しないものとして扱う
export default async function OpsPage() {
  if (!opsConfigured()) notFound();
  return (await isOpsSession()) ? <OpsDashboard /> : <OpsLogin />;
}
