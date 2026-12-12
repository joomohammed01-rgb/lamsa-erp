-- =====================================================================
-- نظام إدارة شركة لمسة (Lamsa ERP) - قاعدة البيانات والصلاحيات والتخزين
-- =====================================================================

create extension if not exists "pgcrypto";

-- 1. جدول المستخدمين والصلاحيات (مرتبط بـ auth.users)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  phone text not null unique,
  role text not null check (role in ('owner', 'accounting', 'warehouse', 'technician')),
  department text check (department in ('cutting', 'welding', 'painting', 'finishing', 'general')),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- دالة مساعدة لجلب دور المستخدم الحالي
create or replace function public.get_my_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select role from public.profiles where id = auth.uid() and is_active = true;
$$;

-- 2. كتالوج التسعير (بالقطعة أو بالمتر)
create table if not exists public.pricing_items (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  pricing_type text not null check (pricing_type in ('piece', 'meter')),
  unit_price numeric(12,2) not null default 0 check (unit_price >= 0),
  notes text,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- 3. المشاريع
create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  client_name text not null,
  client_phone text,
  title text not null,
  status text not null default 'active' check (status in ('active', 'completed', 'archived')),
  is_locked boolean not null default false,
  notes text,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);

-- دفعات العملاء ومواعيد الاستحقاق
create table if not exists public.project_payments (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  amount numeric(12,2) not null check (amount > 0),
  payment_type text not null default 'paid' check (payment_type in ('paid', 'scheduled')),
  due_date date not null,
  paid_at timestamptz,
  notes text,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);

-- 4. أوامر الشغل
create table if not exists public.work_orders (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  wo_number text not null,
  pricing_item_id uuid references public.pricing_items(id),
  item_name text not null,
  pricing_type text not null default 'piece' check (pricing_type in ('piece', 'meter')),
  quantity numeric(12,3) not null default 1 check (quantity > 0),
  length_m numeric(12,3),
  width_m numeric(12,3),
  measured_meters numeric(12,3) not null default 0 check (measured_meters >= 0),
  unit_price numeric(12,2) not null default 0 check (unit_price >= 0),
  total_price numeric(12,2) not null default 0 check (total_price >= 0),
  description text,
  screenshot_urls jsonb not null default '[]'::jsonb,
  status text not null default 'new' check (status in ('new', 'in_progress', 'ready', 'delivered')),
  delivery_date date,
  is_locked boolean not null default false,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- المكلفون بأمر الشغل
create table if not exists public.work_order_assignees (
  id uuid primary key default gen_random_uuid(),
  work_order_id uuid not null references public.work_orders(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  unique (work_order_id, user_id)
);

-- مراحل تنفيذ أمر الشغل (تجهيز / لحام / دهان / فينش / جاهز للتسليم)
create table if not exists public.work_order_stages (
  id uuid primary key default gen_random_uuid(),
  work_order_id uuid not null references public.work_orders(id) on delete cascade,
  stage_name text not null,
  department text not null check (department in ('cutting', 'welding', 'painting', 'finishing', 'general')),
  stage_order int not null default 1,
  status text not null default 'pending' check (status in ('pending', 'in_progress', 'completed')),
  completed_by uuid references public.profiles(id),
  completed_at timestamptz
);

-- 5. المخزن وصرف الخامات
create table if not exists public.inventory_items (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  unit text not null default 'قطعة',
  stock_qty numeric(12,3) not null default 0,
  min_stock_qty numeric(12,3) not null default 0,
  avg_unit_cost numeric(12,2) not null default 0 check (avg_unit_cost >= 0),
  updated_at timestamptz not null default now()
);

create table if not exists public.inventory_movements (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.inventory_items(id) on delete restrict,
  movement_type text not null check (movement_type in ('in', 'out', 'adjustment')),
  qty numeric(12,3) not null check (qty > 0),
  unit_cost numeric(12,2) not null default 0 check (unit_cost >= 0),
  total_cost numeric(12,2) not null default 0 check (total_cost >= 0),
  work_order_id uuid references public.work_orders(id) on delete set null,
  project_id uuid references public.projects(id) on delete set null,
  notes text,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);

-- 6. الموردين والفواتير والمرتجعات والدفعات
create table if not exists public.suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  supply_type text,
  phone text,
  notes text,
  created_at timestamptz not null default now()
);

create table if not exists public.supplier_invoices (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references public.suppliers(id) on delete cascade,
  invoice_number text,
  doc_type text not null default 'invoice' check (doc_type in ('invoice', 'return')),
  inventory_item_id uuid references public.inventory_items(id) on delete set null,
  inventory_qty numeric(12,3) default 0,
  project_id uuid references public.projects(id) on delete set null,
  total_amount numeric(12,2) not null check (total_amount >= 0),
  paid_now numeric(12,2) not null default 0 check (paid_now >= 0),
  due_date date,
  is_locked boolean not null default false,
  notes text,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);

create table if not exists public.supplier_payments (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references public.suppliers(id) on delete cascade,
  amount numeric(12,2) not null check (amount > 0),
  payment_kind text not null default 'settlement' check (payment_kind in ('settlement', 'advance')),
  payment_date date not null default current_date,
  is_locked boolean not null default false,
  notes text,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);

-- 7. الخزنة وحركات الداخل والخارج
create table if not exists public.treasury_transactions (
  id uuid primary key default gen_random_uuid(),
  direction text not null check (direction in ('in', 'out')),
  category text not null check (category in (
    'client_payment', 'deposit', 'supplier_payment', 'payroll', 'advance', 'expense', 'refund'
  )),
  amount numeric(12,2) not null check (amount > 0),
  description text not null,
  project_id uuid references public.projects(id) on delete set null,
  supplier_id uuid references public.suppliers(id) on delete set null,
  payroll_week_id uuid,
  is_locked boolean not null default false,
  tx_date timestamptz not null default now(),
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);

-- 8. المرتبات الأسبوعية وتقفيل الفترات
create table if not exists public.payroll_weeks (
  id uuid primary key default gen_random_uuid(),
  week_label text not null,
  start_date date not null,
  end_date date not null,
  is_closed boolean not null default false,
  closed_at timestamptz,
  closed_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);

alter table public.treasury_transactions
  add constraint fk_treasury_payroll_week
  foreign key (payroll_week_id) references public.payroll_weeks(id) on delete set null;

create table if not exists public.payroll_entries (
  id uuid primary key default gen_random_uuid(),
  payroll_week_id uuid not null references public.payroll_weeks(id) on delete cascade,
  employee_id uuid not null references public.profiles(id) on delete cascade,
  base_salary numeric(12,2) not null default 0,
  bonus numeric(12,2) not null default 0,
  advances_taken numeric(12,2) not null default 0,
  carried_advance_in numeric(12,2) not null default 0,
  deductions numeric(12,2) not null default 0,
  net_payout numeric(12,2) not null default 0,
  carried_advance_out numeric(12,2) not null default 0,
  notes text,
  unique (payroll_week_id, employee_id)
);

-- 9. سجل التعديلات (Audit Log)
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id),
  actor_name text,
  action text not null,
  entity_type text not null,
  entity_id text,
  details jsonb default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- =====================================================================
