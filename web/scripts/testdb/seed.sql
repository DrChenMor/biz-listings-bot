-- Made-up businesses for testing the deal buttons: one at each step that has a button, plus follow-up cases.
-- Every address is @example.com or @example.net, so nothing here can reach a real person.
insert into public.businesses (id, kind, site, status, name, suburb, route, url, email, first_seen, facts) values
  ('test-1', 'sale', 'bsale', 'For sale', 'Test Plumbing, Osborne Park', 'Osborne Park', 'Via broker', 'https://example.com/listing/1', null, now() - interval '3 days', '[{"label":"Asking price","value":"$450,000","source":"Test"}]'),
  ('test-2', 'sale', 'bsale', 'For sale', 'Test Dog Grooming, Fremantle', 'Fremantle', 'Private seller', 'https://example.com/listing/2', 'owner@example.net', now() - interval '2 days', '[]'),
  ('test-3', 'sale', 'business2sell', 'For sale', 'Test Signage, Malaga', 'Malaga', 'Via broker', 'https://example.com/listing/3', null, now() - interval '10 days', '[]'),
  ('test-4', 'sale', 'AnyBusiness', 'For sale', 'Test Cleaning, Joondalup', 'Joondalup', 'Via broker', 'https://example.com/listing/4', null, now() - interval '40 days', '[]'),
  ('test-5', 'sale', 'bsale', 'For sale', 'Test Physio Supplies, Subiaco', 'Subiaco', 'Via broker', 'https://example.com/listing/5', null, now() - interval '30 days', '[]'),
  ('test-6', 'sale', 'bsale', 'For sale', 'Test Courier Run, Canning Vale', 'Canning Vale', 'Via broker', 'https://example.com/listing/6', null, now() - interval '45 days', '[]'),
  ('test-7', 'sale', 'bsale', 'For sale', 'Test Pool Service, Rockingham', 'Rockingham', 'Via broker', 'https://example.com/listing/7', null, now() - interval '60 days', '[]'),
  ('test-8', 'sale', 'bsale', 'For sale', 'Test Bookkeeping, Perth', 'Perth', 'Via broker', 'https://example.com/listing/8', null, now() - interval '70 days', '[]');

insert into public.tracking (business_id, stage, approached_on, followed_up_on) values
  ('test-1', 'Shortlist', null, null),
  ('test-2', 'Shortlist', null, null),
  ('test-3', 'Approached', current_date - 6, null),
  ('test-4', 'Approached', current_date - 30, current_date - 9),
  ('test-5', 'Documents in', current_date - 25, null),
  ('test-6', 'First meet', current_date - 35, null),
  ('test-7', 'Deal analysis', current_date - 50, null),
  ('test-8', 'Deal bundle', current_date - 60, null);

insert into public.contacts (business_id, email, name, role, added_by) values
  ('test-1', 'sam@example.com', 'Sam Broker', 'Broker', 'Test seed'),
  ('test-3', 'jo@example.com', 'Jo Agent', 'Broker', 'Test seed'),
  ('test-4', 'lee@example.com', null, 'Broker', 'Test seed'),
  ('test-5', 'pat@example.com', 'Pat Seller-Agent', 'Broker', 'Test seed'),
  ('test-6', 'kim@example.com', 'Kim Broker', 'Broker', 'Test seed'),
  ('test-8', 'max@example.com', 'Dr Max Smith', 'Broker', 'Test seed');

-- An email thread for test-5, so its Meet draft is a reply in that thread.
insert into public.mail (gmail_id, business_id, thread_id, sent_at, sender, recipients, subject, body, incoming) values
  ('m-5a', 'test-5', 'thread-5', now() - interval '20 days', 'contacttomharari@gmail.com', 'pat@example.com', 'Enquiry: Test Physio Supplies, Subiaco', 'Hi Pat, I''m interested.', false),
  ('m-5b', 'test-5', 'thread-5', now() - interval '3 days', '"Pat Seller-Agent" <pat@example.com>', 'contacttomharari@gmail.com', 'RE: Enquiry: Test Physio Supplies, Subiaco', 'Hi Tom, the P&Ls are attached.', true);

-- test-4 already had three follow-ups sent, so Archive should be suggested.
insert into public.drafts (business_id, template, recipients, subject, body, status, made_by, made_at, in_gmail_at, sent_at, outcome, similarity) values
  ('test-4', 'follow_up_1', '{lee@example.com}', 'Following up', 'x', 'sent', 'Tom', now() - interval '25 days', now() - interval '25 days', now() - interval '25 days', 'as_is', 1),
  ('test-4', 'follow_up_2', '{lee@example.com}', 'Following up', 'x', 'sent', 'Tom', now() - interval '18 days', now() - interval '18 days', now() - interval '18 days', 'edited', 0.7),
  ('test-4', 'follow_up_3', '{lee@example.com}', 'Following up', 'x', 'sent', 'Tom', now() - interval '9 days', now() - interval '9 days', now() - interval '9 days', 'as_is', 1);

insert into public.activity (business_id, who, text, at) values
  ('test-5', 'Tom', 'Moved to Approached', now() - interval '25 days'),
  ('test-5', 'Tom', 'Moved to Documents in', now() - interval '5 days'),
  ('test-6', 'Tom', 'Moved to Approached', now() - interval '35 days'),
  ('test-6', 'Tom', 'Moved to First meet', now() - interval '20 days');
