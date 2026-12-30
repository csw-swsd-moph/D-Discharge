-- D-Discharge ติดตั้งครั้งแรกในไฟล์เดียว (รวม 01_schema + 02_functions + 03_hospitals)
-- ใช้กับฐานข้อมูลใหม่เท่านั้น ถ้าติดตั้งไปแล้วให้รัน 02_functions.sql อย่างเดียว
begin;
-- ============================================================================
-- D-Discharge : ระบบบันทึกและติดตามผู้ป่วยจำหน่ายยาก (PostgreSQL 15+ / Supabase)
-- ไฟล์ 1/3 โครงสร้างตาราง
--
-- หลักการ: ทุกตารางอยู่ใน schema "private" ซึ่งไม่ถูกเปิดผ่าน API เลย
-- หน้าเว็บเข้าถึงข้อมูลได้ทางเดียว คือเรียกฟังก์ชันใน 02_functions.sql
-- ซึ่งตรวจตัวตน (รหัสผ่าน + รหัสทางอีเมล) บทบาท โรงพยาบาล และบันทึก audit log ทุกครั้ง
-- ============================================================================
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- ---------- ค่ากลางของระบบ ----------
create table private.app_config (
  key   text primary key,
  value text not null
);
insert into private.app_config values
  ('require_email_code', 'true'),     -- บังคับรหัสผ่าน + รหัสทางอีเมล ที่ฝั่งฐานข้อมูล
  ('standard_critical_days', '90');   -- เกณฑ์วิกฤต (วัน) ใช้เหมือนกันทุกโรงพยาบาล ทั้งวันเกินใน รพ. และวันที่ฝากหน่วยงาน

create table private.hospitals (
  code   text primary key check (code ~ '^\d{5}$'),
  name   text not null,
  region int  not null check (region between 1 and 12),
  level  text not null check (level in ('S','A','A+','P','P+'))
);

create table private.hospital_settings (
  hospital_code text primary key references private.hospitals,
  lists         jsonb not null default '{}'::jsonb,   -- wards, agencies, facilities, workers
  updated_at    timestamptz not null default now()
);

-- ---------- ผู้ใช้งาน ----------
-- staff          นักสังคมสงเคราะห์/ผู้บันทึก   อ่าน-เขียน เฉพาะ รพ. ตนเอง
-- viewer         แพทย์/พยาบาล/ผู้บริหาร รพ.   อ่านอย่างเดียว เฉพาะ รพ. ตนเอง
-- hospital_admin ผู้ดูแลระดับ รพ.            staff + ตั้งค่า + อนุมัติผู้ใช้ + ส่งออก + ลบ
-- region         ผู้ประสานงานเขตสุขภาพ       เห็นเฉพาะข้อมูลไม่ระบุตัวตนของเขต
-- central        คณะกรรมการ/ส่วนกลาง        เห็นเฉพาะข้อมูลไม่ระบุตัวตนทุกเขต
-- sysadmin       ผู้ดูแลระบบกลาง            จัดการผู้ใช้เท่านั้น ไม่เห็นข้อมูลผู้ป่วย
create table private.profiles (
  id            uuid primary key references auth.users (id),
  email         text not null,
  full_name     text not null default '',
  role          text check (role in ('staff','viewer','hospital_admin','region','central','sysadmin')),
  hospital_code text references private.hospitals,
  region        int check (region between 1 and 12),
  active        boolean not null default false,
  created_at    timestamptz not null default now(),
  check (role is null or role not in ('staff','viewer','hospital_admin') or hospital_code is not null),
  check (role is distinct from 'region' or region is not null)
);

create function private.on_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into private.profiles (id, email) values (new.id, coalesce(new.email, ''));
  return new;
end $$;
create trigger dtrack_new_user after insert on auth.users
  for each row execute function private.on_new_user();

-- ---------- เคสผู้ป่วย : 1 แถว = 1 ครั้งที่นอนโรงพยาบาล ----------
-- คอลัมน์ *_enc เข้ารหัส AES-256 ด้วยกุญแจใน Vault : ไฟล์สำรองที่หลุดออกไปจะอ่านชื่อ/HN ไม่ได้
create table private.cases (
  id             uuid primary key default gen_random_uuid(),
  case_no        bigint generated always as identity unique,
  hospital_code  text not null references private.hospitals,
  hn_enc         bytea not null,
  hn_hash        text  not null,            -- HMAC ใช้ตรวจ HN ซ้ำโดยไม่ต้องถอดรหัส
  an_enc         bytea,
  name_enc       bytea not null,
  age            int check (age between 0 and 130),
  sex            text check (sex in ('M','F','X')),
  coverage       text not null default '',
  icd10          text not null default '',
  ward           text not null default '',
  admit_date     date,
  med_ready_date date,                      -- วันที่แพทย์ให้จำหน่ายได้ = เริ่มนับวันเกิน
  reason         text not null default '',
  reason_other   text not null default '',
  target_agency  text not null default '',
  facility       text not null default '',
  queue_no       text not null default '',
  worker         text not null default '',
  detail_enc     bytea,                     -- การประเมินทางสังคม/หมายเหตุ
  status         text not null default 'new' check (status in
                 ('new','assessment','documents','letter_sent','awaiting','ready','agency_care','closed')),
  handoff_agency text not null default '',
  handoff_status text not null default '' check (handoff_status in ('','pending','confirmed','rejected')),
  left_date      date,                      -- วันที่ออกจาก รพ. = หยุดนับวันเกิน
  closed_date    date,
  outcome        text not null default '' check (outcome in
                 ('','facility','agency','relatives','referred','self','repatriated','deceased','other')),
  outcome_enc    bytea,
  version        int not null default 1,
  created_by     uuid references auth.users,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  deleted_at     timestamptz,
  check (med_ready_date is null or admit_date is null or med_ready_date >= admit_date),
  check (left_date is null or admit_date is null or left_date >= admit_date),
  check (status <> 'closed' or (closed_date is not null and outcome <> '')),
  check (status <> 'agency_care' or (left_date is not null and handoff_agency <> ''))
);
create index cases_hospital on private.cases (hospital_code) where deleted_at is null;
-- HN เดียวกันเปิดซ้อนกันสองเคสไม่ได้ แม้กดบันทึกพร้อมกัน (แอดมิทซ้ำหลังปิดเคสได้)
create unique index cases_one_open_per_hn on private.cases (hospital_code, hn_hash)
  where deleted_at is null and status not in ('closed','agency_care');

create table private.letters (
  id          uuid primary key default gen_random_uuid(),
  case_id     uuid not null references private.cases on delete cascade,
  letter_no   text not null default '',
  letter_date date,
  agency      text not null default '',
  status      text not null default 'sent' check (status in ('sent','contacted','accepted','refused')),
  created_at  timestamptz not null default now()
);
create index letters_case on private.letters (case_id);

create table private.case_events (
  id         uuid primary key default gen_random_uuid(),
  case_id    uuid not null references private.cases on delete cascade,
  kind       text not null check (kind in ('create','note','status','edit','letter','handoff','close','reopen','import')),
  event_date date not null default current_date,
  note_enc   bytea,
  changes    jsonb not null default '{}'::jsonb,   -- {ฟิลด์: [เดิม, ใหม่]} ไม่เก็บค่าชื่อ/HN/AN
  actor      uuid references auth.users,
  actor_name text not null default '',
  created_at timestamptz not null default now()
);
create index events_case on private.case_events (case_id);

-- ---------- Audit log : เพิ่มได้อย่างเดียว ----------
create table private.audit_log (
  id            bigint generated always as identity primary key,
  at            timestamptz not null default now(),
  actor         uuid,
  actor_email   text,
  role          text,
  hospital_code text,
  action        text not null,
  case_id       uuid,
  detail        jsonb not null default '{}'::jsonb,
  ip            text
);
create index audit_at on private.audit_log (hospital_code, at desc);

create function private.audit_is_append_only() returns trigger
language plpgsql set search_path = '' as $$
begin raise exception 'AUDIT_APPEND_ONLY'; end $$;
create trigger audit_no_change before update or delete on private.audit_log
  for each row execute function private.audit_is_append_only();
create trigger audit_no_truncate before truncate on private.audit_log
  for each statement execute function private.audit_is_append_only();

-- ชั้นป้องกันสำรอง: ถ้ามีคนเผลอเปิด schema นี้ผ่าน API ก็ยังอ่านไม่ได้ เพราะเปิด RLS โดยไม่มี policy
alter table private.app_config        enable row level security;
alter table private.hospitals         enable row level security;
alter table private.hospital_settings enable row level security;
alter table private.profiles          enable row level security;
alter table private.cases             enable row level security;
alter table private.letters           enable row level security;
alter table private.case_events       enable row level security;
alter table private.audit_log         enable row level security;
revoke all on all tables in schema private from public, anon, authenticated;
-- ============================================================================
-- D-Discharge ไฟล์ 2/3 ฟังก์ชันที่หน้าเว็บเรียกได้ (RPC) และตัวช่วยภายใน
-- ข้อผิดพลาดส่งกลับเป็นรหัสตัวพิมพ์ใหญ่ หน้าเว็บแปลเป็นภาษาไทยเอง
-- ============================================================================

