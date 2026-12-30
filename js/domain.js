// คำศัพท์กลาง การคำนวณวัน และตัวช่วยแสดงผล ใช้ร่วมกันทั้งระบบ
import { HOSPITALS } from './hospitals.js';

export const STATUS = {
  new: 'เคสใหม่ รอประเมิน', assessment: 'กำลังประเมิน / ค้นหาญาติ', documents: 'เตรียมเอกสาร / ทำบัตร',
  letter_sent: 'ส่งหนังสือราชการแล้ว', awaiting: 'รอคิวสถานสงเคราะห์', ready: 'ได้คิวแล้ว รอส่งตัว',
  agency_care: 'ออกจาก รพ. ฝากหน่วยงานอื่น', closed: 'ปิดเคสแล้ว'
};
export const OPEN = ['new', 'assessment', 'documents', 'letter_sent', 'awaiting', 'ready'];
export const REASON = {
  no_kin: 'ไร้ญาติ / ติดต่อญาติไม่ได้', refused: 'ญาติปฏิเสธการรับกลับ', no_caregiver: 'ช่วยเหลือตัวเองไม่ได้ ไม่มีผู้ดูแล',
  wait_facility: 'รอส่งต่อสถานสงเคราะห์', child_risk: 'มารดาไม่ต้องการบุตร / เด็กเสี่ยงถูกทอดทิ้ง', homeless: 'เร่ร่อน / ไม่มีที่อยู่อาศัย',
  stateless: 'ไม่มีสถานะทางทะเบียนราษฎร์', home_equipment: 'รอปรับปรุงบ้าน / อุปกรณ์การแพทย์', other: 'อื่นๆ', unknown: 'ยังไม่ระบุ'
};
export const OUTCOME = {
  facility: 'ส่งเข้าสถานสงเคราะห์สำเร็จ', agency: 'หน่วยงานรับตัวไปดูแล', relatives: 'ญาติรับกลับ', referred: 'ส่งต่อ / refer กลับตามสิทธิ์',
  self: 'ผู้ป่วยปฏิเสธ / กลับบ้านเอง', repatriated: 'ผลักดันกลับประเทศ', deceased: 'เสียชีวิต', other: 'อื่นๆ'
};
export const LETTER = { sent: 'ส่งแล้ว รอตอบรับ', contacted: 'หน่วยงานติดต่อมาแล้ว', accepted: 'หน่วยงานตอบรับแล้ว', refused: 'ปฏิเสธ / เตียงเต็ม' };
export const HANDOFF = { pending: 'รอส่งตัวจริงไปสถานสงเคราะห์', confirmed: 'ส่งตัวจริงสำเร็จ ยืนยันรับแล้ว', rejected: 'ส่งตัวไม่สำเร็จ / ถูกปฏิเสธ' };
export const SEX = { M: 'ชาย', F: 'หญิง', X: 'ไม่ระบุ' };
export const COVERAGE = ['หลักประกันสุขภาพ (บัตรทอง)', 'ประกันสังคม', 'ข้าราชการ / รัฐวิสาหกิจ', 'บุคคลที่มีปัญหาสถานะและสิทธิ', 'แรงงานต่างด้าว', 'ชำระเงินเอง', 'ไม่มีสิทธิ / รอตรวจสอบ'];
export const ROLE = {
  staff: 'ผู้บันทึกข้อมูล', viewer: 'ผู้ดูข้อมูล', hospital_admin: 'ผู้ดูแลระดับโรงพยาบาล',
  region: 'ผู้ประสานงานเขตสุขภาพ', central: 'คณะกรรมการ / ส่วนกลาง', sysadmin: 'ผู้ดูแลระบบกลาง'
};
// หน้าเข้าระบบของแต่ละบทบาท: ไอคอน คำอธิบาย และสิ่งที่ทำได้หลังเข้าสู่ระบบ
export const PORTAL = {
  staff: ['edit', 'นักสังคมสงเคราะห์และผู้บันทึกของโรงพยาบาล', ['บันทึกเคสใหม่และความคืบหน้า', 'ติดตามหนังสือราชการและคิวสถานสงเคราะห์', 'ออกรายงานสรุปของโรงพยาบาล'], 'เห็นเฉพาะเคสของโรงพยาบาลตนเอง'],
  viewer: ['eye', 'แพทย์ พยาบาล และผู้บริหารโรงพยาบาล', ['ดูภาพรวมและทะเบียนเคส', 'ดูความคืบหน้าของแต่ละราย', 'ออกรายงานสรุปของโรงพยาบาล'], 'อ่านอย่างเดียว เฉพาะโรงพยาบาลตนเอง'],
  hospital_admin: ['gear', 'หัวหน้ากลุ่มงานสังคมสงเคราะห์', ['ทำได้ทุกอย่างของผู้บันทึก', 'ตั้งค่าตัวเลือก อนุมัติผู้ใช้ นำเข้าข้อมูล', 'ออกรายงานรายชื่อเต็ม'], 'เห็นเฉพาะเคสของโรงพยาบาลตนเอง'],
  region: ['map', 'สำนักงานเขตสุขภาพที่ 1 ถึง 12', ['ดูภาพรวมทุกโรงพยาบาลในเขต', 'ออกรายงานเปรียบเทียบระดับเขต'], 'เห็นเฉพาะเขตของตน ไม่เห็นชื่อและ HN'],
  central: ['chart', 'กรรมการพัฒนาระบบบริการฯ และผู้บริหาร สป.สธ.', ['ดูภาพรวม 12 เขตสุขภาพ', 'ออกรายงานเชิงนโยบาย', 'เพิ่ม แก้ไข และปิดใช้งานโรงพยาบาล'], 'เห็นทุกเขต ไม่เห็นชื่อและ HN'],
  sysadmin: ['shield', 'ทีมที่ดูแลบัญชีผู้ใช้และระบบ', ['ดูความพร้อมและการใช้งานทั้งระบบ', 'จัดการบัญชี ออกรายงานตรวจสอบสิทธิ์', 'เปิดหรือปิดโหมดสาธิต'], 'ไม่เห็นข้อมูลผู้ป่วย']
};
export const LEVEL = { S: 'รพ.ชุมชน', A: 'รพ.ทั่วไป', 'A+': 'รพ.ทั่วไปพลัส', P: 'รพ.ศูนย์', 'P+': 'รพ.ศูนย์พลัส' };
export const FIELD = {
  status: 'สถานะ', icd10: 'ICD-10', ward: 'หอผู้ป่วย', admit_date: 'วันที่รับไว้', med_ready_date: 'วันที่แพทย์ให้จำหน่ายได้', reason: 'สาเหตุ',
  target_agency: 'หน่วยงานที่ประสาน', facility: 'สถานสงเคราะห์', queue_no: 'ลำดับคิว', worker: 'ผู้รับผิดชอบ', name: 'ชื่อ-สกุล', hn: 'HN', an: 'AN',
  letter: 'หนังสือราชการ', letter_status: 'สถานะหนังสือ', handoff_agency: 'หน่วยงานที่ฝาก', handoff_status: 'สถานะส่งตัวจริง',
  left_date: 'วันที่ออกจาก รพ.', closed_date: 'วันที่ปิดเคส', outcome: 'ผลการจำหน่าย'
};
export const ICD10 = [['I63', 'อัมพาตจากหลอดเลือดสมองตีบ'], ['I61', 'เลือดออกในสมอง'], ['I69', 'ภาวะหลังโรคหลอดเลือดสมอง'], ['G81', 'อัมพาตครึ่งซีก'], ['G80', 'สมองพิการ'],
  ['F03', 'ภาวะสมองเสื่อม'], ['F70', 'ภาวะบกพร่องทางสติปัญญา'], ['F20', 'โรคจิตเภท'], ['F32', 'ภาวะซึมเศร้า'], ['Q90', 'กลุ่มอาการดาวน์'], ['E10', 'เบาหวานชนิดที่ 1'], ['E11', 'เบาหวานชนิดที่ 2'],
  ['I10', 'ความดันโลหิตสูง'], ['I50', 'หัวใจล้มเหลว'], ['N18', 'ไตวายเรื้อรัง'], ['J18', 'ปอดอักเสบ'], ['J96', 'ภาวะหายใจล้มเหลว'], ['A41', 'ติดเชื้อในกระแสเลือด'], ['S72', 'กระดูกต้นขาหัก'],
  ['M80', 'กระดูกพรุนร่วมกับกระดูกหัก'], ['L89', 'แผลกดทับ'], ['B20', 'ภาวะติดเชื้อเอชไอวี'], ['R54', 'ภาวะชราภาพ'], ['Z74', 'ภาวะพึ่งพิงต้องมีผู้ดูแล'], ['T14', 'บาดเจ็บไม่ระบุตำแหน่ง']];
