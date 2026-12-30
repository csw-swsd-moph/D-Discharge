-- ทดสอบสิทธิ์และความปลอดภัยของฐานข้อมูล  (รันหลัง 00_stub + 01 + 02 + 03)
\set ON_ERROR_STOP on
\set QUIET on
create schema t; grant usage on schema t to authenticated, anon;
create function t.expect(p_sql text, p_err text) returns void language plpgsql as $$
begin
  begin execute p_sql; exception when others then
    if sqlerrm like p_err || '%' then raise notice 'PASS  % -> %', left(p_sql, 74), p_err; return; end if;
    raise exception 'FAIL % : expected %, got %', p_sql, p_err, sqlerrm; end;
  raise exception 'FAIL % : expected % but it succeeded', p_sql, p_err;
end $$;
create function t.ok(b boolean, label text) returns void language plpgsql as $$
begin if b is not true then raise exception 'FAIL %', label; end if; raise notice 'PASS  %', label; end $$;
create function t.claims(e text, m text, sid text, ago int default 0) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', substr(md5(e),1,8)||'-0000-4000-8000-'||substr(md5(e),1,12), 'aal', 'aal1', 'session_id', sid,
    'amr', json_build_array(json_build_object('method', m, 'timestamp', extract(epoch from now())::bigint - ago)))::text, false) $$;
-- เข้าสู่ระบบครบสองขั้นแบบเดียวกับหน้าเว็บ
create function t.login(e text) returns void language plpgsql as $$
begin
  perform t.claims(e, 'password', 'pw-' || e); perform public.login_password_ok();
  perform t.claims(e, 'otp', 'otp-' || e); perform public.login_code_ok();
end $$;
grant execute on all functions in schema t to authenticated, anon;

insert into auth.users select (substr(md5(e),1,8)||'-0000-4000-8000-'||substr(md5(e),1,12))::uuid, e
  from unnest(array['staffA','viewA','adminA','staffB','region5','region1','central','sys','newbie']) e;
update private.profiles set active = true, role = 'staff', hospital_code = '10679' where email = 'staffA';
update private.profiles set active = true, role = 'viewer', hospital_code = '10679' where email = 'viewA';
update private.profiles set active = true, role = 'hospital_admin', hospital_code = '10679' where email = 'adminA';
update private.profiles set active = true, role = 'staff', hospital_code = '10728' where email = 'staffB';
update private.profiles set active = true, role = 'region', region = 5 where email = 'region5';
update private.profiles set active = true, role = 'region', region = 1 where email = 'region1';
update private.profiles set active = true, role = 'central' where email = 'central';
update private.profiles set active = true, role = 'sysadmin' where email = 'sys';

set role anon;
select t.expect('select public.list_cases()', 'permission denied');
select t.expect('select public.me()', 'permission denied');
set role authenticated;
select t.expect('select * from private.cases', 'permission denied');
select t.expect('select private.dec(null)', 'permission denied');
select t.expect('select public.list_cases()', 'NOT_SIGNED_IN');
-- รหัสทางอีเมล: ต้องผ่านรหัสผ่านก่อน และใช้ได้ครั้งเดียว
select t.claims('staffA', 'otp', 'x1');
select t.expect('select public.login_code_ok()', 'PASSWORD_FIRST');
select t.expect('select public.login_password_ok()', 'PASSWORD_FIRST');
select t.expect('select public.list_cases()', 'CODE_REQUIRED');
select t.claims('staffA', 'password', 'x2');
select public.login_password_ok();
select t.expect('select public.list_cases()', 'CODE_REQUIRED');
select t.expect('select public.login_code_ok()', 'CODE_REQUIRED');
select t.expect('select public.request_access(''ทดสอบ'', ''10679'')', 'CODE_REQUIRED');
select t.claims('staffA', 'recovery', 'x3');
select t.expect('select public.login_code_ok()', 'CODE_REQUIRED');
select t.claims('staffA', 'otp', 'x4', 3600);
select t.expect('select public.login_code_ok()', 'CODE_REQUIRED');
select t.claims('staffA', 'otp', 'x5'); select public.login_code_ok();
select t.ok(public.list_cases() = '[]', 'password + email code opens the system');
select t.claims('staffA', 'otp', 'x6');
select t.expect('select public.login_code_ok()', 'PASSWORD_FIRST');
select t.claims('staffB', 'otp', 'x5');
select t.expect('select public.list_cases()', 'CODE_REQUIRED');
select t.claims('staffA', 'password', 'x7', 3600);
select t.expect('select public.login_password_ok()', 'PASSWORD_FIRST');
select t.expect('select * from private.login_sessions', 'permission denied');
select t.login('newbie');
select t.expect('select public.list_cases()', 'NOT_APPROVED');
select public.request_access('ผู้ใช้ใหม่ ทดสอบ', '10679');
select t.expect('select public.list_cases()', 'NOT_APPROVED');