-- รันซ้ำทับของเดิมได้ (ใช้ไฟล์นี้อัปเดตระบบที่ติดตั้งไปแล้ว ข้อมูลไม่หาย)
drop function if exists private.write_letters(private.profiles, uuid, jsonb);
create index if not exists audit_actor on private.audit_log (actor, at desc);

-- ---------- เข้าสู่ระบบ 2 ขั้น : รหัสผ่าน แล้วรหัสที่ส่งทางอีเมล ----------
insert into private.app_config select 'require_email_code', coalesce((select value from private.app_config where key = 'require_mfa'), 'true') on conflict do nothing;
delete from private.app_config where key = 'require_mfa';
create table if not exists private.login_steps (      -- ผ่านรหัสผ่านแล้ว รอรหัสทางอีเมล (ใช้ได้ครั้งเดียว ใน 15 นาที)
  user_id     uuid primary key references auth.users on delete cascade,
  password_at timestamptz not null
);
create table if not exists private.login_sessions (   -- เซสชันที่ผ่านครบ 2 ขั้น
  session_id  text primary key,
  user_id     uuid not null references auth.users on delete cascade,
  verified_at timestamptz not null default now()
);
alter table private.login_steps enable row level security;
alter table private.login_sessions enable row level security;
revoke all on private.login_steps, private.login_sessions from public, anon, authenticated;

-- เซสชันนี้ได้มาด้วยวิธีที่ระบุ ภายใน p_max หรือไม่ (อ่านจาก amr ใน JWT ที่เซิร์ฟเวอร์ลงนาม)
create or replace function private.signed_in_by(p_methods text[], p_max interval) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from jsonb_array_elements(case when jsonb_typeof(auth.jwt() -> 'amr') = 'array' then auth.jwt() -> 'amr' else '[]' end) a
    where a ->> 'method' = any (p_methods) and to_timestamp((a ->> 'timestamp')::numeric) > now() - p_max) $$;

create or replace function private.two_steps_done() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select value from private.app_config where key = 'require_email_code'), 'true') <> 'true'
    or exists (select 1 from private.login_sessions where session_id = auth.jwt() ->> 'session_id' and user_id = auth.uid() and verified_at > now() - interval '12 hours') $$;

-- ขั้นที่ 1 เรียกทันทีหลังล็อกอินด้วยรหัสผ่าน
create or replace function public.login_password_ok() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'NOT_SIGNED_IN'; end if;
  if not private.signed_in_by(array['password'], interval '5 minutes') then raise exception 'PASSWORD_FIRST'; end if;
  insert into private.login_steps values (auth.uid(), now()) on conflict (user_id) do update set password_at = now();
end $$;

-- ขั้นที่ 2 เรียกหลังยืนยันรหัสทางอีเมล
create or replace function public.login_code_ok() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'NOT_SIGNED_IN'; end if;
  if not private.signed_in_by(array['otp','magiclink'], interval '10 minutes') or coalesce(auth.jwt() ->> 'session_id', '') = '' then raise exception 'CODE_REQUIRED'; end if;
  delete from private.login_steps where user_id = auth.uid() and password_at > now() - interval '15 minutes';
  if not found then raise exception 'PASSWORD_FIRST'; end if;
  delete from private.login_sessions where verified_at < now() - interval '1 day';
  insert into private.login_sessions (session_id, user_id) values (auth.jwt() ->> 'session_id', auth.uid())
    on conflict (session_id) do update set verified_at = now() where login_sessions.user_id = excluded.user_id;
end $$;

-- ---------- เกณฑ์วิกฤต 90 วัน ทุกโรงพยาบาล ----------
update private.app_config set value = '90' where key = 'standard_critical_days' and value = '30';
alter table private.hospital_settings drop column if exists critical_days;   -- เลิกใช้เกณฑ์แยกราย รพ.
create or replace function private.critical_days() returns int
language sql stable security definer set search_path = '' as $$
  select coalesce((select value::int from private.app_config where key = 'standard_critical_days'), 90) $$;

-- ---------- โรงพยาบาลเปิด/ปิดใช้งานได้ ----------
alter table private.hospitals add column if not exists active boolean not null default true;

-- ---------- การเข้ารหัส ----------
create or replace function private.pii_key() returns text
language plpgsql stable security definer set search_path = '' as $$
declare k text;
begin
  select decrypted_secret into k from vault.decrypted_secrets where name = 'dtrack_pii_key';
  if coalesce(length(k), 0) < 32 then raise exception 'PII_KEY_MISSING'; end if;
  return k;
end $$;

create or replace function private.enc(t text) returns bytea
language sql volatile security definer set search_path = '' as $$
  select case when coalesce(t, '') = '' then null
    else extensions.pgp_sym_encrypt(t, private.pii_key(), 'cipher-algo=aes256, s2k-mode=1') end $$;

create or replace function private.dec(b bytea) returns text
language sql stable security definer set search_path = '' as $$
  select case when b is null then '' else extensions.pgp_sym_decrypt(b, private.pii_key()) end $$;

create or replace function private.hn_hash(p_hospital text, hn text) returns text
language sql stable security definer set search_path = '' as $$
  select encode(extensions.hmac(p_hospital || ':' || upper(regexp_replace(hn, '\s', '', 'g')), private.pii_key(), 'sha256'), 'hex') $$;

-- "สมชาย ใจดี" -> "ส. ใจ."
create or replace function private.mask_name(t text) returns text
language sql immutable set search_path = '' as $$
  select coalesce(string_agg(case when left(w, 1) in ('เ','แ','โ','ใ','ไ') then left(w, 2) else left(w, 1) end || '.', ' ' order by n), '')
  from regexp_split_to_table(trim(t), '\s+') with ordinality as x(w, n) where w <> '' $$;

create or replace function private.mask_id(t text) returns text
language sql immutable set search_path = '' as $$
  select case when t = '' then '' when length(t) <= 4 then '••' || right(t, 2) else '•••' || right(t, 4) end $$;

create or replace function private.today() returns date
language sql stable set search_path = '' as $$ select (now() at time zone 'Asia/Bangkok')::date $$;

create or replace function private.fiscal_year(d date) returns int
language sql immutable set search_path = '' as $$
  select extract(year from d)::int + 543 + case when extract(month from d) >= 10 then 1 else 0 end $$;

create or replace function private.excess_days(ready date, left_on date) returns int
language sql stable set search_path = '' as $$
  select case when ready is null then null else greatest(0, coalesce(left_on, private.today()) - ready) end $$;

-- ---------- ตรวจสิทธิ์ : ทุก RPC เริ่มที่นี่ ----------
create or replace function private.guard(p_roles text[]) returns private.profiles
language plpgsql stable security definer set search_path = '' as $$
declare p private.profiles;
begin
  if auth.uid() is null then raise exception 'NOT_SIGNED_IN'; end if;
  if not private.two_steps_done() then raise exception 'CODE_REQUIRED'; end if;
  select * into p from private.profiles where id = auth.uid();
  if not found or not p.active or p.role is null then raise exception 'NOT_APPROVED'; end if;
  if p.hospital_code is not null and not exists (select 1 from private.hospitals where code = p.hospital_code and active) then raise exception 'HOSPITAL_INACTIVE'; end if;
  if not (p.role = any (p_roles)) then raise exception 'FORBIDDEN'; end if;
  return p;
end $$;

