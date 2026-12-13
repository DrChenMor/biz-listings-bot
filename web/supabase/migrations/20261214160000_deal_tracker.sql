-- The deal tracker's picture of each deal: where it stands, who it waits on, and when it last looked.
alter table public.tracking
  add column if not exists where_now text,
  add column if not exists waiting_on text,
  add column if not exists where_at timestamptz,
  add column if not exists where_stamp text;
