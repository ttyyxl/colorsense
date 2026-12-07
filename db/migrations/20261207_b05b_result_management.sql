-- ============================================================
-- B05 结果管理（FR-06-05）：选图 / 排序 / 封面 / 裁剪视图 / 单张重生
-- 在 B04 的 cs_generation_tasks / cs_generation_task_items 上增量追加。
-- TCB 兼容、幂等，可重复执行。
-- ============================================================

alter table cs_generation_tasks
  add column if not exists cover_item_id uuid;

alter table cs_generation_tasks
  add column if not exists extra_quota integer not null default 0;

alter table cs_generation_task_items
  add column if not exists is_selected boolean not null default false;

alter table cs_generation_task_items
  add column if not exists sort_order integer;

alter table cs_generation_task_items
  add column if not exists crop jsonb;

alter table cs_generation_task_items
  add column if not exists regenerate_count integer not null default 0;

create index if not exists cs_generation_task_items_selected_idx
  on cs_generation_task_items (task_id, is_selected, sort_order);
