// แปลงไฟล์ CSV จาก Google Sheets เดิมทั้งสองแบบ ให้เป็นโครงสร้างใหม่ (ทำในเบราว์เซอร์ทั้งหมด)
//  แบบ A: ชีต Patients + StatusHistory          (ระบบ D-Discharge รพ.สมเด็จพระสังฆราชฯ)
//  แบบ C: ไฟล์ template ของ D-Discharge (ชีต ผู้ป่วย + หนังสือราชการ + ความคืบหน้า)
//  แบบ B: ชีต ผู้ป่วย + หนังสือราชการ + ความคืบหน้า  (ระบบรอเข้าสถานสงเคราะห์ รพ.นครปฐม)
import { STATUS, REASON, OUTCOME, LETTER, HANDOFF, SEX, today } from './domain.js';

export function parseCSV(text) {
  const rows = []; let row = [], cell = '', q = false;
  const s = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) { if (ch === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (ch !== '\r') cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return table(rows);
}
const table = rows => {
  const head = (rows.shift() || []).map(x => String(x || '').replace(/\s*\*$/, '').trim());
  return { head, rows: rows.map((r, i) => ({ ...Object.fromEntries(head.map((k, j) => [k, String(r[j] ?? '').trim()])), _row: i + 2 })).filter(r => head.some(k => r[k])) };
};

/* ---------- อ่านไฟล์ .xlsx ในเบราว์เซอร์ (zip + XML) ไม่ใช้ไลบรารีภายนอก ---------- */
async function unzip(buf) {
  const v = new DataView(buf), u = new Uint8Array(buf); let e = buf.byteLength - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('ไฟล์นี้ไม่ใช่ไฟล์ Excel (.xlsx)');
  const out = {}; let p = v.getUint32(e + 16, true);
  for (let i = v.getUint16(e + 10, true); i > 0; i--) {
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), at = v.getUint32(p + 42, true), name = new TextDecoder().decode(u.subarray(p + 46, p + 46 + nl));
    const s = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true), data = u.subarray(s, s + size);
    out[name] = async () => new TextDecoder().decode(method ? await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer() : data);
    p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return out;
}
const xml = t => new DOMParser().parseFromString(t, 'application/xml');
const els = (n, tag) => [...n.getElementsByTagNameNS('*', tag)];
const textOf = n => els(n, 't').filter(t => t.parentNode.localName !== 'rPh').map(t => t.textContent).join('');
async function readXlsx(file) {
  const z = await unzip(await file.arrayBuffer());
  if (!z['xl/workbook.xml']) throw new Error('ไฟล์นี้ไม่ใช่ไฟล์ Excel (.xlsx)');
  const shared = z['xl/sharedStrings.xml'] ? els(xml(await z['xl/sharedStrings.xml']()), 'si').map(textOf) : [];
  const rel = Object.fromEntries(els(xml(await z['xl/_rels/workbook.xml.rels']()), 'Relationship').map(r => [r.getAttribute('Id'), r.getAttribute('Target').replace(/^\/?(xl\/)?/, 'xl/')]));
  const out = [];
  for (const s of els(xml(await z['xl/workbook.xml']()), 'sheet')) {
    const f = z[rel[s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id')]]; if (!f) continue;
    const rows = [];
    for (const r of els(xml(await f()), 'row')) {
      const a = []; let next = 0;
      for (const c of els(r, 'c')) {
        const ref = (c.getAttribute('r') || '').match(/^[A-Z]+/), col = ref ? [...ref[0]].reduce((n, x) => n * 26 + x.charCodeAt(0) - 64, 0) - 1 : next, t = c.getAttribute('t'), x = els(c, 'v')[0]; next = col + 1;
        a[col] = t === 's' ? shared[+x.textContent] : t === 'inlineStr' ? textOf(c) : x ? (!t && /e/i.test(x.textContent) ? String(Number(x.textContent)) : x.textContent) : '';
      }
      rows[(+r.getAttribute('r') || rows.length + 1) - 1] = a;
    }
    out.push({ name: `${file.name} ชีต ${s.getAttribute('name')}`, book: file.name, ...table(Array.from(rows, r => r || [])) });
  }
  return out;
}
export async function readFile(file) {
  if (file.size > 20e6) throw new Error('ไฟล์ใหญ่เกิน 20 MB');
  if (/\.xls$/i.test(file.name)) throw new Error('ไฟล์ .xls รุ่นเก่า ให้เปิดใน Excel แล้วบันทึกเป็น .xlsx ก่อน');
  if (/\.xlsx$/i.test(file.name)) return readXlsx(file);
  const b = await file.arrayBuffer(); let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { text = new TextDecoder('windows-874').decode(b); }   // Excel ภาษาไทยมักบันทึก CSV เป็นรหัสนี้
  return [{ name: file.name, ...parseCSV(text) }];
}

const p2 = n => String(n).padStart(2, '0');
export function legacyDate(v) {
  const s = String(v || '').trim(); let y, m, d, t;
  if ((t = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})T.*Z$/))) return new Date(Date.parse(s) + 7 * 3600e3).toISOString().slice(0, 10);
  if ((t = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) [y, m, d] = [+t[1], +t[2], +t[3]];
  else if ((t = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/))) [d, m, y] = [+t[1], +t[2], +t[3]];
  else if (/^\d{5,6}(\.\d+)?$/.test(s)) [y, m, d] = new Date(Date.UTC(1899, 11, 30) + Math.floor(+s) * 864e5).toISOString().slice(0, 10).split('-').map(Number);   // วันที่แบบตัวเลขของ Excel
  else return '';
  if (y < 100) y += 2500;
  if (y > 2400) y -= 543;
  else if (y >= 1940 && y <= 1999) y += 57;   // Excel อ่าน "10/9/69" เป็น ค.ศ. 1969 ทั้งที่หมายถึง พ.ศ. 2569
  const iso = `${y}-${p2(m)}-${p2(d)}`;
  return isNaN(Date.parse(iso)) || new Date(iso).getUTCDate() !== d ? '' : iso;
}

