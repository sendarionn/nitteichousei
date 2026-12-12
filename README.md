# nitteichousei

主催者が候補日時を提示し、参加者の投票を経て開催日時を確定する日程調整Webサービス
アカウント登録は不要で、Googleカレンダーの空き時間を重ねて確認できる

## 使い方

1. トップページでイベント名・所要時間を入力し、カレンダーをクリックして候補日時を選ぶ
2. 「投票ページを作成」を押すと管理ページに移動し、投票URLと管理URL（`/admin#…`）が表示される
3. 投票URLを参加者に共有する。管理URLは主催者だけが控える
4. 参加者は投票URLを開き、カレンダー上の参加できる候補日時をクリックして選ぶ（もう一度クリックで取り消し）
   - 名前を登録すると選択内容が保存され、以降はクリックするたびに自動保存される
   - 参加できる候補がない場合は「参加できる日がない」を押す
   - 同じブラウザで再訪すると続きから編集でき、別端末では「別の端末で編集する」の編集用URLを使う
5. 主催者は管理ページで集計を確認し、開催日時を選んで「この日時で確定」を押す
6. 投票ページが日程確定ページに切り替わる。確定ページから各カレンダーに予定を登録できる
   - メール送信を設定している場合は、メールアドレスを入力した参加者に確定通知が届く
7. 主催者は管理ページの「イベントを削除」で、参加者は「自分の回答を削除」で、いつでもデータを削除できる。最終候補日から90日を過ぎたイベントは自動で削除される

## 起動方法

Node.js 24（`.nvmrc`・`package.json` の `engines` で固定）

```sh
npm install
npm run dev
```

起動後、http://localhost:3000 を開く

環境変数を設定しなくても、Googleカレンダー連携とメール送信以外のすべての機能が動く

| コマンド | 内容 |
| --- | --- |
| `npm run dev` | 開発サーバー |
| `npm run build` / `npm start` | 本番ビルド・起動（`PORT` で待受ポートを指定、`0.0.0.0` で待ち受ける） |
| `npm run typecheck` | 型チェック |
| `npm test` | 単体テスト（時刻計算、カレンダーURL、ICS、入力検証、集計、回数制限、保存期間切れの削除） |
| `BASE_URL=http://localhost:3000 npm run e2e` | 起動中のサーバーに対し、主催者1人・参加者4人で作成から削除までをAPI経由で検証。本番のDBには実行しない |
| `node scripts/backup.ts <ファイル>` / `node scripts/restore.ts <ファイル>` | `DATABASE_URL` のDBのバックアップ・復元（後述） |

## 環境設定

`.env.example` を `.env.local` にコピーして設定する

| 変数 | 未設定時の動作 |
| --- | --- |
| `DATABASE_URL` | 開発（`npm run dev`）: `.data/pglite` に組み込みPostgreSQL（PGlite）を作成して使う<br>本番（`npm start`）: DBを使う処理は503を返す（PGliteには切り替えない） |
| `APP_URL` | リクエストのホスト名から公開URLを決める。本番では公開URLを設定する |
| `CONTACT_URL` | プライバシーページの問い合わせ欄を「準備中」と表示する |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Googleカレンダー連携ボタンを表示しない |
| `RESEND_API_KEY` / `MAIL_FROM` | 開発: 通知メールを送らず、本文をサーバーログに出力する<br>本番: メールアドレスの入力欄を表示せず、保存・送信・ログ出力もしない |
| `PGLITE_DIR` | 本番モードでローカル検証するときだけ指定する。本番環境には設定しない |

テーブルは起動時に自動作成される

### Google OAuth の設定

1. Google Cloud Console でプロジェクトを作成し、Google Calendar API を有効にする
2. OAuth同意画面でスコープ `https://www.googleapis.com/auth/calendar.freebusy` を追加する
3. 認証情報で「OAuth クライアント ID（ウェブアプリケーション）」を作成する
4. 承認済みのリダイレクトURIに `{APP_URL}/api/google/callback` を登録する
5. クライアントIDとシークレットを環境変数に設定する

### メール送信の設定

[Resend](https://resend.com/) のAPIキーと、送信元に使う検証済みドメインのアドレスを `RESEND_API_KEY` と `MAIL_FROM` に設定する

## 公開（Railway Free + Neon Free）

費用0円の範囲で公開する。有料プランの契約・支払方法の登録・有料リソースの作成はしない
無料枠を使い切るとサービスは次の周期まで停止し、休止からの復帰時は最初の表示に数秒かかる

### Neon（データベース）

1. Neon の Free プランでプロジェクトを作成する（リージョンは Railway と同じ地域にする）
2. 管理画面の「Connect」で、接続プール（Pooled connection、ホスト名に `-pooler` を含む）の接続文字列をコピーする
   - `sslmode=require` が付いていることを確認する
3. テーブルはアプリの初回アクセス時に自動作成される

### Railway（アプリ）

1. Railway の Free プランで、GitHub リポジトリ `sendarionn/nitteichousei` からサービスを作成する
   - Trial の場合は Free への切り替えを確認し、切り替え後に再デプロイする
2. Variables に次を設定する
   - `DATABASE_URL`: Neon の接続文字列
   - `APP_URL`: 次の手順で発行される `https://〜.up.railway.app`（末尾の `/` なし）
   - `CONTACT_URL`: 問い合わせフォームのURL
3. Settings → Networking → 「Generate Domain」で公開ドメインを発行する（ポートは Railway が `PORT` で渡す）
4. Settings でレプリカ数を1にし、アクセスがないときに休止する設定（Serverless）を有効にする
5. ビルドは `npm ci` → `npm run build`、起動は `npm start`（Node.js のバージョンは `.nvmrc` と `engines` から選ばれる）

### 公開後の確認

- `https://〜.up.railway.app/` を開き、イベント作成・投票・確定までを行う
- `APP_URL` を変更したら再デプロイする

### 利用量の確認

- Railway: Workspace の Usage で当月の利用額（月5ドル分の枠に対する消費）とメモリ使用量を確認する。請求額が0ドルであること
- Neon: Project の Monitoring / Usage で容量（1GBまで）・Compute（CU時間）・転送量を確認する

### 停止したときの復旧

| 症状 | 確認・対応 |
| --- | --- |
| 全ページが表示されない | Railway の無料枠を使い切った可能性。Usage を確認し、次の周期の開始を待つ（課金で回避しない） |
| 「一時的に表示できません」・APIが503 | DBに接続できていない。Neon の無料枠（CU時間・転送量）の超過、`DATABASE_URL` の誤りを確認する。Neon が休止中なら次のアクセスで自動的に起動する |
| 「操作が多すぎます」 | 回数制限。時間をおいて再試行する。制限はアプリの再起動で解除される |
| デプロイ後に古い表示のまま | Railway の Deployments でビルドの成否とログを確認する |

### バックアップと復元

追加のツールなしで、手元のPCから実行する。出力ファイルには参加者の名前などが含まれるため、`backups/`（Git管理外）に保存し、共有しない

```sh
DATABASE_URL='Neonの接続文字列' node scripts/backup.ts backups/2026-12-13.json
```

復元は空のDBにだけ行う（データがあるDBへの復元は拒否する）

1. Neon で新しいブランチ（またはデータのないDB）を作成し、その接続文字列を使う
2. `DATABASE_URL='復元先の接続文字列' node scripts/restore.ts backups/2026-12-13.json`
3. 内容を確認してから Railway の `DATABASE_URL` を復元先に切り替え、再デプロイする

Neon の管理画面からの時点復元（Restore）も使えるが、Free プランで戻れる期間は短いため、定期的に上の手順でバックアップを取る
