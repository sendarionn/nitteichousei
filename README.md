# nitteichousei

1つの共有URLから全員が投票・集計確認・候補日時のGoogleカレンダー登録を行える日程調整Webサービス。

アカウント登録は不要で、Googleカレンダーの空き時間を重ねて確認できる。

## 使い方

1. トップページでイベント名・所要時間を入力し、カレンダーをクリック・タップまたはドラッグして候補日時を選ぶ
2. 「作成」を押すと日程調整ページ（`/e/{eventId}`）に移動し、共有メニューが開く
3. URLを調整相手に送る（自動で開けない場合は「この日程調整を共有」を押す。非対応時はURLをコピー）。URLを知る全員が名前と回答を閲覧し、投票できる
4. 日程調整ページを開くと回答者として集計される。名前を入力し、カレンダーで参加できる日時を選ぶ。一覧表で投票状況を確認できる
   - 名前と回答は自動保存される。名前は空欄でもよく、日時が無選択なら全候補不参加となる
   - 1ブラウザにつき1イベント1回答。同じブラウザで再訪するとCookieで復元される。Cookieを削除した場合や別ブラウザからは以前の回答を編集できない
5. 「集計結果を確認」から最多票の候補を「参加者が最多の候補をGoogleカレンダーに登録」で開き、Googleの予定作成画面で保存する。
   - 最多票の候補が1つのときだけ、その列が強調され、追加ボタンが表示される。同率最多の場合や全候補が0票の場合は追加できない。投票が変わっても登録済みの予定は自動変更されない。
6. 名前を空欄にしても保存済みの回答は残る。イベント全体は手動削除できず、作成から90日後に利用できなくなり自動削除される

旧版からの移行時はバックアップを取得し、旧版の書き込みを止めてから切り替える。初回DB接続で旧期限を保持し、作成から90日後と比較して遅い方を適用する。旧管理用URLは同じ日程調整ページへ転送され、管理権限はない。旧版への単純な切り戻しでは新規イベントを正しく扱えない。

## 起動方法

Node.js 24（`.nvmrc`・`package.json` の `engines` で固定）。

```sh
npm install
npm run dev
```

起動後、http://localhost:3000 を開く。

環境変数を設定しなくても、Googleカレンダー連携以外のすべての機能が動く。

| コマンド | 内容 |
| --- | --- |
| `npm run dev` | 開発サーバー |
| `npm run build` / `npm start` | 本番ビルド・起動（`PORT` で待受ポートを指定、`0.0.0.0` で待ち受ける） |
| `npm run typecheck` | 型チェック |
| `npm test` | 単体テスト（時刻計算、カレンダーURL、入力検証、集計、回数制限、保存期間切れの削除、旧データの移行、セキュリティ（入力検証・CSRF判定・OAuth・Cookie・DB接続）） |
| `BASE_URL=http://localhost:3000 npm run e2e` | 作成・投票・再投票・カレンダー登録リンク・本人削除・アクセス制御などのAPI検証。テストイベントが残るため、専用の空のローカルDBでのみ実行する |
| `node scripts/backup.ts <ファイル>` / `node scripts/restore.ts <ファイル>` | `DATABASE_URL` のDBのバックアップ・復元（後述） |

## 環境設定

`.env.example` を `.env.local` にコピーして設定する。

| 変数 | 未設定時の動作 |
| --- | --- |
| `DATABASE_URL` | 開発（`npm run dev`）: `.data/pglite` に組み込みPostgreSQL（PGlite）を作成して使う<br>本番（`npm start`）: DBを使う処理は503を返す（PGliteには切り替えない） |
| `APP_URL` | 開発: リクエストのホスト名から公開URLを決める<br>本番: 必須（`https://` で始まる公開URL）。未設定・不正なときは503 |
| `CONTACT_URL` | プライバシーポリシーの問い合わせ欄を「準備中」と表示する |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Googleカレンダー連携ボタンを表示しない |
| `PGLITE_DIR` | 本番モードでローカル検証するときだけ指定する。本番環境には設定しない |

テーブルは起動時に自動作成される。

### Google OAuth の設定

1. Google Cloud Console でプロジェクトを作成し、Google Calendar API を有効にする
2. OAuth同意画面でスコープ `https://www.googleapis.com/auth/calendar.freebusy` を追加する
3. 認証情報で「OAuth クライアント ID（ウェブアプリケーション）」を作成する
4. 承認済みのリダイレクトURIに `{APP_URL}/api/google/callback` を登録する
5. クライアントIDとシークレットを環境変数に設定する

## 公開（Railway Free + Neon Free）

費用0円の範囲で公開する。有料プランの契約・支払方法の登録・有料リソースの作成はしない。
無料枠を使い切るとサービスは次の周期まで停止し、休止からの復帰時は最初の表示に数秒かかる。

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

- `https://〜.up.railway.app/` を開き、イベント作成・投票・Googleカレンダーの登録画面表示までを行う
- `APP_URL` を変更したら再デプロイする

### 利用量の確認

- Railway: Workspace の Usage で当月の利用額（月5ドル分の枠に対する消費）とメモリ使用量を確認する。請求額が0ドルであること
- Neon: Project の Monitoring / Usage で容量（1GBまで）・Compute（CU時間）・転送量を確認する

### 停止したときの復旧

| 症状 | 確認・対応 |
| --- | --- |
| 全ページが表示されない | Railway の無料枠を使い切った可能性。Usage を確認し、次の周期の開始を待つ（課金で回避しない） |
| 「一時的に表示できません」・APIが503 | DBに接続できていない。Neon の無料枠（CU時間・転送量）の超過、`DATABASE_URL` の誤りを確認する。Neon が休止中なら次のアクセスで自動的に起動する |
| 「操作が多すぎます」 | 回数制限。時間をおいて再試行する。IPごとの制限はアプリの再起動で解除されるが、イベント作成数・イベントごとの参加登録数の上限はDBの件数で判定するため再起動では解除されない |
| 全ページが503「一時的に利用できません」 | `APP_URL` が未設定、または `https://` 以外。Railway の Variables を確認する（ログに `[config]` が出る） |
| デプロイ後に古い表示のまま | Railway の Deployments でビルドの成否とログを確認する |

### バックアップと復元

追加のツールなしで、手元のPCから実行する。出力ファイルには参加者の名前などが含まれるため、`backups/`（Git管理外）に保存し、共有しない。

```sh
DATABASE_URL='Neonの接続文字列' node scripts/backup.ts backups/2026-12-13.json
```

復元は空のDBにだけ行う（データがあるDBへの復元は拒否する）。

1. Neon で新しいブランチ（またはデータのないDB）を作成し、その接続文字列を使う
2. `DATABASE_URL='復元先の接続文字列' node scripts/restore.ts backups/2026-12-13.json`
3. 内容を確認してから Railway の `DATABASE_URL` を復元先に切り替え、再デプロイする

Neon の管理画面からの時点復元（Restore）も使えるが、Free プランで戻れる期間は短いため、定期的に上の手順でバックアップを取る。
