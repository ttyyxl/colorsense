-- ============================================================
-- B04 异步生成与额度（FR-06-04）
-- TCB（腾讯云开发 PostgreSQL）兼容版：不引用 anon/authenticated。
-- 幂等，可重复执行。
-- ============================================================

create table if not exists cs_generation_tasks (
  id              uuid primary key default gen_random_uuid(),
  user_id         text not null,
  request_key     text not null,
  diagnosis_id    text not null,
  params          jsonb not null default '{}'::jsonb,
  model           text not null,
  status          text not null default 'queued'
                  check (status in ('queued', 'running', 'succeeded', 'partial', 'failed', 'cancelled')),
  total           integer not null check (total between 1 and 6),
  succeeded       integer not null default 0 check (succeeded >= 0),
  failed          integer not null default 0 check (failed >= 0),
  quota_consumed  integer not null default 0 check (quota_consumed >= 0),
  created_at      timestamptz not null default now(),
  started_at      timestamptz,
  finished_at     timestamptz,
  updated_at      timestamptz not null default now(),
  constraint cs_generation_tasks_request_key_uidx unique (user_id, request_key)
);

create index if not exists cs_generation_tasks_user_created_idx
  on cs_generation_tasks (user_id, created_at desc);

create table if not exists cs_generation_task_items (
  id          uuid primary key default gen_random_uuid(),
  task_id     uuid not null references cs_generation_tasks (id) on delete cascade,
  position    integer not null check (position between 1 and 6),
  status      text not null default 'pending'
              check (status in ('pending', 'running', 'succeeded', 'failed', 'cancelled')),
  image_url   text,
  error_code  text,
  started_at  timestamptz,
  finished_at timestamptz,
  constraint cs_generation_task_items_position_uidx unique (task_id, position)
);

create index if not exists cs_generation_task_items_task_idx
  on cs_generation_task_items (task_id, position);

alter table cs_generation_tasks enable row level security;
alter table cs_generation_task_items enable row level security;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant usage on schema public to service_role';
    execute 'grant all privileges on table cs_generation_tasks to service_role';
    execute 'grant all privileges on table cs_generation_task_items to service_role';
    execute 'drop policy if exists cs_generation_tasks_service_all on cs_generation_tasks';
    execute 'create policy cs_generation_tasks_service_all on cs_generation_tasks
             for all to service_role using (true) with check (true)';
    execute 'drop policy if exists cs_generation_task_items_service_all on cs_generation_task_items';
    execute 'create policy cs_generation_task_items_service_all on cs_generation_task_items
             for all to service_role using (true) with check (true)';
  end if;
end $$;
