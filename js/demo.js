// โหมดสาธิต: ข้อมูลสมมติทั้งหมด อยู่ในหน่วยความจำ ไม่ส่งออกและไม่บันทึกลงเครื่อง
import { HOSPITALS } from './hospitals.js';
import { hospitals, setHospitals, CRITICAL, careDays, careWaiting, OPEN, today, addDays, days, fiscalYear, stay, isOpen, hospital, count } from './domain.js';

let seed = 20261;
const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const pick = a => a[Math.floor(rnd() * a.length)];
const between = (a, b) => a + Math.floor(rnd() * (b - a + 1));
let ids = 0;
const uid = () => 'demo-' + (++ids);
const fail = m => { throw new Error(m); };
const HOSP = '10679';

const WARDS = ['อายุรกรรมชาย 1', 'อายุรกรรมชาย 2', 'อายุรกรรมหญิง 1', 'ศัลยกรรมชาย', 'ศัลยกรรมอุบัติเหตุ', 'กระดูกหญิง', 'กุมารเวชกรรม'];
const AGENCIES = ['พมจ. (ตัวอย่าง)', 'ศูนย์คุ้มครองคนไร้ที่พึ่ง (ตัวอย่าง)', 'บ้านพักเด็กและครอบครัว (ตัวอย่าง)', 'อบจ. (ตัวอย่าง)'];
const FACILITIES = ['สถานสงเคราะห์คนชรา (ตัวอย่าง)', 'สถานคุ้มครองคนไร้ที่พึ่ง (ตัวอย่าง)', 'สถานคุ้มครองและพัฒนาคนพิการ (ตัวอย่าง)'];
const WORKERS = ['นักสังคมฯ ตัวอย่าง 1', 'นักสังคมฯ ตัวอย่าง 2', 'นักสังคมฯ ตัวอย่าง 3'];
const NOTES = ['โทรติดตามหน่วยงาน ยังไม่มีเตียงว่าง', 'ประสานตำรวจและทะเบียนราษฎร์เพื่อค้นหาญาติ', 'ได้ใบรับรองความพิการแล้ว อยู่ระหว่างทำบัตร', 'ประชุมทีมสหวิชาชีพ วางแผนจำหน่ายร่วมกับหอผู้ป่วย', 'หน่วยงานนัดเข้าประเมินผู้ป่วยสัปดาห์หน้า'];

