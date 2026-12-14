-- The mail sorter's check on each email: is it really about the deal it was filed under?
-- checked: this (yes), moved (filed under the right deal now), other (a business not on the desk), none (no business,
-- like a welcome email), unsure (Tom was asked).
alter table public.mail
  add column if not exists checked text,
  add column if not exists about text,
  add column if not exists checked_at timestamptz;