select t.login('staffA');
create temp table v as select public.save_case(jsonb_build_object('hn','6801234','an','680099','name','สมชาย ใจดี','ward','อายุรกรรมชาย 1','icd10','i63.9','age','71',
  'admit_date', private_today - 60, 'med_ready_date', private_today - 40, 'reason','no_kin','detail','ลับมาก',
  'letters', jsonb_build_array(jsonb_build_object('letter_no','นฐ 1/1','agency','พมจ.','letter_date', private_today - 10)))) id
  from (select (now() at time zone 'Asia/Bangkok')::date private_today) x;
grant select on v to authenticated;
select t.ok((select (l->>'name') = 'ส. ใจ.' and (l->>'hn') = '•••1234' from jsonb_array_elements(public.list_cases()) l), 'list masks name and HN');
select t.ok((select l->>'name' = 'สมชาย ใจดี' from jsonb_array_elements(public.list_cases('สมชาย', true)) l), 'reveal + server search');
select t.ok(jsonb_array_length(public.list_cases('ไม่มีคนนี้')) = 0, 'search miss');
select t.ok((select public.open_case(id)->>'detail' = 'ลับมาก' from v), 'open_case decrypts');
select t.expect($$select public.save_case('{"hn":"6801234 ","name":"x","ward":"w","admit_date":"2026-01-01","med_ready_date":"2026-01-02","reason":"no_kin"}')$$, 'DUPLICATE_HN');
select t.expect($$select public.save_case('{"hn":"1","name":"x","ward":"w","admit_date":"2099-01-01","med_ready_date":"2099-01-02","reason":"no_kin"}')$$, 'DATE_IN_FUTURE');
select t.expect((select format('select public.save_case(%L)', public.open_case(id) || '{"version": 0}') from v), 'CONFLICT');
select t.expect((select format('select public.delete_case(%L, %L)', id, 'ทดสอบลบ') from v), 'FORBIDDEN');
select t.expect((select format('select public.export_cases(array[%L]::uuid[], %L)', id, 'ทดสอบ') from v), 'FORBIDDEN');
select t.expect('select public.list_users()', 'FORBIDDEN');
select t.expect('select public.overview(2570)', 'FORBIDDEN');

-- เพิ่มหนังสือจากฟอร์มความคืบหน้า โดยไม่กระทบฉบับเดิม
select public.add_progress(id, '{"letters":[{"letter_no":"นฐ 2/2","agency":"อบจ.","status":"sent"}]}') from v;
select t.ok((select jsonb_array_length(public.open_case(id)->'letters') = 2 from v), 'letter added from progress, first letter kept');
select public.add_progress(id, jsonb_build_object('letters', jsonb_build_array((public.open_case(id)->'letters'->0) || '{"status":"accepted"}'))) from v;
select t.ok((select count(*) filter (where l->>'status' = 'accepted') = 1 and count(*) = 2 from v, jsonb_array_elements(public.open_case(id)->'letters') l), 'letter status updated from progress');
select t.expect((select format('select public.add_progress(%L, %L)', id, jsonb_build_object('letters', public.open_case(id)->'letters')) from v), 'NOTHING_TO_SAVE');
select t.expect('select public.area_report(null, null)', 'FORBIDDEN');
select t.expect('select public.admin_report(current_date, current_date)', 'FORBIDDEN');

