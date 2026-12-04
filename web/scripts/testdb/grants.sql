-- After the migrations: the website's key (service_role) may read and write every table, as on Supabase.
grant usage on schema public to anon, authenticated, service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant all on all functions in schema public to service_role;
notify pgrst, 'reload schema';