create or replace function private.log(p private.profiles, p_action text, p_case uuid default null, p_detail jsonb default '{}')
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into private.audit_log (actor, actor_email, role, hospital_code, action, case_id, detail, ip)
  values (p.id, p.email, p.role, p.hospital_code, p_action, p_case, coalesce(p_detail, '{}'),
          split_part(coalesce(nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-forwarded-for', ''), ',', 1));
end $$;

create or replace function private.event(p private.profiles, p_case uuid, p_kind text, p_note text default '', p_changes jsonb default '{}', p_date date default null)
returns void language sql security definer set search_path = '' as $$
  insert into private.case_events (case_id, kind, event_date, note_enc, changes, actor, actor_name)
  values (p_case, p_kind, coalesce(p_date, private.today()), private.enc(p_note), p_changes, p.id, coalesce(nullif(p.full_name, ''), p.email)) $$;

-- ดึงเคสของ รพ. ตนเองเท่านั้น (รพ. อื่นได้ NOT_FOUND เพื่อไม่บอกว่ามีเคสอยู่)
create or replace function private.own_case(p private.profiles, p_id uuid) returns private.cases
language plpgsql security definer set search_path = '' as $$
declare c private.cases;
begin
  select * into c from private.cases where id = p_id and hospital_code = p.hospital_code and deleted_at is null for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  return c;
end $$;

create or replace function private.check_date(d date) returns date
language plpgsql stable set search_path = '' as $$
begin
  if d > private.today() then raise exception 'DATE_IN_FUTURE'; end if;
  if d < date '1990-01-01' then raise exception 'DATE_TOO_OLD'; end if;
  return d;
end $$;

-- ---------- ผู้ใช้ปัจจุบัน ----------
create or replace function public.me() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare p private.profiles; done boolean := private.two_steps_done(); sid text := md5(coalesce(auth.jwt() ->> 'session_id', ''));
begin
  if auth.uid() is null then raise exception 'NOT_SIGNED_IN'; end if;
  select * into p from private.profiles where id = auth.uid();
  -- บันทึกการเข้าสู่ระบบ 1 ครั้งต่อ 1 เซสชัน
  if p.active and p.role is not null and done
     and not exists (select 1 from private.audit_log where actor = p.id and action = 'sign_in' and detail ->> 'session' = sid and at > now() - interval '30 days') then
    perform private.log(p, 'sign_in', null, jsonb_build_object('session', sid));
  end if;
  return jsonb_build_object('email', p.email, 'full_name', p.full_name, 'active', p.active,
    'role', p.role, 'region', p.region, 'hospital_code', p.hospital_code,
    'code_ok', done, 'hospital_active', coalesce((select active from private.hospitals where code = p.hospital_code), true));
end $$;

-- ผู้ใช้ใหม่แจ้งชื่อและ รพ. เพื่อรออนุมัติ (ยังไม่ได้สิทธิ์ใด ๆ)
create or replace function public.request_access(p_full_name text, p_hospital text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'NOT_SIGNED_IN'; end if;
  if not private.two_steps_done() then raise exception 'CODE_REQUIRED'; end if;
  if length(trim(coalesce(p_full_name, ''))) < 3 then raise exception 'NAME_REQUIRED'; end if;
  if not exists (select 1 from private.hospitals where code = p_hospital and active) then raise exception 'HOSPITAL_INACTIVE'; end if;
  update private.profiles set full_name = trim(p_full_name), hospital_code = p_hospital
   where id = auth.uid() and role is null and not active;
  if not found then raise exception 'FORBIDDEN'; end if;
end $$;

-- ---------- รายการเคสของโรงพยาบาล ----------
-- ค่าเริ่มต้นปกปิดชื่อ/HN/AN ; p_reveal = true แสดงเต็มและบันทึก audit
create or replace function public.list_cases(p_q text default '', p_reveal boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p private.profiles; r jsonb; q text := lower(trim(coalesce(p_q, '')));
begin
  p := private.guard(array['staff','viewer','hospital_admin']);
  with c as (
    select c.*, private.dec(c.hn_enc) hn, private.dec(c.an_enc) an, private.dec(c.name_enc) full_name
    from private.cases c where c.hospital_code = p.hospital_code and c.deleted_at is null
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id, 'case_no', c.case_no,
      'hn', case when p_reveal then c.hn else private.mask_id(c.hn) end,
      'an', case when p_reveal then c.an else private.mask_id(c.an) end,
      'name', case when p_reveal then c.full_name else private.mask_name(c.full_name) end,
      'readmit', count_hn.n > 1,
      'age', c.age, 'sex', c.sex, 'icd10', c.icd10, 'ward', c.ward,
      'admit_date', c.admit_date, 'med_ready_date', c.med_ready_date,
      'reason', c.reason, 'facility', c.facility, 'queue_no', c.queue_no, 'worker', c.worker,
      'status', c.status, 'handoff_agency', c.handoff_agency, 'handoff_status', c.handoff_status,
      'left_date', c.left_date, 'closed_date', c.closed_date, 'outcome', c.outcome,
      'coverage', c.coverage, 'target_agency', c.target_agency,
      'letters', (select coalesce(jsonb_agg(jsonb_build_object('letter_no', letter_no, 'letter_date', letter_date, 'agency', agency, 'status', status) order by letter_date), '[]') from private.letters where case_id = c.id),
      'letter', l.j, 'last_activity', (e.at at time zone 'Asia/Bangkok')::date
    ) order by c.case_no desc), '[]') into r
  from c
  cross join lateral (select count(*) n from private.cases x where x.hospital_code = c.hospital_code and x.hn_hash = c.hn_hash and x.deleted_at is null) count_hn
  left join lateral (select jsonb_build_object('letter_no', letter_no, 'letter_date', letter_date, 'agency', agency, 'status', status) j
                     from private.letters where case_id = c.id order by letter_date desc nulls last, created_at desc limit 1) l on true
  left join lateral (select max(created_at) at from private.case_events where case_id = c.id) e on true
  where q = '' or position(q in lower(c.hn || ' ' || c.an || ' ' || c.full_name || ' ' || c.icd10)) > 0
     or exists (select 1 from private.letters where case_id = c.id and position(q in lower(letter_no)) > 0);
  if p_reveal then perform private.log(p, 'reveal_list', null, jsonb_build_object('rows', jsonb_array_length(r))); end if;
  return r;
end $$;

-- เปิดแฟ้มเคสเต็ม : บันทึก audit ทุกครั้ง
create or replace function public.open_case(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p private.profiles; c private.cases;
begin
  p := private.guard(array['staff','viewer','hospital_admin']);
  c := private.own_case(p, p_id);
  perform private.log(p, 'open_case', c.id);
  return to_jsonb(c) - array['hn_enc','an_enc','name_enc','hn_hash','detail_enc','outcome_enc','created_by','deleted_at']
    || jsonb_build_object(
      'hn', private.dec(c.hn_enc), 'an', private.dec(c.an_enc), 'name', private.dec(c.name_enc),
      'detail', private.dec(c.detail_enc), 'outcome_detail', private.dec(c.outcome_enc),
      'letters', (select coalesce(jsonb_agg(to_jsonb(l) - 'case_id' order by l.letter_date nulls last, l.created_at), '[]') from private.letters l where l.case_id = c.id),
      'events', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'kind', e.kind, 'event_date', e.event_date, 'note', private.dec(e.note_enc),
                   'changes', e.changes, 'actor_name', e.actor_name, 'created_at', e.created_at) order by e.event_date desc, e.created_at desc), '[]')
                 from private.case_events e where e.case_id = c.id));
end $$;

-- ---------- บันทึก / แก้ไขเคส ----------
-- p_replace = true ฉบับที่ไม่อยู่ในรายการถูกลบ (หน้าแก้ไขเคส) ; false เพิ่ม/แก้สถานะเท่านั้น (หน้าความคืบหน้า)  คืนจำนวนที่เปลี่ยน
create or replace function private.write_letters(p private.profiles, p_case uuid, p_letters jsonb, p_replace boolean, p_date date default null) returns int
language plpgsql security definer set search_path = '' as $$
declare l jsonb; old private.letters; keep uuid[] := '{}'; nid uuid; n int := 0;
begin
  for l in select * from jsonb_array_elements(coalesce(p_letters, '[]')) loop
    if coalesce(l ->> 'letter_no', '') = '' and coalesce(l ->> 'agency', '') = '' then continue; end if;
    old := null;
    select * into old from private.letters where id = nullif(l ->> 'id', '')::uuid and case_id = p_case;
    if old.id is null then
      insert into private.letters (case_id, letter_no, letter_date, agency, status)
      values (p_case, trim(coalesce(l ->> 'letter_no', '')), private.check_date(nullif(l ->> 'letter_date', '')::date), trim(coalesce(l ->> 'agency', '')), coalesce(nullif(l ->> 'status', ''), 'sent'))
      returning id into nid;
      keep := keep || nid;
      perform private.event(p, p_case, 'letter', '', jsonb_build_object('letter', jsonb_build_array('', concat_ws(' ถึง ', nullif(l ->> 'letter_no', ''), nullif(l ->> 'agency', '')))), p_date);
      n := n + 1;
    else
      update private.letters set letter_no = trim(coalesce(l ->> 'letter_no', '')), letter_date = private.check_date(nullif(l ->> 'letter_date', '')::date),
        agency = trim(coalesce(l ->> 'agency', '')), status = coalesce(nullif(l ->> 'status', ''), 'sent') where id = old.id;
      keep := keep || old.id;
      if old.status is distinct from coalesce(nullif(l ->> 'status', ''), 'sent') then
        perform private.event(p, p_case, 'letter', '', jsonb_build_object('letter_status', jsonb_build_array(old.status, l ->> 'status'), 'letter', jsonb_build_array('', old.letter_no)), p_date);
        n := n + 1;
      end if;
    end if;
  end loop;
  if p_replace then delete from private.letters where case_id = p_case and not (id = any (keep)); end if;
  return n;
end $$;