select t.login('viewA');
select t.ok(jsonb_array_length(public.list_cases()) = 1, 'viewer reads own hospital');
select t.expect((select format('select public.add_progress(%L, %L)', id, '{"note":"x"}') from v), 'FORBIDDEN');

select t.login('staffB');
select t.ok(jsonb_array_length(public.list_cases()) = 0, 'other hospital sees nothing');
select t.expect((select format('select public.open_case(%L)', id) from v), 'NOT_FOUND');
select t.expect((select format('select public.add_progress(%L, %L)', id, '{"note":"x"}') from v), 'NOT_FOUND');

select t.login('central');
select t.expect((select format('select public.open_case(%L)', id) from v), 'FORBIDDEN');
select t.expect('select public.list_cases()', 'FORBIDDEN');
select t.ok(jsonb_array_length(public.overview(2570)->'hospitals') = 132, 'central sees 132 hospitals');
select t.ok(public.region_cases('10679')::text !~ 'สมชาย|1234|ลับ|อายุรกรรม|I63\.9', 'region_cases has no identifiers');
select t.ok(public.area_report(null, null)::text !~ 'สมชาย|6801234|ลับ|อายุรกรรม|I63\.9', 'area_report has no identifiers');
select t.ok((select (g->>'n')::int = 1 and (g->>'excess')::int = 40 from jsonb_array_elements(public.area_report(null, null)->'groups') g where g->>'dim' = 'band' and g->>'key' = '31-60'), 'area_report totals correct');
select t.ok(public.area_report('2020-01-01', '2020-12-31')->'groups' = '[]', 'area_report date filter');
select t.expect('select public.admin_report(current_date, current_date)', 'FORBIDDEN');
select t.login('region5');
select t.ok(jsonb_array_length(public.area_report(null, null)->'hospitals') = 15, 'region report limited to its hospitals');
select t.ok((select bool_and((h->>'region') = '5') and count(*) = 15 from jsonb_array_elements(public.overview(2570)->'hospitals') h), 'region sees only its hospitals');
select t.ok((select (h->>'open')::int = 1 and (h->>'excess')::int = 40 and (h->>'critical')::int = 0 from jsonb_array_elements(public.overview(2570)->'hospitals') h where h->>'code' = '10679'), 'aggregates correct');
select t.login('region1');
select t.expect($$select public.region_cases('10679')$$, 'FORBIDDEN');
select t.ok(public.area_report(null, null)->'groups' = '[]', 'other region sees no totals of region 5');
select t.login('sys');
select public.me(); select public.me();
select t.ok((select sum((a->>'n')::int) = 1 from jsonb_array_elements(public.admin_report(current_date - 1, current_date + 1)->'actions') a where a->>'action' = 'sign_in'), 'sign-in logged once per session');
select t.ok(public.admin_report(current_date - 1, current_date + 1)::text !~ 'สมชาย|6801234|I63|อายุรกรรม', 'admin_report has no patient data');
select t.expect('select public.area_report(null, null)', 'FORBIDDEN');
select t.expect('select public.list_cases()', 'FORBIDDEN');
select t.expect('select public.overview(2570)', 'FORBIDDEN');

select t.login('adminA');
select t.expect((select format('select public.set_user(%L, %L, null, null, true)', u->>'id', 'central') from jsonb_array_elements(public.list_users()) u where u->>'email' = 'staffA'), 'FORBIDDEN');
select t.expect((select format('select public.set_user(%L, %L, %L, null, true)', u->>'id', 'staff', '10728') from jsonb_array_elements(public.list_users()) u where u->>'email' = 'staffA'), 'FORBIDDEN');
select t.expect((select format('select public.set_user(%L, %L, %L, null, true)', u->>'id', 'staff', '10679') from jsonb_array_elements(public.list_users()) u where u->>'email' = 'adminA'), 'CANNOT_EDIT_SELF');
select public.set_user((u->>'id')::uuid, 'staff', '10679', null, true) from jsonb_array_elements(public.list_users()) u where u->>'email' = 'newbie';
select t.expect((select format('select public.export_cases(array[%L]::uuid[], %L)', id, '') from v), 'REASON_REQUIRED');
select t.ok((select public.export_cases(array[id], 'รายงานประจำเดือน')->0->>'name' = 'สมชาย ใจดี' from v), 'admin export with reason');