const dash = v => (v === '-' || v === undefined ? '' : v);
const REASONS = [[/ไร้ญาติ/, 'no_kin'], [/ญาติปฏิเสธ/, 'refused'], [/ช่วยเหลือตัวเองไม่ได้/, 'no_caregiver'], [/รอส่งต่อสถาน/, 'wait_facility'], [/มารดา|ทอดทิ้ง/, 'child_risk'], [/เร่ร่อน|ไม่มีที่อยู่/, 'homeless'], [/สถานะทางทะเบียน/, 'stateless'], [/ปรับปรุงบ้าน|อุปกรณ์/, 'home_equipment']];
function reason(v) {
  const s = dash(v); if (!s || s === 'รอดำเนินการ') return { reason: '', reason_other: '' };
  const m = REASONS.find(([r]) => r.test(s));
  return m && !s.startsWith('อื่นๆ:') ? { reason: m[1], reason_other: '' } : { reason: 'other', reason_other: s.replace(/^อื่นๆ:?\s*/, '') };
}
const letterStatus = s => (/ปฏิเสธ|เต็ม/.test(s) ? 'refused' : /ตอบรับแล้ว/.test(s) ? 'accepted' : /ติดต่อมา/.test(s) ? 'contacted' : 'sent');
const A_STATUS = { 'New Case': 'new', Assessment: 'assessment', 'Document Preparation': 'documents', 'Letter Sent': 'letter_sent', 'Awaiting Agency': 'awaiting', 'Ready for Transfer': 'ready', 'Discharged To Agency': 'agency_care' };
const A_CLOSED = { Discharged: 'other', 'Referred Back': 'referred', 'Self Discharged': 'self', Deceased: 'deceased' };
const B_STAGE = [[/ประเมิน|ค้นหาญาติ/, 'assessment'], [/ใบรับรอง|บัตร/, 'documents'], [/ส่งหนังสือ/, 'letter_sent'], [/คิว|ฝากหน่วยงาน/, 'awaiting']];
const B_OUT = [[/สถานสงเคราะห์สำเร็จ/, 'facility'], [/หน่วยงานรับ/, 'agency'], [/ญาติ/, 'relatives'], [/เสียชีวิต/, 'deceased'], [/ส่งต่อ/, 'referred'], [/ผลักดัน/, 'repatriated'], [/ปฏิเสธ|เอง/, 'self']];

