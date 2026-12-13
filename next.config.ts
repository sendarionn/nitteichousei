import type { NextConfig } from "next";

const noStore = { key: "Cache-Control", value: "private, no-store, max-age=0" };
const noIndex = { key: "X-Robots-Tag", value: "noindex, nofollow" };

const nextConfig: NextConfig = {
  serverExternalPackages: ["@electric-sql/pglite"],
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          // URLに含まれるトークンが外部サイトへ漏れないようにする
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
        ],
      },
      // 投票者ページ・主催者ページとAPIは個人データを含むため、共有キャッシュと検索エンジンへの登録を防ぐ
      { source: "/e/:path*", headers: [noStore, noIndex] },
      { source: "/api/:path*", headers: [noStore, noIndex] },
      // 主催者ページは外部へのリファラー送信を一切しない
      { source: "/admin", headers: [noStore, noIndex, { key: "Referrer-Policy", value: "no-referrer" }] },
      { source: "/a/:path*", headers: [noStore, noIndex, { key: "Referrer-Policy", value: "no-referrer" }] },
      // 公開統計ページ。検索エンジンへの登録を防ぐ（サイトマップは作成しない）。集計はサーバー側でキャッシュする
      { source: "/stats", headers: [noStore, noIndex] },
    ];
  },
};

export default nextConfig;
