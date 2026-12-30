-- จำลองส่วนของ Supabase สำหรับทดสอบบน PostgreSQL เปล่า (ห้ามรันบนระบบจริง)
create role anon nologin; create role authenticated nologin;
create schema auth; create table auth.users (id uuid primary key default gen_random_uuid(), email text, email_confirmed_at timestamptz);
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt() ->> 'sub', '')::uuid $$;
grant usage on schema auth to anon, authenticated;
create schema vault; create view vault.decrypted_secrets as select 'dtrack_pii_key'::text name, 'test-key-test-key-test-key-test-key-0001'::text decrypted_secret;
