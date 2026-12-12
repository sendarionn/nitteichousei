# nitteichousei

主催者が候補日時を提示し、参加者の○△×投票を経て開催日時を確定する日程調整Webサービス
アカウント登録は不要で、Googleカレンダーの空き時間を重ねて確認できる

## 使い方

1. トップページでイベント名・所要時間を入力し、カレンダーをクリックして候補日時を選ぶ
2. 「投票ページを作成」を押すと管理ページに移動し、投票URLと管理URLが表示される
3. 投票URLを参加者に共有する。管理URLは主催者だけが控える
4. 参加者は投票URLで名前と各候補の○△×を入力して送信する。同じブラウザで再訪すると回答を編集でき、別端末では回答後に表示される編集用URLを使う
5. 主催者は管理ページで集計を確認し、開催日時を選んで「この日時で確定」を押す
6. 投票ページが日程確定ページに切り替わり、メールアドレスを入力した参加者に確定通知が届く。確定ページと通知メールから各カレンダーに予定を登録できる

## 起動方法

Node.js 22.6 以降（TypeScriptを直接実行するテストスクリプトのため）

```sh
npm install
npm run dev        # http://localhost:3000
```

環境変数を設定しなくても、Googleカレンダー連携とメール送信以外のすべての機能が動く

| コマンド | 内容 |
| --- | --- |
| `npm run dev` | 開発サーバー |
| `npm run build` / `npm start` | 本番ビルド・起動 |
| `npm run typecheck` | 型チェック |
| `npm test` | 単体テスト（時刻計算、カレンダーURL、ICS、入力検証、集計） |
| `BASE_URL=http://localhost:3000 npm run e2e` | 起動中のサーバーに対し、主催者1人・参加者3人で作成から確定までをAPI経由で検証 |

## 環境設定

`.env.example` を `.env.local` にコピーして設定する

| 変数 | 未設定時の動作 |
| --- | --- |
| `DATABASE_URL` | `.data/pglite` に組み込みPostgreSQL（PGlite）を作成して使う |
| `APP_URL` | リクエストのホスト名から公開URLを決める。メール内リンクに使うため本番では設定する |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Googleカレンダー連携ボタンを表示しない |
| `RESEND_API_KEY` / `MAIL_FROM` | 通知メールを送らず、本文をサーバーログに出力する |

テーブルは起動時に自動作成される

### Google OAuth の設定

1. Google Cloud Console でプロジェクトを作成し、Google Calendar API を有効にする
2. OAuth同意画面でスコープ `https://www.googleapis.com/auth/calendar.freebusy` を追加する
3. 認証情報で「OAuth クライアント ID（ウェブアプリケーション）」を作成する
4. 承認済みのリダイレクトURIに `{APP_URL}/api/google/callback` を登録する
5. クライアントIDとシークレットを環境変数に設定する

### メール送信の設定

[Resend](https://resend.com/) のAPIキーと、送信元に使う検証済みドメインのアドレスを `RESEND_API_KEY` と `MAIL_FROM` に設定する
