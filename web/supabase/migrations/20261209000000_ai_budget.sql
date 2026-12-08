-- AI spending, for any provider (Anthropic, Google, OpenAI, ...). Every call to an AI model is a row in ai_runs,
-- priced at the moment it runs, so a later price change never rewrites a past month. Before each call the helper
-- checks ai_caps: one overall monthly cap ('all') and an optional cap and on/off switch per helper. A model without a
-- row in ai_prices can't run, so nothing is ever spent at an unknown price. Prices are dollars per million tokens.
-- Only adds tables; nothing existing changes.

create table if not exists public.ai_prices (
  model text primary key,
  provider text not null,
  input numeric not null check (input >= 0),
  output numeric not null check (output >= 0),
  cache_read numeric check (cache_read >= 0),
  cache_write numeric check (cache_write >= 0),
  -- Some models cost more for long prompts: above long_over input tokens, long_input and long_output apply.
  long_over integer check (long_over > 0),
  long_input numeric check (long_input >= 0),
  long_output numeric check (long_output >= 0),
  note text,
  updated_by text,
  updated_at timestamptz not null default now()
);

create table if not exists public.ai_caps (
  helper text primary key,
  monthly_usd numeric check (monthly_usd >= 0),
  enabled boolean not null default true,
  updated_by text,
  updated_at timestamptz not null default now()
);

create table if not exists public.ai_runs (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  helper text not null,
  provider text not null,
  model text not null,
  business_id text references public.businesses (id) on delete set null,
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  cache_read_tokens integer not null default 0,
  cache_write_tokens integer not null default 0,
  cost_usd numeric(12, 6) not null default 0,
  saved_usd numeric(12, 6) not null default 0,
  status text not null check (status in ('ok', 'error', 'blocked')),
  note text
);
create index if not exists ai_runs_at on public.ai_runs (at desc);
create index if not exists ai_runs_business on public.ai_runs (business_id, at desc);

alter table public.ai_prices enable row level security;
alter table public.ai_caps enable row level security;
alter table public.ai_runs enable row level security;

insert into public.ai_caps (helper, monthly_usd, updated_by) values ('all', 20, 'Setup') on conflict (helper) do nothing;

-- Anthropic's list prices on 3 Nov 2026. Cache writes are the 5-minute rate (1.25 x input).
insert into public.ai_prices (model, provider, input, output, cache_read, cache_write, long_over, long_input, long_output, updated_by) values
  ('claude-opus-5-5', 'anthropic', 4, 20, 0.20, 5, null, null, null, 'Setup'),
  ('claude-sonnet-5-5', 'anthropic', 2, 10, 0.10, 2.5, null, null, null, 'Setup'),
  ('claude-haiku-5-5', 'anthropic', 0.10, 0.50, 0.01, 0.125, 100000, 0.50, 2.50, 'Setup'),
  ('claude-fable-5-2', 'anthropic', 8, 40, 0.20, 10, null, null, null, 'Setup')
on conflict (model) do nothing;
