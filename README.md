# グループワーク支援ツール(チーム13)

詳細設計書 ver.1 に沿った実装一式です。画面は HTML・CSS・JavaScript、認証・データ・ファイル・定期削除は Supabase を使います。

## セットアップ(はじめに1回)

1. **Supabase のプロジェクトを作る**(無料枠で可)。
2. **確認メールを無効にする**:管理画面 > Authentication > Providers > Email > 「Confirm email」をオフ。
3. **SQL を順に実行する**:管理画面 > SQL Editor で `sql/` の番号順に実行する。
   `00_common` → `01_groups` → `02_chat_tasks` → `03_files` → `04_roles_events` → `06_grants`
   (`05_cron` は後述。優先度 C)
4. **`js/config.js` を書き換える**:Project Settings > API の「Project URL」と「anon public」キーを入れる。
   **`service_role` キーは絶対に書かない**(画面のコードや GitHub に置かない)。
5. **動作確認**:自分の PC で `Live Server`(VS Code 拡張)から `login.html` を開く。
6. **公開**:GitHub の `main` ブランチを GitHub Pages で公開する。
   公開後、Supabase の Authentication > URL Configuration に公開 URL を登録する(パスワード再設定で使う)。

## 定期削除(F12・優先度 C)

1. Database > Extensions で `pg_cron` と `pg_net` を有効にする。
2. `supabase functions deploy cleanup --no-verify-jwt`
3. `supabase secrets set CLEANUP_SECRET=<長いランダムな文字列>`
4. `sql/05_cron.sql` の `<PROJECT_REF>` と `<CLEANUP_SECRET>` を置き換えて SQL Editor で実行する(置き換えた版は GitHub に上げない)。

間に合わない場合は、設計書 付録 D のとおり開発チームが手動で実行する。

## 設定値(app_settings)

| key | 既定値 | 意味 |
|---|---|---|
| max_members | 6 | 1グループの人数の上限 |
| usage_limit_bytes | 524288000 | 容量の上限(試作 500MB。本番 2GB = 2147483648) |
| retention_months | 6 | 保存期間(月) |

テストのときは SQL Editor で値を変える(例:`update app_settings set value='20971520' where key='usage_limit_bytes';`)。

## 構成

```
index.html, login.html, reset.html, groups.html, group_new.html, group_join.html,
home.html, chat.html, files.html, roles.html, tasks.html, task_form.html,
events.html, event_form.html, event_detail.html      ... 14画面 + 入口
css/common.css                                       ... 共通デザイン
js/config.js                                         ... Supabase の URL と anon key
js/common/  supabase.js guard.js layout.js ui.js     ... 共通部品
js/auth.js groups.js home.js chat.js tasks.js files.js roles.js events.js attendance.js
sql/00〜06                                           ... 表・RLS・関数・Storage・Cron・権限
supabase/functions/cleanup/index.ts                  ... 定期削除
docs/test.md                                         ... テスト記録(結合テストの手順)
```

## 設計書からの補足(実装で決めたこと)

- SQL に `06_grants.sql` を追加(未ログインの権限を外す。設計書の F10 を補強)。
- `tasks.status` の直接更新は禁止し、`update_task_status`(担当者本人)だけが変えられるようにした(付録 A の「担当者は状態のみ」を DB 側で保証するため)。
- 作成者・更新者・日時は、クライアントの値ではなくトリガーでサーバ側が決める。
- パスワードが8文字未満のときは、エラーコード `required` を使い「パスワード(8文字以上)を入力してください」と表示する(新しいコードは増やしていない)。
- 招待コードの文字は、紛らわしい `0/O/1/I` を除いた英大文字・数字32種から作る。

## 注意

- この実装は、実際の Supabase プロジェクトでの動作確認(`docs/test.md` の手順)を経ていない。実行したのは構文チェックまでなので、第8回の結合テストで確かめること。
