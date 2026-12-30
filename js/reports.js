// สร้างเนื้อหารายงานทุกระดับ: คืน { title, note, blocks: [{ h, kpis | head, rows, foot }] } ให้หน้าจอ พิมพ์ และ CSV ใช้ร่วมกัน
// หัวตารางที่ขึ้นต้นด้วย # คือคอลัมน์ตัวเลข
import * as D from './domain.js';

const pct = (a, b) => (b ? (a / b * 100).toFixed(1) + '%' : '–');
const avg = (s, n) => (n ? Math.round(s / n * 10) / 10 : 0);
const BANDS = ['0-7', '8-14', '15-30', '31-60', '61-89', '90+'];
const AGES = ['0-17', '18-59', '60-79', '80+'];
const band = e => (e === null ? '' : e <= 7 ? '0-7' : e <= 14 ? '8-14' : e <= 30 ? '15-30' : e <= 60 ? '31-60' : e < 90 ? '61-89' : '90+');
const ageBand = a => (a === null || a === undefined || a === '' ? '' : a < 18 ? '0-17' : a < 60 ? '18-59' : a < 80 ? '60-79' : '80+');
const NONE = 'ยังไม่ระบุ';

/* ---------- ช่วงเวลา (ปีงบประมาณ ไตรมาส เดือน) ---------- */
export const PERIOD = { '': 'ทั้งปี', q1: 'ไตรมาส 1 (ต.ค. - ธ.ค.)', q2: 'ไตรมาส 2 (ม.ค. - มี.ค.)', q3: 'ไตรมาส 3 (เม.ย. - มิ.ย.)', q4: 'ไตรมาส 4 (ก.ค. - ก.ย.)', m0: 'ตุลาคม', m1: 'พฤศจิกายน', m2: 'ธันวาคม', m3: 'มกราคม', m4: 'กุมภาพันธ์', m5: 'มีนาคม', m6: 'เมษายน', m7: 'พฤษภาคม', m8: 'มิถุนายน', m9: 'กรกฎาคม', m10: 'สิงหาคม', m11: 'กันยายน' };
export const BASIS = { admit: 'วันที่รับไว้', ready: 'วันที่แพทย์ให้จำหน่ายได้', left: 'วันที่ออกจาก รพ.' };
export function range(fy, period) {
  if (!fy) return [null, null];
  const y = Number(fy) - 544, [a, n] = !period ? [0, 12] : period[0] === 'q' ? [(period[1] - 1) * 3, 3] : [Number(period.slice(1)), 1];
  const iso = (m, d) => new Date(Date.UTC(y, 9 + m, d)).toISOString().slice(0, 10);
  return [iso(a, 1), iso(a + n, 0)];
}
export const rangeText = (fy, period) => (fy ? `ปีงบประมาณ ${fy}${period ? ' ' + PERIOD[period] : ''}` : 'ทุกปีงบประมาณ');

