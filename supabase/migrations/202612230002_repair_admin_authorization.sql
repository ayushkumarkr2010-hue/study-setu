-- Repairs the zero-argument RPC expected by the dashboard. Authorization is
-- based solely on auth.uid(), never on a submitted email address.
create table if not exists public.studysetu_admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);

alter table public.studysetu_admins enable row level security;
revoke all on table public.studysetu_admins from public, anon, authenticated;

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
  );
$$;

revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- Refresh PostgREST metadata so rpc('is_admin') resolves its zero-argument signature.
notify pgrst, 'reload schema';
