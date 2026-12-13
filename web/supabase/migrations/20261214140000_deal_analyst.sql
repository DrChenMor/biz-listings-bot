-- The deal analyst's preliminary review (after the document reader), Tom's decision on it, and the new log events.
alter table public.evaluations add column if not exists analysis jsonb;
alter table public.agent_lessons drop constraint if exists agent_lessons_answer_check;
alter table public.agent_lessons add constraint agent_lessons_answer_check check (answer in ('yes', 'no', 'changed', 'more'));
alter table public.todo_events drop constraint if exists todo_events_event_check;
alter table public.todo_events add constraint todo_events_event_check check (event in
  ('opened', 'link', 'done', 'skipped', 'undone', 'approved', 'changed', 'declined', 'sign_requested', 'moved', 'decided', 'reviewed'));
