import type { Metadata } from "next";
import { emailEnabled } from "@/lib/mail.ts";
import { RETENTION_DAYS } from "@/lib/retention.ts";

export const metadata: Metadata = { title: "プライバシーと削除 - 日程調整" };
export const dynamic = "force-dynamic";

export default function PrivacyPage() {
  const contact = process.env.CONTACT_URL;
  const mail = emailEnabled();
  return (
    <>
      <h1>プライバシーと削除</h1>

      <section>
        <h2>保存する情報</h2>
        <ul>
          <li>イベント名・説明・所要時間・候補日時・タイムゾーン</li>
          <li>参加者が入力した名前と、各候補日時への参加・不参加</li>
          {mail && <li>日程確定の通知を希望した参加者のメールアドレス（他の参加者や主催者には表示しません）</li>}
          <li>管理用・編集用のトークン（ハッシュ化した値のみ）</li>
        </ul>
        <p>アカウント登録はなく、広告や第三者の分析ツールは使用していません</p>
      </section>

      <section>
        <h2>ブラウザに保存する情報</h2>
        <ul>
          <li>回答を編集するためのトークン（このブラウザの localStorage）</li>
          <li>Googleカレンダーと連携した場合のみ、空き時間を取得するための一時的な認証情報（Cookie、有効期限まで）</li>
        </ul>
      </section>

      <section>
        <h2>Googleカレンダー連携</h2>
        <p>
          連携した場合、予定のある時間帯のみを取得し、本人の画面にだけ表示します。予定の名称や説明は取得せず、取得した時間帯は保存しません
        </p>
      </section>

      <section>
        <h2>保存期間</h2>
        <p>
          最終候補日（日程確定後は開催日）から{RETENTION_DAYS}日を過ぎたイベントは、候補日時・参加者の名前と回答を含めて自動的に削除します
        </p>
      </section>

      <section>
        <h2>削除方法</h2>
        <ul>
          <li>主催者：管理URLの「イベントを削除」で、イベントと全員の回答を削除できます</li>
          <li>参加者：回答したブラウザ、または回答の編集用URLから「自分の回答を削除」で削除できます</li>
        </ul>
        <p>
          本人確認は管理URL・編集用URLで行います。URLを紛失した場合は、本人であることを確認できないため、個別の削除には対応できません。保存期間を過ぎると自動的に削除されます
        </p>
      </section>

      <section>
        <h2>サーバーのアクセスログ</h2>
        <p>
          ホスティング事業者のアクセスログに、IPアドレスや閲覧したページのURL（イベントのID）が記録されることがあります。管理用・編集用のトークンはURLの「#」以降に置いており、サーバーに送信されないため記録されません
        </p>
      </section>

      <section>
        <h2>問い合わせ</h2>
        {contact ? (
          <p>
            <a href={contact} target="_blank" rel="noopener noreferrer">
              問い合わせフォーム
            </a>
          </p>
        ) : (
          <p>準備中</p>
        )}
      </section>
    </>
  );
}