export const icdName = c => (ICD10.find(x => x[0] === String(c || '').slice(0, 3)) || [])[1] || '';

// รายชื่อโรงพยาบาล: ใช้ค่าตั้งต้นจากไฟล์ แล้วแทนที่ด้วยรายชื่อล่าสุดจากฐานข้อมูลหลังเข้าสู่ระบบ
const seedHosps = () => HOSPITALS.map(([code, name, region, level]) => ({ code, name, region, level, active: true }));
let hosps = seedHosps();
export const resetHospitals = () => { hosps = seedHosps(); };
export const hospitals = () => hosps;
export const setHospitals = a => { if (a && a.length) hosps = a; };
export const hospital = code => hosps.find(x => x.code === code);
export const hospName = code => { const h = hospital(code); return h ? 'รพ.' + h.name : ''; };

// ---------- วันที่ (เก็บเป็น ค.ศ. yyyy-mm-dd แสดงเป็น พ.ศ.) ----------
const MON = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
export const today = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
export const addDays = (s, n) => new Date(Date.parse(s) + n * 864e5).toISOString().slice(0, 10);
export const days = (a, b) => (a && b ? Math.round((Date.parse(b) - Date.parse(a)) / 864e5) : null);
export const thDate = s => { if (!s) return '–'; const [y, m, d] = s.slice(0, 10).split('-').map(Number); return `${d} ${MON[m - 1]} ${y + 543}`; };
export const thMonth = s => { const [y, m] = s.split('-').map(Number); return `${MON[m - 1]} ${String(y + 543).slice(2)}`; };
export const thDateTime = s => { const t = new Date(Date.parse(s) + 7 * 3600e3).toISOString(); return `${thDate(t)} ${t.slice(11, 16)} น.`; };
export const fiscalYear = s => { if (!s) return null; const [y, m] = s.split('-').map(Number); return y + 543 + (m >= 10 ? 1 : 0); };
export const num = n => Number(n || 0).toLocaleString('th-TH');