/* ======================= ระดับโรงพยาบาล ======================= */
export const HOSP_KIND = {
  exec: ['สรุปสำหรับผู้บริหาร', 'ตัวเลขหลัก แนวโน้มรายเดือน และช่วงวันเกิน'], group: ['แยกตามกลุ่ม', 'หอผู้ป่วย สาเหตุ โรค สิทธิ อายุ ผู้รับผิดชอบ'],
  letters: ['หนังสือราชการ', 'ผลตอบรับรายหน่วยงาน และฉบับที่ค้างตอบ'], outcome: ['ผลการจำหน่าย', 'ปลายทาง และเวลาที่ใช้กว่าจะจำหน่ายได้'],
  anon: ['รายเคส ไม่ระบุตัวตน', 'ใช้นำเสนอหรือวิเคราะห์ต่อ'], named: ['รายชื่อเต็ม', 'เลือกคอลัมน์ได้ เฉพาะผู้ดูแลระดับ รพ.']
};
export const DIM = {
  ward: ['หอผู้ป่วย', c => c.ward], reason: ['สาเหตุที่จำหน่ายไม่ได้', c => (c.reason ? D.REASON[c.reason] : '')], icd10: ['โรค (ICD-10)', c => (c.icd10 ? `${c.icd10.slice(0, 3)} ${D.icdName(c.icd10)}` : '')],
  status: ['สถานะ', c => D.STATUS[c.status]], coverage: ['สิทธิการรักษา', c => c.coverage], age: ['ช่วงอายุ', c => ageBand(c.age) && ageBand(c.age) + ' ปี'], sex: ['เพศ', c => D.SEX[c.sex]],
  worker: ['ผู้รับผิดชอบ', c => c.worker], agency: ['หน่วยงานที่ประสาน', c => c.target_agency], facility: ['สถานสงเคราะห์', c => c.facility]
};
export const COLS = {
  an: ['AN', c => c.an, 1], age: ['อายุ', c => c.age, 1], sex: ['เพศ', c => D.SEX[c.sex]], coverage: ['สิทธิการรักษา', c => c.coverage], icd10: ['ICD-10', c => c.icd10, 1], ward: ['หอผู้ป่วย', c => c.ward, 1],
  admit: ['วันที่รับไว้', c => D.thDate(c.admit_date), 1], ready: ['แพทย์ให้จำหน่ายได้', c => D.thDate(c.med_ready_date), 1], left: ['ออกจาก รพ.', c => (c.left_date ? D.thDate(c.left_date) : 'ยังอยู่'), 1], treat: ['#วันรักษา', c => D.stay(c).treat], excess: ['#วันเกิน', c => D.stay(c).excess, 1],
  reason: ['สาเหตุ', c => D.reasonText(c), 1], agency: ['หน่วยงานที่ประสาน', c => c.target_agency], facility: ['สถานสงเคราะห์ / คิว', c => [c.facility, c.queue_no && 'คิวที่ ' + c.queue_no].filter(Boolean).join(' ')], letters: ['หนังสือราชการ', c => c.letters.map(l => `${l.letter_no || 'ไม่ระบุเลขที่'} ลงวันที่ ${D.thDate(l.letter_date)} ถึง ${l.agency} (${D.LETTER[l.status]})`).join('\n'), 1],
  status: ['สถานะ / ผลการจำหน่าย', c => (c.status === 'closed' ? D.OUTCOME[c.outcome] : D.STATUS[c.status]), 1], handoff: ['ฝากหน่วยงาน', c => [c.handoff_agency, D.HANDOFF[c.handoff_status]].filter(Boolean).join(' ')], worker: ['ผู้รับผิดชอบ', c => c.worker], detail: ['การประเมินทางสังคม', c => c.detail]
};

const letterList = c => (c.letters || []).map(l => `${l.letter_no || 'ไม่ระบุเลขที่'} (${D.thDate(l.letter_date)})`).join('\n') || 'ยังไม่ส่ง';
function agg(a, crit) {
  const e = a.map(c => D.stay(c).excess).filter(x => x !== null).sort((x, y) => x - y), sum = e.reduce((x, y) => x + y, 0);
  return { n: a.length, open: a.filter(D.isOpen).length, sum, avg: avg(sum, e.length), med: e.length ? (e[(e.length - 1) >> 1] + e[e.length >> 1]) / 2 : 0, max: e.length ? e[e.length - 1] : 0, crit: e.filter(x => x >= crit).length };
}
const groupBy = (a, fn) => a.reduce((m, c) => { const k = fn(c) || NONE; (m[k] ||= []).push(c); return m; }, {});
const HEAD = ['#ราย', '#ร้อยละ', '#ยังอยู่ใน รพ.', '#วันเกินรวม', '#เฉลี่ย', '#มัธยฐาน', '#นานสุด', '#วิกฤต'];
const line = (k, a, total, crit) => { const s = agg(a, crit); return [k, s.n, pct(s.n, total), s.open, s.sum, s.avg, s.med, s.max, s.crit]; };