-- วงจรสถานะ: ฝากหน่วยงาน -> หยุดนับวัน -> ปิดเคส -> เปิดใหม่
select t.login('staffA');
select t.expect((select format('select public.add_progress(%L, %L)', id, '{"status":"closed"}') from v), 'OUTCOME_REQUIRED');
select t.expect((select format('select public.add_progress(%L, %L)', id, '{}') from v), 'NOTHING_TO_SAVE');
select t.expect((select format('select public.add_progress(%L, %L)', id, '{"status":"closed","outcome":"self","date":"2020-01-01"}') from v), 'DATE_ORDER');
select public.add_progress(id, jsonb_build_object('status','agency_care','handoff_agency','ศูนย์คุ้มครอง','date',((now() at time zone 'Asia/Bangkok')::date - 10))) from v;
select public.add_progress(id, '{"status":"closed","outcome":"facility","note":"รับตัวแล้ว"}') from v;
select t.ok((select (o->>'left_date')::date = (now() at time zone 'Asia/Bangkok')::date - 10 and (o->>'closed_date')::date = (now() at time zone 'Asia/Bangkok')::date from (select public.open_case(id) o from v) x), 'excess stops at hand-off date, not close date');
select t.ok((select public.save_case('{"hn":"6801234","name":"สมชาย ใจดี","ward":"w","admit_date":"2026-11-01","med_ready_date":"2026-11-02","reason":"no_kin"}') is not null), 'readmission allowed after close');
select t.expect((select format('select public.add_progress(%L, %L)', id, '{"status":"awaiting"}') from v), 'DUPLICATE_HN');

-- เกณฑ์วิกฤต: 90 วันพอดีนับ 89 วันไม่นับ ; ฝากหน่วยงานนับจากวันที่ฝาก และไม่นับเมื่อส่งตัวจริงสำเร็จ
select t.login('adminA');
select public.import_cases(jsonb_agg(jsonb_build_object('hn','C'||n,'name','ท','status',st,'med_ready_date',d - r,'left_date',case when l is not null then d - l end,'handoff_agency',case when l is not null then 'x' end,'handoff_status',hs)))
  from (select (now() at time zone 'Asia/Bangkok')::date d) z, (values (1,'awaiting',90,null::int,null),(2,'awaiting',89,null,null),(3,'agency_care',100,90,'pending'),(4,'agency_care',100,89,'pending'),(5,'agency_care',200,100,'confirmed')) v(n,st,r,l,hs);
select t.ok((public.get_settings()->>'critical_days')::int = 90, 'critical threshold is 90 for the hospital');
select public.save_settings('{"critical_days": 10, "wards": ["ก"]}');
select t.ok((public.get_settings()->>'critical_days')::int = 90 and public.get_settings()->'wards' = '["ก"]', 'a hospital cannot change the threshold');
select t.login('central');
select t.ok((select (h->>'critical')::int = 1 and (h->>'care_critical')::int = 1 from jsonb_array_elements(public.overview(2570)->'hospitals') h where h->>'code' = '10679'), 'critical at 90 days, not 89; hand-off counted from hand-off date');

