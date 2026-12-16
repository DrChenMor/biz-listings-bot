-- Stories: every agent step belongs to one story (an email, a task, an enquiry), so the desk can show each one as a
-- row of steps (done, working, waiting for Tom, stuck) instead of loose log lines. Nothing existing changes or goes:
-- old activity rows have no story and show as before.
alter table public.activity
  add column if not exists agent text,          -- which agent did it: Inbox agent, Mail sorter, Reply reader, Sender…
  add column if not exists story text,          -- the story it belongs to: mail:<gmail id>, task:<action id>, enquiry:<id>
  add column if not exists story_title text,    -- the story's name, set by its first step: "Email from Jo, 3 files"
  add column if not exists state text not null default 'done'
    check (state in ('done', 'working', 'waiting', 'stuck'));
create index if not exists activity_story on public.activity (story, at);

-- The inbox agent's own record of each broker email it looked after.
alter table public.mail
  add column if not exists filed_at timestamptz,     -- attachments checked into the deal's Drive folder
  add column if not exists files_saved int,          -- how many it saved there itself (the copier saves the rest)
  add column if not exists gmail_done text;          -- what it did in Gmail: labelled / moved / kept (needs Tom)

-- A read request remembers which story asked for it, so the document reader adds its step to that story.
alter table public.read_requests add column if not exists story text;

-- The inbox secretary's read of each email (bizbot/broker/secretary.py): what it is, whether Tom needs to see it, and
-- its note to Tom. The website's inbox agent follows it in Gmail.
alter table public.mail add column if not exists plan jsonb;