export function hospitalReport(all, o, crit) {
  const [from, to] = range(o.fy, o.period), F = { admit: c => c.admit_date || c.med_ready_date, ready: c => c.med_ready_date, left: c => c.left_date }[o.basis];
  const inR = d => (!from ? true : !!d && d >= from && d <= to);
  const rows = all.filter(c => inR(F(c)) && (o.basis !== 'left' || c.left_date) && (!o.ward || c.ward === o.ward) && (!o.worker || c.worker === o.worker)
    && (o.scope === 'all' || (o.scope === 'open' ? D.isOpen(c) : o.scope === 'out' ? c.status === 'agency_care' : c.status === 'closed')));
  const t = agg(rows, crit), n = rows.length, title = HOSP_KIND[o.kind][0], out = (blocks, note) => ({ title, note, blocks, rows });
  if (!n) return out([], '');
  if (o.kind === 'exec') {
    const mk = d => (d || '').slice(0, 7), base = rows.map(c => mk(F(c))).filter(Boolean).sort();
    let months = [];
    if (from) for (let d = from; d <= to && d <= D.today(); d = D.addDays(D.addDays(d.slice(0, 8) + '01', 32).slice(0, 8) + '01', 0)) months.push(d.slice(0, 7)); else months = [...new Set(base)].slice(-24);
    const by = groupBy(rows, c => band(D.stay(c).excess)), st = groupBy(rows, c => D.STATUS[c.status]);
    return out([
      { h: 'ตัวเลขหลัก', kpis: [['ผู้ป่วยทั้งหมด', n, 'ราย'], ['ยังอยู่ใน รพ.', t.open, 'ราย'], ['วันนอนเกินรวม', t.sum, 'วัน'], ['เฉลี่ยต่อราย', t.avg, 'วัน'], ['มัธยฐาน', t.med, 'วัน'], ['นานที่สุด', t.max, 'วัน'], [`วิกฤต ตั้งแต่ ${crit} วัน`, t.crit, 'ราย'], ['คิดเป็น', pct(t.crit, n), 'ของทั้งหมด']] },
      { h: 'แนวโน้มรายเดือน', head: ['เดือน', '#รับไว้', '#แพทย์ให้จำหน่ายได้', '#ออกจาก รพ.', '#ปิดเคส', '#วันเกินของผู้ที่ออก'], rows: months.map(m => { const L = rows.filter(c => mk(c.left_date) === m); return [D.thMonth(m), rows.filter(c => mk(c.admit_date) === m).length, rows.filter(c => mk(c.med_ready_date) === m).length, L.length, rows.filter(c => mk(c.closed_date) === m).length, L.reduce((s, c) => s + (D.stay(c).excess || 0), 0)]; }) },
      { h: 'ช่วงวันนอนเกิน', head: ['ช่วง', ...HEAD.slice(0, 4)], rows: [...BANDS, NONE].filter(b => by[b]).map(b => line(b === NONE ? b : b + ' วัน', by[b], n, crit).slice(0, 5)) },
      { h: 'สถานะ', head: ['สถานะ', ...HEAD.slice(0, 2), '#วันเกินรวม', '#เฉลี่ย'], rows: Object.values(D.STATUS).filter(s => st[s]).map(s => { const l = line(s, st[s], n, crit); return [l[0], l[1], l[2], l[4], l[5]]; }) }
    ]);
  }
  if (o.kind === 'group') {
    const [t2, fn] = DIM[o.dim], g = groupBy(rows, fn);
    return { ...out([{ h: '', head: [t2, ...HEAD], rows: Object.entries(g).map(([k, a]) => line(k, a, n, crit)).sort((a, b) => b[4] - a[4] || b[1] - a[1]), foot: line('รวม', rows, n, crit) }]), title: `จำแนกตาม${t2}` };
  }
  if (o.kind === 'letters') {
    const L = rows.flatMap(c => (c.letters || []).map(l => ({ ...l, c }))), g = groupBy(L, l => l.agency), wait = l => (l.status === 'sent' && l.letter_date ? D.days(l.letter_date, D.today()) : 0);
    const ln = (k, a) => [k, a.length, ...['sent', 'contacted', 'accepted', 'refused'].map(s => a.filter(l => l.status === s).length), pct(a.filter(l => l.status === 'accepted').length, a.length), Math.max(0, ...a.map(wait))];
    const late = L.filter(l => D.isOpen(l.c) && wait(l) > 14).sort((a, b) => wait(b) - wait(a)), without = rows.filter(c => D.isOpen(c) && !(c.letters || []).length);
    return out([{ h: 'ตัวเลขหลัก', kpis: [['หนังสือทั้งหมด', L.length, 'ฉบับ'], ['ตอบรับแล้ว', pct(L.filter(l => l.status === 'accepted').length, L.length), 'ของที่ส่ง'], ['ค้างตอบเกิน 14 วัน', late.length, 'ฉบับ'], ['ยังอยู่ใน รพ. และยังไม่ส่งหนังสือ', without.length, 'ราย']] },
      { h: 'ผลตอบรับรายหน่วยงาน', head: ['หน่วยงาน', '#ฉบับ', '#รอตอบ', '#ติดต่อมาแล้ว', '#ตอบรับ', '#ปฏิเสธ / เต็ม', '#อัตราตอบรับ', '#รอนานสุด (วัน)'], rows: Object.entries(g).map(([k, a]) => ln(k, a)).sort((a, b) => b[1] - a[1]), foot: L.length ? ln('รวม', L) : null },
      { h: 'ฉบับที่ค้างตอบเกิน 14 วัน', head: ['เคส', 'เลขที่หนังสือ', 'ลงวันที่', 'หน่วยงาน', '#รอมาแล้ว (วัน)'], rows: late.map(l => [l.c.case_no, l.letter_no || '–', D.thDate(l.letter_date), l.agency, wait(l)]) },
      { h: 'รายการหนังสือทั้งหมด', head: ['เคส', 'เลขที่หนังสือ', 'ลงวันที่', 'หน่วยงาน', 'สถานะหนังสือ'], rows: [...L].sort((a, b) => String(b.letter_date || '').localeCompare(String(a.letter_date || ''))).map(l => [l.c.case_no, l.letter_no || 'ไม่ระบุเลขที่', D.thDate(l.letter_date), l.agency, D.LETTER[l.status]]) }]);
  }
  if (o.kind === 'outcome') {
    const X = rows.filter(c => c.status === 'closed'), g = groupBy(X, c => D.OUTCOME[c.outcome]), fa = groupBy(X.filter(c => ['facility', 'agency'].includes(c.outcome)), c => c.facility || c.handoff_agency), H = rows.filter(c => c.status === 'agency_care');
    const ln = (k, a) => { const s = agg(a, crit); return [k, s.n, pct(s.n, X.length), s.avg, s.med, s.max, s.crit]; }, hd = ['#ราย', '#ร้อยละ', '#วันเกินเฉลี่ย', '#มัธยฐาน', '#นานสุด', '#วิกฤต'];
    return out([{ h: 'ผลการจำหน่ายของเคสที่ปิดแล้ว', head: ['ผลการจำหน่าย', ...hd], rows: Object.entries(g).map(([k, a]) => ln(k, a)).sort((a, b) => b[1] - a[1]), foot: X.length ? ln('รวม', X) : null },
      { h: 'สถานที่ที่รับผู้ป่วย', head: ['สถานที่', '#ราย', '#วันเกินเฉลี่ย'], rows: Object.entries(fa).map(([k, a]) => [k, a.length, agg(a, crit).avg]).sort((a, b) => b[1] - a[1]) },
      { h: 'ฝากหน่วยงานอื่น อยู่ระหว่างติดตาม', head: ['เคส', 'หน่วยงานที่ฝาก', 'สถานะส่งตัวจริง', 'เลขที่หนังสือ', 'วันที่ฝาก', '#ฝากมาแล้ว (วัน)', 'ระดับ'], rows: [...H].sort((a, b) => a.left_date.localeCompare(b.left_date)).map(c => [c.case_no, c.handoff_agency, D.HANDOFF[c.handoff_status], letterList(c), D.thDate(c.left_date), D.days(c.left_date, D.today()), c.handoff_status !== 'confirmed' && D.days(c.left_date, D.today()) >= crit ? 'วิกฤต' : '–']) }]);
  }
  return out([{ h: '', head: ['เคส', 'ช่วงอายุ', 'เพศ', 'สิทธิ', 'โรค', 'หอผู้ป่วย', 'เดือนที่รับไว้', '#วันรักษา', '#วันเกิน', 'สาเหตุ', 'สถานะ / ผลการจำหน่าย', 'เลขที่หนังสือราชการ'],
    rows: [...rows].sort((a, b) => (D.stay(b).excess ?? -1) - (D.stay(a).excess ?? -1)).map(c => { const s = D.stay(c); return [c.case_no, ageBand(c.age) || '–', D.SEX[c.sex] || '–', c.coverage || '–', c.icd10 || '–', c.ward, c.admit_date ? D.thMonth(c.admit_date) : '–', s.treat ?? '–', s.excess ?? '–', D.REASON[c.reason] || NONE, c.status === 'closed' ? D.OUTCOME[c.outcome] : D.STATUS[c.status], letterList(c)]; }) }], 'ไม่มีชื่อ HN และ AN แต่เลขที่หนังสือใช้ค้นกลับถึงผู้ป่วยได้ ควรใช้ภายในหน่วยงาน');
}
export const namedReport = (full, cols) => { const C = Object.entries(COLS).filter(([k]) => cols.includes(k)); return { title: 'รายชื่อผู้ป่วยจำหน่ายยาก', blocks: [{ h: '', head: ['#ลำดับ', 'HN', 'ชื่อ-สกุล', ...C.map(([, x]) => x[0])], rows: full.map((c, i) => [i + 1, c.hn, c.name, ...C.map(([, x]) => x[1](c) ?? '')]) }] }; };

