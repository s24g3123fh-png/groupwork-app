-- 02_chat_tasks.sql (担当: 福元)
-- messages / tasks と update_task_status
-- 実行前に 00_common.sql, 01_groups.sql を実行しておく。

-- ------------------------------------------------------------
-- messages (F4)
-- ------------------------------------------------------------
create table if not exists public.messages (
  id         uuid primary key default gen_random_uuid(),
  group_id   uuid not null references public.groups (id) on delete cascade,
  user_id    uuid not null references auth.users (id),
  body       text not null check (char_length(btrim(body)) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index if not exists messages_group_created_idx
  on public.messages (group_id, created_at desc);

alter table public.messages enable row level security;

drop policy if exists messages_select on public.messages;
create policy messages_select on public.messages
  for select to authenticated using (public.is_active_member(group_id));

drop policy if exists messages_insert on public.messages;
create policy messages_insert on public.messages
  for insert to authenticated
  with check (public.is_active_member(group_id) and user_id = auth.uid());

drop policy if exists messages_delete on public.messages;
create policy messages_delete on public.messages
  for delete to authenticated
  using (public.is_active_member(group_id) and user_id = auth.uid());

-- ------------------------------------------------------------
-- tasks (F7)
-- ------------------------------------------------------------
create table if not exists public.tasks (
  id          uuid primary key default gen_random_uuid(),
  group_id    uuid not null references public.groups (id) on delete cascade,
  title       text not null check (char_length(btrim(title)) between 1 and 50),
  detail      text check (detail is null or char_length(detail) <= 500),
  assignee_id uuid references auth.users (id),
  due_date    date,
  status      text not null default 'todo' check (status in ('todo', 'doing', 'done')),
  created_by  uuid not null references auth.users (id),
  updated_by  uuid not null references auth.users (id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists tasks_group_due_idx on public.tasks (group_id, due_date);

-- 作成者・更新者・日時は、クライアントの値ではなくサーバ側で決める
create or replace function public.tasks_before_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.updated_by := auth.uid();
    new.created_at := now();
    new.updated_at := now();
    new.status := 'todo';
  else
    -- 所属グループ・作成者・作成日時は変えさせない
    new.group_id := old.group_id;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    new.updated_by := auth.uid();
    new.updated_at := now();
    -- 状態の変更は update_task_status(担当者本人)だけが行える
    if new.status is distinct from old.status
       and coalesce(current_setting('app.status_update', true), '') <> '1' then
      raise exception 'forbidden';
    end if;
  end if;

  -- 担当者は、そのグループの参加中メンバーだけ(変更したときのみ確認)
  if new.assignee_id is not null
     and (tg_op = 'INSERT' or new.assignee_id is distinct from old.assignee_id) then
    if not exists (
      select 1 from public.members m
       where m.group_id = new.group_id
         and m.user_id = new.assignee_id
         and m.status = 'active'
    ) then
      raise exception 'forbidden';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists tasks_before_write on public.tasks;
create trigger tasks_before_write
  before insert or update on public.tasks
  for each row execute function public.tasks_before_write();

alter table public.tasks enable row level security;

drop policy if exists tasks_select on public.tasks;
create policy tasks_select on public.tasks
  for select to authenticated using (public.is_active_member(group_id));

drop policy if exists tasks_insert on public.tasks;
create policy tasks_insert on public.tasks
  for insert to authenticated
  with check (public.is_active_member(group_id));

-- 内容・担当者・期限の変更は作成者とリーダーだけ
drop policy if exists tasks_update on public.tasks;
create policy tasks_update on public.tasks
  for update to authenticated
  using (public.is_active_member(group_id)
         and (created_by = auth.uid() or public.is_leader(group_id)))
  with check (public.is_active_member(group_id));

drop policy if exists tasks_delete on public.tasks;
create policy tasks_delete on public.tasks
  for delete to authenticated
  using (public.is_active_member(group_id)
         and (created_by = auth.uid() or public.is_leader(group_id)));

-- ------------------------------------------------------------
-- update_task_status(p_task, p_status)
-- 担当者本人だけが実行でき、状態と最後に更新した人・日時だけを変える
-- ------------------------------------------------------------
create or replace function public.update_task_status(p_task uuid, p_status text)
returns public.tasks
language plpgsql
security definer
set search_path = public
as $$
declare
  v_task public.tasks%rowtype;
begin
  if auth.uid() is null then
    raise exception 'forbidden';
  end if;
  if p_status not in ('todo', 'doing', 'done') then
    raise exception 'forbidden';
  end if;

  select * into v_task from public.tasks where id = p_task for update;
  if not found then
    raise exception 'not_found';
  end if;
  if not public.is_active_member(v_task.group_id) then
    raise exception 'not_member';
  end if;
  if v_task.assignee_id is distinct from auth.uid() then
    raise exception 'forbidden';
  end if;

  perform set_config('app.status_update', '1', true);  -- このトランザクションだけ状態変更を許可
  update public.tasks
     set status = p_status, updated_by = auth.uid(), updated_at = now()
   where id = p_task
   returning * into v_task;

  return v_task;
end;
$$;
