-- Tom's one-line status for each business, finer than the stage: "Meeting Fri 11 Dec with the broker about the offer",
-- "Emailed the broker to arrange a meeting". Shown in the quick view and on the card; each change goes to the history.
alter table public.tracking
  add column if not exists status_note text,
  add column if not exists status_note_at timestamptz,
  add column if not exists status_note_by text;