/* ======================= ระดับเขต / ส่วนกลาง ======================= */
export const AREA_KIND = { exec: ['สรุปภาพรวม', 'ตัวเลขหลัก แนวโน้มรายเดือน และช่วงวันเกิน'], unit: ['เปรียบเทียบหน่วยงาน', 'จัดลำดับตามวันนอนเกิน'], dim: ['แยกตามลักษณะผู้ป่วย', 'สาเหตุ โรค สิทธิ อายุ สถานะ ผลจำหน่าย'], gap: ['ความครบถ้วนของการบันทึก', 'โรงพยาบาลที่ยังไม่เริ่ม หรือไม่อัปเดต'] };
export const UNIT = { region: 'เขตสุขภาพ', hospital: 'โรงพยาบาล', level: 'ระดับโรงพยาบาล' };
export const AREA_DIM = { reason: 'สาเหตุที่จำหน่ายไม่ได้', icd10: 'โรค (ICD-10)', status: 'สถานะ', outcome: 'ผลการจำหน่าย', coverage: 'สิทธิการรักษา', age: 'ช่วงอายุ', sex: 'เพศ', band: 'ช่วงวันนอนเกิน' };
const keyText = (dim, k) => (k === '' ? NONE : dim === 'icd10' ? `${k} ${D.icdName(k)}` : dim === 'age' ? k + ' ปี' : dim === 'band' ? k + ' วัน' : dim === 'month' ? D.thMonth(k) : (({ reason: D.REASON, status: D.STATUS, outcome: D.OUTCOME, sex: D.SEX })[dim] || {})[k] || k);
const fold = a => a.reduce((s, g) => ({ n: s.n + g.n, open: s.open + g.open, excess: s.excess + g.excess, excess_n: s.excess_n + g.excess_n, max: Math.max(s.max, g.max), critical: s.critical + g.critical }), { n: 0, open: 0, excess: 0, excess_n: 0, max: 0, critical: 0 });
const AH = ['#ราย', '#ร้อยละ', '#ยังอยู่ใน รพ.', '#วันเกินรวม', '#เฉลี่ย', '#นานสุด', '#วิกฤต', '#% วิกฤต'];
const aline = (k, s, total) => [k, s.n, pct(s.n, total), s.open, s.excess, avg(s.excess, s.excess_n), s.max, s.critical, pct(s.critical, s.n)];