const blank = { left_date: '', closed_date: '', outcome: '', outcome_detail: '', handoff_agency: '', handoff_status: '', letters: [], events: [] };

function fromA(patients, history) {
  return patients.map(r => {
    const h = history.filter(x => x.patientId === r.id).sort((a, b) => a.timestamp.localeCompare(b.timestamp));
    const c = { ...blank, hn: r.hn, an: dash(r.an), name: r.name, icd10: dash(r.icd10), ward: dash(r.ward), admit_date: '', med_ready_date: legacyDate(r.medReadyDate), ...reason(r.reason), facility: '', target_agency: dash(r.agency), detail: dash(r.details), status: A_STATUS[r.status] || (A_CLOSED[r.status] ? 'closed' : 'new') };
    if (A_CLOSED[r.status]) {
      const last = [...h].reverse().find(x => x.newStatus === r.status);
      c.outcome = A_CLOSED[r.status]; c.closed_date = c.left_date = legacyDate(r.closedDate) || (last ? legacyDate(last.timestamp) : '');
      if (r.status === 'Discharged') c.outcome_detail = 'จำหน่ายสำเร็จ (ข้อมูลเดิมไม่ระบุปลายทาง)';
    }
    if (c.status === 'agency_care') { c.handoff_agency = dash(r.dischargeAgency); c.handoff_status = dash(r.dischargeFinalStatus) || 'pending'; c.left_date = legacyDate(r.dischargeDate) || legacyDate(r.closedDate); }
    if (dash(r.letterNo) || dash(r.letterAgency)) c.letters = [{ letter_no: dash(r.letterNo), letter_date: legacyDate(r.letterDate), agency: dash(r.letterAgency), status: letterStatus(r.letterStatus || '') }];
    c.events = h.map(x => ({ date: legacyDate(x.timestamp), by: x.updatedBy, note: [x.oldStatus !== x.newStatus ? `[${x.oldStatus} → ${x.newStatus}]` : '', dash(x.note)].filter(Boolean).join(' ') })).filter(e => e.note);
    return c;
  });
}
function fromB(patients, letters, progress) {
  return patients.map(r => {
    const id = r['ID'], closed = r['สถานะ'] === 'จำหน่ายแล้ว' || !!r['ผลการจำหน่าย'], end = legacyDate(r['วันที่จำหน่าย/สิ้นสุด']);
    const pickMap = (map, v, d) => (map.find(([x]) => x.test(v || '')) || [0, d])[1];
    return { ...blank, hn: r['HN'], an: r['AN'], name: r['ชื่อ-สกุล'], age: /^\d+$/.test(r['อายุ (ปี)']) ? r['อายุ (ปี)'] : '', icd10: '', ward: r['ตึกผู้ป่วย'],
      admit_date: legacyDate(r['วันที่เข้ารับการรักษา']), med_ready_date: legacyDate(r['วันที่แพทย์ให้จำหน่ายได้']), ...reason(r['สาเหตุที่ต้องเข้าสถานสงเคราะห์']),
      facility: r['สถานสงเคราะห์ที่รอเข้า'], target_agency: '', queue_no: r['ลำดับคิว'], worker: r['นักสังคมสงเคราะห์ผู้รับผิดชอบ'],
      detail: [r['หมายเหตุ'], /ฝากหน่วยงาน/.test(r['ขั้นตอนดำเนินการ']) ? '(ขั้นตอนเดิม: ฝากหน่วยงานอื่นระหว่างรอ)' : ''].filter(Boolean).join('\n'),
      status: closed ? 'closed' : pickMap(B_STAGE, r['ขั้นตอนดำเนินการ'], 'new'), ...(closed ? { closed_date: end, left_date: end, outcome: pickMap(B_OUT, r['ผลการจำหน่าย'], 'other'), outcome_detail: r['รายละเอียดการจำหน่าย'] } : {}),
      letters: letters.filter(l => l['Patient ID'] === id).map(l => ({ letter_no: l['เลขที่หนังสือ (นส.)'], letter_date: legacyDate(l['ลงวันที่']), agency: l['ส่งถึงหน่วยงาน'], status: 'sent' })),
      events: progress.filter(e => e['Patient ID'] === id).map(e => ({ date: legacyDate(e['วันที่']), note: e['รายละเอียดความคืบหน้า'], by: e['ผู้บันทึก'] })) };
  });
}

