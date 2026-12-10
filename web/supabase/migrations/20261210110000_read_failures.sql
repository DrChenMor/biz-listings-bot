-- The document reader remembers a folder it paid to read but couldn't, so it doesn't pay again every 30 minutes.
-- "Read the documents" on the deal page still tries again.
create table if not exists public.read_failures (
  business_id text primary key references public.businesses (id) on delete cascade,
  files text[] not null default '{}',
  error text,
  at timestamptz not null default now()
);
alter table public.read_failures enable row level security;