function make(i) {
  const status = i < 21 ? pick([...OPEN, 'awaiting', 'awaiting', 'letter_sent', 'assessment']) : i < 24 ? 'agency_care' : 'closed';
  const over = status === 'closed' ? between(5, 120) : i < 5 ? between(70, 190) : between(1, 62);
  const endAgo = status === 'closed' ? between(3, 330) : status === 'agency_care' ? (i === 21 ? 104 : between(8, 45)) : 0;
  const ready = addDays(today(), -(endAgo + over)), admit = addDays(ready, -between(6, 40)), out = endAgo ? addDays(today(), -endAgo) : null;
  const child = rnd() < .08, sex = pick(['M', 'M', 'F']);
  const sent = ['letter_sent', 'awaiting', 'ready', 'agency_care', 'closed'].includes(status);
  const c = {
    id: uid(), case_no: 101 + i, version: 1, hospital_code: HOSP, hn: String(9000000 + between(1000, 99999)), an: '69' + between(10000, 99999),
    name: (sex === 'M' ? pick(['สมชาย', 'บุญมี', 'ประสิทธิ์', 'วิชัย', 'ทองดี', 'อำนาจ']) : pick(['สมหญิง', 'มาลี', 'บุญเรือน', 'สายใจ', 'ละออ'])) + ' ' + pick(['ทดสอบดี', 'สมมติสุข', 'ตัวอย่างงาม', 'จำลองกิจ']),
    age: child ? between(0, 9) : between(38, 88), sex, coverage: pick(['หลักประกันสุขภาพ (บัตรทอง)', 'หลักประกันสุขภาพ (บัตรทอง)', 'ประกันสังคม', 'ไม่มีสิทธิ / รอตรวจสอบ']), icd10: pick(['I63', 'I63', 'I61', 'I69', 'G81', 'F03', 'S72', 'F20', 'L89', 'N18']),
    ward: child ? 'กุมารเวชกรรม' : sex === 'M' ? pick(['อายุรกรรมชาย 1', 'อายุรกรรมชาย 2', 'ศัลยกรรมชาย', 'ศัลยกรรมอุบัติเหตุ']) : pick(['อายุรกรรมหญิง 1', 'กระดูกหญิง', 'ศัลยกรรมอุบัติเหตุ']), admit_date: admit, med_ready_date: ready,
    reason: child ? 'child_risk' : pick(['no_kin', 'no_kin', 'refused', 'refused', 'no_caregiver', 'no_caregiver', 'homeless', 'wait_facility', 'stateless', 'home_equipment']), reason_other: '',
    target_agency: sent ? pick(AGENCIES) : '', facility: ['awaiting', 'ready', 'agency_care', 'closed'].includes(status) ? pick(FACILITIES) : '', queue_no: status === 'awaiting' ? String(between(12, 180)) : '',
    worker: pick(WORKERS), detail: 'ข้อมูลสมมติ: ช่วยเหลือตัวเองได้บางส่วน ต้องมีผู้ดูแลหลังจำหน่าย', status, handoff_agency: status === 'agency_care' ? pick(AGENCIES) : '', handoff_status: status === 'agency_care' ? (i === 21 ? 'pending' : pick(['pending', 'pending', 'confirmed'])) : '',
    left_date: out, closed_date: status === 'closed' ? out : null, outcome: status === 'closed' ? pick(['facility', 'facility', 'relatives', 'relatives', 'agency', 'referred', 'deceased', 'self']) : '', outcome_detail: '',
    letters: sent ? [{ id: uid(), letter_no: `ตย 0033/${between(1000, 9999)}`, letter_date: addDays(ready, Math.min(over, between(1, 6))), agency: pick(AGENCIES), status: pick(['sent', 'sent', 'contacted', 'accepted', 'refused']) }] : [], events: []
  };
  const end = out || today(), span = Math.max(1, days(ready, end));
  const n = between(1, 3);
  for (let k = 0; k < n; k++) c.events.push({ id: uid(), kind: 'note', event_date: addDays(ready, Math.floor(span * (k + 1) / (n + 1 + rnd() * 2))), note: pick(NOTES), changes: {}, actor_name: c.worker });
  c.events.push({ id: uid(), kind: 'create', event_date: ready, note: '', changes: {}, actor_name: c.worker });
  c.events.sort((a, b) => b.event_date.localeCompare(a.event_date));
  c.events.forEach(e => { e.created_at = e.event_date + 'T03:20:00Z'; });
  return c;
}

const maskName = t => t.trim().split(/\s+/).map(w => (/^[เแโใไ]/.test(w) ? w.slice(0, 2) : w[0]) + '.').join(' ');
const maskId = t => (t ? '•••' + t.slice(-4) : '');