-- تفعيل Row Level Security (RLS) وسياسات الوصول
-- =====================================================================
alter table public.profiles enable row level security;
alter table public.pricing_items enable row level security;
alter table public.projects enable row level security;
alter table public.project_payments enable row level security;
alter table public.work_orders enable row level security;
alter table public.work_order_assignees enable row level security;
alter table public.work_order_stages enable row level security;
alter table public.inventory_items enable row level security;
alter table public.inventory_movements enable row level security;
alter table public.suppliers enable row level security;
alter table public.supplier_invoices enable row level security;
alter table public.supplier_payments enable row level security;
alter table public.treasury_transactions enable row level security;
alter table public.payroll_weeks enable row level security;
alter table public.payroll_entries enable row level security;
alter table public.audit_logs enable row level security;

-- سياسات profiles
create policy "profiles_select_authenticated" on public.profiles
  for select to authenticated
  using (id = auth.uid() or public.get_my_role() in ('owner', 'accounting'));

create policy "profiles_manage_owner" on public.profiles
  for all to authenticated
  using (public.get_my_role() = 'owner')
  with check (public.get_my_role() = 'owner');

-- سياسات pricing_items
create policy "pricing_select_authenticated" on public.pricing_items
  for select to authenticated using (true);

create policy "pricing_write_owner_accounting" on public.pricing_items
  for all to authenticated
  using (public.get_my_role() in ('owner', 'accounting'))
  with check (public.get_my_role() in ('owner', 'accounting'));

-- سياسات projects & project_payments
create policy "projects_select_authenticated" on public.projects
  for select to authenticated using (true);

create policy "projects_write_owner_accounting" on public.projects
  for all to authenticated
  using (public.get_my_role() in ('owner', 'accounting') and (not is_locked or public.get_my_role() = 'owner'))
  with check (public.get_my_role() in ('owner', 'accounting') and (not is_locked or public.get_my_role() = 'owner'));

create policy "payments_select_owner_accounting" on public.project_payments
  for select to authenticated
  using (public.get_my_role() in ('owner', 'accounting'));

create policy "payments_write_owner_accounting" on public.project_payments
  for all to authenticated
  using (public.get_my_role() in ('owner', 'accounting'))
  with check (public.get_my_role() in ('owner', 'accounting'));

-- سياسات work_orders, assignees, stages
create policy "wo_select_authenticated" on public.work_orders
  for select to authenticated using (true);

create policy "wo_insert_staff" on public.work_orders
  for insert to authenticated
  with check (public.get_my_role() in ('owner', 'accounting', 'technician'));

create policy "wo_update_staff" on public.work_orders
  for update to authenticated
  using (
    public.get_my_role() in ('owner', 'accounting', 'technician')
    and (not is_locked or public.get_my_role() = 'owner')
  )
  with check (
    public.get_my_role() in ('owner', 'accounting', 'technician')
    and (not is_locked or public.get_my_role() = 'owner')
  );

create policy "wo_delete_owner" on public.work_orders
  for delete to authenticated
  using (public.get_my_role() = 'owner');