create or replace function private.apply_case(p private.profiles, d jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare c private.cases; o private.cases; h text; v_hn text := trim(coalesce(d ->> 'hn', '')); ch jsonb := '{}'; f text; is_new boolean := coalesce(d ->> 'id', '') = '';
begin
  if v_hn = '' then raise exception 'HN_REQUIRED'; end if;
  if trim(coalesce(d ->> 'name', '')) = '' then raise exception 'NAME_REQUIRED'; end if;
  h := private.hn_hash(p.hospital_code, v_hn);
  if not is_new then
    o := private.own_case(p, (d ->> 'id')::uuid);
    if o.version <> (d ->> 'version')::int then raise exception 'CONFLICT'; end if;
  end if;
  if (is_new or o.hn_hash <> h) and exists (select 1 from private.cases where hospital_code = p.hospital_code and hn_hash = h and outcome = 'deceased' and deleted_at is null) then
    raise exception 'DECEASED_HN';
  end if;
  if is_new then
    insert into private.cases (hospital_code, hn_enc, hn_hash, name_enc, created_by)
    values (p.hospital_code, private.enc(v_hn), h, private.enc(trim(d ->> 'name')), p.id) returning * into c;
    o := c;
  end if;
  update private.cases set
    hn_enc = private.enc(v_hn), hn_hash = h, an_enc = private.enc(trim(d ->> 'an')), name_enc = private.enc(trim(d ->> 'name')),
    age = nullif(d ->> 'age', '')::int, sex = nullif(d ->> 'sex', ''), coverage = coalesce(d ->> 'coverage', ''),
    icd10 = upper(trim(coalesce(d ->> 'icd10', ''))), ward = trim(coalesce(d ->> 'ward', '')),
    admit_date = private.check_date(nullif(d ->> 'admit_date', '')::date), med_ready_date = private.check_date(nullif(d ->> 'med_ready_date', '')::date),
    reason = coalesce(d ->> 'reason', ''), reason_other = trim(coalesce(d ->> 'reason_other', '')),
    target_agency = trim(coalesce(d ->> 'target_agency', '')), facility = trim(coalesce(d ->> 'facility', '')),
    queue_no = trim(coalesce(d ->> 'queue_no', '')), worker = trim(coalesce(d ->> 'worker', '')), detail_enc = private.enc(trim(d ->> 'detail')),
    version = case when is_new then 1 else version + 1 end, updated_at = now()
  where id = o.id returning * into c;
  if not is_new then
    foreach f in array array['icd10','ward','admit_date','med_ready_date','reason','target_agency','facility','queue_no','worker'] loop
      if to_jsonb(o) -> f is distinct from to_jsonb(c) -> f then ch := ch || jsonb_build_object(f, jsonb_build_array(to_jsonb(o) -> f, to_jsonb(c) -> f)); end if;
    end loop;
    -- ฟิลด์ระบุตัวตน: บันทึกเพียงว่าถูกแก้ ไม่เก็บค่า
    if private.dec(o.name_enc) <> private.dec(c.name_enc) then ch := ch || '{"name": []}'; end if;
    if o.hn_hash <> c.hn_hash then ch := ch || '{"hn": []}'; end if;
    if private.dec(o.an_enc) <> private.dec(c.an_enc) then ch := ch || '{"an": []}'; end if;
    if ch <> '{}' then perform private.event(p, c.id, 'edit', '', ch); end if;
  end if;
  return c.id;
exception when unique_violation then raise exception 'DUPLICATE_HN';
end $$;

create or replace function public.save_case(p_case jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare p private.profiles; v_id uuid; is_new boolean := coalesce(p_case ->> 'id', '') = '';
begin
  p := private.guard(array['staff','hospital_admin']);
  if coalesce(p_case ->> 'ward', '') = '' or coalesce(p_case ->> 'admit_date', '') = '' or coalesce(p_case ->> 'med_ready_date', '') = ''
     or coalesce(p_case ->> 'reason', '') = '' then raise exception 'REQUIRED_FIELDS'; end if;
  v_id := private.apply_case(p, p_case);
  if is_new then perform private.event(p, v_id, 'create'); end if;
  perform private.write_letters(p, v_id, p_case -> 'letters', true);
  perform private.log(p, case when is_new then 'create_case' else 'edit_case' end, v_id);
  return v_id;
end $$;

-- บันทึกความคืบหน้า + เปลี่ยนสถานะ (ทุกสถานะ รวมฝากหน่วยงาน ปิดเคส และเปิดเคสใหม่)
create or replace function public.add_progress(p_id uuid, p_data jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare p private.profiles; o private.cases; c private.cases; s text; ch jsonb := '{}'; f text; k text; d date; was_out boolean; n int; same boolean; note text := trim(coalesce(p_data ->> 'note', ''));
begin
  p := private.guard(array['staff','hospital_admin']);
  o := private.own_case(p, p_id);
  s := coalesce(nullif(p_data ->> 'status', ''), o.status);
  d := private.check_date(coalesce(nullif(p_data ->> 'date', '')::date, private.today()));
  was_out := o.status in ('agency_care','closed');
  same := s = o.status and note = '' and coalesce(p_data ->> 'queue_no', o.queue_no) = o.queue_no
     and coalesce(p_data ->> 'handoff_status', o.handoff_status) = o.handoff_status;
  n := private.write_letters(p, o.id, p_data -> 'letters', false, d);   -- เพิ่มหนังสือหรือปรับสถานะหนังสือพร้อมกันได้
  if same and n = 0 then raise exception 'NOTHING_TO_SAVE'; end if;
  if same then
    update private.cases set version = version + 1, updated_at = now() where id = o.id;
    perform private.log(p, 'progress_letter', o.id);
    return;
  end if;
  if s = 'closed' and coalesce(p_data ->> 'outcome', o.outcome) = '' then raise exception 'OUTCOME_REQUIRED'; end if;
  if s = 'agency_care' and trim(coalesce(p_data ->> 'handoff_agency', o.handoff_agency)) = '' then raise exception 'AGENCY_REQUIRED'; end if;
  update private.cases set
    status = s,
    queue_no = coalesce(p_data ->> 'queue_no', queue_no),
    handoff_agency = case when s = 'agency_care' then trim(coalesce(nullif(p_data ->> 'handoff_agency', ''), handoff_agency)) when s = 'closed' then handoff_agency else '' end,
    handoff_status = case when s = 'agency_care' then coalesce(nullif(p_data ->> 'handoff_status', ''), nullif(handoff_status, ''), 'pending') when s = 'closed' then handoff_status else '' end,
    left_date = case when s not in ('agency_care','closed') then null
                     when o.status = 'agency_care' or (o.status = 'closed' and s = 'closed') then o.left_date else d end,
    closed_date = case when s <> 'closed' then null when o.status = 'closed' then o.closed_date else d end,
    outcome = case when s = 'closed' then coalesce(nullif(p_data ->> 'outcome', ''), o.outcome) else '' end,
    outcome_enc = case when s = 'closed' and o.status <> 'closed' then private.enc(note) when s = 'closed' then o.outcome_enc else null end,
    version = version + 1, updated_at = now()
  where id = o.id returning * into c;
  foreach f in array array['status','queue_no','handoff_agency','handoff_status','left_date','closed_date','outcome'] loop
    if to_jsonb(o) -> f is distinct from to_jsonb(c) -> f then ch := ch || jsonb_build_object(f, jsonb_build_array(to_jsonb(o) -> f, to_jsonb(c) -> f)); end if;
  end loop;
  k := case when s = o.status then case when ch ? 'handoff_status' then 'handoff' else 'note' end
            when s = 'closed' then 'close' when s = 'agency_care' then 'handoff'
            when was_out then 'reopen' else 'status' end;
  perform private.event(p, c.id, k, note, ch, d);
  perform private.log(p, 'progress_' || k, c.id);
exception
  when unique_violation then raise exception 'DUPLICATE_HN';
  when check_violation then raise exception 'DATE_ORDER';
end $$;

-- ลบแบบซ่อน (soft delete) ต้องระบุเหตุผล เฉพาะผู้ดูแล รพ.
create or replace function public.delete_case(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare p private.profiles; c private.cases;
begin
  p := private.guard(array['hospital_admin']);
  if length(trim(coalesce(p_reason, ''))) < 5 then raise exception 'REASON_REQUIRED'; end if;
  c := private.own_case(p, p_id);
  update private.cases set deleted_at = now() where id = c.id;
  perform private.log(p, 'delete_case', c.id, jsonb_build_object('reason', trim(p_reason)));
end $$;

-- ส่งออกข้อมูลเต็ม : เฉพาะผู้ดูแล รพ. ต้องระบุวัตถุประสงค์
create or replace function public.export_cases(p_ids uuid[], p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p private.profiles; r jsonb;
begin
  p := private.guard(array['hospital_admin']);
  if length(trim(coalesce(p_reason, ''))) < 5 then raise exception 'REASON_REQUIRED'; end if;
  select coalesce(jsonb_agg(to_jsonb(c) - array['hn_enc','an_enc','name_enc','hn_hash','detail_enc','outcome_enc','created_by','deleted_at']
    || jsonb_build_object('hn', private.dec(c.hn_enc), 'an', private.dec(c.an_enc), 'name', private.dec(c.name_enc),
       'detail', private.dec(c.detail_enc), 'outcome_detail', private.dec(c.outcome_enc),
       'letters', (select coalesce(jsonb_agg(to_jsonb(l) - 'case_id' order by l.letter_date nulls last), '[]') from private.letters l where l.case_id = c.id))
    order by c.admit_date nulls last, c.case_no), '[]') into r
  from private.cases c where c.hospital_code = p.hospital_code and c.deleted_at is null and c.id = any (p_ids);
  perform private.log(p, 'export', null, jsonb_build_object('rows', jsonb_array_length(r), 'reason', trim(p_reason)));
  return r;
end $$;

-- นำเข้าข้อมูลเดิมจาก Google Sheets (หน้าเว็บแปลงรูปแบบให้แล้ว) รายการซ้ำถูกข้าม
create or replace function public.import_cases(p_cases jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p private.profiles; d jsonb; e jsonb; v_id uuid; h text; ok int := 0; dup int := 0; bad jsonb := '[]'; i int := 0;
begin
  p := private.guard(array['hospital_admin']);
  if jsonb_array_length(p_cases) > 500 then raise exception 'TOO_MANY_ROWS'; end if;
  for d in select * from jsonb_array_elements(p_cases) loop
    i := i + 1;
    begin
      h := private.hn_hash(p.hospital_code, coalesce(d ->> 'hn', ''));
      if exists (select 1 from private.cases c where c.hospital_code = p.hospital_code and c.hn_hash = h and c.deleted_at is null
                 and c.admit_date is not distinct from nullif(d ->> 'admit_date', '')::date
                 and c.med_ready_date is not distinct from nullif(d ->> 'med_ready_date', '')::date) then dup := dup + 1; continue; end if;
      -- เขียนแถวพร้อมสถานะสุดท้ายในคราวเดียว เพื่อให้เคสเก่าที่ปิดแล้วของ HN เดียวกันไม่ชนเคสที่เปิดอยู่
      insert into private.cases (hospital_code, hn_enc, hn_hash, name_enc, created_by, status, left_date, closed_date, outcome, outcome_enc, handoff_agency, handoff_status)
      values (p.hospital_code, private.enc(trim(d ->> 'hn')), h, private.enc(coalesce(nullif(trim(d ->> 'name'), ''), '(ไม่ระบุชื่อ)')), p.id,
              d ->> 'status', nullif(d ->> 'left_date', '')::date, nullif(d ->> 'closed_date', '')::date, coalesce(d ->> 'outcome', ''), private.enc(d ->> 'outcome_detail'),
              coalesce(d ->> 'handoff_agency', ''), coalesce(d ->> 'handoff_status', ''))
      returning id into v_id;
      update private.cases set an_enc = private.enc(trim(d ->> 'an')), age = nullif(d ->> 'age', '')::int, sex = nullif(d ->> 'sex', ''), coverage = coalesce(d ->> 'coverage', ''),
        icd10 = upper(coalesce(d ->> 'icd10', '')), ward = coalesce(d ->> 'ward', ''),
        admit_date = private.check_date(nullif(d ->> 'admit_date', '')::date), med_ready_date = private.check_date(nullif(d ->> 'med_ready_date', '')::date),
        reason = coalesce(d ->> 'reason', ''), reason_other = coalesce(d ->> 'reason_other', ''), target_agency = coalesce(d ->> 'target_agency', ''),
        facility = coalesce(d ->> 'facility', ''), queue_no = coalesce(d ->> 'queue_no', ''), worker = coalesce(d ->> 'worker', ''), detail_enc = private.enc(d ->> 'detail')
      where id = v_id;
      insert into private.letters (case_id, letter_no, letter_date, agency, status)
        select v_id, coalesce(l ->> 'letter_no', ''), nullif(l ->> 'letter_date', '')::date, coalesce(l ->> 'agency', ''), coalesce(nullif(l ->> 'status', ''), 'sent')
        from jsonb_array_elements(coalesce(d -> 'letters', '[]')) l;
      for e in select * from jsonb_array_elements(coalesce(d -> 'events', '[]')) loop
        insert into private.case_events (case_id, kind, event_date, note_enc, actor_name)
        values (v_id, 'note', coalesce(nullif(e ->> 'date', '')::date, private.today()), private.enc(e ->> 'note'), coalesce(e ->> 'by', ''));
      end loop;
      perform private.event(p, v_id, 'import');
      ok := ok + 1;
    exception when others then bad := bad || jsonb_build_object('row', i, 'error', case when sqlstate = '23505' then 'DUPLICATE_HN' when sqlstate = '23514' then 'DATE_ORDER' else sqlerrm end);
    end;
  end loop;
  perform private.log(p, 'import', null, jsonb_build_object('imported', ok, 'duplicate', dup, 'failed', jsonb_array_length(bad)));
  return jsonb_build_object('imported', ok, 'duplicate', dup, 'failed', bad);
end $$;

-- ---------- ตั้งค่าโรงพยาบาล ----------
create or replace function public.get_settings() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p private.profiles;
begin
  p := private.guard(array['staff','viewer','hospital_admin']);
  return coalesce((select lists from private.hospital_settings where hospital_code = p.hospital_code), '{}'::jsonb)
    || jsonb_build_object('critical_days', private.critical_days());
end $$;

create or replace function public.save_settings(p_settings jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare p private.profiles;
begin
  p := private.guard(array['hospital_admin']);
  insert into private.hospital_settings (hospital_code, lists)
  values (p.hospital_code, jsonb_build_object('wards', p_settings -> 'wards', 'agencies', p_settings -> 'agencies', 'facilities', p_settings -> 'facilities', 'workers', p_settings -> 'workers'))
  on conflict (hospital_code) do update set lists = excluded.lists, updated_at = now();
  perform private.log(p, 'save_settings');
end $$;

-- ---------- ระดับเขต / ส่วนกลาง : ไม่มีข้อมูลระบุตัวตน ----------
create or replace function public.overview(p_fy int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p private.profiles; crit int; r jsonb;
begin
  p := private.guard(array['region','central']);
  crit := private.critical_days();
  with c as (
    select c.*, private.excess_days(med_ready_date, left_date) ex, status not in ('agency_care','closed') open
    from private.cases c where deleted_at is null
  )
  select jsonb_build_object('critical_days', crit, 'hospitals', jsonb_agg(jsonb_build_object(
    'code', h.code, 'name', h.name, 'region', h.region, 'level', h.level,
    'total', a.total, 'open', a.open, 'excess', a.excess, 'excess_n', a.excess_n, 'critical', a.critical, 'agency_care', a.agency_care, 'care_critical', a.care_critical,
    'new_fy', a.new_fy, 'closed_fy', a.closed_fy,
    'status', coalesce((select jsonb_object_agg(status, n) from (select status, count(*) n from c where hospital_code = h.code and open group by 1) x), '{}'),
    'reason', coalesce((select jsonb_object_agg(reason, n) from (select coalesce(nullif(reason, ''), 'unknown') reason, count(*) n from c where hospital_code = h.code and open group by 1) x), '{}'),
    'outcome', coalesce((select jsonb_object_agg(outcome, n) from (select outcome, count(*) n from c where hospital_code = h.code and status = 'closed' and private.fiscal_year(closed_date) = p_fy group by 1) x), '{}')
  ) order by h.region, h.code)) into r
  from private.hospitals h
  cross join lateral (
    select count(*) total, count(*) filter (where open) open, coalesce(sum(ex) filter (where open), 0) excess, count(ex) filter (where open) excess_n,
      count(*) filter (where open and ex >= crit) critical, count(*) filter (where status = 'agency_care') agency_care,
      -- ฝากหน่วยงานแต่ยังส่งตัวจริงไม่สำเร็จ นับจากวันที่ฝาก
      count(*) filter (where status = 'agency_care' and handoff_status <> 'confirmed' and private.today() - left_date >= crit) care_critical,
      count(*) filter (where private.fiscal_year(coalesce(admit_date, med_ready_date)) = p_fy) new_fy,
      count(*) filter (where status = 'closed' and private.fiscal_year(closed_date) = p_fy) closed_fy
    from c where c.hospital_code = h.code) a
  where h.active and (p.role = 'central' or h.region = p.region);
  perform private.log(p, 'overview');
  return r;
end $$;

-- รายเคสแบบไม่ระบุตัวตน: ไม่มีชื่อ HN AN หอผู้ป่วย วันที่จริง หรือข้อความอิสระ ; ICD-10 เหลือ 3 หลัก ; อายุเป็นช่วง
create or replace function public.region_cases(p_hospital text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p private.profiles; r jsonb;
begin
  p := private.guard(array['region','central']);
  if not exists (select 1 from private.hospitals where code = p_hospital and (p.role = 'central' or region = p.region)) then raise exception 'FORBIDDEN'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('case_no', case_no, 'icd10', left(icd10, 3), 'reason', reason, 'status', status,
      'age_band', case when age is null then '' when age < 18 then '0-17' when age < 60 then '18-59' when age < 80 then '60-79' else '80+' end,
      'excess', private.excess_days(med_ready_date, left_date)) order by private.excess_days(med_ready_date, left_date) desc nulls last), '[]') into r
  from private.cases where hospital_code = p_hospital and deleted_at is null and status not in ('agency_care','closed');
  perform private.log(p, 'region_cases', null, jsonb_build_object('hospital', p_hospital));
  return r;
end $$;

-- รายงานเขต/ส่วนกลาง : ส่งเฉพาะยอดรวมต่อ รพ. ทีละมิติ (ไม่ไขว้มิติ เพื่อลดโอกาสเดาตัวบุคคล)
create or replace function public.area_report(p_from date, p_to date, p_basis text default 'admit') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p private.profiles; crit int; r jsonb;
begin
  p := private.guard(array['region','central']);
  crit := private.critical_days();
  with b as (
    select c.*, private.excess_days(med_ready_date, left_date) ex,
      case p_basis when 'ready' then med_ready_date when 'left' then left_date else coalesce(admit_date, med_ready_date) end d
    from private.cases c join private.hospitals h on h.code = c.hospital_code
    where c.deleted_at is null and (p.role = 'central' or h.region = p.region)
  ), g as (
    select b.hospital_code h, x.dim, x.key, count(*) n, count(*) filter (where b.status not in ('agency_care','closed')) open,
      coalesce(sum(ex), 0) excess, count(ex) excess_n, coalesce(max(ex), 0) max, count(*) filter (where ex >= crit) critical
    from b cross join lateral (values
      ('all', ''), ('status', b.status), ('reason', coalesce(nullif(b.reason, ''), 'unknown')), ('icd10', left(b.icd10, 3)), ('coverage', b.coverage), ('sex', coalesce(b.sex, '')),
      ('age', case when b.age is null then '' when b.age < 18 then '0-17' when b.age < 60 then '18-59' when b.age < 80 then '60-79' else '80+' end),
      ('band', case when ex is null then '' when ex <= 7 then '0-7' when ex <= 14 then '8-14' when ex <= 30 then '15-30' when ex <= 60 then '31-60' when ex < 90 then '61-89' else '90+' end),
      ('outcome', case when b.status = 'closed' then b.outcome end), ('month', to_char(b.d, 'YYYY-MM'))) x(dim, key)
    where x.key is not null and (p_from is null or b.d >= p_from) and (p_to is null or b.d <= p_to)
    group by 1, 2, 3)
  select jsonb_build_object('critical_days', crit,
    'hospitals', (select jsonb_agg(jsonb_build_object('code', code, 'name', name, 'region', region, 'level', level, 'active', active) order by region, code)
                  from private.hospitals h where (p.role = 'central' or region = p.region) and (active or exists (select 1 from private.cases where hospital_code = h.code and deleted_at is null))),
    'last_entry', coalesce((select jsonb_object_agg(hospital_code, u) from (select hospital_code, (max(updated_at) at time zone 'Asia/Bangkok')::date u from b group by 1) y), '{}'),
    'groups', coalesce((select jsonb_agg(to_jsonb(g)) from g), '[]')) into r;
  perform private.log(p, 'area_report', null, jsonb_build_object('from', p_from, 'to', p_to));
  return r;
end $$;

-- ภาพรวมและรายงานผู้ดูแลระบบกลาง : บัญชี การใช้งาน เหตุการณ์สำคัญ ไม่มีข้อมูลผู้ป่วย
create or replace function public.admin_report(p_from date, p_to date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p private.profiles;
begin
  p := private.guard(array['sysadmin']);
  return (with a as (select *, (at at time zone 'Asia/Bangkok')::date d from private.audit_log
                     where at >= (p_from::timestamp at time zone 'Asia/Bangkok') and at < ((p_to + 1)::timestamp at time zone 'Asia/Bangkok'))
  select jsonb_build_object(
    'users', (select coalesce(jsonb_agg(to_jsonb(u) || jsonb_build_object('last_seen', (select max(at) from private.audit_log where actor = u.id)) order by u.created_at desc), '[]') from private.profiles u),
    'hospitals', (select jsonb_agg(jsonb_build_object('code', h.code, 'region', h.region, 'level', h.level, 'cases', (select count(*) from private.cases where hospital_code = h.code and deleted_at is null),
                   'last_entry', (select (max(updated_at) at time zone 'Asia/Bangkok')::date from private.cases where hospital_code = h.code)) order by h.region, h.code) from private.hospitals h where h.active),
    'daily', (select coalesce(jsonb_agg(jsonb_build_object('d', d, 'n', n, 'users', u) order by d), '[]') from (select d, count(*) n, count(distinct actor) u from a group by d) x),
    'actions', (select coalesce(jsonb_agg(jsonb_build_object('h', hospital_code, 'action', action, 'n', n)), '[]') from (select hospital_code, action, count(*) n from a group by 1, 2) x),
    'sensitive', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from (select at, actor_email, role, hospital_code, action, detail - 'reason' - 'session' detail from a
                   where action in ('export','delete_case','import','set_user','invite_user','save_hospital','set_system') order by at desc limit 500) x)));
end $$;

-- ---------- จัดการโรงพยาบาล : คณะกรรมการ / ส่วนกลาง ----------
create or replace function public.list_hospitals() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c boolean;
begin
  if auth.uid() is null then raise exception 'NOT_SIGNED_IN'; end if;
  if not private.two_steps_done() then raise exception 'CODE_REQUIRED'; end if;
  c := exists (select 1 from private.profiles where id = auth.uid() and active and role = 'central');
  return (select jsonb_agg(jsonb_build_object('code', h.code, 'name', h.name, 'region', h.region, 'level', h.level, 'active', h.active)
      || case when c then jsonb_build_object(
           'users', (select count(*) from private.profiles where hospital_code = h.code),
           'total', (select count(*) from private.cases where hospital_code = h.code),
           'open', (select count(*) from private.cases where hospital_code = h.code and deleted_at is null and status <> 'closed')) else '{}' end
    order by h.region, h.code) from private.hospitals h);
end $$;

create or replace function public.save_hospital(p_data jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare p private.profiles; o private.hospitals; v_code text := trim(coalesce(p_data ->> 'code', '')); v_name text := regexp_replace(trim(coalesce(p_data ->> 'name', '')), '^(โรงพยาบาล|รพ\.)\s*', '');
  v_region int := nullif(p_data ->> 'region', '')::int; v_level text := p_data ->> 'level'; is_new boolean := coalesce((p_data ->> 'new')::boolean, false);
begin
  p := private.guard(array['central']);
  if v_code !~ '^\d{5}$' then raise exception 'HOSPITAL_CODE'; end if;
  if length(v_name) < 2 or v_region is null or v_region not between 1 and 12 or v_level is null or v_level not in ('S','A','A+','P','P+') then raise exception 'REQUIRED_FIELDS'; end if;
  if exists (select 1 from private.hospitals where name = v_name and region = v_region and code <> v_code) then raise exception 'HOSPITAL_DUP_NAME'; end if;
  select * into o from private.hospitals where code = v_code for update;
  if is_new and found then raise exception 'HOSPITAL_DUP_CODE'; end if;
  if not is_new and not found then raise exception 'NOT_FOUND'; end if;
  if is_new then insert into private.hospitals (code, name, region, level) values (v_code, v_name, v_region, v_level);
  else update private.hospitals set name = v_name, region = v_region, level = v_level where code = v_code; end if;
  perform private.log(p, 'save_hospital', null, jsonb_build_object('change', case when is_new then 'add' else 'edit' end, 'code', v_code, 'name', v_name, 'level', v_level, 'in_region', v_region,
    'old', case when is_new then null else concat_ws(' ', o.name, 'เขต', o.region, o.level) end));
end $$;

-- ปิดใช้งาน: ข้อมูลย้อนหลังยังอยู่ แต่ผู้ใช้ของ รพ. นั้นเข้าไม่ได้ ต้องไม่มีเคสที่ยังไม่ปิด
create or replace function public.set_hospital_active(p_code text, p_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare p private.profiles; o private.hospitals;
begin
  p := private.guard(array['central']);
  select * into o from private.hospitals where code = p_code for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if not p_active and exists (select 1 from private.cases where hospital_code = p_code and deleted_at is null and status <> 'closed') then raise exception 'HOSPITAL_HAS_OPEN'; end if;
  update private.hospitals set active = p_active where code = p_code;
  perform private.log(p, 'save_hospital', null, jsonb_build_object('change', case when p_active then 'enable' else 'disable' end, 'code', p_code, 'name', o.name));
end $$;

-- ลบถาวร: เฉพาะรายการที่เพิ่มผิด ไม่เคยมีผู้ใช้หรือเคส
create or replace function public.delete_hospital(p_code text) returns void
language plpgsql security definer set search_path = '' as $$
declare p private.profiles; o private.hospitals;
begin
  p := private.guard(array['central']);
  select * into o from private.hospitals where code = p_code for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if exists (select 1 from private.cases where hospital_code = p_code) or exists (select 1 from private.profiles where hospital_code = p_code) then raise exception 'HOSPITAL_IN_USE'; end if;
  delete from private.hospital_settings where hospital_code = p_code;
  delete from private.hospitals where code = p_code;
  perform private.log(p, 'save_hospital', null, jsonb_build_object('change', 'delete', 'code', p_code, 'name', o.name));
end $$;

-- ---------- ผู้ใช้งาน ----------
create or replace function public.list_users() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p private.profiles;
begin
  p := private.guard(array['hospital_admin','sysadmin']);
  return (select coalesce(jsonb_agg(to_jsonb(u) || jsonb_build_object('invited', a.email_confirmed_at is null) order by u.active, u.created_at desc), '[]')
          from private.profiles u join auth.users a on a.id = u.id
          where p.role = 'sysadmin' or u.hospital_code = p.hospital_code);
end $$;

-- ---------- เชิญผู้ใช้ทางอีเมล (เรียกผ่าน Edge Function invite-user) ----------
create table if not exists private.invites (          -- สิทธิ์ที่จะได้เมื่อบัญชีถูกสร้าง ลบทิ้งทันทีที่ใช้
  email         text primary key,
  full_name     text not null,
  role          text not null,
  hospital_code text references private.hospitals on delete cascade,
  region        int,
  invited_by    uuid not null references auth.users on delete cascade,
  created_at    timestamptz not null default now()
);
alter table private.invites enable row level security;
revoke all on private.invites from public, anon, authenticated;

-- ตรวจสิทธิ์ผู้เชิญและจองสิทธิ์ให้อีเมลนี้ คืนอีเมลที่ต้องส่ง ; ยังไม่ตอบรับคำเชิญเดิม = ส่งซ้ำได้ สิทธิ์ไม่เปลี่ยน
create or replace function public.prepare_invite(p_email text, p_full_name text, p_role text, p_hospital text, p_region int) returns text
language plpgsql security definer set search_path = '' as $$
declare p private.profiles; t private.profiles; v_email text := lower(trim(coalesce(p_email, ''))); v_name text := trim(coalesce(p_full_name, '')); hosp boolean := p_role in ('staff','viewer','hospital_admin');
begin
  p := private.guard(array['hospital_admin','sysadmin']);
  if v_email !~ '^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$' or length(v_email) > 254 then raise exception 'EMAIL_INVALID'; end if;
  select u.* into t from private.profiles u where lower(u.email) = v_email;
  if found then
    if exists (select 1 from auth.users where id = t.id and email_confirmed_at is not null) or (p.role <> 'sysadmin' and t.hospital_code is distinct from p.hospital_code) then raise exception 'USER_EXISTS'; end if;
    perform private.log(p, 'invite_user', null, jsonb_build_object('user', v_email, 'role', t.role, 'hospital', t.hospital_code, 'region', t.region, 'active', t.active, 'resend', true));
    return v_email;
  end if;
  if length(v_name) < 3 then raise exception 'NAME_REQUIRED'; end if;
  if p_role is null or p_role not in ('staff','viewer','hospital_admin','region','central','sysadmin') then raise exception 'REQUIRED_FIELDS'; end if;
  if p.role = 'hospital_admin' and (not hosp or p_hospital is distinct from p.hospital_code) then raise exception 'FORBIDDEN'; end if;
  if hosp and not exists (select 1 from private.hospitals where code = p_hospital and active) then raise exception 'HOSPITAL_INACTIVE'; end if;
  if p_role = 'region' and (p_region is null or p_region not between 1 and 12) then raise exception 'REQUIRED_FIELDS'; end if;
  if (select count(*) from private.audit_log where actor = p.id and action = 'invite_user' and at > now() - interval '1 hour') >= 60 then raise exception 'INVITE_RATE_LIMIT'; end if;
  insert into private.invites (email, full_name, role, hospital_code, region, invited_by)
  values (v_email, v_name, p_role, case when hosp then p_hospital end, case when p_role = 'region' then p_region end, p.id)
  on conflict (email) do update set full_name = excluded.full_name, role = excluded.role, hospital_code = excluded.hospital_code, region = excluded.region, invited_by = excluded.invited_by, created_at = now();
  perform private.log(p, 'invite_user', null, jsonb_build_object('user', v_email, 'role', p_role, 'hospital', case when hosp then p_hospital end, 'region', case when p_role = 'region' then p_region end, 'active', true));
  return v_email;
end $$;

create or replace function public.cancel_invite(p_email text) returns void
language plpgsql security definer set search_path = '' as $$
declare p private.profiles;
begin
  p := private.guard(array['hospital_admin','sysadmin']);
  delete from private.invites where email = lower(trim(p_email)) and invited_by = p.id;
end $$;

-- บัญชีใหม่: ถ้ามีคำเชิญค้างไม่เกิน 10 นาที ให้สิทธิ์ตามคำเชิญทันที ถ้าไม่มีต้องรออนุมัติเหมือนเดิม
create or replace function private.on_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare i private.invites;
begin
  delete from private.invites where email = lower(new.email) returning * into i;
  if i.email is not null and i.created_at > now() - interval '10 minutes' then
    insert into private.profiles (id, email, full_name, role, hospital_code, region, active) values (new.id, new.email, i.full_name, i.role, i.hospital_code, i.region, true);
  else
    insert into private.profiles (id, email) values (new.id, coalesce(new.email, ''));
  end if;
  return new;
end $$;

create or replace function public.set_user(p_id uuid, p_role text, p_hospital text, p_region int, p_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare p private.profiles; t private.profiles;
begin
  p := private.guard(array['hospital_admin','sysadmin']);
  select * into t from private.profiles where id = p_id;
  if not found then raise exception 'NOT_FOUND'; end if;
  if t.id = p.id then raise exception 'CANNOT_EDIT_SELF'; end if;
  if p.role = 'hospital_admin' then
    -- ผู้ดูแล รพ. จัดการได้เฉพาะคนใน รพ. ตนเอง และให้สิทธิ์ได้ไม่เกินระดับ รพ.
    if t.hospital_code is distinct from p.hospital_code or p_hospital is distinct from p.hospital_code
       or p_role is null or p_role not in ('staff','viewer','hospital_admin')
       or coalesce(t.role, 'staff') not in ('staff','viewer','hospital_admin') then raise exception 'FORBIDDEN'; end if;
  end if;
  if p_active and p_role in ('staff','viewer','hospital_admin') and not exists (select 1 from private.hospitals where code = p_hospital and active) then raise exception 'HOSPITAL_INACTIVE'; end if;
  update private.profiles set role = p_role, active = p_active,
    hospital_code = case when p_role in ('staff','viewer','hospital_admin') then p_hospital end,
    region = case when p_role = 'region' then p_region end where id = p_id;
  perform private.log(p, 'set_user', null, jsonb_build_object('user', t.email, 'role', p_role, 'active', p_active, 'hospital', p_hospital, 'region', p_region));
end $$;

create or replace function public.list_audit(p_limit int default 200) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p private.profiles;
begin
  p := private.guard(array['hospital_admin','sysadmin']);
  return (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from (
    select a.at, a.actor_email, a.role, a.hospital_code, a.action, c.case_no,
      (case when p.role = 'sysadmin' then a.detail - 'reason' else a.detail end) - 'session' detail, a.ip
    from private.audit_log a left join private.cases c on c.id = a.case_id
    where p.role = 'sysadmin' or a.hospital_code = p.hospital_code
    order by a.at desc, a.id desc limit least(greatest(p_limit, 1), 1000)) x);
end $$;

-- ---------- โหมดสาธิตบนเว็บจริง : ผู้ดูแลระบบกลางเปิด/ปิดเอง ----------
insert into private.app_config values ('demo_enabled', 'true') on conflict do nothing;

-- ฟังก์ชันเดียวที่เรียกได้ก่อนล็อกอิน บอกเพียงว่าหน้าเว็บควรแสดงทางเข้าโหมดสาธิตหรือไม่
create or replace function public.public_config() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('demo_enabled', coalesce((select value from private.app_config where key = 'demo_enabled'), 'false') = 'true') $$;

create or replace function public.get_system() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p private.profiles;
begin
  p := private.guard(array['sysadmin']);
  return public.public_config() || coalesce((select jsonb_build_object('changed_at', at, 'changed_by', actor_email) from private.audit_log where action = 'set_system' order by at desc, id desc limit 1), '{}');
end $$;

create or replace function public.set_demo_enabled(p_enabled boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare p private.profiles;
begin
  p := private.guard(array['sysadmin']);
  if p_enabled is null then raise exception 'REQUIRED_FIELDS'; end if;
  insert into private.app_config values ('demo_enabled', p_enabled::text) on conflict (key) do update set value = excluded.value;
  perform private.log(p, 'set_system', null, jsonb_build_object('demo', p_enabled));
end $$;

-- ---------- เปิดให้เรียกเฉพาะผู้ที่ล็อกอินแล้ว ----------
revoke execute on all functions in schema private from public, anon, authenticated;
do $$ declare f text; begin
  foreach f in array array['me()','login_password_ok()','login_code_ok()','request_access(text,text)','list_cases(text,boolean)','open_case(uuid)','save_case(jsonb)','add_progress(uuid,jsonb)',
    'delete_case(uuid,text)','export_cases(uuid[],text)','import_cases(jsonb)','get_settings()','save_settings(jsonb)','overview(int)','region_cases(text)','area_report(date,date,text)','admin_report(date,date)','list_hospitals()','save_hospital(jsonb)','set_hospital_active(text,boolean)','delete_hospital(text)','prepare_invite(text,text,text,text,int)','cancel_invite(text)','get_system()','set_demo_enabled(boolean)',
    'list_users()','set_user(uuid,text,text,int,boolean)','list_audit(int)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
revoke execute on function public.public_config() from public;
grant execute on function public.public_config() to anon, authenticated;
-- รายชื่อโรงพยาบาล 132 แห่ง จาก Master_Hospitals_สป.สธ.xlsx
insert into private.hospitals (code, name, region, level) values
  ('10672', 'ลำปาง', 1, 'P'),
  ('10674', 'เชียงรายประชานุเคราะห์', 1, 'P'),
  ('10713', 'นครพิงค์', 1, 'P'),
  ('10714', 'ลำพูน', 1, 'A'),
  ('10715', 'แพร่', 1, 'A'),
  ('10716', 'น่าน', 1, 'A'),
  ('10717', 'พะเยา', 1, 'A'),
  ('10718', 'เชียงคำ', 1, 'A'),
  ('10719', 'ศรีสังวาลย์', 1, 'A'),
  ('11119', 'จอมทอง', 1, 'A'),
  ('11125', 'ฝาง', 1, 'A'),
  ('11130', 'สันทราย', 1, 'A'),
  ('11147', 'เกาะคา', 1, 'A'),
  ('11194', 'แม่สาย', 1, 'A'),
  ('10673', 'อุตรดิตถ์', 2, 'P'),
  ('10676', 'พุทธชินราช พิษณุโลก', 2, 'P'),
  ('10722', 'สมเด็จพระเจ้าตากสินมหาราช', 2, 'A'),
  ('10723', 'แม่สอด', 2, 'A'),
  ('10724', 'สุโขทัย', 2, 'A+'),
  ('10725', 'ศรีสังวรสุโขทัย', 2, 'A'),
  ('10727', 'เพชรบูรณ์', 2, 'A'),
  ('11241', 'ท่าสองยาง', 2, 'S'),
  ('11242', 'พบพระ', 2, 'S'),
  ('11243', 'อุ้มผาง', 2, 'S'),
  ('11265', 'หล่มสัก', 2, 'A'),
  ('11266', 'วิเชียรบุรี', 2, 'A'),
  ('10675', 'สวรรค์ประชารักษ์', 3, 'P'),
  ('10694', 'ชัยนาทนเรนทร', 3, 'A'),
  ('10720', 'อุทัยธานี', 3, 'A'),
  ('10721', 'กำแพงเพชร', 3, 'A'),
  ('10726', 'พิจิตร', 3, 'A'),
  ('10660', 'พระนครศรีอยุธยา', 4, 'P'),
  ('10661', 'สระบุรี', 4, 'P'),
  ('10686', 'พระนั่งเกล้า', 4, 'P'),
  ('10687', 'ปทุมธานี', 4, 'A'),
  ('10688', 'เสนา', 4, 'A'),
  ('10689', 'อ่างทอง', 4, 'A'),
  ('10690', 'พระนารายณ์มหาราช', 4, 'A'),
  ('10691', 'บ้านหมี่', 4, 'A'),
  ('10692', 'สิงห์บุรี', 4, 'A'),
  ('10693', 'อินทร์บุรี', 4, 'A'),
  ('10695', 'พระพุทธบาท', 4, 'A'),
  ('10698', 'นครนายก', 4, 'A'),
  ('10677', 'ราชบุรี', 5, 'P'),
  ('10678', 'เจ้าพระยายมราช', 5, 'P'),
  ('10679', 'นครปฐม', 5, 'P'),
  ('10728', 'สมเด็จพระสังฆราช (อมฺพรมหาเถร)', 5, 'A'),
  ('10729', 'บ้านโป่ง', 5, 'A'),
  ('10730', 'โพธาราม', 5, 'A'),
  ('10731', 'พหลพลพยุหเสนา', 5, 'P'),
  ('10732', 'มะการักษ์', 5, 'A'),
  ('10733', 'สมเด็จพระสังฆราชองค์ที่ 17', 5, 'A'),
  ('10734', 'สมุทรสาคร', 5, 'P'),
  ('10735', 'สมเด็จพระพุทธเลิศหล้า', 5, 'A'),
  ('10736', 'พระจอมเกล้า จังหวัดเพชรบุรี', 5, 'A'),
  ('10737', 'ประจวบคีรีขันธ์', 5, 'A'),
  ('11317', 'บางสะพาน', 5, 'A'),
  ('11320', 'หัวหิน', 5, 'A'),
  ('10662', 'ชลบุรี', 6, 'P'),
  ('10663', 'ระยอง', 6, 'P'),
  ('10664', 'พระปกเกล้า', 6, 'P'),
  ('10665', 'เจ้าพระยาอภัยภูเบศร', 6, 'P'),
  ('10685', 'สมุทรปราการ', 6, 'P'),
  ('10696', 'พระปิยมหาราช (ตราด)', 6, 'A'),
  ('10697', 'พุทธโสธร', 6, 'P'),
  ('10699', 'สมเด็จพระยุพราชสระแก้ว', 6, 'A'),
  ('10753', 'บางพลี', 6, 'A'),
  ('10819', 'พัทยาปัทมคุณ (บางละมุง)', 6, 'A'),
  ('10827', 'เฉลิมพระเกียรติสมเด็จพระเทพรัตนราชสุดาฯ ระยอง', 6, 'A'),
  ('10829', 'แกลง', 6, 'A'),
  ('10857', 'กบินทร์บุรี', 6, 'A'),
  ('10870', 'อรัญประเทศ', 6, 'A'),
  ('10670', 'ขอนแก่น', 7, 'P'),
  ('10707', 'มหาสารคาม', 7, 'A'),
  ('10708', 'ร้อยเอ็ด', 7, 'P'),
  ('10709', 'กาฬสินธุ์', 7, 'A'),
  ('10998', 'ชุมแพ', 7, 'A'),
  ('11449', 'สมเด็จพระยุพราชกุฉินารายณ์', 7, 'A'),
  ('12275', 'สิรินธร ขอนแก่น', 7, 'A'),
  ('10671', 'อุดรธานี', 8, 'P'),
  ('10704', 'หนองบัวลำภู', 8, 'A'),
  ('10705', 'เลย', 8, 'A'),
  ('10706', 'หนองคาย', 8, 'A'),
  ('10710', 'สกลนคร', 8, 'P'),
  ('10711', 'นครพนม', 8, 'A'),
  ('11015', 'กุมภวาปี', 8, 'A'),
  ('11040', 'บึงกาฬ', 8, 'A'),
  ('11095', 'วานรนิวาส', 8, 'A'),
  ('11450', 'สมเด็จพระยุพราชสว่างแดนดิน', 8, 'A'),
  ('10666', 'มหาราชนครราชสีมา', 9, 'P'),
  ('10667', 'บุรีรัมย์', 9, 'P'),
  ('10668', 'สุรินทร์', 9, 'P'),
  ('10702', 'ชัยภูมิ', 9, 'P'),
  ('10884', 'พิมาย', 9, 'A'),
  ('10890', 'ปากช่องนานา', 9, 'A'),
  ('10897', 'นางรอง', 9, 'A'),
  ('10918', 'ปราสาท', 9, 'A'),
  ('23839', 'เทพรัตน์นครราชสีมา', 9, 'A'),
  ('10669', 'สรรพสิทธิประสงค์', 10, 'P'),
  ('10700', 'ศรีสะเกษ', 10, 'P'),
  ('10701', 'ยโสธร', 10, 'A'),
  ('10703', 'อำนาจเจริญ', 10, 'A'),
  ('10712', 'มุกดาหาร', 10, 'A'),
  ('10951', 'ตระการพืชผล', 10, 'A'),
  ('10954', 'วารินชำราบ', 10, 'A'),
  ('11443', 'สมเด็จพระยุพราชเดชอุดม', 10, 'A'),
  ('21984', '50 พรรษา มหาวชิราลงกรณ', 10, 'A'),
  ('10680', 'มหาราชนครศรีธรรมราช', 11, 'P'),
  ('10681', 'สุราษฎร์ธานี', 11, 'P'),
  ('10738', 'กระบี่', 11, 'A'),
  ('10739', 'พังงา', 11, 'A'),
  ('10740', 'ตะกั่วป่า', 11, 'A'),
  ('10741', 'วชิระภูเก็ต', 11, 'P'),
  ('10742', 'เกาะสมุย', 11, 'A'),
  ('10743', 'ระนอง', 11, 'A'),
  ('10744', 'ชุมพรเขตรอุดมศักดิ์', 11, 'A'),
  ('11325', 'สมเด็จพระยุพราชฉวาง', 11, 'S'),
  ('11329', 'ท่าศาลา', 11, 'A'),
  ('11330', 'ทุ่งสง', 11, 'A'),
  ('11335', 'สิชล', 11, 'A'),
  ('11355', 'ป่าตอง', 11, 'S'),
  ('10682', 'หาดใหญ่', 12, 'P+'),
  ('10683', 'ตรัง', 12, 'P'),
  ('10684', 'ยะลา', 12, 'P'),
  ('10745', 'สงขลา', 12, 'A'),
  ('10746', 'สตูล', 12, 'A'),
  ('10747', 'พัทลุง', 12, 'A'),
  ('10748', 'ปัตตานี', 12, 'A'),
  ('10749', 'เบตง', 12, 'A'),
  ('10750', 'นราธิวาสราชนครินทร์', 12, 'A'),
  ('10751', 'สุไหงโก-ลก', 12, 'A'),
  ('11460', 'สมเด็จพระยุพราชสายบุรี', 12, 'S')
on conflict (code) do nothing;   -- รันซ้ำได้ ไม่ทับชื่อหรือข้อมูลที่ส่วนกลางแก้ในระบบแล้ว
commit;
