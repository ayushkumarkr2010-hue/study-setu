-- Keeps existing rows usable by assigning the Bihar Board section as the legacy default.
-- No RLS policies or authentication settings are changed by this migration.
alter table public.pdfs
  add column if not exists section text not null default 'Bihar Board 12th';

alter table public.pdfs
  drop constraint if exists pdfs_section_check;

alter table public.pdfs
  add constraint pdfs_section_check
  check (section in ('Bihar Board 12th', 'CUET'));