create policy "assignees_select" on public.work_order_assignees
  for select to authenticated using (true);

create policy "assignees_write" on public.work_order_assignees
  for all to authenticated
  using (public.get_my_role() in ('owner', 'accounting', 'technician'))
  with check (public.get_my_role() in ('owner', 'accounting', 'technician'));

create policy "stages_select" on public.work_order_stages
  for select to authenticated using (true);

create policy "stages_write" on public.work_order_stages
  for all to authenticated
  using (public.get_my_role() in ('owner', 'accounting', 'technician'))
  with check (public.get_my_role() in ('owner', 'accounting', 'technician'));

-- سياسات المخزن
create policy "inv_items_select" on public.inventory_items
  for select to authenticated
  using (public.get_my_role() in ('owner', 'accounting', 'warehouse', 'technician'));

create policy "inv_items_write" on public.inventory_items
  for all to authenticated
  using (public.get_my_role() in ('owner', 'accounting', 'warehouse'))
  with check (public.get_my_role() in ('owner', 'accounting', 'warehouse'));

create policy "inv_mov_select" on public.inventory_movements
  for select to authenticated
  using (public.get_my_role() in ('owner', 'accounting', 'warehouse', 'technician'));

create policy "inv_mov_insert" on public.inventory_movements
  for insert to authenticated
  with check (public.get_my_role() in ('owner', 'accounting', 'warehouse'));

-- سياسات الموردين
create policy "suppliers_select" on public.suppliers
  for select to authenticated
  using (public.get_my_role() in ('owner', 'accounting'));

create policy "suppliers_write" on public.suppliers
  for all to authenticated
  using (public.get_my_role() in ('owner', 'accounting'))
  with check (public.get_my_role() in ('owner', 'accounting'));

create policy "sup_inv_select" on public.supplier_invoices
  for select to authenticated
  using (public.get_my_role() in ('owner', 'accounting'));

create policy "sup_inv_write" on public.supplier_invoices
  for all to authenticated
  using (public.get_my_role() in ('owner', 'accounting') and (not is_locked or public.get_my_role() = 'owner'))
  with check (public.get_my_role() in ('owner', 'accounting') and (not is_locked or public.get_my_role() = 'owner'));

create policy "sup_pay_select" on public.supplier_payments
  for select to authenticated
  using (public.get_my_role() in ('owner', 'accounting'));

create policy "sup_pay_write" on public.supplier_payments
  for all to authenticated
  using (public.get_my_role() in ('owner', 'accounting') and (not is_locked or public.get_my_role() = 'owner'))
  with check (public.get_my_role() in ('owner', 'accounting') and (not is_locked or public.get_my_role() = 'owner'));

-- سياسات الخزنة
create policy "treasury_select" on public.treasury_transactions
  for select to authenticated
  using (public.get_my_role() in ('owner', 'accounting'));

create policy "treasury_write" on public.treasury_transactions
  for all to authenticated
  using (public.get_my_role() in ('owner', 'accounting') and (not is_locked or public.get_my_role() = 'owner'))
  with check (public.get_my_role() in ('owner', 'accounting') and (not is_locked or public.get_my_role() = 'owner'));

-- سياسات المرتبات الأسبوعية
create policy "payroll_weeks_select" on public.payroll_weeks
  for select to authenticated
  using (public.get_my_role() in ('owner', 'accounting'));

create policy "payroll_weeks_write" on public.payroll_weeks
  for all to authenticated
  using (public.get_my_role() = 'owner' or (public.get_my_role() = 'accounting' and not is_closed))
  with check (public.get_my_role() = 'owner' or (public.get_my_role() = 'accounting' and not is_closed));

create policy "payroll_entries_select" on public.payroll_entries
  for select to authenticated
  using (public.get_my_role() in ('owner', 'accounting') or employee_id = auth.uid());

create policy "payroll_entries_write" on public.payroll_entries
  for all to authenticated
  using (
    public.get_my_role() = 'owner'
    or (
      public.get_my_role() = 'accounting'
      and exists (select 1 from public.payroll_weeks w where w.id = payroll_week_id and not w.is_closed)
    )
  )
  with check (
    public.get_my_role() = 'owner'
    or (
      public.get_my_role() = 'accounting'
      and exists (select 1 from public.payroll_weeks w where w.id = payroll_week_id and not w.is_closed)
    )
  );

-- سياسات سجل التعديلات
create policy "audit_select" on public.audit_logs
  for select to authenticated
  using (public.get_my_role() in ('owner', 'accounting'));

create policy "audit_insert" on public.audit_logs
  for insert to authenticated
  with check (auth.uid() is not null);

-- =====================================================================
-- حاوية التخزين (Storage) لصور اسكرين شوت أوامر الشغل
-- =====================================================================
insert into storage.buckets (id, name, public)
values ('work-order-screenshots', 'work-order-screenshots', true)
on conflict (id) do nothing;

create policy "screenshots_public_read" on storage.objects
  for select using (bucket_id = 'work-order-screenshots');

create policy "screenshots_auth_upload" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'work-order-screenshots');
