-- 04_roles_events.sql (担当: 山口)
-- roles / events / attendances
-- 実行前に 00〜03 を実行しておく。

-- ------------------------------------------------------------
-- roles (F6)
-- ------------------------------------------------------------
create table if not exists public.roles (
  id             uuid primary key default gen_random_uuid(),
  group_id       uuid not null references public.groups (id) on delete cascade,
  target_user_id uuid not null references auth.users (id),
  role_name      text not null check (char_length(btrim(role_name)) between 1 and 20),
  updated_by     uuid not null references auth.users (id),
  updated_at     timestamptz not null default now(),
  unique (group_id, target_user_id, role_name)
);

create or replace function public.roles_before_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' then
    new.group_id := old.group_id;
    new.target_user_id := old.target_user_id;
  end if;
  new.role_name := btrim(new.role_name);
  new.updated_by := auth.uid();
  new.updated_at := now();
  if tg_op = 'INSERT' and not exists (
    select 1 from public.members m
     where m.group_id = new.group_id and m.user_id = new.target_user_id and m.status = 'active'
  ) then
    raise exception 'forbidden';
  end if;
  return new;
end;
$$;

drop trigger if exists roles_before_write on public.roles;
create trigger roles_before_write
  before insert or update on public.roles
  for each row execute function public.roles_before_write();

alter table public.roles enable row level security;

drop policy if exists roles_select on public.roles;
create policy roles_select on public.roles
  for select to authenticated using (public.is_active_member(group_id));

drop policy if exists roles_insert on public.roles;
create policy roles_insert on public.roles
  for insert to authenticated with check (public.is_active_member(group_id));

drop policy if exists roles_update on public.roles;
create policy roles_update on public.roles
  for update to authenticated
  using (public.is_active_member(group_id))
  with check (public.is_active_member(group_id));

drop policy if exists roles_delete on public.roles;
create policy roles_delete on public.roles
  for delete to authenticated using (public.is_active_member(group_id));

-- ------------------------------------------------------------
-- events (F8)
-- ------------------------------------------------------------
create table if not exists public.events (
  id         uuid primary key default gen_random_uuid(),
  group_id   uuid not null references public.groups (id) on delete cascade,
  title      text not null check (char_length(btrim(title)) between 1 and 50),
  start_at   timestamptz not null,
  place      text check (place is null or char_length(place) <= 50),
  created_by uuid not null references auth.users (id),
  updated_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists events_group_start_idx on public.events (group_id, start_at);

create or replace function public.events_before_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.created_at := now();
  else
    new.group_id := old.group_id;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
  end if;
  new.updated_by := auth.uid();
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists events_before_write on public.events;
create trigger events_before_write
  before insert or update on public.events
  for each row execute function public.events_before_write();

alter table public.events enable row level security;

drop policy if exists events_select on public.events;
create policy events_select on public.events
  for select to authenticated using (public.is_active_member(group_id));

drop policy if exists events_insert on public.events;
create policy events_insert on public.events
  for insert to authenticated with check (public.is_active_member(group_id));

drop policy if exists events_update on public.events;
create policy events_update on public.events
  for update to authenticated
  using (public.is_active_member(group_id)
         and (created_by = auth.uid() or public.is_leader(group_id)))
  with check (public.is_active_member(group_id));

drop policy if exists events_delete on public.events;
create policy events_delete on public.events
  for delete to authenticated
  using (public.is_active_member(group_id)
         and (created_by = auth.uid() or public.is_leader(group_id)));

-- ------------------------------------------------------------
-- attendances (F9) 予定が削除されると一緒に削除
-- ------------------------------------------------------------
create table if not exists public.attendances (
  id         uuid primary key default gen_random_uuid(),
  event_id   uuid not null references public.events (id) on delete cascade,
  group_id   uuid not null references public.groups (id) on delete cascade,
  user_id    uuid not null references auth.users (id),
  answer     text not null check (answer in ('present', 'absent', 'late')),
  updated_at timestamptz not null default now(),
  unique (event_id, user_id)
);

-- group_id は予定から決め、本人以外の出欠は書けないようにする
create or replace function public.attendances_before_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_group uuid;
begin
  select group_id into v_group from public.events where id = new.event_id;
  if v_group is null then
    raise exception 'not_found';
  end if;
  new.group_id := v_group;
  new.user_id := auth.uid();
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists attendances_before_write on public.attendances;
create trigger attendances_before_write
  before insert or update on public.attendances
  for each row execute function public.attendances_before_write();

alter table public.attendances enable row level security;

drop policy if exists attendances_select on public.attendances;
create policy attendances_select on public.attendances
  for select to authenticated using (public.is_active_member(group_id));

drop policy if exists attendances_insert on public.attendances;
create policy attendances_insert on public.attendances
  for insert to authenticated
  with check (public.is_active_member(group_id) and user_id = auth.uid());

drop policy if exists attendances_update on public.attendances;
create policy attendances_update on public.attendances
  for update to authenticated
  using (public.is_active_member(group_id) and user_id = auth.uid())
  with check (public.is_active_member(group_id) and user_id = auth.uid());