const norm = s => String(s || '').replace(/\s+/g, '');
const keyOf = (map, v) => (Object.entries(map).find(([, t]) => norm(t) === norm(v)) || [])[0];
function fromC(patients, letters, progress) {
  const used = new Set(), sent = (rows, ref) => rows.filter(x => x['ลำดับผู้ป่วย'] === ref);
  const out = patients.filter(r => Object.entries(r).some(([k, v]) => k !== 'ลำดับ' && k !== '_row' && v)).map(r => {
    const e = [], ref = r['ลำดับ'], date = (k, src = r) => { const v = src[k]; if (!v) return ''; const d = legacyDate(v); if (!d) e.push(`${k} "${v}" อ่านไม่ได้ ใช้รูปแบบ วว/ดด/ปปปป`); else if (d > today()) e.push(`${k} อยู่ในอนาคต`); return d; };
    const pick = (map, k, must) => { const v = r[k]; if (!v) { if (must) e.push(`ไม่มี${k}`); return ''; } const x = keyOf(map, v); if (!x) e.push(`${k} "${v}" ไม่อยู่ในตัวเลือก`); return x || ''; };
    const status = pick(STATUS, 'สถานะ', true), gone = date('วันที่ฝากหน่วยงาน'), end = date('วันที่ปิดเคส'), closed = status === 'closed', care = status === 'agency_care';
    ['วันที่รับไว้', 'วันที่แพทย์ให้จำหน่ายได้'].forEach(k => { if (!r[k]) e.push(`ไม่มี${k}`); });
    const c = { ...blank, hn: r['HN'], an: r['AN'], name: r['ชื่อ-สกุล'], age: /^\d{1,3}$/.test(r['อายุ (ปี)']) ? r['อายุ (ปี)'] : '', sex: pick(SEX, 'เพศ'), coverage: r['สิทธิการรักษา'], icd10: r['ICD-10'], ward: r['หอผู้ป่วย'],
      admit_date: date('วันที่รับไว้'), med_ready_date: date('วันที่แพทย์ให้จำหน่ายได้'), reason: pick(REASON, 'สาเหตุ'), reason_other: r['ระบุสาเหตุอื่น'], target_agency: r['หน่วยงานที่ประสาน'], facility: r['สถานสงเคราะห์ที่รอเข้า'], queue_no: r['ลำดับคิว'], worker: r['ผู้รับผิดชอบ'], detail: r['การประเมินทางสังคม'], status,
      handoff_agency: care || closed ? r['หน่วยงานที่ฝาก'] : '', handoff_status: care ? pick(HANDOFF, 'สถานะส่งตัวจริง') || 'pending' : '', left_date: care ? gone : closed ? gone || end : '', closed_date: closed ? end : '', outcome: closed ? pick(OUTCOME, 'ผลการจำหน่าย', true) : '', outcome_detail: closed ? r['รายละเอียดการจำหน่าย'] : '',
      letters: sent(letters, ref).map(l => ({ letter_no: l['เลขที่หนังสือ'], letter_date: date('ลงวันที่', l), agency: l['ส่งถึงหน่วยงาน'], status: l['สถานะหนังสือ'] ? keyOf(LETTER, l['สถานะหนังสือ']) || 'sent' : 'sent' })),
      events: sent(progress, ref).filter(x => x['รายละเอียด']).map(x => ({ date: date('วันที่', x), note: x['รายละเอียด'], by: x['ผู้บันทึก'] })), _row: r._row, _err: e };
    if (c.reason === 'unknown') c.reason = '';
    if (closed && end && c.left_date > end) e.push('วันที่ปิดเคสอยู่ก่อนวันที่ฝากหน่วยงาน');
    if (c.left_date && c.admit_date && c.left_date < c.admit_date) e.push('วันที่ออกจาก รพ. อยู่ก่อนวันที่รับไว้');
    used.add(ref); return c;
  });
  const lost = (rows, sheet) => rows.filter(x => Object.keys(x).some(k => k !== '_row' && x[k]) && !used.has(x['ลำดับผู้ป่วย'])).map(x => ({ sheet, row: x._row, hn: '', error: `ลำดับผู้ป่วย "${x['ลำดับผู้ป่วย']}" ไม่ตรงกับผู้ป่วยรายใด` }));
  return { out, lost: [...lost(letters, 'ชีตหนังสือราชการ '), ...lost(progress, 'ชีตความคืบหน้า ')] };
}