-- จัดการโรงพยาบาล
select t.login('adminA');
select t.expect('select public.save_hospital(''{"new":true,"code":"99999","name":"ทดสอบ","region":1,"level":"S"}'')', 'FORBIDDEN');
select t.expect('select public.set_hospital_active(''10679'', false)', 'FORBIDDEN');
select t.ok(not (public.list_hospitals()->0 ? 'open'), 'hospital list has no counts for other roles');
select t.login('sys'); select t.expect('select public.delete_hospital(''10679'')', 'FORBIDDEN');
select t.login('region5'); select t.expect('select public.save_hospital(''{}'')', 'FORBIDDEN');
select t.login('central');
select public.save_hospital('{"new":true,"code":"99999","name":"โรงพยาบาลทดสอบ","region":"5","level":"S"}');
select t.ok((select h->>'name' = 'ทดสอบ' and (h->>'active')::boolean from jsonb_array_elements(public.list_hospitals()) h where h->>'code' = '99999'), 'central adds a hospital, prefix removed');
select t.ok(jsonb_array_length(public.overview(2570)->'hospitals') = 133, 'new hospital counted in the overview');
select t.expect('select public.save_hospital(''{"new":true,"code":"99999","name":"อื่น","region":1,"level":"S"}'')', 'HOSPITAL_DUP_CODE');
select t.expect('select public.save_hospital(''{"new":true,"code":"99998","name":"ทดสอบ","region":5,"level":"S"}'')', 'HOSPITAL_DUP_NAME');
select t.expect('select public.save_hospital(''{"new":true,"code":"123","name":"ทดสอบ","region":5,"level":"S"}'')', 'HOSPITAL_CODE');
select t.expect('select public.save_hospital(''{"new":true,"code":"99997","name":"ทดสอบ","region":13,"level":"S"}'')', 'REQUIRED_FIELDS');
select t.expect('select public.set_hospital_active(''10679'', false)', 'HOSPITAL_HAS_OPEN');
select t.expect('select public.delete_hospital(''10679'')', 'HOSPITAL_IN_USE');
select public.save_hospital('{"code":"10728","name":"ชื่อใหม่","region":4,"level":"P"}');
select t.ok((select h->>'name' = 'ชื่อใหม่' and h->>'region' = '4' from jsonb_array_elements(public.list_hospitals()) h where h->>'code' = '10728'), 'rename and move region');
select public.set_hospital_active('10728', false);
select t.login('staffB'); select t.expect('select public.list_cases()', 'HOSPITAL_INACTIVE');
select t.ok((public.me()->>'hospital_active')::boolean = false, 'closed hospital reported to its user');
select t.login('central');
select t.ok(jsonb_array_length(public.overview(2570)->'hospitals') = 132, 'closed hospital leaves the overview');
select public.set_hospital_active('10728', true); select public.delete_hospital('99999');
select t.login('staffB'); select t.ok(public.list_cases() = '[]', 'reopened hospital works again');

-- เชิญผู้ใช้
select t.login('staffA'); select t.expect('select public.prepare_invite(''a@x.th'',''ทดสอบ'',''staff'',''10679'',null)', 'FORBIDDEN');
select t.login('central'); select t.expect('select public.prepare_invite(''a@x.th'',''ทดสอบ'',''staff'',''10679'',null)', 'FORBIDDEN');
select t.login('adminA');
select t.expect('select public.prepare_invite(''a@x.th'',''ทดสอบ'',''staff'',''10728'',null)', 'FORBIDDEN');
select t.expect('select public.prepare_invite(''a@x.th'',''ทดสอบ'',''central'',null,null)', 'FORBIDDEN');
select t.expect('select public.prepare_invite(''not-an-email'',''ทดสอบ'',''staff'',''10679'',null)', 'EMAIL_INVALID');
select t.ok(public.prepare_invite(' New.Staff@X.th ','เจ้าหน้าที่ ใหม่','staff','10679',null) = 'new.staff@x.th', 'invite prepared');
select t.expect('select * from private.invites', 'permission denied');
reset role; insert into auth.users (email) values ('new.staff@x.th'), ('stranger@x.th'); set role authenticated;
select t.ok((select count(*) = 1 from jsonb_array_elements(public.list_users()) u where u->>'email' = 'new.staff@x.th' and u->>'role' = 'staff' and (u->>'active')::boolean and (u->>'invited')::boolean and u->>'hospital_code' = '10679'), 'invited account gets exactly the invited rights');
select t.ok(public.prepare_invite('new.staff@x.th','x','hospital_admin','10679',null) = 'new.staff@x.th', 'resend before acceptance');
select t.ok((select u->>'role' = 'staff' from jsonb_array_elements(public.list_users()) u where u->>'email' = 'new.staff@x.th'), 'resend does not change rights');
reset role; update auth.users set email_confirmed_at = now() where email = 'new.staff@x.th';
select t.ok((select role is null and not active from private.profiles where email = 'stranger@x.th'), 'account without an invite still waits for approval');
select t.ok((select count(*) = 0 from private.invites), 'invite is used once'); set role authenticated;
select t.expect('select public.prepare_invite(''new.staff@x.th'',''ทดสอบ'',''staff'',''10679'',null)', 'USER_EXISTS');
select t.expect('select public.prepare_invite(''stranger@x.th'',''ทดสอบ'',''staff'',''10679'',null)', 'USER_EXISTS');
select public.prepare_invite('late@x.th','มาช้า ทดสอบ','staff','10679',null); reset role; update private.invites set created_at = now() - interval '1 hour'; insert into auth.users (email) values ('late@x.th');
select t.ok((select role is null and not active from private.profiles where email = 'late@x.th'), 'stale invite gives nothing'); set role authenticated;
select public.prepare_invite('c@x.th','ยกเลิก ทดสอบ','staff','10679',null); select t.login('sys'); select public.cancel_invite('c@x.th'); reset role;
select t.ok((select count(*) = 1 from private.invites), 'only the inviter cancels'); set role authenticated; select t.login('adminA'); select public.cancel_invite('c@x.th');
select t.login('sys'); select t.expect('select public.prepare_invite(''r@x.th'',''เขต ทดสอบ'',''region'',null,null)', 'REQUIRED_FIELDS');
select t.ok(public.prepare_invite('r@x.th','เขต ทดสอบ','region',null,4) = 'r@x.th', 'sysadmin invites a region coordinator'); select public.cancel_invite('r@x.th');

