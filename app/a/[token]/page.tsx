import { redirect } from "next/navigation";

// 旧形式の主催者ページのURL（/a/{トークン}）を新形式（/admin#{トークン}）へ転送する
export default async function LegacyAdminPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  redirect(/^[0-9A-Za-z]{32}$/.test(token) ? `/admin#${token}` : "/admin");
}