// files: ผลจาก readFile -> {rows, problems, found}
export function convert(files) {
  const t = {}, found = [];
  for (const f of files) {
    const { head, rows } = f, has = (...k) => k.every(x => head.includes(x));
    const kind = has('ลำดับ', 'HN', 'วันที่แพทย์ให้จำหน่ายได้') ? 'C' : has('ลำดับผู้ป่วย', 'เลขที่หนังสือ') ? 'lettersC' : has('ลำดับผู้ป่วย', 'รายละเอียด') ? 'progressC' : has('historyId', 'patientId') ? 'historyA' : has('hn', 'medReadyDate', 'status') ? 'A' : has('ID', 'HN', 'วันที่เข้ารับการรักษา') ? 'B' : has('Patient ID', 'เลขที่หนังสือ (นส.)') ? 'lettersB' : has('Patient ID', 'รายละเอียดความคืบหน้า') ? 'progressB' : null;
    const n = kind === 'C' ? rows.filter(r => r['HN'] || r['ชื่อ-สกุล']).length : rows.length;
    found.push({ name: f.name, book: f.book, kind, rows: n });
    if (kind) t[kind] = (t[kind] || []).concat(rows);
  }
  const C = t.C ? fromC(t.C, t.lettersC || [], t.progressC || []) : { out: [], lost: [] };
  const all = [...C.out, ...(t.A ? fromA(t.A, t.historyA || []) : []), ...(t.B ? fromB(t.B, t.lettersB || [], t.progressB || []) : [])];
  const rows = [], problems = [...C.lost];
  all.forEach((c, i) => {
    const e = c._err || [], row = c._row || i + 2; delete c._err; delete c._row;
    if (!c.hn) e.push('ไม่มี HN');
    if (!c.name) e.push('ไม่มีชื่อ-สกุล');
    if (c.status === 'closed' && !c.closed_date) e.push('ปิดเคสแล้วแต่ไม่มีวันที่ปิด');
    if (c.status === 'agency_care' && (!c.left_date || !c.handoff_agency)) e.push('ฝากหน่วยงานแต่ไม่มีวันที่หรือชื่อหน่วยงาน');
    if (c.admit_date && c.med_ready_date && c.med_ready_date < c.admit_date) e.push('วันที่แพทย์ให้จำหน่ายได้อยู่ก่อนวันที่รับไว้');
    if (e.length) problems.push({ row, hn: c.hn, error: e.join(', ') }); else rows.push(c);
  });
  // ในไฟล์ Excel ที่มีชีตที่รู้จักแล้ว ไม่ต้องแจ้งชีตอื่น เช่น คำอธิบาย หรือ Users
  return { rows, problems, found: found.filter(f => f.kind || !f.book || !found.some(x => x.book === f.book && x.kind)) };
}
