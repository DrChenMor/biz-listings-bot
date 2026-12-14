-- The agents' brain, which Tom can see and correct, and the after-meeting agent.

-- A lesson Tom corrected ("what it should learn is...") or told the agents to forget.
alter table public.agent_lessons
  add column if not exists correction text,
  add column if not exists ignored boolean not null default false,
  add column if not exists corrected_by text,
  add column if not exists corrected_at timestamptz;

-- Rules every agent (or one agent) follows, in Tom's words. The coach agent proposes rules from repeated lessons;
-- Tom makes them active, changes them or says no. Agents read only active rules.
create table if not exists public.agent_rules (
  id bigint generated always as identity primary key,
  agent text not null default 'all',
  rule text not null,
  status text not null default 'active' check (status in ('active', 'proposed', 'off', 'declined')),
  why text,
  made_by text,
  made_at timestamptz not null default now(),
  changed_by text,
  changed_at timestamptz
);
create index if not exists agent_rules_status on public.agent_rules (status, agent);
alter table public.agent_rules enable row level security;

-- Tom's notes or a transcript from a meeting with the owner (typed on the deal page, or a Drive file the agent read).
create table if not exists public.meeting_notes (
  id bigint generated always as identity primary key,
  business_id text not null references public.businesses (id) on delete cascade,
  met_on date,
  notes text not null,
  source text not null default 'typed',
  added_by text,
  added_at timestamptz not null default now()
);
create index if not exists meeting_notes_business on public.meeting_notes (business_id, added_at desc);
alter table public.meeting_notes enable row level security;

-- The after-meeting agent's debrief: what was learned, the Deal Analysis figures it found (with sources) and what to
-- ask next. stamp: what it read, so it writes again only when something new arrives.
create table if not exists public.debriefs (
  business_id text primary key references public.businesses (id) on delete cascade,
  summary jsonb not null,
  stamp text,
  made_at timestamptz not null default now(),
  applied_at timestamptz,
  applied_by text
);
alter table public.debriefs enable row level security;
