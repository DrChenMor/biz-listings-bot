-- FlipHTML5 reports saved as PDFs. Someone pastes a flipbook's link on a business's page; the website checks the
-- link, starts an upload into the business's Drive folder (as Tom) and adds a row here. The bot on GitHub
-- (python -m bizbot flipbooks) makes the PDF from the book's page pictures and sends it to that upload address, so it
-- never needs a Google sign-in. upload_url is Google's address for sending that one file: it lasts a week and is
-- cleared once used.
create table if not exists public.flipbooks (
  id bigint generated always as identity primary key,
  business_id text not null references public.businesses (id) on delete cascade,
  link text not null,
  book text not null,
  title text,
  page_count integer,
  file_name text not null,
  upload_url text,
  status text not null default 'queued' check (status in ('queued', 'working', 'done', 'failed')),
  problem text,
  pages_saved integer,
  drive_file_id text,
  asked_by text,
  asked_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);
create index if not exists flipbooks_queue on public.flipbooks (status, asked_at);
create index if not exists flipbooks_business on public.flipbooks (business_id, asked_at desc);

alter table public.flipbooks enable row level security;
