-- The deal buttons. A press can queue an email; the Apps Script in Tom's deals account turns it into a Gmail draft
-- within 5 minutes, in the business's email thread. Tom reads it and sends it himself. The email copier then sees
-- whether he sent it as it was, edited it, or left it, and whether they replied: the numbers on the Log page.
create table if not exists public.drafts (
  id bigint generated always as identity primary key,
  business_id text not null references public.businesses (id) on delete cascade,
  template text not null,
  recipients text[] not null,
  subject text not null,
  body text not null,
  thread_id text,
  status text not null default 'queued'
    check (status in ('queued', 'in_gmail', 'failed', 'sent', 'not_sent', 'cancelled')),
  error text,
  gmail_draft_id text,
  gmail_message_id text,
  outcome text check (outcome in ('as_is', 'edited')),
  similarity real,
  made_by text,
  made_at timestamptz not null default now(),
  in_gmail_at timestamptz,
  sent_at timestamptz,
  replied_at timestamptz
);
create index if not exists drafts_queue on public.drafts (status, made_at);
create index if not exists drafts_business on public.drafts (business_id, made_at desc);
create index if not exists drafts_thread on public.drafts (thread_id) where thread_id is not null;

-- Tom's own wording for a template. A template with no row here uses the starting version in web/lib/templates.ts.
create table if not exists public.templates (
  key text primary key,
  subject text not null,
  body text not null,
  updated_at timestamptz not null default now(),
  updated_by text
);

-- Small settings the emails use: Tom's booking link and the name the emails are signed with.
create table if not exists public.settings (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now(),
  updated_by text
);

-- The day of the first meeting, once it's booked.
alter table public.tracking add column if not exists meeting_on date;

alter table public.drafts enable row level security;
alter table public.templates enable row level security;
alter table public.settings enable row level security;
