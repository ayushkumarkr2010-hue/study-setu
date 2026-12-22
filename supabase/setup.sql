-- Before running: replace YOUR-ADMIN-USER-ID below with your user ID.
create function public.is_admin() returns boolean language sql stable
as $$ select coalesce(auth.uid() = 'YOUR-ADMIN-USER-ID'::uuid, false) $$;

create table public.pdfs (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  subject text not null,
  path text not null unique,
  created_at timestamptz not null default now()
);
alter table public.pdfs enable row level security;
grant select on public.pdfs to anon, authenticated;
grant insert, delete on public.pdfs to authenticated;
create policy "read" on public.pdfs for select using (true);
create policy "admin insert" on public.pdfs for insert to authenticated with check (public.is_admin());
create policy "admin delete" on public.pdfs for delete to authenticated using (public.is_admin());

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('pdfs', 'pdfs', true, 20971520, array['application/pdf']);
create policy "admin file read" on storage.objects for select to authenticated using (bucket_id = 'pdfs' and public.is_admin());
create policy "admin file upload" on storage.objects for insert to authenticated with check (bucket_id = 'pdfs' and public.is_admin());
create policy "admin file delete" on storage.objects for delete to authenticated using (bucket_id = 'pdfs' and public.is_admin());
