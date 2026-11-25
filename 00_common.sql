-- 00_common.sql (担当: 小野山)
-- 設定値、共通関数(is_active_member / is_leader)、利用者の自動登録
-- ※ 番号の順に SQL Editor で実行する。何度実行しても壊れないように書いてある。

create extension if not exists pgcrypto with schema extensions;

-- ------------------------------------------------------------
-- 設定値 (app_settings)
-- ------------------------------------------------------------
create table if not exists public.app_settings (
  key   text primary key,
  value text not null
);

insert into public.app_settings (key, value) values
  ('max_members', '6'),
  ('usage_limit_bytes', '524288000'),   -- 試作は 500MB (本番 2GB = 2147483648)
  ('retention_months', '6')
on conflict (key) do nothing;

alter table public.app_settings enable row level security;

drop policy if exists app_settings_select on public.app_settings;
create policy app_settings_select on public.app_settings
  for select to authenticated using (true);

create or replace function public.get_setting_int(p_key text)
returns bigint
language sql
stable
security definer
set search_path = public
as $$
  select value::bigint from public.app_settings where key = p_key;
$$;

-- ------------------------------------------------------------
-- 共通のアクセス制限関数
-- (members 表は 01_groups.sql で作る。plpgsql なので先に作れる)
-- ------------------------------------------------------------
create or replace function public.is_active_member(p_group uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  return exists (
    select 1 from public.members m
    where m.group_id = p_group
      and m.user_id = auth.uid()
      and m.status = 'active'
  );
end;
$$;

create or replace function public.is_leader(p_group uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  return exists (
    select 1 from public.members m
    where m.group_id = p_group
      and m.user_id = auth.uid()
      and m.status = 'active'
      and m.position = 'leader'
  );
end;
$$;

-- 同じグループ(自分が参加中)にいる人か。表示名の閲覧に使う
create or replace function public.shares_group_with(p_user uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  return exists (
    select 1
    from public.members mine
    join public.members theirs on theirs.group_id = mine.group_id
    where mine.user_id = auth.uid()
      and mine.status = 'active'
      and theirs.user_id = p_user
  );
end;
$$;

-- 文字列を uuid に直す(失敗したら null)。Storage のパス判定に使う
create or replace function public.try_uuid(p text)
returns uuid
language plpgsql
immutable
as $$
begin
  return p::uuid;
exception when others then
  return null;
end;
$$;

-- ------------------------------------------------------------
-- 利用者の自動登録 (トリガー)
-- 新規登録時、登録情報(raw_user_meta_data)の display_name を profiles に保存する
-- ------------------------------------------------------------
create table if not exists public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 20),
  created_at   timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
begin
  v_name := nullif(btrim(coalesce(new.raw_user_meta_data ->> 'display_name', '')), '');
  if v_name is null then
    v_name := split_part(new.email, '@', 1);
  end if;
  v_name := left(v_name, 20);
  if v_name = '' then
    v_name := 'ユーザー';
  end if;
  insert into public.profiles (id, display_name) values (new.id, v_name)
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

alter table public.profiles enable row level security;

drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles
  for select to authenticated
  using (id = auth.uid() or public.shares_group_with(id));

drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());