export function areaReport(d, o) {
  const H = Object.fromEntries(d.hospitals.map(h => [h.code, h])), ok = h => H[h] && (!o.region || String(H[h].region) === o.region), G = d.groups.filter(g => ok(g.h)), dim = x => G.filter(g => g.dim === x), t = fold(dim('all'));
  const hs = d.hospitals.filter(h => ok(h.code) && (o.kind !== 'gap' || h.active !== false)), unitKey = { region: c => H[c].region, hospital: c => c, level: c => H[c].level }[o.unit], unitName = { region: k => `เขตสุขภาพที่ ${k}`, hospital: k => H[k].name, level: k => D.LEVEL[k] }[o.unit];
  const units = [...new Set(hs.map(h => String(unitKey(h.code))))], sub = k => dim('all').filter(g => String(unitKey(g.h)) === k), title = AREA_KIND[o.kind][0];
  const byKey = x => Object.entries(dim(x).reduce((m, g) => { (m[g.key] ||= []).push(g); return m; }, {}));
  if (o.kind === 'gap') {
    const seen = new Set(dim('all').map(g => g.h)), L = d.last_entry || {}, stale = h => (L[h.code] ? D.days(L[h.code], D.today()) : null);
    const ln = (k, a) => [k, a.length, a.filter(h => L[h.code]).length, a.filter(h => !L[h.code]).length, a.filter(h => stale(h) > 30).length, pct(a.filter(h => L[h.code] && stale(h) <= 30).length, a.length)];
    const bad = hs.filter(h => !L[h.code] || stale(h) > 30);
    return { title, note: 'นับว่าไม่อัปเดตเมื่อไม่มีการแก้ไขข้อมูลเกิน 30 วัน รพ. ที่ไม่มีผู้ป่วยจำหน่ายยากอาจอยู่ในรายการนี้ด้วย', blocks: [
      { h: 'ภาพรวมการบันทึก', head: ['เขต', '#รพ. ทั้งหมด', '#เริ่มบันทึกแล้ว', '#ยังไม่เริ่ม', '#ไม่อัปเดตเกิน 30 วัน', '#บันทึกต่อเนื่อง'], rows: [...new Set(hs.map(h => h.region))].map(r => ln(`เขตสุขภาพที่ ${r}`, hs.filter(h => h.region === r))), foot: ln('รวม', hs) },
      { h: 'โรงพยาบาลที่ควรติดตาม', head: ['รหัส', 'โรงพยาบาล', 'เขต', 'บันทึกล่าสุด', '#มีเคสในช่วงรายงาน'], rows: bad.map(h => [h.code, h.name, h.region, L[h.code] ? D.thDate(L[h.code]) : 'ยังไม่เริ่ม', seen.has(h.code) ? 'มี' : 'ไม่มี']) }] };
  }
  if (!t.n) return { title, blocks: [] };
  if (o.kind === 'exec') {
    const ord = (x, L) => byKey(x).sort((a, b) => (L ? L.indexOf(a[0]) - L.indexOf(b[0]) : a[0].localeCompare(b[0])));
    return { title, blocks: [
      { h: 'ตัวเลขหลัก', kpis: [['ผู้ป่วยทั้งหมด', t.n, 'ราย'], ['ยังอยู่ใน รพ.', t.open, 'ราย'], ['วันนอนเกินรวม', t.excess, 'วัน'], ['เฉลี่ยต่อราย', avg(t.excess, t.excess_n), 'วัน'], ['นานที่สุด', t.max, 'วัน'], [`วิกฤต ตั้งแต่ ${d.critical_days} วัน`, t.critical, 'ราย'], ['คิดเป็น', pct(t.critical, t.n), 'ของทั้งหมด'], ['รพ. ที่มีเคสในช่วงนี้', `${dim('all').length}/${hs.length}`, 'แห่ง']] },
      { h: 'แนวโน้มรายเดือน', head: ['เดือน', '#ราย', '#วันเกินรวม', '#เฉลี่ย', '#วิกฤต'], rows: ord('month').map(([k, a]) => { const s = fold(a); return [keyText('month', k), s.n, s.excess, avg(s.excess, s.excess_n), s.critical]; }) },
      { h: 'ช่วงวันนอนเกิน', head: ['ช่วง', ...AH.slice(0, 4)], rows: ord('band', [...BANDS, '']).map(([k, a]) => aline(keyText('band', k), fold(a), t.n).slice(0, 5)) },
      { h: '5 สาเหตุหลัก', head: ['สาเหตุ', ...AH], rows: byKey('reason').map(([k, a]) => aline(keyText('reason', k), fold(a), t.n)).sort((a, b) => b[1] - a[1]).slice(0, 5) }] };
  }
  if (o.kind === 'unit') return { title: `เปรียบเทียบราย${UNIT[o.unit]}`, blocks: [{ h: '', head: o.unit === 'hospital' ? ['โรงพยาบาล', 'เขต', ...AH] : [UNIT[o.unit], ...AH], rows: units.filter(k => sub(k).length).map(k => { const l = aline(unitName(k), fold(sub(k)), t.n); return o.unit === 'hospital' ? [l[0], H[k].region, ...l.slice(1)] : l; }).sort((a, b) => (o.unit === 'hospital' ? b[5] - a[5] : b[4] - a[4])), foot: (l => (o.unit === 'hospital' ? [l[0], '', ...l.slice(1)] : l))(aline('รวม', t, t.n)) }] };
  const K = byKey(o.dim).map(([k, a]) => [k, fold(a), a]).sort((a, b) => (['band', 'age'].includes(o.dim) ? [...(o.dim === 'band' ? BANDS : AGES), ''].indexOf(a[0]) - [...(o.dim === 'band' ? BANDS : AGES), ''].indexOf(b[0]) : b[1].n - a[1].n)), top = K.slice(0, 8), base = K.reduce((s, x) => s + x[1].n, 0);
  return { title: `จำแนกตาม${AREA_DIM[o.dim]}`, blocks: [
    { h: '', head: [AREA_DIM[o.dim], ...AH], rows: K.map(([k, s]) => aline(keyText(o.dim, k), s, base)), foot: K.length ? aline('รวม', fold(K.map(x => x[1])), base) : null },
    { h: `จำนวนราย เทียบราย${UNIT[o.unit]}${K.length > 8 ? ' (8 กลุ่มแรก)' : ''}`, head: [UNIT[o.unit], ...top.map(([k]) => '#' + keyText(o.dim, k)), '#รวม'], rows: units.map(k => [unitName(k), ...top.map(([, , a]) => a.filter(g => String(unitKey(g.h)) === k).reduce((s, g) => s + g.n, 0)), K.reduce((s, x) => s + x[2].filter(g => String(unitKey(g.h)) === k).reduce((q, g) => q + g.n, 0), 0)]).filter(x => x[x.length - 1]) }] };
}

