-- Tom's yes sends at once from the website (Gmail API, with the Google connection), or, if that can't, the Apps Script
-- sends it within 5 minutes. Whoever claims the draft first (queued -> sending) sends it; the other never does.
alter table public.drafts drop constraint if exists drafts_status_check;
alter table public.drafts add constraint drafts_status_check
  check (status in ('proposed', 'queued', 'sending', 'in_gmail', 'failed', 'sent', 'not_sent', 'cancelled'));
alter table public.drafts add column if not exists claimed_at timestamptz;
alter table public.google_connections add column if not exists scopes text;