// วันรักษา = รับไว้ -> แพทย์ให้จำหน่ายได้ ; วันเกิน = แพทย์ให้จำหน่ายได้ -> ออกจาก รพ. (หรือวันนี้)
export function stay(c) {
  const end = c.left_date || c.closed_date || today();
  const excess = c.med_ready_date ? Math.max(0, days(c.med_ready_date, end)) : null;
  const treat = c.admit_date ? Math.max(0, days(c.admit_date, c.med_ready_date || end)) : null;
  return { treat, excess };
}
export const CRITICAL = 90;   // เกณฑ์วิกฤตของทุกโรงพยาบาล (ค่าที่ใช้จริงมาจากฐานข้อมูล)
export const careDays = c => (c.status === 'agency_care' ? days(c.left_date, today()) : null);
export const careWaiting = c => c.status === 'agency_care' && c.handoff_status !== 'confirmed';
export const isOpen = c => OPEN.includes(c.status);
export const reasonText = c => (c.reason === 'other' && c.reason_other ? `อื่นๆ: ${c.reason_other}` : REASON[c.reason] || 'ยังไม่ระบุ');

export function valueText(field, v) {
  if (v === null || v === undefined || v === '') return 'ว่าง';
  const map = { status: STATUS, reason: REASON, outcome: OUTCOME, letter_status: LETTER, handoff_status: HANDOFF }[field];
  if (map) return map[v] || v;
  return /_date$/.test(field) ? thDate(v) : String(v);
}

export const count = (rows, key) => rows.reduce((m, r) => { const k = typeof key === 'function' ? key(r) : r[key]; m[k] = (m[k] || 0) + 1; return m; }, {});