/* ======================= ผู้ดูแลระบบกลาง ======================= */
export const ADMIN_KIND = { ready: ['ความพร้อมรายเขต', 'โรงพยาบาลที่มีผู้ดูแลและเริ่มบันทึกแล้ว'], hosp: ['บัญชีรายโรงพยาบาล', 'จำนวนบัญชีแต่ละบทบาท และการใช้งานล่าสุด'], accounts: ['ทบทวนบัญชีผู้ใช้', 'ใช้ตรวจสิทธิ์ตามรอบ และหาบัญชีที่ไม่ใช้'], usage: ['การใช้งานระบบ', 'จำนวนรายการตามประเภทและรายวัน'], events: ['เหตุการณ์สำคัญ', 'ส่งออก ลบ นำเข้า และเปลี่ยนสิทธิ์'] };
export const ACTION = { sign_in: 'เข้าสู่ระบบ', open_case: 'เปิดแฟ้มเคส', reveal_list: 'แสดงชื่อเต็มในทะเบียน', create_case: 'บันทึกเคสใหม่', edit_case: 'แก้ไขเคส', delete_case: 'ลบเคส', export: 'ส่งออกรายชื่อเต็ม', import: 'นำเข้าข้อมูล', save_settings: 'แก้ไขการตั้งค่า', set_user: 'กำหนดสิทธิ์ผู้ใช้', invite_user: 'เชิญผู้ใช้', save_hospital: 'จัดการโรงพยาบาล', set_system: 'ตั้งค่าระบบ', set_manuals: 'แก้ไขลิงก์คู่มือ', overview: 'ดูภาพรวม', region_cases: 'ดูรายการไม่ระบุตัวตน', area_report: 'ออกรายงานเขต / ส่วนกลาง' };
export const actionText = a => ACTION[a] || (a.startsWith('progress_') ? 'บันทึกความคืบหน้า' : a);
const CHANGE = { add: 'เพิ่ม', edit: 'แก้ไข', enable: 'เปิดใช้งาน', disable: 'ปิดใช้งาน', delete: 'ลบ' };
export const eventDetail = d => [d.demo !== undefined && (d.demo ? 'เปิดโหมดสาธิต' : 'ปิดโหมดสาธิต'), d.manuals && Object.entries(d.manuals).map(([k, v]) => `${v ? 'ตั้งลิงก์' : 'ลบลิงก์'} ${D.ROLE[k] || k}`).join(', '), d.change && `${CHANGE[d.change]} รพ.${d.name} (${d.code})${d.old ? ` เดิม: ${d.old}` : ''}`, d.reason && `เหตุผล: ${d.reason}`, d.rows !== undefined && `${d.rows} ราย`, d.user && `${d.user} เป็น ${D.ROLE[d.role] || '–'} ${d.active ? 'เปิดใช้งาน' : 'ปิดใช้งาน'}${d.resend ? ' (ส่งซ้ำ)' : ''}`, d.imported !== undefined && `นำเข้า ${d.imported} ซ้ำ ${d.duplicate}`, typeof d.hospital === 'string' && !d.user && D.hospName(d.hospital)].filter(Boolean).join(' · ');
const seenDays = u => (u.last_seen ? D.days(u.last_seen.slice(0, 10), D.today()) : null);
export const dormant = u => u.active && (seenDays(u) === null ? D.days(u.created_at.slice(0, 10), D.today()) : seenDays(u)) > 90;
export function readiness(d) {
  const adm = new Set(d.users.filter(u => u.active && u.role === 'hospital_admin').map(u => u.hospital_code));
  return [...Array(12)].map((_, i) => { const a = d.hospitals.filter(h => h.region === i + 1); return { r: i + 1, n: a.length, admin: a.filter(h => adm.has(h.code)).length, live: a.filter(h => h.cases).length, missing: a.filter(h => !adm.has(h.code)) }; });
}
export function adminReport(d, o) {
  const ok = h => !o.region || (h && String(D.hospital(h).region) === o.region), title = ADMIN_KIND[o.kind][0], where = u => (u.hospital_code ? D.hospName(u.hospital_code) : u.region ? `เขต ${u.region}` : 'ส่วนกลาง');
  const U = d.users.filter(u => !o.region || ok(u.hospital_code) || String(u.region) === o.region), H = d.hospitals.filter(h => ok(h.code));
  if (o.kind === 'ready') { const R = readiness(d).filter(x => !o.region || String(x.r) === o.region), S = k => R.reduce((s, x) => s + x[k], 0); return { title, blocks: [
    { h: '', head: ['เขต', '#รพ. ทั้งหมด', '#มีผู้ดูแลแล้ว', '#ร้อยละ', '#เริ่มบันทึกแล้ว', '#ร้อยละ'], rows: R.map(x => [`เขตสุขภาพที่ ${x.r}`, x.n, x.admin, pct(x.admin, x.n), x.live, pct(x.live, x.n)]), foot: ['รวม', S('n'), S('admin'), pct(S('admin'), S('n')), S('live'), pct(S('live'), S('n'))] },
    { h: 'โรงพยาบาลที่ยังไม่มีผู้ดูแล', head: ['รหัส', 'โรงพยาบาล', 'เขต'], rows: R.flatMap(x => x.missing.map(h => [h.code, D.hospital(h.code).name, h.region])) }] }; }
  if (o.kind === 'hosp') return { title, blocks: [{ h: '', head: ['รหัส', 'โรงพยาบาล', 'เขต', '#ผู้ดูแล', '#ผู้บันทึก', '#ผู้ดูข้อมูล', '#รออนุมัติ', '#เคสในระบบ', 'บันทึกล่าสุด'], rows: H.map(h => { const a = U.filter(u => u.hospital_code === h.code), c = r => a.filter(u => u.active && u.role === r).length; return [h.code, D.hospital(h.code).name, h.region, c('hospital_admin'), c('staff'), c('viewer'), a.filter(u => !u.role).length, h.cases, h.last_entry ? D.thDate(h.last_entry) : '–']; }) }] };
  if (o.kind === 'accounts') return { title, note: 'บัญชีที่ไม่เข้าใช้เกิน 90 วันควรปิด หรือให้โรงพยาบาลยืนยันว่ายังต้องใช้', blocks: [{ h: '', head: ['ชื่อ-สกุล', 'อีเมล', 'บทบาท', 'สังกัด', 'สถานะบัญชี', 'เข้าใช้ล่าสุด', 'ข้อสังเกต'], rows: [...U].sort((a, b) => dormant(b) - dormant(a) || String(a.hospital_code).localeCompare(String(b.hospital_code))).map(u => [u.full_name || '–', u.email, D.ROLE[u.role] || '–', where(u), u.active ? 'เปิดใช้งาน' : u.role ? 'ปิดแล้ว' : 'รออนุมัติ', u.last_seen ? D.thDate(u.last_seen.slice(0, 10)) : 'ยังไม่เคยเข้า', dormant(u) ? 'ไม่ใช้เกิน 90 วัน' : '']) }] };
  const A = d.actions.filter(a => !o.region || (a.h && ok(a.h)));
  if (o.kind === 'usage') { const g = A.reduce((m, a) => { const k = actionText(a.action); m[k] = (m[k] || 0) + a.n; return m; }, {}), tot = Object.values(g).reduce((a, b) => a + b, 0);
    return { title, blocks: [{ h: 'ตามประเภท', head: ['รายการ', '#ครั้ง', '#ร้อยละ'], rows: Object.entries(g).sort((a, b) => b[1] - a[1]).map(([k, n]) => [k, n, pct(n, tot)]), foot: ['รวม', tot, '100%'] }, ...(o.region ? [] : [{ h: 'รายวัน', head: ['วันที่', '#ผู้ใช้', '#รายการ'], rows: [...d.daily].reverse().map(x => [D.thDate(x.d), x.users, x.n]) }])] }; }
  return { title, note: 'ไม่แสดงเหตุผลที่ผู้ใช้พิมพ์ เพราะอาจมีข้อมูลผู้ป่วย', blocks: [{ h: '', head: ['เวลา', 'ผู้ใช้', 'บทบาท', 'โรงพยาบาล', 'รายการ', 'รายละเอียด'], rows: d.sensitive.filter(x => !o.region || (x.hospital_code && ok(x.hospital_code))).map(x => [D.thDateTime(x.at), x.actor_email, D.ROLE[x.role] || '–', D.hospName(x.hospital_code) || 'ส่วนกลาง', actionText(x.action), eventDetail(x.detail || {})]) }] };
}
