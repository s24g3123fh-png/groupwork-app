-- 03_files.sql (担当: 町田)
-- files / Storage の設定 / get_group_usage / register_file
-- 実行前に 00〜02 を実行しておく(使用量の計算が messages・tasks を参照する)。
-- roles・events の表は 04 で作るが、get_group_usage は表があるときだけ数えるので、03 を先に実行してよい。

create table if not exists public.files (
  id           uuid primary key default gen_random_uuid(),
  group_id     uuid not null references public.groups (id) on delete cascade,
  user_id      uuid not null references auth.users (id),
  file_name    text not null check (char_length(file_name) between 1 and 255),
  mime_type    text not null,
  size_bytes   bigint not null check (size_bytes >= 0),
  storage_path text not null unique,
  created_at   timestamptz not null default now()
);
create index if not exists files_group_created_idx on public.files (group_id, created_at desc);

alter table public.files enable row level security;

drop policy if exists files_select on public.files;
create policy files_select on public.files
  for select to authenticated using (public.is_active_member(group_id));

-- 登録は register_file(関数)だけ。直接の insert は許可しない。
-- 削除は投稿者だけ。
drop policy if exists files_delete on public.files;
create policy files_delete on public.files
  for delete to authenticated
  using (public.is_active_member(group_id) and user_id = auth.uid());

-- ------------------------------------------------------------
-- Storage: 非公開の保存場所 group-files (1ファイル 10MB、形式制限)
-- ------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'group-files', 'group-files', false, 10485760,
  array[
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'image/png',
    'image/jpeg'
  ]
)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- 保存場所の名前は「グループID/ファイルID」。先頭のグループIDで参加中の人だけに許可する。
drop policy if exists group_files_select on storage.objects;
create policy group_files_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'group-files'
    and public.is_active_member(public.try_uuid((storage.foldername(name))[1]))
  );

-- アップロードは、register_file で登録済みの自分のファイルだけ(= 使用量の確認を通ったものだけ)
drop policy if exists group_files_insert on storage.objects;
create policy group_files_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'group-files'
    and public.is_active_member(public.try_uuid((storage.foldername(name))[1]))
    and exists (
      select 1 from public.files f
       where f.storage_path = name and f.user_id = auth.uid()
    )
  );

-- 削除は投稿者だけ(Storage を先に消し、そのあと files の行を消す)
drop policy if exists group_files_delete on storage.objects;
create policy group_files_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'group-files'
    and exists (
      select 1 from public.files f
       where f.storage_path = name and f.user_id = auth.uid()
    )
  );

-- ------------------------------------------------------------
-- get_group_usage(p_group) -> 使用量(バイト)
-- 共有ファイルのサイズ + 文字データ(メッセージ・タスク・予定・役割)のバイト数
-- roles / events が未作成でも動くように、表があるときだけ数える。
-- ------------------------------------------------------------
create or replace function public.get_group_usage(p_group uuid)
returns bigint
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_total bigint := 0;
  v_part bigint;
begin
  if not public.is_active_member(p_group) then
    raise exception 'not_member';
  end if;

  select coalesce(sum(size_bytes), 0) into v_part from public.files where group_id = p_group;
  v_total := v_total + v_part;

  select coalesce(sum(octet_length(body)), 0) into v_part from public.messages where group_id = p_group;
  v_total := v_total + v_part;

  select coalesce(sum(octet_length(title) + octet_length(coalesce(detail, ''))), 0)
    into v_part from public.tasks where group_id = p_group;
  v_total := v_total + v_part;

  if to_regclass('public.events') is not null then
    execute 'select coalesce(sum(octet_length(title) + octet_length(coalesce(place, ''''))), 0)
               from public.events where group_id = $1'
      into v_part using p_group;
    v_total := v_total + v_part;
  end if;

  if to_regclass('public.roles') is not null then
    execute 'select coalesce(sum(octet_length(role_name)), 0) from public.roles where group_id = $1'
      into v_part using p_group;
    v_total := v_total + v_part;
  end if;

  return v_total;
end;
$$;

-- ------------------------------------------------------------
-- register_file(p_group, p_name, p_mime, p_size) -> { file_id, storage_path }
-- 形式・サイズ・使用量を確認して、ファイル情報を登録する
-- ------------------------------------------------------------
create or replace function public.register_file(
  p_group uuid, p_name text, p_mime text, p_size bigint
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_id uuid := gen_random_uuid();
  v_path text;
  v_usage bigint;
  v_limit bigint;
begin
  if not public.is_active_member(p_group) then
    raise exception 'not_member';
  end if;
  if char_length(v_name) = 0 then
    raise exception 'required';
  end if;
  if p_size is null or p_size < 0 or p_size > 10485760 then
    raise exception 'file_too_large';
  end if;
  if p_mime is null or p_mime not in (
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'image/png',
    'image/jpeg'
  ) then
    raise exception 'invalid_type';
  end if;

  -- 同時アップロードで上限を超えないよう、グループ行をロックして直列にする
  perform 1 from public.groups where id = p_group for update;

  v_usage := public.get_group_usage(p_group);
  v_limit := coalesce(public.get_setting_int('usage_limit_bytes'), 524288000);
  if v_usage + p_size > v_limit then
    raise exception 'over_limit';
  end if;

  v_path := p_group::text || '/' || v_id::text;

  insert into public.files (id, group_id, user_id, file_name, mime_type, size_bytes, storage_path)
  values (v_id, p_group, auth.uid(), left(v_name, 255), p_mime, p_size, v_path);

  return jsonb_build_object('file_id', v_id, 'storage_path', v_path);
end;
$$;