-- โหมดสาธิต
select t.login('adminA'); select t.expect('select public.set_demo_enabled(false)', 'FORBIDDEN'); select t.expect('select public.get_system()', 'FORBIDDEN');
select t.login('central'); select t.expect('select public.set_demo_enabled(false)', 'FORBIDDEN');
set role anon; select t.ok(public.public_config() = '{"demo_enabled": true}', 'visitor sees only the demo switch, on by default');
select t.expect('select public.set_demo_enabled(false)', 'permission denied'); select t.expect('select public.get_system()', 'permission denied');
set role authenticated; select t.login('sys'); select public.set_demo_enabled(false);
select t.ok(public.get_system() @> '{"demo_enabled": false, "changed_by": "sys"}', 'sysadmin turns the demo off, change recorded');
set role anon; select t.ok(not (public.public_config()->>'demo_enabled')::boolean, 'visitor sees the demo is off'); set role authenticated;

-- นำเข้า
select t.login('adminA');
select t.ok(public.import_cases('[{"hn":"77","name":"ก ข","status":"closed","admit_date":"2025-01-01","left_date":"2025-02-01","closed_date":"2025-02-01","outcome":"relatives","events":[{"date":"2025-01-05","note":"โทรหาญาติ","by":"เดิม"}]},{"hn":"77","name":"ก ข","status":"awaiting","admit_date":"2025-06-01"},{"hn":"78","name":"ค","status":"closed"}]')
  @> '{"imported":2,"duplicate":0,"failed":[{"row":3,"error":"DATE_ORDER"}]}', 'import: good rows in, bad row reported');
select t.ok(public.import_cases('[{"hn":"77","name":"ก ข","status":"awaiting","admit_date":"2025-06-01"}]') ->> 'duplicate' = '1', 're-import skipped');
select public.delete_case(id, 'บันทึกผิดราย') from v;
select t.expect((select format('select public.open_case(%L)', id) from v), 'NOT_FOUND');
select t.ok((select count(distinct a->>'action') >= 8 from jsonb_array_elements(public.list_audit(500)) a), 'audit recorded');
select t.login('sys');
select t.ok(public.list_audit(500)::text !~ 'บันทึกผิดราย|รายงานประจำเดือน', 'sysadmin does not see free-text reasons');
reset role;
update private.login_sessions set verified_at = now() - interval '13 hours' where session_id = 'x5';
set role authenticated; select t.claims('staffA', 'otp', 'x5');
select t.expect('select public.list_cases()', 'CODE_REQUIRED');
reset role;
select t.expect('delete from private.audit_log', 'AUDIT_APPEND_ONLY');
select t.expect('update private.audit_log set action = ''x''', 'AUDIT_APPEND_ONLY');
select t.ok((select bool_and(position(convert_to('สมชาย','utf8') in name_enc) = 0) from private.cases), 'name is encrypted at rest');
\echo ALL TESTS PASSED