const ERR = {
  NOT_SIGNED_IN: 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบอีกครั้ง', CODE_REQUIRED: 'ต้องยืนยันรหัสที่ส่งทางอีเมลก่อนใช้งาน', PASSWORD_FIRST: 'ขั้นตอนเข้าสู่ระบบหมดเวลา กรุณากรอกอีเมลและรหัสผ่านใหม่', NOT_APPROVED: 'บัญชีนี้ยังไม่ได้รับอนุมัติ',
  FORBIDDEN: 'บัญชีของคุณไม่มีสิทธิ์ทำรายการนี้', NOT_FOUND: 'ไม่พบข้อมูลรายนี้ในโรงพยาบาลของคุณ', CONFLICT: 'มีผู้อื่นแก้ไขเคสนี้ไปก่อนแล้ว กรุณาเปิดเคสใหม่แล้วแก้ไขอีกครั้ง',
  DUPLICATE_HN: 'HN นี้มีเคสที่ยังไม่ปิดอยู่แล้ว กรุณาอัปเดตเคสเดิม', DECEASED_HN: 'HN นี้เคยปิดเคสด้วยผล "เสียชีวิต" กรุณาตรวจสอบ HN อีกครั้ง',
  HN_REQUIRED: 'กรุณากรอก HN', NAME_REQUIRED: 'กรุณากรอกชื่อ-สกุล', REQUIRED_FIELDS: 'กรุณากรอกช่องที่จำเป็นให้ครบ', DATE_IN_FUTURE: 'วันที่ต้องไม่เกินวันนี้',
  DATE_TOO_OLD: 'วันที่เก่าเกินไป กรุณาตรวจสอบปี ค.ศ./พ.ศ.', DATE_ORDER: 'ลำดับวันที่ไม่ถูกต้อง วันจำหน่ายต้องไม่ก่อนวันที่รับไว้', NOTHING_TO_SAVE: 'ยังไม่มีการเปลี่ยนแปลงให้บันทึก',
  OUTCOME_REQUIRED: 'กรุณาเลือกผลการจำหน่าย', AGENCY_REQUIRED: 'กรุณาระบุหน่วยงานที่ฝาก', REASON_REQUIRED: 'กรุณาระบุเหตุผลอย่างน้อย 5 ตัวอักษร',
  HOSPITAL_INACTIVE: 'โรงพยาบาลนี้ปิดใช้งานในระบบแล้ว กรุณาติดต่อส่วนกลาง', HOSPITAL_CODE: 'รหัสโรงพยาบาลต้องเป็นตัวเลข 5 หลัก', HOSPITAL_DUP_CODE: 'มีรหัสโรงพยาบาลนี้ในระบบแล้ว', HOSPITAL_DUP_NAME: 'มีโรงพยาบาลชื่อนี้ในเขตเดียวกันแล้ว',
  HOSPITAL_HAS_OPEN: 'ยังปิดใช้งานไม่ได้ เพราะมีเคสที่ยังไม่ปิด', HOSPITAL_IN_USE: 'ลบไม่ได้ เพราะมีผู้ใช้หรือเคสอยู่แล้ว ให้ใช้ ปิดใช้งาน แทน',
  EMAIL_INVALID: 'รูปแบบอีเมลไม่ถูกต้อง', USER_EXISTS: 'อีเมลนี้มีบัญชีอยู่แล้ว ถ้าย้ายมาจากโรงพยาบาลอื่น ให้ผู้ดูแลระบบกลางเปลี่ยนสังกัดให้', INVITE_RATE_LIMIT: 'ส่งคำเชิญถี่เกินไป กรุณารอสักครู่แล้วลองใหม่',
  INVITE_SEND_FAILED: 'ส่งอีเมลเชิญไม่สำเร็จ กรุณาลองใหม่ หากยังไม่ได้ให้ผู้ดูแลระบบตรวจการตั้งค่าอีเมล', INVITE_NOT_INSTALLED: 'ยังไม่ได้ติดตั้งฟังก์ชันส่งคำเชิญ ผู้ดูแลระบบดูวิธีติดตั้งใน README ข้อ 2', INVITE_SITE_URL: 'ฟังก์ชันส่งคำเชิญยังไม่ได้ตั้งค่า SITE_URL',
  SECRET_KEY_IN_CONFIG: 'หยุดการทำงาน: config.js มีกุญแจลับ (service_role / secret) ซึ่งทุกคนที่เปิดเว็บมองเห็น ให้ยกเลิกกุญแจนั้นใน Supabase ทันที แล้วใส่ anon หรือ publishable key แทน',
  DB_NOT_READY: 'ฐานข้อมูลยังไม่ได้ติดตั้งหรือยังไม่อัปเดต ผู้ดูแลระบบต้องรันไฟล์ในโฟลเดอร์ database ตาม README ข้อ 2', MANUAL_LINK: 'ลิงก์คู่มือต้องขึ้นต้นด้วย https:// และไม่มีช่องว่าง', DEMO_OFF: 'ผู้ดูแลระบบปิดโหมดสาธิตแล้ว',
  CANNOT_EDIT_SELF: 'แก้ไขสิทธิ์ของตนเองไม่ได้', TOO_MANY_ROWS: 'นำเข้าได้ครั้งละไม่เกิน 500 ราย', PII_KEY_MISSING: 'ฐานข้อมูลยังไม่ได้ตั้งกุญแจเข้ารหัส กรุณาแจ้งผู้ดูแลระบบ'
};
export function errText(e) {
  const m = (e && e.message) || String(e);
  const k = Object.keys(ERR).find(x => m.includes(x));
  if (k) return ERR[k];
  if (/Invalid login/i.test(m)) return 'อีเมลหรือรหัสผ่านไม่ถูกต้อง';
  if (/token has expired|otp_expired|invalid.*(token|otp)/i.test(m)) return 'รหัส 6 หลักไม่ถูกต้องหรือหมดอายุ ใช้รหัสจากอีเมลฉบับล่าสุด หรือขอรหัสใหม่';
  if (/sending.*email/i.test(m)) return 'ส่งรหัสทางอีเมลไม่สำเร็จ กรุณาลองอีกครั้ง หากยังไม่ได้ให้แจ้งผู้ดูแลระบบ';
  if (/check constraint/i.test(m)) return ERR.DATE_ORDER;
  if (/rate limit/i.test(m)) return 'ลองหลายครั้งเกินไป กรุณารอสักครู่';
  if (/fetch|network/i.test(m)) return 'เชื่อมต่อฐานข้อมูลไม่ได้ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองอีกครั้ง';
  return 'ทำรายการไม่สำเร็จ: ' + m;
}
