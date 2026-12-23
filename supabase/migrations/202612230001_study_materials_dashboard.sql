create table if not exists public.studysetu_admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);

-- Add the administrator's Supabase Auth user ID to this table after migration.
alter table public.studysetu_admins enable row level security;
revoke all on public.studysetu_admins from public, anon, authenticated;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.studysetu_admins
    where user_id = auth.uid()
  )
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated;

create table if not exists public.study_materials (
  id uuid primary key default gen_random_uuid(),
  title text not null default '',
  description text,
  category text not null default 'Resources',
  subject text not null default '',
  board text not null default '',
  academic_year text not null default '',
  section text not null default 'Bihar Board 12th',
  status text not null default 'draft',
  path text not null default '',
  created_at timestamptz not null default now()
);

alter table public.study_materials
  add column if not exists title text not null default '',
  add column if not exists description text,
  add column if not exists category text not null default 'Resources',
  add column if not exists subject text not null default '',
  add column if not exists board text not null default '',
  add column if not exists academic_year text not null default '',
  add column if not exists section text not null default 'Bihar Board 12th',
  add column if not exists status text not null default 'draft',
  add column if not exists path text not null default '',
  add column if not exists created_at timestamptz not null default now();

update public.study_materials
set status = 'draft'
where status not in ('published', 'draft');

alter table public.study_materials
  drop constraint if exists study_materials_status_check;

alter table public.study_materials
  add constraint study_materials_status_check
  check (status in ('published', 'draft'));

create index if not exists study_materials_created_at_idx
  on public.study_materials (created_at desc);

create unique index if not exists study_materials_path_unique_idx
  on public.study_materials (path)
  where path <> '';

alter table public.study_materials enable row level security;
grant select on public.study_materials to anon, authenticated;
grant insert, update, delete on public.study_materials to authenticated;

do $$
declare
  existing_policy record;
begin
  for existing_policy in
    select policyname
    from pg_policies
    where schemaname = 'public'
      and tablename = 'study_materials'
  loop
    execute format('drop policy %I on public.study_materials', existing_policy.policyname);
  end loop;
end
$$;

create policy "study materials published or admin read"
  on public.study_materials for select
  to anon, authenticated
  using (status = 'published' or public.is_admin());

create policy "study materials admin insert"
  on public.study_materials for insert
  to authenticated
  with check (public.is_admin());

create policy "study materials admin update"
  on public.study_materials for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy "study materials admin delete"
  on public.study_materials for delete
  to authenticated
  using (public.is_admin());

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('study-materials', 'study-materials', true, 20971520, array['application/pdf'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "study materials public file read" on storage.objects;
drop policy if exists "study materials admin file upload" on storage.objects;
drop policy if exists "study materials admin file delete" on storage.objects;

create policy "study materials public file read"
  on storage.objects for select
  to anon, authenticated
  using (
    bucket_id = 'study-materials'
    and exists (
      select 1
      from public.study_materials
      where study_materials.path = storage.objects.name
        and study_materials.status = 'published'
    )
  );

create policy "study materials admin file upload"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'study-materials' and public.is_admin());

create policy "study materials admin file delete"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'study-materials' and public.is_admin());

do $$
begin
  if to_regclass('public.pdfs') is null then
    execute $view$
      create view public.pdfs
      with (security_invoker = true)
      as
      select id, title, subject, path, created_at, section
      from public.study_materials
      where status = 'published'
    $view$;
  end if;
end
$$;

grant select on public.pdfs to anon, authenticated;
