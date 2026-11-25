-- 06_grants.sql (担当: 小野山)
-- 未ログイン(anon)が何も触れないようにし、必要な関数だけをログイン済みに許可する。
-- 00〜04 をすべて実行した後に実行する。

-- 表: 未ログインには何も許可しない(RLS に加えた二重の備え)
revoke all on all tables in schema public from anon;

-- 関数: 変更を伴う関数は、ログイン済みだけが実行できる
revoke execute on function public.create_group(text) from public, anon;
revoke execute on function public.join_group(text) from public, anon;
revoke execute on function public.leave_group(uuid) from public, anon;
revoke execute on function public.regenerate_invite_code(uuid) from public, anon;
revoke execute on function public.update_task_status(uuid, text) from public, anon;
revoke execute on function public.get_group_usage(uuid) from public, anon;
revoke execute on function public.register_file(uuid, text, text, bigint) from public, anon;
revoke execute on function public.gen_invite_code() from public, anon, authenticated;

grant execute on function public.create_group(text) to authenticated;
grant execute on function public.join_group(text) to authenticated;
grant execute on function public.leave_group(uuid) to authenticated;
grant execute on function public.regenerate_invite_code(uuid) to authenticated;
grant execute on function public.update_task_status(uuid, text) to authenticated;
grant execute on function public.get_group_usage(uuid) to authenticated;
grant execute on function public.register_file(uuid, text, text, bigint) to authenticated;

-- RLS の判定に使う関数は、anon が表を読もうとしたときも「空」で返せるよう残す
grant execute on function public.is_active_member(uuid) to anon, authenticated;
grant execute on function public.is_leader(uuid) to anon, authenticated;
grant execute on function public.shares_group_with(uuid) to anon, authenticated;
grant execute on function public.try_uuid(text) to anon, authenticated;
