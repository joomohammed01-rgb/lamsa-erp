-- =========================================================
-- تحديثات ومواءمة مخطط Lamsa ERP (PostgreSQL / Supabase)
-- =========================================================

-- 1) دعم صلاحيات المستخدمين في profiles
alter table public.profiles
  add column if not exists permissions jsonb not null default '{}'::jsonb;

-- 2) تحديث pricing_items لقبول letters_50cm مع piece و meter
alter table public.pricing_items
  drop constraint if exists pricing_items_pricing_type_check;

alter table public.pricing_items
  add constraint pricing_items_pricing_type_check
  check (pricing_type in ('piece', 'meter', 'letters_50cm'));

-- 3) تحديث work_orders لدعم maquette_code و letters_50cm
alter table public.work_orders
  add column if not exists maquette_code text;

alter table public.work_orders
  drop constraint if exists work_orders_pricing_type_check;

alter table public.work_orders
  add constraint work_orders_pricing_type_check
  check (pricing_type in ('piece', 'meter', 'letters_50cm'));

-- 4) جدول مهام أوامر الشغل work_order_tasks
create table if not exists public.work_order_tasks (
  id uuid primary key default gen_random_uuid(),
  work_order_id uuid references public.work_orders(id) on delete cascade,
  title text not null,
  notes text,
  assigned_to uuid references public.profiles(id) on delete set null,
  is_done boolean not null default false,
  done_by uuid references public.profiles(id) on delete set null,
  done_by_name text,
  done_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_wo_tasks_wo_id on public.work_order_tasks(work_order_id);
create index if not exists idx_wo_tasks_assigned on public.work_order_tasks(assigned_to);
create index if not exists idx_wo_tasks_done on public.work_order_tasks(is_done);

alter table public.work_order_tasks enable row level security;

drop policy if exists "wo_tasks_select_auth" on public.work_order_tasks;
create policy "wo_tasks_select_auth" on public.work_order_tasks
  for select to authenticated using (true);

drop policy if exists "wo_tasks_insert_auth" on public.work_order_tasks;
create policy "wo_tasks_insert_auth" on public.work_order_tasks
  for insert to authenticated with check (true);

drop policy if exists "wo_tasks_update_auth" on public.work_order_tasks;
create policy "wo_tasks_update_auth" on public.work_order_tasks
  for update to authenticated using (true) with check (true);

drop policy if exists "wo_tasks_delete_owner" on public.work_order_tasks;
create policy "wo_tasks_delete_owner" on public.work_order_tasks
  for delete to authenticated using (public.is_owner());

-- 5) مواءمة treasury_transactions مع حقول وتصنيفات واجهة الخزنة
alter table public.treasury_transactions
  add column if not exists client_id uuid,
  add column if not exists work_order_id uuid references public.work_orders(id) on delete set null,
  add column if not exists invoice_url text;

alter table public.treasury_transactions
  drop constraint if exists treasury_transactions_category_check;

alter table public.treasury_transactions
  add constraint treasury_transactions_category_check
  check (category in (
    'client_payment',
    'client_collection',
    'deposit',
    'vault_deposit',
    'supplier_payment',
    'payroll',
    'advance',
    'employee_advance',
    'expense',
    'general_expense',
    'refund'
  ));