export function createDemo() {
  const cases = Array.from({ length: 46 }, (_, i) => make(i));
  const audit = [];
  let me = null, next = 200, sys = { demo_enabled: true, manuals: {} };
  let settings = { critical_days: CRITICAL, wards: WARDS, agencies: AGENCIES, facilities: FACILITIES, workers: WORKERS };
  const users = [
    { id: uid(), email: 'newstaff@example.go.th', full_name: 'ผู้ใช้ใหม่ ตัวอย่าง', role: null, hospital_code: HOSP, region: null, active: false, created_at: today() },
    { id: uid(), email: 'hospital_admin@example.go.th', full_name: 'หัวหน้ากลุ่มงาน ตัวอย่าง', role: 'hospital_admin', hospital_code: HOSP, region: null, active: true, created_at: addDays(today(), -120) },
    { id: uid(), email: 'staff@example.go.th', full_name: 'นักสังคมฯ ตัวอย่าง 1', role: 'staff', hospital_code: HOSP, region: null, active: true, created_at: addDays(today(), -90) },
    { id: uid(), email: 'doctor@example.go.th', full_name: 'แพทย์ ตัวอย่าง', role: 'viewer', hospital_code: HOSP, region: null, active: true, created_at: addDays(today(), -80) },
    { id: uid(), email: 'region5@example.go.th', full_name: 'ผู้ประสานงานเขต ตัวอย่าง', role: 'region', hospital_code: null, region: 5, active: true, created_at: addDays(today(), -70) }
  ];
  const log = (action, case_no = null, detail = {}) => audit.unshift({ at: new Date().toISOString(), actor_email: me.email, role: me.role, hospital_code: me.hospital_code, action, case_no, detail, ip: 'สาธิต' });
  const can = (...r) => r.includes(me && me.role) || fail('FORBIDDEN');
  const find = id => cases.find(c => c.id === id && !c.deleted) || fail('NOT_FOUND');
  const evt = (c, kind, note, changes, date) => c.events.unshift({ id: uid(), kind, event_date: date || today(), note: note || '', changes, actor_name: me.full_name, created_at: new Date().toISOString() });
  const copy = x => structuredClone(x);

  // ข้อมูลสมมติของโรงพยาบาลอื่น โครงสร้างเดียวกับเคสจริงแต่ไม่มีชื่อ
  const COV = ['หลักประกันสุขภาพ (บัตรทอง)', 'หลักประกันสุขภาพ (บัตรทอง)', 'ประกันสังคม', 'ข้าราชการ / รัฐวิสาหกิจ', 'บุคคลที่มีปัญหาสถานะและสิทธิ', 'ไม่มีสิทธิ / รอตรวจสอบ'];
  const others = HOSPITALS.flatMap(([code, , , level], i) => {
    if (code === HOSP || (i * 7) % 10 >= 8) return [];
    const base = level.startsWith('P') ? 16 : level === 'S' ? 4 : 9, nOpen = between(1, base), nCare = between(0, 3), nClosed = between(2, base * 2);
    return Array.from({ length: nOpen + nCare + nClosed }, (_, k) => {
      const status = k < nOpen ? pick([...OPEN, 'awaiting']) : k < nOpen + nCare ? 'agency_care' : 'closed', over = Math.round(between(1, 45) * (rnd() < .2 ? 3 : 1)), out = status === 'closed' ? addDays(today(), -between(2, 400)) : status === 'agency_care' ? addDays(today(), -between(3, i % 5 ? 40 : 130)) : null, ready = addDays(out || today(), -over);
      return { hospital_code: code, case_no: between(1000, 9999), icd10: pick(['I63', 'I61', 'G81', 'F03', 'S72', 'F20']), reason: pick(['no_kin', 'no_kin', 'refused', 'refused', 'no_caregiver', 'no_caregiver', 'homeless', 'wait_facility', 'stateless']), coverage: pick(COV), sex: pick(['M', 'M', 'F']), age: between(25, 92), status, admit_date: addDays(ready, -between(5, 35)), med_ready_date: ready, left_date: out, closed_date: status === 'closed' ? out : null, outcome: status === 'closed' ? pick(['facility', 'facility', 'relatives', 'relatives', 'agency', 'referred', 'deceased', 'self']) : '', updated: addDays(today(), -between(0, i % 9 ? 20 : 60)) };
    });
  });
  const everyone = () => [...cases.filter(c => !c.deleted), ...others].filter(c => me.role === 'central' || hospital(c.hospital_code).region === me.region);
  const band = a => (a === null || a === undefined ? '' : a < 18 ? '0-17' : a < 60 ? '18-59' : a < 80 ? '60-79' : '80+');
  const exBand = e => (e === null ? '' : e <= 7 ? '0-7' : e <= 14 ? '8-14' : e <= 30 ? '15-30' : e <= 60 ? '31-60' : e < 90 ? '61-89' : '90+');
  // บัญชีและการใช้งานสมมติ สำหรับผู้ดูแลระบบกลาง
  const at = (d, m) => `${d}T0${2 + (m % 8)}:${10 + (m % 50)}:00Z`;
  HOSPITALS.forEach(([code, , region], i) => {
    if (code === HOSP || i % 9 === 4) return;
    [['hospital_admin', 1], ['staff', 1 + (i % 3)], ['viewer', i % 2]].forEach(([role, n]) => { for (let k = 0; k < n; k++) { const old = (i + k) % 17 === 3; users.push({ id: uid(), email: `${role.replace('hospital_', '')}${k + 1}.${code}@example.go.th`, full_name: `${{ hospital_admin: 'ผู้ดูแล', staff: 'ผู้บันทึก', viewer: 'ผู้ดูข้อมูล' }[role]} ${code}-${k + 1}`, role, hospital_code: code, region: null, active: (i + k) % 23 !== 5, created_at: addDays(today(), -between(100, 260)), last_seen: at(addDays(today(), -(old ? between(95, 160) : between(0, 25))), i) }); } });
    if (i % 31 === 2) users.unshift({ id: uid(), email: `new.${code}@example.go.th`, full_name: `ผู้ใช้ใหม่ ${code}`, role: null, hospital_code: code, region: null, active: false, created_at: addDays(today(), -between(0, 9)) });
  });
  users.forEach(u => { if (u.active && !u.last_seen) u.last_seen = at(addDays(today(), -between(0, 6)), 7); });
  const usage = Array.from({ length: 420 }, (_, k) => { const d = addDays(today(), -k), wk = [0, 6].includes(new Date(d).getUTCDay()), grow = Math.max(.15, 1 - k / 480); return { d, users: Math.round((wk ? 22 : 118) * grow + between(0, 14)), n: Math.round((wk ? 90 : 640) * grow + between(0, 80)) }; }).reverse();
  const SENS = Array.from({ length: 60 }, (_, k) => { const u = pick(users.filter(x => x.role === 'hospital_admin')), a = pick(['export', 'export', 'export', 'import', 'delete_case', 'set_user']); return { at: at(addDays(today(), -Math.floor(k * 1.7)), k), actor_email: u.email, role: u.role, hospital_code: u.hospital_code, action: a, detail: a === 'export' ? { rows: between(5, 60) } : a === 'import' ? { imported: between(10, 80), duplicate: between(0, 4) } : a === 'set_user' ? { user: `staff2.${u.hospital_code}@example.go.th`, role: 'staff', active: true } : {} }; });

  return {
    demo: true,
    async stage() { return me ? { step: 'ready', me } : { step: 'login' }; },
    async enter(role) {
      const h = ['staff', 'viewer', 'hospital_admin'].includes(role) ? HOSP : null;
      me = { email: `${role}@example.go.th`, full_name: { staff: 'นักสังคมฯ ตัวอย่าง 1', viewer: 'แพทย์ ตัวอย่าง', hospital_admin: 'หัวหน้ากลุ่มงาน ตัวอย่าง', region: 'ผู้ประสานงานเขต ตัวอย่าง', central: 'กรรมการ ตัวอย่าง', sysadmin: 'ผู้ดูแลระบบ ตัวอย่าง' }[role], role, active: true, hospital_code: h, region: role === 'region' ? 5 : null };
      log('sign_in'); return { step: 'ready', me };
    },
    async logout() { me = null; },
    async listCases({ q = '', reveal = false } = {}) {
      can('staff', 'viewer', 'hospital_admin');
      const s = q.trim().toLowerCase();
      const out = cases.filter(c => !c.deleted && (!s || [c.hn, c.an, c.name, c.icd10, ...c.letters.map(l => l.letter_no)].join(' ').toLowerCase().includes(s))).sort((a, b) => b.case_no - a.case_no)
        .map(c => ({ ...copy(c), hn: reveal ? c.hn : maskId(c.hn), an: reveal ? c.an : maskId(c.an), name: reveal ? c.name : maskName(c.name), readmit: cases.filter(x => x.hn === c.hn && !x.deleted).length > 1,
          letter: c.letters.length ? copy(c.letters[c.letters.length - 1]) : null, last_activity: c.events.reduce((m, e) => (e.created_at > m ? e.created_at : m), '').slice(0, 10), detail: undefined, letters: copy(c.letters), events: undefined }));
      if (reveal) log('reveal_list', null, { rows: out.length });
      return out;
    },
    async openCase(id) { can('staff', 'viewer', 'hospital_admin'); const c = find(id); log('open_case', c.case_no); return copy(c); },
    async saveCase(d) {
      can('staff', 'hospital_admin');
      const dup = cases.find(x => !x.deleted && x.hn === d.hn.trim() && x.id !== d.id);
      if (dup && isOpen(dup) && (!d.id || isOpen(find(d.id)))) fail('DUPLICATE_HN');
      if (dup && dup.outcome === 'deceased') fail('DECEASED_HN');
      if (d.admit_date > today() || d.med_ready_date > today()) fail('DATE_IN_FUTURE');
      if (d.med_ready_date < d.admit_date) fail('DATE_ORDER');
      let c;
      if (d.id) {
        c = find(d.id); if (c.version !== d.version) fail('CONFLICT');
        const ch = {};
        ['icd10', 'ward', 'admit_date', 'med_ready_date', 'reason', 'target_agency', 'facility', 'queue_no', 'worker'].forEach(f => { if ((c[f] || '') !== (d[f] || '')) ch[f] = [c[f], d[f]]; });
        ['name', 'hn', 'an'].forEach(f => { if (c[f] !== d[f]) ch[f] = []; });
        d.letters.forEach(l => { const o = c.letters.find(x => x.id === l.id); if (o && o.status !== l.status) evt(c, 'letter', '', { letter_status: [o.status, l.status] }); if (!o) evt(c, 'letter', '', { letter: ['', `${l.letter_no} ถึง ${l.agency}`] }); });
        Object.assign(c, d, { version: c.version + 1 }); if (Object.keys(ch).length) evt(c, 'edit', '', ch);
      } else {
        c = { status: 'new', handoff_agency: '', handoff_status: '', left_date: null, closed_date: null, outcome: '', outcome_detail: '', events: [], ...d, id: uid(), case_no: next++, version: 1, hospital_code: HOSP };
        cases.push(c); evt(c, 'create', '', {}); d.letters.forEach(l => evt(c, 'letter', '', { letter: ['', `${l.letter_no} ถึง ${l.agency}`] }));
      }
      c.letters = d.letters.map(l => ({ ...l, id: l.id || uid() })); c.icd10 = (c.icd10 || '').toUpperCase(); c.age = c.age === '' ? null : Number(c.age);
      log(d.id ? 'edit_case' : 'create_case', c.case_no); return c.id;
    },
    async addProgress(id, d) {
      can('staff', 'hospital_admin'); const c = find(id), o = copy(c), s = d.status || c.status, date = d.date || today();
      const same = s === c.status && !d.note && (d.queue_no ?? c.queue_no) === c.queue_no && (d.handoff_status ?? c.handoff_status) === c.handoff_status;
      if (date > today()) fail('DATE_IN_FUTURE');
      const L = (d.letters || []).filter(l => l.letter_no || l.agency), chg = L.filter(l => { const x = c.letters.find(y => y.id === l.id); return !x || x.status !== l.status; });
      if (same && !chg.length) fail('NOTHING_TO_SAVE');
      if (s === 'closed' && !(d.outcome || c.outcome)) fail('OUTCOME_REQUIRED'); if (s === 'agency_care' && !(d.handoff_agency || c.handoff_agency)) fail('AGENCY_REQUIRED');
      if (['closed', 'agency_care'].includes(s) && s !== o.status && date < c.admit_date) fail('DATE_ORDER');
      if (OPEN.includes(s) && !isOpen(o) && cases.some(x => x !== c && !x.deleted && x.hn === c.hn && isOpen(x))) fail('DUPLICATE_HN');
      chg.forEach(l => { const x = c.letters.find(y => y.id === l.id); if (x) { evt(c, 'letter', '', { letter_status: [x.status, l.status], letter: ['', x.letter_no] }, date); x.status = l.status; } else { c.letters.push({ ...l, id: uid() }); evt(c, 'letter', '', { letter: ['', [l.letter_no, l.agency].filter(Boolean).join(' ถึง ')] }, date); } });
      if (same) { c.version++; log('progress_letter', c.case_no); return; }
      c.status = s; if (d.queue_no !== undefined) c.queue_no = d.queue_no;
      if (s === 'agency_care') { c.handoff_agency = d.handoff_agency || c.handoff_agency; c.handoff_status = d.handoff_status || c.handoff_status || 'pending'; } else if (s !== 'closed') c.handoff_agency = c.handoff_status = '';
      c.left_date = OPEN.includes(s) ? null : (o.status === 'agency_care' || o.status === 'closed' && s === 'closed') ? o.left_date : date;
      c.closed_date = s !== 'closed' ? null : o.status === 'closed' ? o.closed_date : date; c.outcome = s === 'closed' ? d.outcome || o.outcome : ''; if (s === 'closed' && o.status !== 'closed') c.outcome_detail = d.note || '';
      const ch = {}; ['status', 'queue_no', 'handoff_agency', 'handoff_status', 'left_date', 'closed_date', 'outcome'].forEach(f => { if ((o[f] || '') !== (c[f] || '')) ch[f] = [o[f], c[f]]; });
      const k = s === o.status ? (ch.handoff_status ? 'handoff' : 'note') : s === 'closed' ? 'close' : s === 'agency_care' ? 'handoff' : isOpen(o) ? 'status' : 'reopen';
      c.version++; evt(c, k, d.note, ch, date); log('progress_' + k, c.case_no);
    },
    async deleteCase(id, reason) { can('hospital_admin'); if (reason.trim().length < 5) fail('REASON_REQUIRED'); const c = find(id); c.deleted = true; log('delete_case', c.case_no, { reason }); },
    async exportCases(ids, reason) { can('hospital_admin'); if (reason.trim().length < 5) fail('REASON_REQUIRED'); log('export', null, { rows: ids.length, reason }); return cases.filter(c => ids.includes(c.id)).sort((a, b) => (a.admit_date || '').localeCompare(b.admit_date || '')).map(copy); },
    async importCases(rows) {
      can('hospital_admin'); let imported = 0, duplicate = 0;
      rows.forEach(r => {
        if (cases.some(c => c.hn === r.hn && (c.admit_date || '') === (r.admit_date || '') && (c.med_ready_date || '') === (r.med_ready_date || ''))) { duplicate++; return; }
        const c = { reason_other: '', target_agency: '', facility: '', queue_no: '', worker: '', detail: '', ...copy(r), id: uid(), case_no: next++, version: 1, hospital_code: HOSP };
        c.letters = r.letters.map(l => ({ ...l, id: uid() })); c.events = r.events.map(e => ({ id: uid(), kind: 'note', event_date: e.date || today(), note: e.note, changes: {}, actor_name: e.by, created_at: new Date().toISOString() }));
        cases.push(c); evt(c, 'import', '', {}); imported++;
      });
      log('import', null, { imported, duplicate }); return { imported, duplicate, failed: [] };
    },
    async getSettings() { return copy(settings); },
    async saveSettings(s) { can('hospital_admin'); settings = { ...copy(s), critical_days: CRITICAL }; log('save_settings'); },
    async overview(fy) {
      can('region', 'central'); log('overview'); const all = everyone(), ex = c => stay(c).excess;
      return { critical_days: CRITICAL, hospitals: hospitals().filter(x => x.active && (me.role === 'central' || x.region === me.region)).map(x => {
        const a = all.filter(c => c.hospital_code === x.code), open = a.filter(isOpen), cl = a.filter(c => c.status === 'closed' && fiscalYear(c.closed_date) === fy);
        return { ...x, total: a.length, open: open.length, excess: open.reduce((s, c) => s + (ex(c) || 0), 0), excess_n: open.filter(c => ex(c) !== null).length, critical: open.filter(c => ex(c) >= CRITICAL).length, agency_care: a.filter(c => c.status === 'agency_care').length, care_critical: a.filter(c => careWaiting(c) && careDays(c) >= CRITICAL).length, new_fy: a.filter(c => fiscalYear(c.admit_date || c.med_ready_date) === fy).length, closed_fy: cl.length, status: count(open, 'status'), reason: count(open, c => c.reason || 'unknown'), outcome: count(cl, 'outcome') };
      }) };
    },
    async regionCases(code) {
      can('region', 'central'); log('region_cases', null, { hospital: code });
      return everyone().filter(c => c.hospital_code === code && isOpen(c)).map(c => ({ case_no: c.case_no, icd10: (c.icd10 || '').slice(0, 3), reason: c.reason, status: c.status, age_band: band(c.age), excess: stay(c).excess })).sort((a, b) => b.excess - a.excess);
    },
    async areaReport(from, to, basis) {
      can('region', 'central'); log('area_report'); const all = everyone(), m = {}, last = {};
      all.forEach(c => {
        const u = c.updated || today(); if (!last[c.hospital_code] || u > last[c.hospital_code]) last[c.hospital_code] = u;
        const d = basis === 'ready' ? c.med_ready_date : basis === 'left' ? c.left_date : c.admit_date || c.med_ready_date; if (from && !(d && d >= from && d <= to)) return;
        const e = stay(c).excess;
        [['all', ''], ['status', c.status], ['reason', c.reason || 'unknown'], ['icd10', (c.icd10 || '').slice(0, 3)], ['coverage', c.coverage || ''], ['sex', c.sex || ''], ['age', band(c.age)], ['band', exBand(e)], ['outcome', c.status === 'closed' ? c.outcome : null], ['month', d ? d.slice(0, 7) : null]].forEach(([dim, key]) => {
          if (key === null) return; const g = (m[[c.hospital_code, dim, key]] ||= { h: c.hospital_code, dim, key, n: 0, open: 0, excess: 0, excess_n: 0, max: 0, critical: 0 });
          g.n++; if (isOpen(c)) g.open++; if (e !== null) { g.excess += e; g.excess_n++; g.max = Math.max(g.max, e); if (e >= CRITICAL) g.critical++; }
        });
      });
      return { critical_days: CRITICAL, hospitals: hospitals().filter(x => me.role === 'central' || x.region === me.region), last_entry: last, groups: Object.values(m) };
    },
    async adminReport(from, to) {
      can('sysadmin'); const daily = usage.filter(x => x.d >= from && x.d <= to), tot = daily.reduce((s, x) => s + x.n, 0), act = { open_case: .42, progress_note: .2, sign_in: .17, reveal_list: .09, edit_case: .05, create_case: .04, area_report: .03 }, live = HOSPITALS.filter(([c]) => others.some(o => o.hospital_code === c) || c === HOSP);
      const inR = x => x.at.slice(0, 10) >= from && x.at.slice(0, 10) <= to, S = [...audit.filter(a => ['set_user', 'export', 'delete_case', 'import', 'invite_user', 'save_hospital', 'set_system', 'set_manuals'].includes(a.action)).map(a => ({ ...a, detail: { ...a.detail, reason: undefined } })), ...SENS].filter(inR);
      return copy({ users: users.map(u => ({ ...u, last_seen: u.last_seen || null })), hospitals: hospitals().filter(x => x.active).map(({ code, region, level }) => { const a = code === HOSP ? cases : others.filter(o => o.hospital_code === code); return { code, region, level, cases: a.length, last_entry: a.length ? a.reduce((x, c) => ((c.updated || today()) > x ? c.updated || today() : x), '') : null }; }),
        daily, actions: live.flatMap(([h]) => Object.entries(act).map(([action, f]) => ({ h, action, n: Math.round(tot * f / live.length) }))), sensitive: S });
    },
    async getSystem() { can('sysadmin'); return copy(sys); },
    async setDemoEnabled(on) { can('sysadmin'); sys = { ...sys, demo_enabled: on, changed_at: new Date().toISOString(), changed_by: me.email }; log('set_system', null, { demo: on }); },
    async myManuals() { return Object.fromEntries(Object.entries(sys.manuals).filter(([k]) => me.role === 'sysadmin' || k === me.role || (me.role === 'hospital_admin' && k === 'staff'))); },
    async setManuals(links) {
      can('sysadmin'); const m = Object.fromEntries(Object.entries(links).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v)), old = sys.manuals;
      if (Object.values(m).some(v => v.length > 1000 || !/^https:\/\/[^\s"'<>\\/][^\s"'<>\\]*$/.test(v))) fail('MANUAL_LINK');
      const diff = [...new Set([...Object.keys(old), ...Object.keys(m)])].filter(k => old[k] !== m[k]); if (!diff.length) return;
      sys = { ...sys, manuals: m, manuals_at: new Date().toISOString(), manuals_by: me.email }; log('set_manuals', null, { manuals: Object.fromEntries(diff.map(k => [k, m[k] || null])) });
    },
    async listHospitals() { const all = [...cases, ...others]; return hospitals().map(x => { const a = all.filter(c => c.hospital_code === x.code); return { ...x, users: users.filter(u => u.hospital_code === x.code).length, total: a.length, open: a.filter(c => !c.deleted && c.status !== 'closed').length }; }); },
    async saveHospital(d) {
      can('central'); const L = hospitals(), code = String(d.code).trim(), name = d.name.trim().replace(/^(โรงพยาบาล|รพ\.)\s*/, ''), region = Number(d.region), o = L.find(x => x.code === code);
      if (!/^\d{5}$/.test(code)) fail('HOSPITAL_CODE'); if (name.length < 2 || !region || !d.level) fail('REQUIRED_FIELDS'); if (L.some(x => x.code !== code && x.name === name && x.region === region)) fail('HOSPITAL_DUP_NAME'); if (d.new && o) fail('HOSPITAL_DUP_CODE'); if (!d.new && !o) fail('NOT_FOUND');
      setHospitals([...L.filter(x => x.code !== code), { code, name, region, level: d.level, active: o ? o.active : true }].sort((a, b) => a.region - b.region || a.code.localeCompare(b.code)));
      log('save_hospital', null, { change: d.new ? 'add' : 'edit', code, name, old: o && `${o.name} เขต ${o.region} ${o.level}` });
    },
    async setHospitalActive(code, active) { can('central'); const o = hospital(code); if (!active && [...cases, ...others].some(c => c.hospital_code === code && !c.deleted && c.status !== 'closed')) fail('HOSPITAL_HAS_OPEN'); setHospitals(hospitals().map(x => (x.code === code ? { ...x, active } : x))); log('save_hospital', null, { change: active ? 'enable' : 'disable', code, name: o.name }); },
    async deleteHospital(code) { can('central'); const o = hospital(code); if ([...cases, ...others, ...users].some(c => c.hospital_code === code)) fail('HOSPITAL_IN_USE'); setHospitals(hospitals().filter(x => x.code !== code)); log('save_hospital', null, { change: 'delete', code, name: o.name }); },
    async inviteUser(u) {
      can('hospital_admin', 'sysadmin'); const email = u.email.trim().toLowerCase(), o = users.find(x => x.email === email), H = ['staff', 'viewer', 'hospital_admin'].includes(u.role);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail('EMAIL_INVALID');
      if (o && (!o.invited || (me.role !== 'sysadmin' && o.hospital_code !== me.hospital_code))) fail('USER_EXISTS');
      if (!o) { if (me.role === 'hospital_admin' && (!H || u.hospital_code !== me.hospital_code)) fail('FORBIDDEN'); users.unshift({ id: uid(), email, full_name: u.full_name.trim(), role: u.role, hospital_code: H ? u.hospital_code : null, region: u.role === 'region' ? u.region : null, active: true, invited: true, created_at: today() }); }
      const x = o || users[0]; log('invite_user', null, { user: email, role: x.role, active: true, resend: !!o });
    },
    async listUsers() { can('hospital_admin', 'sysadmin'); return copy(users.filter(u => me.role === 'sysadmin' || u.hospital_code === me.hospital_code)); },
    async setUser(u) { can('hospital_admin', 'sysadmin'); Object.assign(users.find(x => x.id === u.id), { role: u.role, hospital_code: ['staff', 'viewer', 'hospital_admin'].includes(u.role) ? u.hospital_code : null, region: u.role === 'region' ? u.region : null, active: u.active }); log('set_user', null, { user: users.find(x => x.id === u.id).email, role: u.role, active: u.active }); },
    async listAudit() { can('hospital_admin', 'sysadmin'); return copy(audit).map(a => (me.role === 'sysadmin' ? { ...a, detail: { ...a.detail, reason: undefined } } : a)); }
  };
}
