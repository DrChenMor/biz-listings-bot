-- The document reader: Gemini reads the files in a deal's Drive folder and writes a summary, for any pipeline deal,
-- not only the ones the broker agent enquired about. Nothing existing changes or goes.

-- Deals Tom found himself have no enquiry.
alter table public.evaluations alter column enquiry_id drop not null;
-- Which file versions were read ("<id>@<modified time>"), so the same set is never paid for twice.
alter table public.evaluations add column if not exists files text[] not null default '{}';
-- What the reader wrote into blank Overview and Deal Review fields, with where it read it.
alter table public.evaluations add column if not exists filled jsonb not null default '{}';

-- "Read the documents" on a deal page: the next run reads that deal, whatever its stage.
create table if not exists public.read_requests (
  business_id text primary key references public.businesses (id) on delete cascade,
  requested_by text not null,
  requested_at timestamptz not null default now()
);
alter table public.read_requests enable row level security;
