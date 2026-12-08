-- The Actions box: what's waiting for Tom on each deal. Most items are worked out from what the desk already knows
-- (a reply not answered, documents arrived, a draft left in Gmail, a meeting that happened, a follow-up due) and are
-- not stored. This table keeps what was decided about them (Done or Skip, by key, so a dismissed item stays gone),
-- what Tom or Chen asked for on a deal, and later what an agent proposes: agents propose here, a person approves.
-- Only adds a table; nothing existing changes.

create table if not exists public.actions (
  id bigint generated always as identity primary key,
  business_id text not null references public.businesses (id) on delete cascade,
  -- For an item the desk works out, which one it was ("reply:<gmail id>", "draft:12"). Blank for asks and proposals.
  key text,
  kind text not null,
  title text not null,
  detail text,
  payload jsonb not null default '{}',
  proposed_by text not null,
  status text not null default 'open' check (status in ('open', 'approved', 'done', 'skipped')),
  created_at timestamptz not null default now(),
  decided_by text,
  decided_at timestamptz,
  -- Asks have no key, and Postgres lets any number of blank keys through.
  constraint actions_key unique (business_id, key)
);
create index if not exists actions_open on public.actions (business_id) where status = 'open';

alter table public.actions enable row level security;
