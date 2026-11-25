-- 05_cron.sql (担当: 町田)  優先度 C
-- 保存期間(6か月)を過ぎたグループを、毎日午前3時(日本時間)に削除する。
--
-- 事前準備:
--  1) Supabase 管理画面 > Database > Extensions で pg_cron と pg_net を有効にする
--  2) Edge Function を配備する:
--       supabase functions deploy cleanup --no-verify-jwt
--  3) 合言葉を決めて Edge Function の環境変数に設定する(画面コードや GitHub には書かない):
--       supabase secrets set CLEANUP_SECRET=<長いランダムな文字列>
--  4) 下の <PROJECT_REF> と <CLEANUP_SECRET> を置き換えて SQL Editor で実行する
--     (この置き換え後のファイルは GitHub に上げないこと)

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- 既に登録されていれば入れ直す
select cron.unschedule('cleanup-daily')
 where exists (select 1 from cron.job where jobname = 'cleanup-daily');

-- 日本時間 3:00 = 世界標準時 18:00 (前日)
select cron.schedule(
  'cleanup-daily',
  '0 18 * * *',
  $$
  select net.http_post(
    url := 'https://<PROJECT_REF>.supabase.co/functions/v1/cleanup',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cleanup-secret', '<CLEANUP_SECRET>'
    ),
    body := '{}'::jsonb
  );
  $$
);
