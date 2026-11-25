-- 01_groups.sql (担当: 小野山)
-- groups / members と、create_group / join_group / leave_group / regenerate_invite_code
-- 実行前に 00_common.sql を実行しておく。

create table if not exists public.groups (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 1 and 30),
  invite_code text not null unique check (invite_code ~ '^[A-Z0-9]{8}$'),
  created_at  timestamptz not null default now()
);

create table if not exists public.members (
  id        uuid primary key default gen_random_uuid(),
  group_id  uuid not null references public.groups (id) on delete cascade,
  user_id   uuid not null references auth.users (id) on delete cascade,
  position  text not null check (position in ('leader', 'member')),
  status    text not null default 'active' check (status in ('active', 'left')),
  joined_at timestamptz not null default now(),
  left_at   timestamptz,
  unique (group_id, user_id)
);

create index if not exists members_user_idx on public.members (user_id);

-- ------------------------------------------------------------
-- RLS: 参照だけ許可。登録・更新は下の関数を通す
-- ------------------------------------------------------------
alter table public.groups enable row level security;
alter table public.members enable row level security;

drop policy if exists groups_select on public.groups;
create policy groups_select on public.groups
  for select to authenticated
  using (public.is_active_member(id));

-- 自分の行は(退出済みでも)見える。参加中なら同じグループの全員が見える
drop policy if exists members_select on public.members;
create policy members_select on public.members
  for select to authenticated
  using (user_id = auth.uid() or public.is_active_member(group_id));

-- ------------------------------------------------------------
-- 招待コードの生成(紛らわしい 0/O, 1/I を除いた 32 文字から 8 文字)
-- ------------------------------------------------------------
create or replace function public.gen_invite_code()
returns text
language plpgsql
volatile
security definer
set search_path = public, extensions
as $$
declare
  chars constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; -- 32 文字
  v_code text;
  v_bytes bytea;
  i int;
begin
  loop
    v_bytes := gen_random_bytes(8);
    v_code := '';
    for i in 0..7 loop
      v_code := v_code || substr(chars, (get_byte(v_bytes, i) % 32) + 1, 1);
    end loop;
    exit when not exists (select 1 from public.groups g where g.invite_code = v_code);
  end loop;
  return v_code;
end;
$$;

-- ------------------------------------------------------------
-- create_group(p_name) -> { group_id, invite_code }
-- ------------------------------------------------------------
create or replace function public.create_group(p_name text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_id uuid;
  v_code text;
begin
  if auth.uid() is null then
    raise exception 'forbidden';
  end if;
  if char_length(v_name) = 0 then
    raise exception 'required';
  end if;
  if char_length(v_name) > 30 then
    raise exception 'too_long';
  end if;

  v_code := public.gen_invite_code();

  insert into public.groups (name, invite_code)
  values (v_name, v_code)
  returning id into v_id;

  insert into public.members (group_id, user_id, position, status)
  values (v_id, auth.uid(), 'leader', 'active');

  return jsonb_build_object('group_id', v_id, 'invite_code', v_code);
end;
$$;

-- ------------------------------------------------------------
-- join_group(p_code) -> group_id
-- コードの照合・6人の上限・二重参加を1回の処理で確認する
-- ------------------------------------------------------------
create or replace function public.join_group(p_code text)
returns uuid
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_group public.groups%rowtype;
  v_member public.members%rowtype;
  v_count int;
  v_max int;
  v_exists boolean;
begin
  if auth.uid() is null then
    raise exception 'forbidden';
  end if;

  if v_code !~ '^[A-Z0-9]{8}$' then
    raise exception 'invalid_code';
  end if;

  -- グループ行をロックして、同時参加でも7人目にならないようにする
  select * into v_group from public.groups where invite_code = v_code for update;
  if not found then
    raise exception 'invalid_code';
  end if;

  select * into v_member from public.members
   where group_id = v_group.id and user_id = auth.uid();
  v_exists := found;   -- found は次の select で上書きされるため、ここで保存する

  if v_exists and v_member.status = 'active' then
    raise exception 'already_member';
  end if;

  select count(*) into v_count from public.members
   where group_id = v_group.id and status = 'active';
  v_max := coalesce(public.get_setting_int('max_members'), 6);
  if v_count >= v_max then
    raise exception 'group_full';
  end if;

  if v_exists then
    -- 退出済みの人が入り直す: 状態を参加中に戻す(立場はメンバー)
    update public.members
       set status = 'active', left_at = null, joined_at = now(), position = 'member'
     where id = v_member.id;
  else
    insert into public.members (group_id, user_id, position, status)
    values (v_group.id, auth.uid(), 'member', 'active');
  end if;

  return v_group.id;
end;
$$;

-- ------------------------------------------------------------
-- leave_group(p_group)
-- ------------------------------------------------------------
create or replace function public.leave_group(p_group uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_member public.members%rowtype;
begin
  if auth.uid() is null then
    raise exception 'forbidden';
  end if;

  select * into v_member from public.members
   where group_id = p_group and user_id = auth.uid() and status = 'active'
   for update;
  if not found then
    raise exception 'not_member';
  end if;
  if v_member.position = 'leader' then
    raise exception 'leader_cannot_leave';
  end if;

  update public.members
     set status = 'left', left_at = now()
   where id = v_member.id;
end;
$$;

-- ------------------------------------------------------------
-- regenerate_invite_code(p_group) -> 新しい招待コード (リーダーのみ)
-- ------------------------------------------------------------
create or replace function public.regenerate_invite_code(p_group uuid)
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_code text;
begin
  if not public.is_leader(p_group) then
    raise exception 'forbidden';
  end if;
  v_code := public.gen_invite_code();
  update public.groups set invite_code = v_code where id = p_group;
  return v_code;
end;
$$;
