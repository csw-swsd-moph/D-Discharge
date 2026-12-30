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
