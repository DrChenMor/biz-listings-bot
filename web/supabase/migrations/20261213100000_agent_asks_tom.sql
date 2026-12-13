-- The agent asks before each move and learns from Tom's answers.
-- A draft the agent wrote waits as 'proposed' with its question to Tom ("Can I tell Bonza you're interested and ask
-- for a meeting?"). Yes queues it with send = true: the Apps Script in Tom's account sends it (not just a draft).
-- Every yes, no and change is kept in agent_lessons, and the agent reads the latest ones before its next proposal.
alter table public.drafts drop constraint if exists drafts_status_check;
alter table public.drafts add constraint drafts_status_check
  check (status in ('proposed', 'queued', 'in_gmail', 'failed', 'sent', 'not_sent', 'cancelled'));
alter table public.drafts add column if not exists send boolean not null default false;
alter table public.drafts add column if not exists question text;

create table if not exists public.agent_lessons (
  id bigint generated always as identity primary key,
  business_id text references public.businesses (id) on delete cascade,
  kind text not null,
  question text,
  answer text not null check (answer in ('yes', 'no', 'changed')),
  before text,
  after text,
  note text,
  decided_by text,
  at timestamptz not null default now()
);
create index if not exists agent_lessons_at on public.agent_lessons (at desc);
alter table public.agent_lessons enable row level security;

-- Files a broker sent as links (Dropbox, Google Drive). The Apps Script saves them into the deal's Drive folder,
-- where the document reader finds them.
create table if not exists public.link_saves (
  id bigint generated always as identity primary key,
  business_id text not null references public.businesses (id) on delete cascade,
  url text not null,
  label text,
  status text not null default 'queued' check (status in ('queued', 'saved', 'failed', 'skipped')),
  file_name text,
  file_id text,
  error text,
  made_at timestamptz not null default now(),
  done_at timestamptz,
  unique (business_id, url)
);
alter table public.link_saves enable row level security;

-- No reply after 5 days: the agent sends the enquiry again by itself. follow_ups counts those.
alter table public.enquiries add column if not exists follow_ups int not null default 0;

-- A contact can be a phone number only.
alter table public.contacts alter column email drop not null;
alter table public.contacts add column if not exists phone text;
