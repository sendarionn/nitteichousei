<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

# 開発規則

Claude Code・Codex など、このリポジトリで作業するすべてのエージェントに共通する規則。

## 着手前

- `DESIGN.md`（仕様・設計の正本）と、関連するコード・テストを確認する
- 必要に応じて `README.md`（利用・起動方法）と `HISTORY.md`（変更経緯）を参照する
- 仕様と実装が一致しない箇所を見つけた場合は明示する

## 変更の範囲

- 既存の未コミット変更を尊重し、依頼範囲外の変更を行わない
- 必要最小限の実装とし、既存部品・標準機能の活用を優先する

## 製品方針

- アカウント登録不要で簡潔な日程調整という方針を維持する
- PC・スマートフォンの双方で主要操作を完了できるようにする
  - クリック・タップ、スクロール、期間移動、選択・保存状態を考慮する
  - マウス専用の操作を必須にしない
  - カレンダーは既存の `components/WeekCalendar.tsx` を活用する
- `DESIGN.md` に定める以下の仕様を維持する。仕様を変更する依頼がある場合はその指示を優先する
  - タイムゾーンの扱い
  - 参加・不参加の2値
  - 未回答と全候補不参加の区別
  - 旧データとの互換性

## データ

- PostgreSQL・PGlite の双方との互換性を考慮する
- スキーマ変更時は既存DBへの適用方法を検討する。データ消去を安易な回避策にしない

## セキュリティ

- サーバー側の入力・権限検証と、確定・回答更新の競合防止を維持する
- 管理トークン・編集トークン、メールアドレス、Google認証情報を不用意に公開・記録しない
- 開発用のメールログに実データを使わない
- Google連携・メール送信が未設定または失敗しても、基本的な日程調整を不必要に妨げない

## 検証

- コード変更時は原則 `npm run typecheck` と `npm test` を実行する
- ビルド・実行環境に関わる変更では `npm run build` も確認する
- 主要な処理やAPIの変更では、必要に応じて `npm run e2e` を実行する
  - 検証用のDB・メール設定を使い、本番データや実際のメール送信に影響を与えない
- UI変更時はPC幅・スマートフォン幅で関連する操作を確認する
- テストの規模は変更のリスクに応じて調整し、実施しなかった検証とその理由を報告する
- 文書のみの変更では、コードのテストを必須としない

## 文書の更新

- 仕様・設計を変更したら `DESIGN.md` の該当箇所を更新する
- 機能変更、不具合修正、開発基盤の変更など後から参照する価値のある変更は、`HISTORY.md` の先頭に日付と概要を記録する。未実装の案は記録しない
- `README.md` は、明示的な依頼がある場合か、利用・起動方法などの変更で既存の記述が不正確になる場合のみ更新する
- 共通の開発規則はこの `AGENTS.md` に集約する
