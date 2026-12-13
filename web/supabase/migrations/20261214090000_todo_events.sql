-- Every tap on the To do list, kept for the smarter agent: what Tom opened, did, removed, undid, approved or changed,
-- on which kind of task, and how long it had waited. The agent reads the removals as lessons; the rest is for building it.
create table if not exists public.todo_events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  by text not null,
  business_id text references public.businesses (id) on delete cascade,
  item_key text not null,
  item_kind text not null,
  agent_kind text,
  event text not null check (event in ('opened', 'link', 'done', 'skipped', 'undone', 'approved', 'changed', 'declined', 'sign_requested', 'moved')),
  title text,
  detail jsonb,
  waited_seconds integer
);
create index if not exists todo_events_at on public.todo_events (at desc);
create index if not exists todo_events_business on public.todo_events (business_id, at desc);
alter table public.todo_events enable row level security;
