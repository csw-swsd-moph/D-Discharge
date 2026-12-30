import { h, $, $$, mount, icon, toast, dialog, downloadCSV, reportTable, reportRows } from './ui.js';
import * as D from './domain.js';
import { createLive } from './live.js';
import { createDemo } from './demo.js';
import { convert, readFile } from './import.js';
import * as R from './reports.js';

const cfg = window.DTRACK_CONFIG || {};
const app = $('#app');
// กันพลาด: ถ้าใส่กุญแจลับในไฟล์ที่ทุกคนเปิดดูได้ ให้หยุดทันที
const isSecret = k => { if (/^sb_secret_/.test(k)) return true; try { return JSON.parse(atob(k.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role === 'service_role'; } catch { return false; } };
if (isSecret(cfg.supabaseAnonKey || '')) { app.textContent = D.errText({ message: 'SECRET_KEY_IN_CONFIG' }); throw new Error('secret key in config.js'); }
// มีฐานข้อมูล = โหมดใช้งานจริง และสลับไปโหมดสาธิตได้ถ้าผู้ดูแลระบบเปิดไว้ ; ไม่มีฐานข้อมูล = โหมดสาธิตอย่างเดียว
const live = cfg.supabaseUrl && cfg.supabaseAnonKey ? createLive(cfg) : null;
let api = live || createDemo(), site = { demo: false, problem: '' };
if (live && window.top !== window.self) { document.body.textContent = 'ไม่อนุญาตให้แสดงระบบนี้ในหน้าเว็บอื่น'; throw new Error('framed'); }
let me = null, manuals = {}, settings = {}, rows = [], reveal = false, routeNo = 0;
const f0 = { q: '', scope: 'open', status: '', ward: '', reason: '', worker: '', fy: '', sort: 'excess' };
let filt = { ...f0 };
const S = { num: D.num };
const canEdit = () => ['staff', 'hospital_admin'].includes(me.role);
const isHosp = () => ['staff', 'viewer', 'hospital_admin'].includes(me.role);
const isAdmin = () => me.role === 'hospital_admin';
// เก็บเส้นทางไว้ในตัวแปรด้วย เพื่อให้หน้าตัวอย่างที่เปิดในกรอบพรีวิวทำงานได้
// ลิงก์แบบ #login-region ใช้ได้เท่ากับ #/login/region (บางที่ส่งต่อเครื่องหมาย / ในลิงก์ไม่ได้)
const fromHash = () => { const x = location.hash.slice(1), m = x.match(/^login-([a-z-]+)$/); return m ? '/login/' + m[1].replace('-', '_') : x || '/'; };
let path = fromHash();
const setUrl = (p, replace) => { path = p; try { if (location.hash !== '#' + p) history[replace ? 'replaceState' : 'pushState'](null, '', '#' + p); } catch { /* พรีวิวบางแบบไม่อนุญาตให้เปลี่ยน URL */ } };
const go = p => { setUrl(p); return route(); };
const opts = (map, v, first) => [first !== undefined && h`<option value="">${first}</option>`, Object.entries(map).map(([k, t]) => h`<option value="${k}" ${k === String(v ?? '') ? h`selected` : ''}>${t}</option>`)];
const optList = (a, v, first) => opts(Object.fromEntries(a.map(x => [x, x])), v, first);
const critical = () => settings.critical_days || D.CRITICAL;
const careCrit = c => D.careWaiting(c) && D.careDays(c) >= critical();
const anyCrit = c => isCrit(c) || careCrit(c);
const critTag = h`<span class="crit-tag">${icon('alert')}วิกฤต</span>`;
const isCrit = c => D.isOpen(c) && (D.stay(c).excess ?? 0) >= critical();
const uniq = (a, k) => [...new Set(a.map(x => x[k]).filter(Boolean))].sort((x, y) => x.localeCompare(y, 'th'));

async function busy(btn, fn) {
  if (btn) { btn.disabled = true; btn.setAttribute('aria-busy', 'true'); }
  try { return await fn(); } catch (e) { onError(e); return undefined; } finally { if (btn && btn.isConnected) { btn.disabled = false; btn.removeAttribute('aria-busy'); } }
}
function onError(e) {
  console.error(e.message); toast(D.errText(e), true);
  if (/NOT_SIGNED_IN|CODE_REQUIRED|JWT/.test(e.message)) start();
}

/* ======================= เข้าสู่ระบบ ======================= */
const authShell = body => h`<main id="main" class="auth"><section class="auth-id"><div class="rings" aria-hidden="true"><i></i><i></i><i></i></div>
  <span class="seal"><img src="assets/logo.png" width="200" height="200" alt="ตราคณะกรรมการพัฒนาระบบบริการสังคมสงเคราะห์และสวัสดิการสังคม กระทรวงสาธารณสุข"></span>
  <h1><span class="sysname">D-Discharge</span> ระบบบันทึกและติดตาม<wbr>ผู้ป่วยจำหน่ายยาก</h1><p class="scope">โรงพยาบาลในสังกัดสำนักงานปลัดกระทรวงสาธารณสุข 12 เขตสุขภาพ</p><p class="org">คณะกรรมการพัฒนาระบบบริการสังคมสงเคราะห์<wbr>และสวัสดิการสังคม</p></section>
  <section class="auth-form"><div class="auth-card">${body}</div></section></main>`;

async function loadSite() {
  try { const c = await Promise.race([live.publicConfig(), new Promise((_, no) => setTimeout(() => no(new Error('network timeout')), 8000))]); site = { demo: c.demo_enabled === true, problem: '', known: true }; try { localStorage.setItem('dd_demo', site.demo ? '1' : '0'); } catch { /* บางเบราว์เซอร์ปิดไว้ */ } }
  catch (e) { site = { demo: false, problem: D.errText(e), known: true }; }   // อ่านค่าไม่ได้ = ไม่แสดงโหมดสาธิต
}
// หน้าเข้าระบบแสดงทันที ส่วนนี้เติมทีหลังเมื่อถามฐานข้อมูลเสร็จ (ระหว่างรอเว้นที่ไว้ หน้าจะได้ไม่ขยับ)
const siteTop = () => site.problem && h`<p class="alert" role="alert">${site.problem}</p>`;
const siteBox = () => (site.demo || (!site.known && !document.documentElement.classList.contains('no-demo'))) && h`<div class="mode ${site.known ? '' : 'wait'}"><p><b>ยังไม่มีบัญชี</b><br>ลองใช้ด้วยข้อมูลสมมติได้</p><button class="btn ghost sm" data-act="demo-on">ทดลองโหมดสาธิต</button></div>`;
function fillSite() { const t = $('#site-top'), b = $('#site-box'); if (t) mount(t, siteTop() || ''); if (b) mount(b, siteBox() || ''); }
async function enterDemo() {
  await loadSite();
  if (!site.demo) { setUrl('/login', true); await show(await api.stage()); toast(site.problem || D.errText({ message: 'DEMO_OFF' }), true); return; }
  D.resetHospitals(); api = createDemo(); setUrl('/login', true); await start();
}
async function exitDemo(msg) {
  const d = $('#dialog'); if (d.open) d.close();
  clearState(); api = live; D.resetHospitals(); setUrl('/login', true); await start(); if (msg) toast(msg, true);
}
// ผู้ดูแลระบบปิดโหมดสาธิตระหว่างที่มีคนลองใช้อยู่ ให้กลับหน้าใช้งานจริงภายใน 1 นาที
setInterval(async () => { if (live && api.demo) { try { if (!(await live.publicConfig()).demo_enabled) await exitDemo(D.errText({ message: 'DEMO_OFF' })); } catch { /* เน็ตหลุดชั่วคราว รอรอบถัดไป */ } } }, (cfg.demoCheckSeconds || 60) * 1000);

async function start() {
  if (api === live) { if (path === '/demo') { if (!(await live.stage()).me) return enterDemo(); } else loadSite().then(fillSite); }
  try { await show(await api.stage()); } catch (e) { mount(app, authShell(h`<h2>เปิดระบบไม่สำเร็จ</h2><p class="alert">${D.errText(e)}</p><button class="btn primary" data-act="retry">ลองใหม่</button>`)); }
}
// โหมดสาธิตมีหน้าเข้าระบบแยกตามบทบาท เช่น #/login/staff
let authStep = 'login', demoCode = false;
// ใช้งานจริง: หน้าเดียวสำหรับทุกคน ฐานข้อมูลบอกบทบาทเอง ; สาธิต: เลือกบทบาทก่อน เพราะไม่มีบัญชีจริง
const portal = () => { if (api === live) return null; const r = (path.match(/^\/login\/(\w+)/) || [])[1]; return D.PORTAL[r] ? r : null; };
const steps = n => h`<ol class="steps" aria-label="ขั้นตอนเข้าสู่ระบบ">${['รหัสผ่าน', 'รหัสจากอีเมล', 'เข้าใช้งาน'].map((t, i) => h`<li class="${i < n ? 'done' : i === n ? 'now' : ''}" ${i === n ? h`aria-current="step"` : ''}><b>${i + 1}</b>${t}</li>`)}</ol>`;
// หน้ากรอกรหัสที่ส่งทางอีเมล ใช้ร่วมกันทั้งใช้งานจริงและสาธิต
const maskMail = m => { const [a, b] = m.split('@'); return `${a.slice(0, 2)}•••@${b}`; };
const codeView = (mail, demo) => h`<h3 class="code-h">กรอกรหัสที่ส่งไปยังอีเมล</h3><p>ส่งรหัส 6 หลักไปที่ <b>${maskMail(mail)}</b> แล้ว ใช้ได้ภายใน 10 นาที</p>
  <form data-form="${demo ? 'demo-code' : 'code'}"><label>รหัส 6 หลัก<input name="code" class="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code" ${demo ? h`value="123456" readonly` : h`required`}></label><p class="alert" role="alert" hidden></p>${demo && h`<p class="hint">ตัวอย่างใส่รหัสไว้ให้แล้ว ไม่มีการส่งอีเมลจริง</p>`}<button class="btn primary wide">ยืนยันและเข้าใช้งาน</button></form>
  <p class="resend">ไม่พบอีเมล ให้ดูในโฟลเดอร์จดหมายขยะ <button type="button" class="btn link" data-act="resend" disabled>ส่งรหัสใหม่</button></p>`;
let resendAt = 0;
function tickResend() { const b = $('[data-act=resend]'); if (!b) return; const s = Math.ceil((resendAt - Date.now()) / 1000); b.disabled = s > 0; b.textContent = s > 0 ? `ส่งรหัสใหม่ได้ใน ${s} วินาที` : 'ส่งรหัสใหม่'; }
setInterval(tickResend, 1000);
document.addEventListener('change', e => { if (e.target.matches('[data-showpw]')) e.target.closest('form').elements.password.type = e.target.checked ? 'text' : 'password'; });
const roleHead = r => h`<div class="role-head">${icon(D.PORTAL[r][0])}<div><h2>${D.ROLE[r]}</h2><p>${D.PORTAL[r][1]}</p></div></div>`;
const roleInfo = r => h`<div class="role-info"><b>เข้าแล้วทำอะไรได้</b><ul>${D.PORTAL[r][2].map(x => h`<li>${x}</li>`)}</ul><p>${icon('lock')}${D.PORTAL[r][3]}</p></div>`;
function loginView() {
  const r = portal(), back = h`<a class="btn link" href="#/login">${icon('back')}เลือกประเภทผู้ใช้อื่น</a>`;
  if (api === live) return h`<div id="site-top">${siteTop()}</div><h2>เข้าสู่ระบบ</h2><p class="muted">ใช้อีเมลที่ได้รับเชิญ ระบบจะเปิดหน้าตามสิทธิ์ของบัญชีให้เอง</p>${steps(0)}<form data-form="login"><label>อีเมล<span class="inp">${icon('mail')}<input name="email" type="email" autocomplete="username" placeholder="name@hospital.go.th" required></span></label>
    <label>รหัสผ่าน<span class="inp">${icon('lock')}<input name="password" type="password" autocomplete="current-password" required></span></label><label class="check showpw"><input type="checkbox" data-showpw>แสดงรหัสผ่าน</label><p class="alert" role="alert" hidden></p>
    <button class="btn primary wide">เข้าสู่ระบบ</button><button type="button" class="btn link" data-act="forgot">ลืมรหัสผ่าน</button></form><p class="audit-note">${icon('shield')}การเปิดดูข้อมูลผู้ป่วยทุกครั้งถูกบันทึกไว้ตรวจสอบย้อนหลัง</p><div id="site-box">${siteBox()}</div>`;
  if (!r) return h`${live ? h`<div class="mode demo"><p><b>กำลังอยู่ในโหมดสาธิต</b> สิ่งที่กรอกจะไม่ถูกบันทึก</p><button class="btn ghost sm" data-act="demo-off">กลับไปใช้งานจริง</button></div>` : ''}<h2>เลือกประเภทผู้ใช้งาน</h2><p class="muted">โหมดสาธิต ข้อมูลทุกรายการเป็นข้อมูลสมมติ เลือกดูหน้าเข้าระบบของแต่ละบทบาทได้</p>
    ${[['โรงพยาบาล', ['staff', 'viewer', 'hospital_admin']], ['เขตและส่วนกลาง', ['region', 'central', 'sysadmin']]].map(([t, a]) => h`<h3>${t}</h3><div class="roles">${a.map(k => h`<a class="role" href="#/login/${k}" data-role="${k}">${icon(D.PORTAL[k][0])}<span><b>${D.ROLE[k]}</b><small>${D.PORTAL[k][1]}</small></span></a>`)}</div>`)}`;
  return h`${back}${roleHead(r)}${steps(demoCode ? 1 : 0)}${demoCode
    ? codeView(`${r.replace('_', '.')}@example.go.th`, true)
    : h`<form data-form="demo-login"><label>อีเมลหน่วยงาน<input value="${r.replace('_', '.')}@example.go.th" readonly></label><label>รหัสผ่าน<input type="password" value="demo-demo-demo" readonly autocomplete="off"></label><p class="hint">ตัวอย่างใส่ค่าไว้ให้แล้ว ไม่ต้องกรอกรหัสผ่านจริง</p><button class="btn primary wide">เข้าสู่ระบบ</button></form>`}${roleInfo(r)}`;
}
async function show(s) {
  if (['pending', 'closed', 'ready'].includes(s.step)) { try { D.setHospitals(await api.listHospitals()); } catch (e) { console.error('hospital list: ' + e.message); } }
  authStep = s.step;
  if (s.step === 'ready') return enter(s.me);
  me = null; rows = []; reveal = false;
  const V = {
    login: loginView,
    password: () => h`<h2>ตั้งรหัสผ่านใหม่</h2><form data-form="password"><label>รหัสผ่านใหม่<input name="password" type="password" minlength="12" autocomplete="new-password" required><small>อย่างน้อย 12 ตัวอักษร</small></label>
        <label>พิมพ์รหัสผ่านอีกครั้ง<input name="again" type="password" minlength="12" autocomplete="new-password" required></label><p class="alert" role="alert" hidden></p><button class="btn primary wide">บันทึกรหัสผ่าน</button></form>`,
    code: () => h`<h2>เข้าสู่ระบบ</h2>${steps(1)}${codeView(s.email)}<button class="btn link" data-act="logout">${icon('back')}ใช้บัญชีอื่น</button>`,
    closed: () => h`<h2>โรงพยาบาลนี้ปิดใช้งานแล้ว</h2><p><b>${D.hospName(s.me.hospital_code)}</b> ถูกปิดใช้งานในระบบโดยส่วนกลาง ข้อมูลเดิมยังเก็บไว้ครบ</p><p class="muted">หากย้ายไปปฏิบัติงานที่โรงพยาบาลอื่น ให้แจ้งผู้ดูแลระบบกลางเพื่อเปลี่ยนสังกัดของบัญชี</p><button class="btn ghost" data-act="logout">ออกจากระบบ</button>`,
    pending: () => h`<h2>รอผู้ดูแลอนุมัติ</h2>${s.me.hospital_code ? h`<p>ส่งคำขอแล้วสำหรับ <b>${D.hospName(s.me.hospital_code)}</b> ผู้ดูแลระดับโรงพยาบาลจะเป็นผู้อนุมัติ</p>` : h`<p class="muted">แจ้งชื่อและโรงพยาบาลของคุณเพื่อส่งคำขอ</p>`}
        <form data-form="request"><label>ชื่อ-สกุล<input name="name" value="${s.me.full_name}" minlength="3" required></label><label>โรงพยาบาล<select name="hospital" required>${hospOptions(s.me.hospital_code)}</select></label><p class="alert" role="alert" hidden></p><button class="btn primary wide">ส่งคำขอ</button></form><button class="btn link" data-act="logout">ออกจากระบบ</button>`
  };
  mount(app, authShell(V[s.step]())); document.title = 'เข้าสู่ระบบ · D-Discharge'; if (s.step === 'code' || demoCode) { resendAt = Date.now() + 60e3; tickResend(); } window.scrollTo(0, 0); const i = $('.auth-form input:not([readonly])'); if (i) i.focus({ preventScroll: true });
}
const hospOptions = v => [h`<option value="">เลือกโรงพยาบาล</option>`, [...Array(12)].map((_, i) => h`<optgroup label="เขตสุขภาพที่ ${i + 1}">${D.hospitals().filter(x => x.region === i + 1 && (x.active || x.code === v)).map(x => h`<option value="${x.code}" ${x.code === v ? h`selected` : ''}>${x.name} (${x.code})</option>`)}</optgroup>`)];

// ลิงก์คู่มือมาจากฐานข้อมูลหลังเข้าระบบแล้วเท่านั้น อ่านไม่ได้ = ไม่แสดงเมนู ไม่ขวางการใช้งาน
const loadManuals = async () => { try { return Object.fromEntries(Object.entries(await api.myManuals()).filter(([k, v]) => D.ROLE[k] && /^https:\/\//.test(v))); } catch (e) { if (/NOT_SIGNED_IN|CODE_REQUIRED|JWT/.test(e.message)) throw e; console.error(e.message); return {}; } };

async function enter(m) {
  me = m; demoCode = false; const via = portal(); filt = { ...f0 }; reveal = false;
  try { [manuals, settings] = await Promise.all([loadManuals(), isHosp() ? api.getSettings() : {}]); } catch (e) { return onError(e); }
  resetIdle();
  if (!path.startsWith('/') || path.startsWith('/login') || path === '/demo' || api.demo) setUrl('/', true);
  route();
  if (via && via !== me.role) toast(`บัญชีนี้มีบทบาท ${D.ROLE[me.role]} ระบบเปิดหน้าตามสิทธิ์จริงให้แล้ว`);
}

/* ======================= โครงหน้า ======================= */
const NAV = () => [
  isHosp() && ['/', 'home', 'ภาพรวม'], isHosp() && ['/cases', 'list', 'ทะเบียนเคส'], isHosp() && ['/follow', 'follow', 'งานติดตาม'], isHosp() && ['/reports', 'file', 'รายงาน'],
  ['region', 'central'].includes(me.role) && ['/', 'map', me.role === 'central' ? 'ภาพรวม 12 เขต' : 'ภาพรวมเขต'], me.role === 'central' && ['/hospitals', 'building', 'โรงพยาบาล'], me.role === 'sysadmin' && ['/', 'home', 'ภาพรวมระบบ'], me.role === 'sysadmin' && ['/system', 'gear', 'ตั้งค่าระบบ'], !isHosp() && ['/reports', 'file', 'รายงาน'],
  isAdmin() && ['/settings', 'gear', 'ตั้งค่า'], ['hospital_admin', 'sysadmin'].includes(me.role) && ['/users', 'users', 'ผู้ใช้งาน'], ['hospital_admin', 'sysadmin'].includes(me.role) && ['/audit', 'shield', 'บันทึกการเข้าถึง'],
  Object.keys(manuals).length > 0 && ['/manual', 'book', 'คู่มือ']
].filter(Boolean);
const scopeName = () => (me.hospital_code ? D.hospName(me.hospital_code) : me.role === 'region' ? `เขตสุขภาพที่ ${me.region}` : 'ส่วนกลาง');

function page(title, body, { actions = '', sub = '' } = {}) {
  const cur = '/' + (path.slice(1).split('/')[0] || ''), at = p => p === cur || (p === '/cases' && ['/case', '/new', '/edit'].includes(cur)) || (p === '/settings' && cur === '/import');
  mount(app, h`${api.demo && h`<div class="demo-bar">โหมดสาธิต ตัวเลขและรายชื่อทั้งหมดเป็นข้อมูลสมมติ <b>ห้ามกรอกข้อมูลผู้ป่วยจริง</b>${live && h` <button class="btn link" data-act="demo-off">ออกจากโหมดสาธิต</button>`}</div>`}
  <div class="shell"><aside><a class="brand" href="#/"><img src="assets/logo.png" width="76" height="76" alt=""><span><b>D-Discharge</b><small>ผู้ป่วยจำหน่ายยาก</small></span></a>
    <nav aria-label="เมนูหลัก">${NAV().map(([p, i, t]) => h`<a href="#${p}" ${at(p) ? h`aria-current="page"` : ''}>${icon(i)}<span>${t}</span></a>`)}</nav>
    <div class="who"><b>${me.full_name || me.email}</b><small>${D.ROLE[me.role]}</small><small>${scopeName()}</small><button class="btn ghost sm" data-act="logout">${icon('out')}ออกจากระบบ</button></div></aside>
  <main id="main" tabindex="-1"><header class="head"><div><h1>${title}</h1>${sub && h`<p class="muted">${sub}</p>`}</div><div class="head-act">${actions}</div></header>${body}
  <footer>คณะกรรมการพัฒนาระบบบริการสังคมสงเคราะห์และสวัสดิการสังคม</footer></main></div>`);
  document.title = `${title} · D-Discharge`;
}
const newBtn = () => canEdit() && h`<a class="btn primary" href="#/new">${icon('plus')}บันทึกเคสใหม่</a>`;

async function route() {
  if (!me && path === '/demo' && api === live && authStep === 'login') return enterDemo();
  if (!me) { demoCode = false; if (authStep === 'login') show({ step: 'login' }); return; }
  const my = ++routeNo, [name = '', id, sub] = path.slice(1).split('/');
  const VIEWS = { '': isHosp() ? dashboard : ['region', 'central'].includes(me.role) ? overview : adminHome, cases: isHosp() && register, case: isHosp() && caseView, new: canEdit() && caseForm, edit: canEdit() && caseForm, follow: isHosp() && follow, reports: isHosp() ? reports : me.role === 'sysadmin' ? adminReports : areaReports, settings: isAdmin() && settingsView, import: isAdmin() && importView, hospitals: me.role === 'central' && hospView, system: me.role === 'sysadmin' && systemView, manual: Object.keys(manuals).length > 0 && manualView, users: ['hospital_admin', 'sysadmin'].includes(me.role) && users, audit: ['hospital_admin', 'sysadmin'].includes(me.role) && auditView };
  const fn = VIEWS[name];
  if (!fn) return go('/');
  $$('main .panel').forEach(x => x.classList.add('stale'));
  try { const render = await fn(id && decodeURIComponent(id)); if (my === routeNo) { dirty = false; render(); window.scrollTo(0, 0); $('#main').focus({ preventScroll: true }); if (sub === 'update' && $('#progress')) { $('#progress').scrollIntoView({ block: 'start' }); $('#progress select').focus({ preventScroll: true }); } } } catch (e) { if (my === routeNo) { onError(e); if (/NOT_FOUND/.test(e.message)) go('/cases'); } }
}
window.addEventListener('hashchange', () => { path = fromHash(); route(); });

/* ======================= ชิ้นส่วนที่ใช้ซ้ำ ======================= */
// แถบเวลานอน: เทา = วันรักษา ส้ม = วันที่จำหน่ายได้แล้วแต่ยังอยู่
function strip(c, max) {
  const { treat, excess } = D.stay(c), t = treat || 0, e = excess || 0, m = max || Math.max(1, t + e);
  return h`<div class="strip" role="img" aria-label="รักษา ${t} วัน เกิน ${e} วัน"><i class="treat" data-w="${t / m * 100}"></i><i class="over ${isCrit(c) ? 'crit' : ''}" data-w="${e / m * 100}"></i></div>`;
}
const excessText = c => { const e = D.stay(c).excess; return e === null ? h`<span class="muted">ยังไม่ระบุวัน</span>` : h`<span class="exw"><b class="ex ${isCrit(c) ? 'crit' : ''}">${S.num(e)}</b> วัน</span>`; };
const careText = c => h`<span class="exw"><b class="ex ${careCrit(c) ? 'crit' : ''}">${S.num(D.careDays(c))}</b> วัน</span>`;
const badge = c => h`<span class="badge s-${c.status}">${c.status === 'closed' ? D.OUTCOME[c.outcome] : D.STATUS[c.status]}</span>`;
const bars = (map, labels, onlyTop) => {
  const a = Object.entries(map).sort((x, y) => y[1] - x[1]).slice(0, onlyTop || 99), m = Math.max(1, ...a.map(x => x[1]));
  return a.length ? h`<ul class="bars">${a.map(([k, n]) => h`<li><span>${typeof labels === 'function' ? labels(k) : labels[k] || k}</span><i><u data-w="${n / m * 100}"></u></i><b>${S.num(n)}</b></li>`)}</ul>` : h`<p class="empty">ยังไม่มีข้อมูล</p>`;
};
const pipeline = by => { const m = Math.max(1, ...D.OPEN.map(s => by[s] || 0)); return h`<ol class="pipe">${D.OPEN.map(s => h`<li><b>${S.num(by[s] || 0)}</b><i><u data-h="${(by[s] || 0) / m * 100}"></u></i><span>${D.STATUS[s]}</span></li>`)}</ol>`; };
const legend = h`<p class="legend"><span class="k treat"></span>วันรักษา <span class="k over"></span>วันเกินหลังแพทย์ให้จำหน่ายได้ <span class="k crit"></span>วิกฤต ตั้งแต่ 90 วัน</p>`;
const stats = a => h`<dl class="stats">${a.map(([t, v, u, cls]) => h`<div class="${cls || ''}"><dt>${t}</dt><dd>${v} <small>${u}</small></dd></div>`)}</dl>`;

/* ======================= ภาพรวมโรงพยาบาล ======================= */
async function dashboard() {
  rows = await api.listCases();
  return () => {
    const open = rows.filter(D.isOpen), ex = open.map(c => D.stay(c).excess).filter(x => x !== null), sum = ex.reduce((a, b) => a + b, 0), crit = open.filter(isCrit), fy = D.fiscalYear(D.today());
    const top = [...open].sort((a, b) => (D.stay(b).excess ?? -1) - (D.stay(a).excess ?? -1)).slice(0, 6), max = Math.max(1, ...top.map(c => { const s = D.stay(c); return (s.treat || 0) + (s.excess || 0); }));
    const care = rows.filter(c => c.status === 'agency_care' && c.handoff_status !== 'confirmed'), months = [...Array(6)].map((_, i) => { const d = new Date(D.today().slice(0, 8) + '01'); d.setUTCMonth(d.getUTCMonth() - 5 + i); return d.toISOString().slice(0, 7); });
    const mv = months.map(m => [m, rows.filter(c => (c.med_ready_date || '').startsWith(m)).length, rows.filter(c => (c.left_date || '').startsWith(m)).length]), mm = Math.max(1, ...mv.flatMap(x => [x[1], x[2]]));
    const closed = rows.filter(c => c.status === 'closed' && D.fiscalYear(c.closed_date) === fy);
    page('ภาพรวม', rows.length ? h`
    <section class="panel lead"><div class="big"><p>วันนอนเกินสะสมของผู้ป่วยที่ยังอยู่ในโรงพยาบาล</p><strong>${S.num(sum)}</strong><span>วันนอน จากผู้ป่วย ${S.num(open.length)} ราย ที่แพทย์ให้จำหน่ายได้แล้ว</span></div>
      ${stats([['เฉลี่ยต่อราย', S.num(ex.length ? Math.round(sum / ex.length) : 0), 'วัน'], [`วิกฤต เกินตั้งแต่ ${critical()} วัน`, S.num(crit.length), 'ราย', 'hot'], [`ฝากหน่วยงานตั้งแต่ ${critical()} วัน`, `${S.num(care.filter(careCrit).length)}`, `จากที่รอส่งตัวจริง ${S.num(care.length)} ราย`, care.some(careCrit) ? 'hot' : ''], [`ปิดเคสปีงบ ${fy}`, S.num(closed.length), 'ราย']])}</section>
    <div class="cols"><section class="panel"><h2>อยู่นานที่สุด ควรจัดการก่อน</h2>${legend}<ul class="longest">${top.map(c => h`<li class="${isCrit(c) ? 'is-crit' : ''}"><a href="#/case/${c.id}"><span class="nm"><b>${c.name} <small>HN ${c.hn}</small></b><small>${c.ward} · ${D.reasonText(c)}</small></span>${strip(c, max)}<span class="rt">${excessText(c)}</span></a></li>`)}</ul><a class="more" href="#/cases">ดูทะเบียนทั้งหมด</a></section>
      <div class="stack"><section class="panel"><h2>เคสที่กำลังดำเนินการ อยู่ขั้นไหน</h2>${pipeline(D.count(open, 'status'))}</section>
      <section class="panel"><h2>เคสใหม่เทียบกับออกจาก รพ. 6 เดือน</h2><ol class="months">${mv.map(([m, a, b]) => h`<li><div><i class="a" data-h="${a / mm * 100}"></i><i class="b" data-h="${b / mm * 100}"></i></div><span>${D.thMonth(m)}</span><small>${a} / ${b}</small></li>`)}</ol><p class="legend"><span class="k new"></span>แพทย์ให้จำหน่ายได้ <span class="k gone"></span>ออกจาก รพ.</p></section></div></div>
    <div class="cols three"><section class="panel"><h2>สาเหตุที่จำหน่ายไม่ได้</h2>${bars(D.count(open, c => c.reason || 'unknown'), D.REASON)}</section>
      <section class="panel"><h2>5 อันดับโรค (ICD-10)</h2>${bars(D.count(open.filter(c => c.icd10), c => c.icd10.slice(0, 3)), k => `${k} ${D.icdName(k)}`, 5)}</section>
      <section class="panel"><h2>ผลการจำหน่าย ปีงบประมาณ ${fy}</h2>${bars(D.count(closed, 'outcome'), D.OUTCOME)}</section></div>`
      : h`<section class="panel empty-state"><h2>ยังไม่มีเคสในระบบ</h2><p>เริ่มจากบันทึกเคสใหม่ หรือนำเข้าข้อมูลจาก Google Sheets เดิม</p><div class="actions left">${newBtn()}${isAdmin() && h`<a class="btn ghost" href="#/import">${icon('upload')}นำเข้าข้อมูลเดิม</a>`}</div></section>`, { actions: newBtn(), sub: `${scopeName()} · ข้อมูล ณ ${D.thDate(D.today())}` });
  };
}

/* ======================= ทะเบียนเคส ======================= */
async function register() {
  rows = await api.listCases({ q: filt.q, reveal });
  return () => {
    page('ทะเบียนเคส', h`<section class="panel"><div class="filters">
      <label class="grow">ค้นหา<input id="q" type="search" value="${filt.q}" placeholder="HN, AN, ชื่อ, ICD-10 หรือเลขที่หนังสือ" autocomplete="off"></label>
      <label>แสดง<select data-filt="scope">${opts({ open: 'ยังอยู่ใน รพ.', out: 'ฝากหน่วยงาน', closed: 'ปิดเคสแล้ว', all: 'ทั้งหมด' }, filt.scope)}</select></label>
      <label>สถานะ<select data-filt="status">${opts(D.STATUS, filt.status, 'ทุกสถานะ')}</select></label>
      <label>หอผู้ป่วย<select data-filt="ward">${optList(uniq(rows, 'ward'), filt.ward, 'ทุกหอ')}</select></label>
      <label>สาเหตุ<select data-filt="reason">${opts(D.REASON, filt.reason, 'ทุกสาเหตุ')}</select></label>
      <label>ผู้รับผิดชอบ<select data-filt="worker">${optList(uniq(rows, 'worker'), filt.worker, 'ทุกคน')}</select></label>
      <label>ปีงบประมาณ<select data-filt="fy">${optList([...new Set(rows.map(c => D.fiscalYear(c.admit_date || c.med_ready_date)).filter(Boolean))].sort().reverse().map(String), filt.fy, 'ทุกปี')}</select></label>
      <label>เรียงตาม<select data-filt="sort">${opts({ excess: 'วันเกินมากสุด', recent: 'บันทึกล่าสุด', idle: 'ไม่มีความเคลื่อนไหวนานสุด' }, filt.sort)}</select></label></div>
      <div id="list"></div></section>`, { actions: h`<button class="btn ghost" data-act="reveal" aria-pressed="${String(reveal)}">${icon('eye')}${reveal ? 'ซ่อนชื่อและ HN' : 'แสดงชื่อเต็ม'}</button>${newBtn()}`, sub: `${scopeName()}${canEdit() ? ' · กด อัปเดต เพื่อบันทึกความคืบหน้าหรือเปลี่ยนสถานะ กด แก้ไข เพื่อแก้ข้อมูลผู้ป่วย' : ''}` });
    drawList();
  };
}
function drawList() {
  const r = rows.filter(c => (filt.status || filt.scope === 'all' || (filt.scope === 'open' ? D.isOpen(c) : filt.scope === 'out' ? c.status === 'agency_care' : c.status === 'closed')) && (!filt.status || c.status === filt.status) && (!filt.ward || c.ward === filt.ward) && (!filt.reason || (c.reason || 'unknown') === filt.reason) && (!filt.worker || c.worker === filt.worker) && (!filt.fy || String(D.fiscalYear(c.admit_date || c.med_ready_date)) === filt.fy));
  r.sort(filt.sort === 'excess' ? (a, b) => (D.stay(b).excess ?? -1) - (D.stay(a).excess ?? -1) : filt.sort === 'idle' ? (a, b) => String(a.last_activity).localeCompare(String(b.last_activity)) : (a, b) => b.case_no - a.case_no);
  const max = Math.max(1, ...r.map(c => { const s = D.stay(c); return (s.treat || 0) + (s.excess || 0); }));
  mount($('#list'), h`<div class="listbar"><p>พบ ${S.num(r.length)} ราย</p>${legend}</div>${r.length ? h`<div class="tablewrap"><table class="reg"><thead><tr><th>ผู้ป่วย</th><th>หอผู้ป่วย / โรค</th><th class="w-strip">เวลาในโรงพยาบาล</th><th>วันเกิน</th><th>สาเหตุ / ปลายทาง</th><th>หนังสือราชการ</th><th>สถานะ</th><th class="c-act">จัดการ</th></tr></thead><tbody>
    ${r.map(c => h`<tr class="${anyCrit(c) ? 'is-crit' : ''}" data-href="/case/${c.id}"><td data-l="ผู้ป่วย"><a href="#/case/${c.id}"><b>${c.name}</b></a><small class="nw">HN ${c.hn}</small>${c.an && h`<small class="nw">AN ${c.an}</small>`}${c.readmit && h`<span class="tag">แอดมิทซ้ำ</span>`}</td>
      <td data-l="หอ / โรค">${c.ward || '–'}<small>${c.icd10 ? `${c.icd10} ${D.icdName(c.icd10)}` : 'ยังไม่ลงรหัสโรค'}</small></td>
      <td data-l="เวลาใน รพ." class="w-strip">${strip(c, max)}<small>ให้จำหน่ายได้ ${D.thDate(c.med_ready_date)}</small></td><td data-l="วันเกิน" class="n"><div>${excessText(c)}${isCrit(c) && critTag}${c.status === 'agency_care' && h`<small>ฝากมาแล้ว</small>${careText(c)}${careCrit(c) && critTag}`}</div></td>
      <td data-l="สาเหตุ">${D.reasonText(c)}<small>${[c.facility, c.queue_no && `คิวที่ ${c.queue_no}`].filter(Boolean).join(' · ')}</small></td>
      <td data-l="หนังสือ">${c.letter ? h`${c.letter.letter_no || 'ไม่ระบุเลขที่'}<small>${D.LETTER[c.letter.status]}</small>` : h`<span class="muted">ยังไม่ส่ง</span>`}</td><td data-l="สถานะ">${badge(c)}</td><td data-l="จัดการ" class="c-act"><div class="row-act">${canEdit() ? h`<a class="btn primary sm" href="#/case/${c.id}/update" aria-label="อัปเดตความคืบหน้าของ ${c.name}">${icon('follow')}อัปเดต</a><a class="btn ghost sm" href="#/edit/${c.id}" aria-label="แก้ไขข้อมูลของ ${c.name}">${icon('edit')}แก้ไข</a>` : h`<a class="btn ghost sm" href="#/case/${c.id}" aria-label="ดูแฟ้มของ ${c.name}">${icon('eye')}ดูแฟ้ม</a>`}</div></td></tr>`)}</tbody></table></div>` : h`<p class="empty">ไม่พบเคสตามเงื่อนไขนี้ <button class="btn link" data-act="clear">ล้างตัวกรอง</button></p>`}`);
}

/* ======================= แฟ้มเคส ======================= */
let cur = null;
async function caseView(id) {
  cur = await api.openCase(id); const c = cur; letters = [];
  const KIND = { create: 'เปิดเคส', note: 'ความคืบหน้า', status: 'เปลี่ยนสถานะ', edit: 'แก้ไขข้อมูล', letter: 'หนังสือราชการ', handoff: 'ฝากหน่วยงาน', close: 'ปิดเคส', reopen: 'เปิดเคสอีกครั้ง', import: 'นำเข้าจากระบบเดิม' };
  const item = (t, v) => h`<div><dt>${t}</dt><dd>${v || h`<span class="muted">–</span>`}</dd></div>`, s = D.stay(c);
  return () => page(c.name, h`
    <section class="panel stay"><div class="stay-top"><div>${badge(c)} ${anyCrit(c) && critTag}<p class="ids">HN <b>${c.hn}</b> · AN <b>${c.an || '–'}</b> · เคส ${c.case_no}</p></div><p class="stay-n">${excessText(c)}<small>${D.isOpen(c) ? 'เกินมาแล้ว' : 'เกินรวม'}</small></p></div>
      ${strip(c)}<ol class="stay-dates"><li data-w="${Math.min(62, Math.max(24, (s.treat || 0) / Math.max(1, (s.treat || 0) + (s.excess || 0)) * 100))}"><b>${D.thDate(c.admit_date)}</b>รับไว้ใน รพ.${s.treat !== null && h`<small>รักษา ${s.treat} วัน</small>`}</li><li><b>${D.thDate(c.med_ready_date)}</b>แพทย์ให้จำหน่ายได้</li><li><b>${c.left_date ? D.thDate(c.left_date) : 'วันนี้'}</b>${c.left_date ? 'ออกจาก รพ.' : 'ยังอยู่ใน รพ.'}</li></ol></section>
    <div class="cols case"><div>
      <section class="panel"><h2>ข้อมูลผู้ป่วย</h2><dl class="info">${item('อายุ / เพศ', [c.age !== null && c.age !== '' && c.age !== undefined && `${c.age} ปี`, D.SEX[c.sex]].filter(Boolean).join(' · '))}${item('หอผู้ป่วย', c.ward)}${item('ICD-10', c.icd10 && `${c.icd10} ${D.icdName(c.icd10)}`)}${item('สิทธิการรักษา', c.coverage)}${item('สาเหตุที่จำหน่ายไม่ได้', D.reasonText(c))}${item('หน่วยงานที่ประสาน', c.target_agency)}${item('สถานสงเคราะห์ที่รอเข้า', c.facility)}${item('ลำดับคิว', c.queue_no)}${item('ผู้รับผิดชอบ', c.worker)}
        ${c.handoff_agency && h`${item('ฝากหน่วยงาน', c.handoff_agency)}${item('สถานะส่งตัวจริง', D.HANDOFF[c.handoff_status])}${c.status === 'agency_care' && item('ฝากมาแล้ว', h`${careText(c)} ${careCrit(c) && critTag}`)}`}${c.status === 'closed' && h`${item('ผลการจำหน่าย', D.OUTCOME[c.outcome])}${item('วันที่ปิดเคส', D.thDate(c.closed_date))}${item('รายละเอียดการจำหน่าย', c.outcome_detail)}`}</dl><h3>การประเมินทางสังคม</h3><p class="pre">${c.detail || 'ยังไม่มีบันทึก'}</p></section>
      <section class="panel"><div class="listbar"><h2>หนังสือราชการ <span class="muted">${c.letters.length} ฉบับ</span></h2>${canEdit() && h`<button class="btn ghost sm" data-act="jump-letter">${icon('plus')}เพิ่มหนังสือ</button>`}</div>${c.letters.length ? h`<ul class="letters">${c.letters.map(l => h`<li><b>${l.letter_no || 'ไม่ระบุเลขที่'}</b><span>${l.agency}</span><small>ลงวันที่ ${D.thDate(l.letter_date)}</small><span class="badge l-${l.status}">${D.LETTER[l.status]}</span></li>`)}</ul>` : h`<p class="empty">ยังไม่มีหนังสือราชการ</p>`}</section></div>
    <div>${canEdit() && h`<section class="panel" id="progress"><h2>บันทึกความคืบหน้า</h2>${progressForm(c)}</section>`}
      <section class="panel"><h2>ประวัติการดำเนินงาน</h2><ol class="timeline">${c.events.map(e => h`<li class="k-${e.kind}"><p><b>${KIND[e.kind]}</b> <time>${D.thDate(e.event_date)}</time></p>${e.note && h`<p class="pre">${e.note}</p>`}${Object.entries(e.changes || {}).map(([f, v]) => h`<p class="chg">${D.FIELD[f] || f}${v.length ? h`: ${v[0] ? h`<del>${D.valueText(f, v[0])}</del> เป็น ` : ''}<ins>${D.valueText(f, v[1])}</ins>` : ' ถูกแก้ไข'}</p>`)}<small>${e.actor_name}</small></li>`)}</ol></section></div></div>`,
  { actions: h`<a class="btn ghost" href="#/cases">${icon('back')}ทะเบียน</a>${canEdit() && h`<a class="btn ghost" href="#/edit/${c.id}">แก้ไขข้อมูล</a>`}${isAdmin() && h`<button class="btn ghost bad" data-act="delete">ลบเคส</button>`}`, sub: scopeName() });
}
const progressForm = c => h`<form data-form="progress" class="fields one"><label>สถานะ<select name="status" data-status>${opts(D.STATUS, c.status)}</select></label><label>วันที่<input name="date" type="date" value="${D.today()}" max="${D.today()}" required><small class="be"></small></label>
  <div class="cond" data-for="awaiting ready"><label>ลำดับคิว<input name="queue_no" value="${c.queue_no}" placeholder="เช่น 174"></label></div>
  <div class="cond" data-for="agency_care"><label>หน่วยงานที่รับฝาก<input name="handoff_agency" list="dl-agencies" value="${c.handoff_agency}"></label><label>สถานะส่งตัวจริง<select name="handoff_status">${opts(D.HANDOFF, c.handoff_status || 'pending')}</select></label><p class="hint">วันเกินหยุดนับตามวันที่ด้านบน ระบบยังติดตามต่อจนส่งตัวจริงสำเร็จ</p></div>
  <div class="cond" data-for="closed"><label>ผลการจำหน่าย<select name="outcome">${opts(D.OUTCOME, c.outcome, 'เลือกผลการจำหน่าย')}</select></label></div>
  <label>รายละเอียด<textarea name="note" rows="3" placeholder="เช่น โทรสอบถามหน่วยงาน ได้คิวที่ 174 ขณะนี้เรียกถึงคิว 158"></textarea></label>
  <div class="sub"><h3>หนังสือราชการ</h3>${c.letters.length ? h`<ul class="lstat">${c.letters.map(l => h`<li><span><b>${l.letter_no || 'ไม่ระบุเลขที่'}</b><small>${l.agency}</small></span><label><span class="sr">สถานะหนังสือ ${l.letter_no}</span><select data-lid="${l.id}">${opts(D.LETTER, l.status)}</select></label></li>`)}</ul>` : ''}<div id="letters"></div><button type="button" class="btn ghost" data-act="add-letter">${icon('plus')}เพิ่มหนังสือฉบับใหม่</button></div><p class="alert" role="alert" hidden></p><button class="btn primary">บันทึกความคืบหน้า</button>${datalist('agencies')}</form>`;
const datalist = k => h`<datalist id="dl-${k}">${(settings[k] || []).map(x => h`<option value="${x}"></option>`)}</datalist>`;
function syncStatus(form) { const s = $('[data-status]', form); if (s) $$('.cond', form).forEach(x => { const on = x.dataset.for.split(' ').includes(s.value); x.hidden = !on; $$('input,select', x).forEach(i => { i.disabled = !on; }); }); }
function syncDates(root) { $$('input[type=date]', root).forEach(i => { const b = i.parentElement.querySelector('.be'); if (b) b.textContent = i.value ? 'ตรงกับ ' + D.thDate(i.value) : ''; }); }

/* ======================= ฟอร์มเคส ======================= */
let letters = [], dirty = false;
async function caseForm(id) {
  const c = id ? await api.openCase(id) : { letters: [], status: 'new' }; cur = c; letters = c.letters.map(l => ({ ...l })); 
  const req = h`<em aria-hidden="true">*</em>`, inp = (n, t, a = '', r = false, hint = '') => h`<label>${t} ${r && req}<input name="${n}" value="${c[n] ?? ''}" ${a} ${r ? h`required` : ''}>${hint && h`<small>${hint}</small>`}</label>`;
  const date = (n, t, hint) => h`<label>${t} ${req}<input name="${n}" type="date" value="${c[n] ?? ''}" max="${D.today()}" required><small class="be"></small><small>${hint}</small></label>`;
  return () => {
    page(id ? 'แก้ไขข้อมูลเคส' : 'บันทึกเคสใหม่', h`<form data-form="case" class="caseform" novalidate>${api.demo && h`<p class="mode demo">โหมดสาธิต เคสนี้จะไม่ถูกบันทึกลงฐานข้อมูล และหายเมื่อรีเฟรช</p>`}<div class="alert summary" role="alert" tabindex="-1" hidden></div>
    <fieldset class="panel"><legend>ผู้ป่วย</legend><div class="fields">${inp('hn', 'HN', h`autocomplete="off" inputmode="numeric"`, true)}${inp('an', 'AN', h`autocomplete="off"`)}${inp('name', 'ชื่อ-สกุล', h`autocomplete="off"`, true)}${inp('age', 'อายุ (ปี)', h`type="number" min="0" max="130"`)}<label>เพศ<select name="sex">${opts(D.SEX, c.sex, 'เลือก')}</select></label><label>สิทธิการรักษา<select name="coverage">${optList(D.COVERAGE, c.coverage, 'เลือก')}</select></label></div></fieldset>
    <fieldset class="panel"><legend>การรักษา</legend><div class="fields">${inp('ward', 'หอผู้ป่วย', h`list="dl-wards"`, true)}${inp('icd10', 'โรคหลัก (ICD-10)', h`list="dl-icd" placeholder="เช่น I63"`)}${date('admit_date', 'วันที่รับไว้ใน รพ.', '')}${date('med_ready_date', 'วันที่แพทย์ให้จำหน่ายได้', 'ใช้เริ่มนับวันเกิน')}</div></fieldset>
    <fieldset class="panel"><legend>ปัญหาและแผนการจำหน่าย</legend><div class="fields"><label>สาเหตุหลักที่จำหน่ายไม่ได้ ${req}<select name="reason" data-reason required>${opts(Object.fromEntries(Object.entries(D.REASON).filter(x => x[0] !== 'unknown')), c.reason, 'เลือกสาเหตุ')}</select></label><label data-other>ระบุสาเหตุ<input name="reason_other" value="${c.reason_other || ''}"></label>
      ${inp('target_agency', 'หน่วยงานที่ประสาน', h`list="dl-agencies"`)}${inp('facility', 'สถานสงเคราะห์ที่รอเข้า', h`list="dl-facilities"`)}${inp('queue_no', 'ลำดับคิว')}${inp('worker', 'นักสังคมสงเคราะห์ผู้รับผิดชอบ', h`list="dl-workers"`)}<label class="full">การประเมินทางสังคม / รายละเอียด<textarea name="detail" rows="4" placeholder="ครอบครัว ผู้ดูแล ที่อยู่อาศัย ความสามารถในการช่วยเหลือตนเอง">${c.detail || ''}</textarea></label></div></fieldset>
    <fieldset class="panel"><legend>หนังสือราชการ</legend><div id="letters"></div><button type="button" class="btn ghost" data-act="add-letter">${icon('plus')}เพิ่มหนังสือ</button></fieldset>
    ${['wards', 'agencies', 'facilities', 'workers'].map(datalist)}<datalist id="dl-icd">${D.ICD10.map(([k, t]) => h`<option value="${k}">${t}</option>`)}</datalist>
    <div class="savebar"><a class="btn ghost" href="#${id ? '/case/' + id : '/cases'}">ยกเลิก</a><button class="btn primary">${id ? 'บันทึกการแก้ไข' : 'บันทึกเคส'}</button></div></form>`, { sub: 'ช่องที่มี * จำเป็นต้องกรอก' });
    dirty = false; drawLetters(); syncOther(); syncDates(app);
  };
}
const syncOther = () => { const r = $('[data-reason]'), o = $('[data-other]'); if (r && o) o.hidden = r.value !== 'other'; };
function drawLetters() {
  mount($('#letters'), letters.length ? h`${letters.map((l, i) => h`<div class="letter-row" data-i="${i}"><label>เลขที่หนังสือ<input data-k="letter_no" value="${l.letter_no}" placeholder="นฐ 0033/1234"></label><label>ลงวันที่<input data-k="letter_date" type="date" value="${l.letter_date || ''}" max="${D.today()}"><small class="be"></small></label><label>ส่งถึงหน่วยงาน<input data-k="agency" value="${l.agency}" list="dl-agencies"></label><label>สถานะ<select data-k="status">${opts(D.LETTER, l.status)}</select></label><button type="button" class="btn ghost icon-only" data-act="del-letter" aria-label="ลบหนังสือฉบับที่ ${i + 1}">${icon('x')}</button></div>`)}` : $('[data-form=case]') ? h`<p class="empty">ยังไม่มีหนังสือ เพิ่มได้หลายฉบับ แยกตามหน่วยงานปลายทาง</p>` : '');
  syncDates($('#letters'));
}
function validate(form) {
  const d = Object.fromEntries(new FormData(form)), e = [], L = { hn: 'กรอก HN', name: 'กรอกชื่อ-สกุล', ward: 'กรอกหอผู้ป่วย', admit_date: 'ระบุวันที่รับไว้ใน รพ.', med_ready_date: 'ระบุวันที่แพทย์ให้จำหน่ายได้', reason: 'เลือกสาเหตุที่จำหน่ายไม่ได้' };
  Object.entries(L).forEach(([k, t]) => { if (!d[k].trim()) e.push([k, t]); });
  ['admit_date', 'med_ready_date'].forEach(k => { if (d[k] > D.today()) e.push([k, 'วันที่ต้องไม่เกินวันนี้']); });
  if (d.admit_date && d.med_ready_date && d.med_ready_date < d.admit_date) e.push(['med_ready_date', 'วันที่แพทย์ให้จำหน่ายได้ต้องไม่ก่อนวันที่รับไว้']);
  if (d.age && !(Number(d.age) >= 0 && Number(d.age) <= 130)) e.push(['age', 'อายุต้องอยู่ระหว่าง 0 ถึง 130 ปี']);
  if (d.reason === 'other' && !d.reason_other.trim()) e.push(['reason_other', 'ระบุสาเหตุอื่น']);
  $$('.err', form).forEach(x => x.remove()); $$('[aria-invalid]', form).forEach(x => { x.removeAttribute('aria-invalid'); x.removeAttribute('aria-describedby'); });
  e.forEach(([k, t]) => { const i = form.elements[k]; if (i.getAttribute('aria-invalid')) return; i.id = 'f-' + k; i.setAttribute('aria-invalid', 'true'); i.setAttribute('aria-describedby', 'e-' + k); const s = document.createElement('small'); s.className = 'err'; s.id = 'e-' + k; s.textContent = t; i.after(s); });
  const b = $('.summary', form); b.hidden = !e.length;
  if (e.length) { mount(b, h`<b>ยังบันทึกไม่ได้ กรุณาแก้ ${e.length} จุด</b><ul>${e.map(([k, t]) => h`<li><button type="button" class="btn link" data-act="focus" data-id="f-${k}">${t}</button></li>`)}</ul>`); b.focus(); }
  return e.length ? null : d;
}

/* ======================= งานติดตาม ======================= */
async function follow() {
  rows = await api.listCases();
  return () => {
    const t = D.today(), ago = d => D.days(d, t);
    const inCrit = rows.filter(isCrit), outCrit = rows.filter(careCrit), dayOf = (k, c) => (k === 'care' ? D.careDays(c) : D.stay(c).excess || 0);
    const G = [
      [`วิกฤต อยู่ใน รพ. เกินตั้งแต่ ${critical()} วัน`, inCrit, c => h`${D.reasonText(c)}<small>${[D.STATUS[c.status], c.letter && c.letter.letter_no].filter(Boolean).join(' · ')}</small>`],
      ['หนังสือส่งแล้วเกิน 14 วัน ยังไม่ตอบรับ', rows.filter(c => D.isOpen(c) && c.letter && c.letter.status === 'sent' && c.letter.letter_date && ago(c.letter.letter_date) > 14), c => h`${c.letter.agency}<small>${c.letter.letter_no} ส่งมาแล้ว ${ago(c.letter.letter_date)} วัน</small>`],
      ['หน่วยงานปฏิเสธหรือเตียงเต็ม ต้องหาปลายทางใหม่', rows.filter(c => D.isOpen(c) && c.letter && c.letter.status === 'refused'), c => h`${c.letter.agency}<small>${c.letter.letter_no}</small>`],
      ['ฝากหน่วยงานอื่น ยังไม่ได้ส่งตัวจริง', rows.filter(c => c.status === 'agency_care' && c.handoff_status !== 'confirmed'), c => h`${c.handoff_agency}<small>${D.HANDOFF[c.handoff_status]} ${c.letter && c.letter.letter_no ? `· ${c.letter.letter_no}` : ''}</small>`, 'care'],
      ['ไม่มีความเคลื่อนไหวเกิน 14 วัน', rows.filter(c => D.isOpen(c) && c.last_activity && ago(c.last_activity) > 14), c => h`${D.STATUS[c.status]}<small>บันทึกล่าสุด ${D.thDate(c.last_activity)}</small>`],
      ['ข้อมูลยังไม่ครบ', rows.filter(c => D.isOpen(c) && (!c.med_ready_date || !c.icd10 || !c.reason || !c.worker)), c => h`${[!c.med_ready_date && 'วันที่ให้จำหน่ายได้', !c.icd10 && 'ICD-10', !c.reason && 'สาเหตุ', !c.worker && 'ผู้รับผิดชอบ'].filter(Boolean).join(', ')}`]
    ];
    page('งานติดตาม', h`<section class="panel crit-sum ${inCrit.length + outCrit.length ? 'on' : ''}">${icon('alert')}<div><h2>เคสวิกฤต ตั้งแต่ ${critical()} วันขึ้นไป</h2><p>แถบสีแดงคือเคสวิกฤต ควรดำเนินการก่อน</p></div><dl><div><dt>อยู่ใน รพ.</dt><dd>${inCrit.length} <small>ราย</small></dd></div><div><dt>ฝากหน่วยงาน นับจากวันที่ฝาก</dt><dd>${outCrit.length} <small>ราย</small></dd></div></dl></section>
    ${G.map(([t2, r, fn, k]) => h`<section class="panel"><h2>${t2} <span class="count ${r.length ? '' : 'zero'}">${r.length}</span></h2>${r.length ? h`<ul class="tasks">${[...r].sort((a, b) => dayOf(k, b) - dayOf(k, a)).map(c => h`<li class="${anyCrit(c) ? 'is-crit' : ''}"><a href="#/case/${c.id}${canEdit() ? '/update' : ''}"><span class="nm"><b>${c.name} <small>HN ${c.hn}</small></b><small>${c.ward} · ${c.worker || 'ยังไม่มีผู้รับผิดชอบ'}</small></span><span>${fn(c)}</span><span class="rt">${k === 'care' ? h`<small>ฝากมาแล้ว</small>${careText(c)}` : h`<small>เกินมาแล้ว</small>${excessText(c)}`}${anyCrit(c) && critTag}</span></a></li>`)}</ul>` : h`<p class="empty">ไม่มีรายการค้าง</p>`}</section>`)}`, { sub: `${scopeName()} · หนึ่งเคสอาจอยู่ได้หลายหัวข้อ` });
  };
}

/* ======================= รายงานทุกระดับ ======================= */
const FY = String(D.fiscalYear(D.today()));
let rep = {}, full = null, repData = null, repKey = '', shown = null;
const kinds = K => h`<div class="kinds" role="radiogroup" aria-label="ประเภทรายงาน">${Object.entries(K).map(([k, [t, d]]) => h`<button type="button" role="radio" aria-checked="${String(rep.kind === k)}" data-act="rep-kind" data-kind="${k}"><b>${t}</b><small>${d}</small></button>`)}</div>`;
const sel = (k, t, o) => h`<label>${t}<select data-rep="${k}">${o}</select></label>`;
const years = a => optList([...new Set([FY, String(FY - 1), String(FY - 2), ...a])].sort().reverse(), rep.fy, 'ทุกปี');
const periodSel = a => [sel('fy', 'ปีงบประมาณ', years(a)), rep.fy ? sel('period', 'ช่วงเวลา', Object.entries(R.PERIOD).map(([k, t]) => h`<option value="${k}" ${k === rep.period ? h`selected` : ''}>${t}</option>`)) : '', sel('basis', 'นับตาม', opts(R.BASIS, rep.basis))];
const regionSel = () => sel('region', 'เขต', opts(Object.fromEntries([...Array(12)].map((_, i) => [i + 1, `เขต ${i + 1}`])), rep.region, 'ทุกเขต'));
const repHead = t => h`<div class="rep-head"><div><h2>${t.title}</h2><p>${t.sub}</p>${t.note && h`<p>${t.note}</p>`}${api.demo && h`<p class="demo-note">ข้อมูลสมมติจากโหมดสาธิต ไม่ใช่ข้อมูลจริงของโรงพยาบาลใด</p>`}<p class="print-only">พิมพ์โดย ${me.email} เมื่อ ${D.thDateTime(new Date().toISOString())}</p></div><div class="actions noprint">${(!cfg.preview || window.DTRACK_SAVE) && h`<button class="btn ghost" data-act="rep-csv">${icon('download')}ดาวน์โหลด CSV</button>`}${cfg.preview ? h`<p class="hint">ลิงก์ตัวอย่างนี้พิมพ์ไม่ได้ ระบบจริงพิมพ์และดาวน์โหลดได้</p>` : h`<button class="btn primary" data-act="print">${icon('print')}พิมพ์ / PDF</button>`}</div></div>`;
function drawResult(t) {
  shown = t;
  mount($('#report'), t.blocks.length ? h`<section class="panel paper ${t.wide ? 'wide' : ''}">${repHead(t)}${t.blocks.map(b => h`<div class="block">${b.h && h`<h3>${b.h}</h3>`}${b.kpis ? h`<dl class="kpis">${b.kpis.map(([k, v, u]) => h`<div><dt>${k}</dt><dd>${typeof v === 'number' ? S.num(v) : v} <small>${u}</small></dd></div>`)}</dl>` : b.rows.length ? reportTable(b) : h`<p class="empty">ไม่มีรายการ</p>`}</div>`)}</section>` : h`<section class="panel"><p class="empty">ไม่มีข้อมูลตามเงื่อนไขนี้ ลองเปลี่ยนช่วงเวลาหรือตัวกรอง</p></section>`);
}
const wide = t => ({ ...t, wide: t.blocks.some(b => b.head && b.head.length > 9) });

async function reports() {
  rows = await api.listCases(); full = null;
  rep = { kind: 'exec', fy: FY, period: '', basis: 'admit', scope: 'all', ward: '', worker: '', dim: 'ward', cols: Object.keys(R.COLS).filter(k => R.COLS[k][2]), ...(rep.level === 'hosp' ? rep : {}), level: 'hosp' };
  return () => { page('รายงาน', h`<div id="rep-ui" class="noprint"></div><div id="report"></div>`, { sub: scopeName() }); drawReport(); };
}
function drawReport() {
  if (me.role === 'sysadmin') return drawAdminReport(); if (!isHosp()) return drawAreaReport();
  const K = Object.fromEntries(Object.entries(R.HOSP_KIND).filter(([k]) => k !== 'named' || isAdmin())), t = R.hospitalReport(rows, rep, critical()), sub = `${scopeName()} · ${R.rangeText(rep.fy, rep.period)} นับตาม${R.BASIS[rep.basis]}${rep.ward ? ' · ' + rep.ward : ''}${rep.worker ? ' · ' + rep.worker : ''} · ข้อมูล ณ ${D.thDate(D.today())}`;
  mount($('#rep-ui'), h`<section class="panel">${kinds(K)}<div class="filters">${periodSel(rows.map(c => D.fiscalYear(c.admit_date || c.med_ready_date)).filter(Boolean).map(String))}${sel('scope', 'ผู้ป่วย', opts({ all: 'ทั้งหมด', open: 'ยังอยู่ใน รพ.', out: 'ฝากหน่วยงาน', closed: 'ปิดเคสแล้ว' }, rep.scope))}${sel('ward', 'หอผู้ป่วย', optList(uniq(rows, 'ward'), rep.ward, 'ทุกหอ'))}${sel('worker', 'ผู้รับผิดชอบ', optList(uniq(rows, 'worker'), rep.worker, 'ทุกคน'))}${rep.kind === 'group' && sel('dim', 'แยกตาม', opts(Object.fromEntries(Object.entries(R.DIM).map(([k, x]) => [k, x[0]])), rep.dim))}</div>
    ${rep.kind === 'named' && h`<fieldset class="cols-pick"><legend>คอลัมน์ที่แสดง (HN และชื่อ-สกุลแสดงเสมอ)</legend>${Object.entries(R.COLS).map(([k, x]) => h`<label class="check"><input type="checkbox" data-col="${k}" ${rep.cols.includes(k) ? h`checked` : ''}>${x[0].replace('#', '')}</label>`)}</fieldset>${!full && h`<div class="actions left"><button class="btn primary" data-act="load-full">เปิดรายชื่อ ${t.rows.length} ราย</button></div>`}<p class="hint">ต้องระบุวัตถุประสงค์ และถูกบันทึกในบันทึกการเข้าถึง</p>`}
    ${!isAdmin() && h`<p class="hint">รายงานที่มีชื่อผู้ป่วยออกได้โดยผู้ดูแลระดับโรงพยาบาล</p>`}</section>`);
  if (rep.kind === 'named') { if (full) drawResult(wide({ ...R.namedReport(full, rep.cols), sub })); else { shown = null; mount($('#report'), ''); } } else drawResult(wide({ ...t, sub }));
}
async function areaReports() {
  rep = { kind: 'exec', fy: FY, period: '', basis: 'admit', region: '', unit: me.role === 'central' ? 'region' : 'hospital', dim: 'reason', ...(rep.level === me.role ? rep : {}), level: me.role }; await loadRep(true);
  return () => { page('รายงาน', h`<div id="rep-ui" class="noprint"></div><div id="report"></div>`, { sub: `${scopeName()} · ข้อมูลไม่ระบุตัวตน` }); drawReport(); };
}
async function loadRep(force) {
  const [a, b] = me.role === 'sysadmin' ? (rep.fy ? R.range(rep.fy, rep.period) : [D.addDays(D.today(), -29), D.today()]) : R.range(rep.fy, rep.period), k = [me.role, a, b, rep.basis].join();
  if (force || k !== repKey) { repData = me.role === 'sysadmin' ? await api.adminReport(a, b) : await api.areaReport(a, b, rep.basis); repKey = k; }
}
function drawAreaReport() {
  const cen = me.role === 'central', U = cen ? R.UNIT : { hospital: R.UNIT.hospital, level: R.UNIT.level }, t = R.areaReport(repData, rep);
  mount($('#rep-ui'), h`<section class="panel">${kinds(R.AREA_KIND)}<div class="filters">${rep.kind !== 'gap' ? periodSel([]) : ''}${cen && regionSel()}${rep.kind === 'dim' && sel('dim', 'แยกตาม', opts(R.AREA_DIM, rep.dim))}${['unit', 'dim'].includes(rep.kind) && sel('unit', 'เปรียบเทียบราย', opts(U, rep.unit))}</div></section>`);
  drawResult(wide({ ...t, sub: `${cen ? (rep.region ? `เขตสุขภาพที่ ${rep.region}` : 'ทุกเขตสุขภาพ') : scopeName()}${rep.kind !== 'gap' ? ` · ${R.rangeText(rep.fy, rep.period)} นับตาม${R.BASIS[rep.basis]}` : ''} · ข้อมูล ณ ${D.thDate(D.today())}` }));
}
async function adminReports() {
  rep = { kind: 'ready', fy: '', period: '', region: '', ...(rep.level === 'sys' ? rep : {}), level: 'sys' }; await loadRep(true);
  return () => { page('รายงาน', h`<div id="rep-ui" class="noprint"></div><div id="report"></div>`, { sub: 'บัญชีและการใช้งานระบบ ไม่มีข้อมูลผู้ป่วย' }); drawReport(); };
}
function drawAdminReport() {
  const timed = ['usage', 'events'].includes(rep.kind), t = R.adminReport(repData, rep);
  mount($('#rep-ui'), h`<section class="panel">${kinds(R.ADMIN_KIND)}<div class="filters">${timed && sel('fy', 'ช่วงข้อมูล', optList([FY, String(FY - 1)], rep.fy, '30 วันล่าสุด'))}${timed && rep.fy && sel('period', 'ช่วงเวลา', Object.entries(R.PERIOD).map(([k, x]) => h`<option value="${k}" ${k === rep.period ? h`selected` : ''}>${x}</option>`))}${regionSel()}</div></section>`);
  drawResult(wide({ ...t, sub: `${rep.region ? `เขตสุขภาพที่ ${rep.region}` : 'ทุกเขต'}${timed ? ` · ${rep.fy ? R.rangeText(rep.fy, rep.period) : '30 วันล่าสุด'}` : ''} · ข้อมูล ณ ${D.thDate(D.today())}` }));
}

/* ======================= ภาพรวมผู้ดูแลระบบกลาง ======================= */
async function adminHome() {
  const d = await api.adminReport(D.addDays(D.today(), -29), D.today());
  return () => {
    const rd = R.readiness(d), n = k => rd.reduce((s, x) => s + x[k], 0), on = d.users.filter(u => u.active), wait = d.users.filter(u => !u.role && !u.active), sleep = d.users.filter(R.dormant), miss = rd.flatMap(x => x.missing);
    const byDay = Object.fromEntries(d.daily.map(x => [x.d, x])), D30 = [...Array(30)].map((_, i) => { const k = D.addDays(D.today(), i - 29); return byDay[k] || { d: k, n: 0, users: 0 }; }), mx = Math.max(1, ...D30.map(x => x.users)), seen = on.filter(u => u.last_seen && D.days(u.last_seen.slice(0, 10), D.today()) <= 30).length;
    page('ภาพรวมระบบ', h`<section class="panel lead"><div class="big calm"><p>โรงพยาบาลที่พร้อมใช้งาน</p><strong>${n('admin')}<em>/${n('n')}</em></strong><span>มีผู้ดูแลระดับโรงพยาบาลแล้ว และเริ่มบันทึกข้อมูลแล้ว ${n('live')} แห่ง</span></div>
      ${stats([['บัญชีที่เปิดใช้งาน', S.num(on.length), 'บัญชี'], ['เข้าใช้ใน 30 วัน', S.num(seen), 'บัญชี'], ['รออนุมัติ', S.num(wait.length), 'บัญชี', wait.length ? 'hot' : ''], ['ไม่ใช้เกิน 90 วัน', S.num(sleep.length), 'บัญชี', sleep.length ? 'hot' : '']])}</section>
    <div class="cols"><section class="panel"><h2>ผู้ใช้งานต่อวัน 30 วันล่าสุด</h2><ol class="days" aria-label="จำนวนผู้ใช้งานรายวัน">${D30.map(x => h`<li title="${D.thDate(x.d)} ผู้ใช้ ${x.users} คน ${x.n} รายการ"><i data-h="${x.users / mx * 100}"></i></li>`)}</ol><div class="axis"><span>${D.thDate(D30[0].d)}</span><span>สูงสุด ${S.num(mx === 1 ? Math.max(...D30.map(x => x.users)) : mx)} คนต่อวัน</span><span>วันนี้</span></div></section>
      <section class="panel"><div class="listbar"><h2>รออนุมัติสิทธิ์ <span class="count ${wait.length ? '' : 'zero'}">${wait.length}</span></h2><a href="#/users">จัดการผู้ใช้</a></div>${wait.length ? h`<ul class="mini">${wait.slice(0, 6).map(u => h`<li><b>${u.full_name || u.email}</b><small>${u.hospital_code ? D.hospName(u.hospital_code) : 'ยังไม่เลือกโรงพยาบาล'} · สร้างเมื่อ ${D.thDate(u.created_at)}</small></li>`)}</ul>` : h`<p class="empty">ไม่มีบัญชีรออนุมัติ</p>`}</section></div>
    <section class="panel"><h2>ความพร้อมรายเขต</h2><p class="legend"><span class="k gone"></span>มีผู้ดูแล <span class="k blue"></span>เริ่มบันทึกแล้ว</p><ul class="ready">${rd.map(x => h`<li><b>เขต ${x.r}</b><div><i><u class="gone" data-w="${x.admin / x.n * 100}"></u></i><i><u class="blue" data-w="${x.live / x.n * 100}"></u></i></div><small>${x.admin} และ ${x.live} จาก ${x.n} แห่ง</small></li>`)}</ul></section>
    <div class="cols"><section class="panel"><div class="listbar"><h2>เหตุการณ์สำคัญล่าสุด</h2><a href="#/audit">ดูบันทึกทั้งหมด</a></div>${d.sensitive.length ? h`<ul class="mini">${d.sensitive.slice(0, 7).map(x => h`<li><b>${R.actionText(x.action)}</b><small>${D.thDateTime(x.at)} · ${x.actor_email}${x.hospital_code ? ' · ' + D.hospName(x.hospital_code) : ''}</small>${R.eventDetail(x.detail || {}) && h`<small>${R.eventDetail(x.detail || {})}</small>`}</li>`)}</ul>` : h`<p class="empty">ยังไม่มีรายการใน 30 วันล่าสุด</p>`}</section>
      <section class="panel"><h2>ยังไม่มีผู้ดูแล <span class="count ${miss.length ? '' : 'zero'}">${miss.length}</span></h2>${miss.length ? h`<ul class="mini">${miss.slice(0, 8).map(x => h`<li><b>${D.hospName(x.code)}</b><small>เขต ${x.region} · ${D.LEVEL[x.level]}</small></li>`)}</ul>${miss.length > 8 && h`<p class="hint">และอีก ${miss.length - 8} แห่ง ดูทั้งหมดในรายงานความพร้อมรายเขต</p>`}` : h`<p class="empty">ครบทุกแห่งแล้ว</p>`}</section></div>`,
    { sub: `ส่วนกลาง · ไม่มีข้อมูลผู้ป่วย · ณ ${D.thDate(D.today())}`, actions: h`<a class="btn ghost" href="#/reports">${icon('file')}ออกรายงาน</a>` });
  };
}

/* ======================= ภาพรวมเขต / ส่วนกลาง ======================= */
let ov = null, selRegion = null, ovSort = 'excess', ovAll = false;
async function overview(code) {
  if (code) { const c = await api.regionCases(code); return () => regionCases(code, c); }
  const fy = D.fiscalYear(D.today()); ov = await api.overview(fy); if (me.role === 'region') selRegion = me.region;
  return () => {
    page(me.role === 'central' ? 'ภาพรวม 12 เขตสุขภาพ' : `ภาพรวมเขตสุขภาพที่ ${me.region}`, h`<div id="ov"></div>`, { actions: h`<a class="btn ghost" href="#/reports">${icon('file')}ออกรายงาน</a>`, sub: `ข้อมูลไม่ระบุตัวตน ณ ${D.thDate(D.today())}` }); drawOverview();
  };
}
function drawOverview() {
  const H = ov.hospitals, sum = (a, k) => a.reduce((s, x) => s + x[k], 0), merge = (a, k) => a.reduce((m, x) => { Object.entries(x[k]).forEach(([p, n]) => { m[p] = (m[p] || 0) + n; }); return m; }, {});
  const V = selRegion ? H.filter(x => x.region === selRegion) : H, open = sum(V, 'open'), fy = D.fiscalYear(D.today());
  const regs = [...Array(12)].map((_, i) => { const a = H.filter(x => x.region === i + 1); return { r: i + 1, n: a.length, live: a.filter(x => x.total).length, open: sum(a, 'open'), excess: sum(a, 'excess'), critical: sum(a, 'critical') }; }), mx = Math.max(1, ...regs.map(x => x.excess));
  const L = [...V].sort((a, b) => (ovSort === 'name' ? a.name.localeCompare(b.name, 'th') : b[ovSort] - a[ovSort])), ml = Math.max(1, ...L.map(x => x.excess));
  mount($('#ov'), h`<section class="panel lead"><div class="big"><p>วันนอนเกินสะสม ${selRegion ? `เขตสุขภาพที่ ${selRegion}` : 'ทุกเขต'}</p><strong>${S.num(sum(V, 'excess'))}</strong><span>วันนอน จากผู้ป่วย ${S.num(open)} ราย ที่ยังอยู่ในโรงพยาบาล</span></div>
    ${stats([['เฉลี่ยต่อราย', S.num(sum(V, 'excess_n') ? Math.round(sum(V, 'excess') / sum(V, 'excess_n')) : 0), 'วัน'], [`วิกฤต เกินตั้งแต่ ${ov.critical_days} วัน`, S.num(sum(V, 'critical')), 'ราย', 'hot'], [`ปิดเคสปีงบ ${fy}`, S.num(sum(V, 'closed_fy')), 'ราย'], ['รพ. ที่บันทึกข้อมูล', `${V.filter(x => x.total).length}/${V.length}`, 'แห่ง']])}</section>
  ${me.role === 'central' && h`<section class="panel"><h2>เทียบรายเขต</h2><p class="hint">เลือกเขตเพื่อดูรายละเอียด เลือกซ้ำเพื่อกลับไปดูทุกเขต</p><ul class="regions">${regs.map(x => h`<li><button data-act="region" data-r="${x.r}" aria-pressed="${String(selRegion === x.r)}"><span class="rn">เขต ${x.r}</span><i><u data-w="${x.excess / mx * 100}"></u></i><b>${S.num(x.excess)} <small>วัน</small></b><small>${x.open} ราย · วิกฤต ${x.critical} · บันทึกแล้ว ${x.live}/${x.n} แห่ง</small></button></li>`)}</ul></section>`}
  <div class="cols"><section class="panel"><h2>สาเหตุที่จำหน่ายไม่ได้</h2>${bars(merge(V, 'reason'), D.REASON)}</section><section class="panel"><h2>เคสที่กำลังดำเนินการ อยู่ขั้นไหน</h2>${pipeline(merge(V, 'status'))}</section></div>
  <section class="panel"><div class="listbar"><h2>รายโรงพยาบาล</h2><label class="inline">เรียงตาม<select data-ovsort>${opts({ excess: 'วันเกินรวม', open: 'จำนวนผู้ป่วย', critical: 'วิกฤต', name: 'ชื่อโรงพยาบาล' }, ovSort)}</select></label></div><div class="tablewrap"><table class="reg hosp"><thead><tr><th>โรงพยาบาล</th><th class="w-strip">วันเกินรวม</th><th class="n">อยู่ใน รพ.</th><th class="n">วิกฤต</th><th class="n">ฝากหน่วยงาน</th><th class="n">เคสใหม่ปีนี้</th><th class="n">ปิดเคสปีนี้</th></tr></thead><tbody>${(ovAll ? L : L.slice(0, 20)).map(x => h`<tr ${x.open ? h`data-href="/${x.code}"` : ''}><td data-l="โรงพยาบาล">${x.open ? h`<a href="#//${x.code}"><b>${x.name}</b></a>` : h`<b>${x.name}</b>`}<small>เขต ${x.region} · ${D.LEVEL[x.level]} · ${x.code}</small></td>
    ${x.total ? h`<td data-l="วันเกินรวม" class="w-strip"><div class="withn"><div class="strip"><i class="over" data-w="${x.excess / ml * 100}"></i></div><b>${S.num(x.excess)}</b></div></td><td data-l="อยู่ใน รพ." class="n">${x.open}</td><td data-l="วิกฤต" class="n">${x.critical}</td><td data-l="ฝากหน่วยงาน" class="n">${x.agency_care}${x.care_critical ? h`<small class="ex-s">วิกฤต ${x.care_critical}</small>` : ''}</td><td data-l="เคสใหม่ปีนี้" class="n">${x.new_fy}</td><td data-l="ปิดเคสปีนี้" class="n">${x.closed_fy}</td>` : h`<td colspan="6" class="muted">ยังไม่เริ่มบันทึกข้อมูล</td>`}</tr>`)}</tbody></table></div>${!ovAll && L.length > 20 && h`<button class="btn ghost" data-act="ov-all">แสดงครบทั้ง ${L.length} แห่ง</button>`}</section>`);
}
function regionCases(code, c) {
  const x = D.hospital(code), m = Math.max(1, ...c.map(r => r.excess || 0));
  page('รพ.' + x.name, h`<section class="panel"><p class="hint">รายการไม่ระบุตัวตน หากต้องประสานรายเคส ให้แจ้งหมายเลขเคสกับโรงพยาบาลโดยตรง</p>${c.length ? h`<div class="tablewrap"><table class="reg"><thead><tr><th>หมายเลขเคส</th><th>ช่วงอายุ</th><th>โรค</th><th>สาเหตุ</th><th>สถานะ</th><th class="w-strip">วันเกิน</th></tr></thead><tbody>${c.map(r => h`<tr><td data-l="เคส"><b>${r.case_no}</b></td><td data-l="ช่วงอายุ">${r.age_band || '–'}</td><td data-l="โรค">${r.icd10 || '–'} <small>${D.icdName(r.icd10)}</small></td><td data-l="สาเหตุ">${D.REASON[r.reason] || 'ยังไม่ระบุ'}</td><td data-l="สถานะ">${badge(r)}</td><td data-l="วันเกิน" class="w-strip"><div class="withn"><div class="strip"><i class="over ${r.excess >= D.CRITICAL ? 'crit' : ''}" data-w="${(r.excess || 0) / m * 100}"></i></div><b>${r.excess ?? '–'}</b></div></td></tr>`)}</tbody></table></div>` : h`<p class="empty">ไม่มีเคสที่ยังอยู่ในโรงพยาบาล</p>`}</section>`, { actions: h`<a class="btn ghost" href="#/">${icon('back')}ภาพรวม</a>`, sub: `เขตสุขภาพที่ ${x.region} · ${D.LEVEL[x.level]}` });
}

/* ======================= ตั้งค่า / นำเข้า / ผู้ใช้ / บันทึก ======================= */
const LISTS = { wards: ['หอผู้ป่วย', 'ward', 'เช่น อายุรกรรมชาย 3'], agencies: ['หน่วยงานที่ประสาน', 'target_agency', 'เช่น พมจ. จังหวัด'], facilities: ['สถานสงเคราะห์ปลายทาง', 'facility', 'เช่น สถานสงเคราะห์คนชรา'], workers: ['นักสังคมสงเคราะห์', 'worker', 'ชื่อ-สกุล'] };
let edit = null, used = {}, tab = 'wards';
async function settingsView() {
  [settings, rows] = await Promise.all([api.getSettings(), api.listCases()]);
  edit = Object.fromEntries(Object.keys(LISTS).map(k => [k, [...(settings[k] || [])]])); used = Object.fromEntries(Object.entries(LISTS).map(([k, x]) => [k, D.count(rows, x[1])]));
  return () => { dirty = false; page('ตั้งค่าโรงพยาบาล', h`<form data-form="settings"><section class="panel"><h2>ตัวเลือกในแบบฟอร์ม</h2><p class="hint">เลือกหมวด แล้วเพิ่ม แก้ไข หรือจัดลำดับทีละรายการ การลบตัวเลือกไม่กระทบเคสที่บันทึกไว้แล้ว</p><div class="tabs" role="tablist" aria-label="หมวดตัวเลือก"></div><div id="optlist" role="tabpanel"></div></section>
    <section class="panel"><h2>เกณฑ์วิกฤต</h2><p><b>ตั้งแต่ ${critical()} วันขึ้นไป</b> ใช้เหมือนกันทุกโรงพยาบาล</p><ul class="plainlist"><li>อยู่ใน รพ. นับจากวันที่แพทย์ให้จำหน่ายได้</li><li>ฝากหน่วยงานอื่น นับจากวันที่ฝาก จนกว่าจะส่งตัวจริงสำเร็จ</li></ul></section><div class="savebar"><button class="btn primary">บันทึกการตั้งค่า</button></div></form>
    <section class="panel"><h2>ย้ายข้อมูลจากระบบเดิม</h2><p>กรอกข้อมูลเดิมลงในไฟล์ template หรือใช้ไฟล์จาก Google Sheets ของระบบเดิมได้เลย</p><div class="actions left">${templateBtn}<a class="btn ghost" href="#/import">${icon('upload')}นำเข้าข้อมูลเดิม</a></div></section>`, { sub: scopeName() }); drawOpts(); };
}
function drawOpts() {
  const a = edit[tab], [t, , ph] = LISTS[tab];
  mount($('.tabs'), h`${Object.entries(LISTS).map(([k, x]) => h`<button type="button" role="tab" aria-selected="${String(k === tab)}" data-act="opt-tab" data-k2="${k}">${x[0]} <span>${edit[k].length}</span></button>`)}`);
  mount($('#optlist'), h`<div class="addrow"><label>เพิ่ม${t}<input id="newopt" placeholder="${ph}" autocomplete="off"></label><button type="button" class="btn primary" data-act="opt-add">${icon('plus')}เพิ่ม</button></div>
    ${a.length ? h`<ol class="optlist">${a.map((v, i) => h`<li data-i="${i}"><b>${i + 1}</b><input data-opt value="${v}" aria-label="${t} ลำดับ ${i + 1}"><small>${used[tab][v] ? `ใช้อยู่ ${used[tab][v]} เคส` : 'ยังไม่ถูกใช้'}</small><span class="opt-act"><button type="button" class="btn ghost icon-only" data-act="opt-up" aria-label="เลื่อน ${v} ขึ้น" ${i ? '' : h`disabled`}>${icon('up')}</button><button type="button" class="btn ghost icon-only" data-act="opt-down" aria-label="เลื่อน ${v} ลง" ${i < a.length - 1 ? '' : h`disabled`}>${icon('down')}</button><button type="button" class="btn ghost icon-only bad" data-act="opt-del" aria-label="ลบ ${v}">${icon('x')}</button></span></li>`)}</ol>` : h`<p class="empty">ยังไม่มีตัวเลือกในหมวดนี้</p>`}`);
}
function addOpt() { const i = $('#newopt'), v = i.value.trim(); if (!v) { i.focus(); return; } if (edit[tab].includes(v)) { toast('มีตัวเลือกนี้อยู่แล้ว', true); return; } edit[tab].push(v); dirty = true; drawOpts(); $('#newopt').focus(); }
const moveOpt = d => b => { const i = Number(b.closest('li').dataset.i), a = edit[tab], act = b.dataset.act; [a[i], a[i + d]] = [a[i + d], a[i]]; dirty = true; drawOpts(); const n = $(`.optlist li[data-i="${i + d}"] [data-act=${act}]`); (n.disabled ? $(`.optlist li[data-i="${i + d}"] input`) : n).focus(); };
const templateBtn = cfg.preview ? h`<p class="hint">ลิงก์ตัวอย่างนี้ดาวน์โหลดไฟล์ไม่ได้ ปุ่มดาวน์โหลด template อยู่ตรงนี้ในระบบจริง</p>` : h`<a class="btn ghost" href="assets/D-Discharge-template.xlsx" download="D-Discharge-template.xlsx">${icon('download')}ดาวน์โหลดไฟล์ template</a>`;
let imp = null;
async function importView() {
  imp = null; return () => page('นำเข้าข้อมูลเดิม', h`<section class="panel"><h2>1. เตรียมไฟล์</h2><div class="prep"><div><h3>มีข้อมูลในรูปแบบอื่น หรือจดเอง</h3><p>ดาวน์โหลด template กรอกหนึ่งแถวต่อหนึ่งเคส มีตัวเลือกให้กดและคำอธิบายทุกช่องในไฟล์</p>${templateBtn}</div>
      <div><h3>มีข้อมูลใน Google Sheets ของระบบเดิม</h3><p>เปิดไฟล์ เลือก ไฟล์ &gt; ดาวน์โหลด &gt; Microsoft Excel (.xlsx) แล้วนำไฟล์นั้นมาใช้ได้เลย รองรับทั้งระบบ D-Discharge และระบบรอเข้าสถานสงเคราะห์</p></div></div></section>
    <section class="panel"><h2>2. เลือกไฟล์</h2><label class="drop">ไฟล์ Excel (.xlsx) หรือ CSV เลือกได้หลายไฟล์<input type="file" accept=".xlsx,.csv,text/csv" multiple data-import></label><p class="hint">ไฟล์ถูกอ่านในเครื่องของคุณ และจะส่งเข้าฐานข้อมูลเมื่อกดนำเข้าเท่านั้น</p></section><div id="imp"></div>`, { actions: h`<a class="btn ghost" href="#/settings">${icon('back')}ตั้งค่า</a>`, sub: scopeName() });
}
async function readImport(files) {
  imp = null; mount($('#imp'), ''); imp = convert((await Promise.all([...files].map(readFile))).flat());
  const K = { C: 'ผู้ป่วย (template)', lettersC: 'หนังสือราชการ', progressC: 'ความคืบหน้า', A: 'ผู้ป่วย (D-Discharge)', historyA: 'ประวัติสถานะ', B: 'ผู้ป่วย (รอเข้าสถานสงเคราะห์)', lettersB: 'หนังสือราชการ', progressB: 'ความคืบหน้า' };
  mount($('#imp'), h`<section class="panel"><h2>3. ตรวจก่อนนำเข้า</h2><ul class="plainlist">${imp.found.map(f => h`<li>${f.name}: ${f.kind ? `${K[f.kind]} ${f.rows} แถว` : h`<b class="ex crit">ไม่รู้จักรูปแบบ ข้ามไฟล์นี้</b>`}</li>`)}</ul>
    ${stats([['พร้อมนำเข้า', imp.rows.length, 'ราย'], ['ยังอยู่ใน รพ.', imp.rows.filter(D.isOpen).length, 'ราย'], ['ปิดเคสแล้ว', imp.rows.filter(c => c.status === 'closed').length, 'ราย'], ['ต้องแก้ก่อน', imp.problems.length, 'รายการ', imp.problems.length ? 'hot' : '']])}
    ${imp.problems.length ? h`<h3>รายการที่จะไม่ถูกนำเข้า</h3><ul class="plainlist">${imp.problems.map(p => h`<li>${p.sheet || ''}แถวที่ ${p.row}${p.hn && ` (HN ลงท้าย ${p.hn.slice(-4)})`}: ${p.error}</li>`)}</ul>` : ''}
    ${imp.rows.length ? h`<h3>ตัวอย่าง ${Math.min(10, imp.rows.length)} รายแรก ตรวจวันที่ให้ถูกก่อนกดนำเข้า</h3>${reportTable({ head: ['HN', 'รับไว้ใน รพ.', 'แพทย์ให้จำหน่ายได้', '#วันเกิน', 'สาเหตุ', 'สถานะ', '#หนังสือ'], rows: imp.rows.slice(0, 10).map(c => ['•••' + c.hn.slice(-4), D.thDate(c.admit_date), D.thDate(c.med_ready_date), D.stay(c).excess ?? '–', D.reasonText(c), c.status === 'closed' ? D.OUTCOME[c.outcome] : D.STATUS[c.status], c.letters.length]) })}` : ''}
    <div class="actions left"><button class="btn primary" data-act="import" ${imp.rows.length ? '' : h`disabled`}>นำเข้า ${imp.rows.length} ราย</button></div></section>`);
}

/* ======================= จัดการโรงพยาบาล (ส่วนกลาง) ======================= */
let hlist = [], hf = { q: '', region: '', state: '' }, hAll = false;
async function hospView() {
  hlist = await api.listHospitals(); D.setHospitals(hlist);
  return () => { page('โรงพยาบาล', h`<section class="panel"><p class="hint">ชื่อ เขต และระดับที่แก้ที่นี่มีผลกับทุกหน้าและทุกรายงานทันที รวมถึงข้อมูลย้อนหลัง โรงพยาบาลที่ปิดใช้งานจะหายจากตัวเลือก แต่ข้อมูลเดิมยังอยู่</p><div class="filters"><label class="grow">ค้นหา<input type="search" data-hf="q" value="${hf.q}" placeholder="ชื่อหรือรหัสโรงพยาบาล"></label><label>เขต<select data-hf="region">${opts(Object.fromEntries([...Array(12)].map((_, i) => [i + 1, `เขต ${i + 1}`])), hf.region, 'ทุกเขต')}</select></label><label>สถานะ<select data-hf="state">${opts({ on: 'ใช้งาน', off: 'ปิดใช้งาน' }, hf.state, 'ทั้งหมด')}</select></label></div><div id="hlist"></div></section>`,
    { actions: h`<button class="btn primary" data-act="hosp-add">${icon('plus')}เพิ่มโรงพยาบาล</button>`, sub: `ใช้งานอยู่ ${hlist.filter(x => x.active).length} แห่ง ใน 12 เขตสุขภาพ` }); drawHosp(); };
}
function drawHosp() {
  const q = hf.q.trim().toLowerCase(), a = hlist.filter(x => (!q || `${x.name} ${x.code}`.toLowerCase().includes(q)) && (!hf.region || String(x.region) === hf.region) && (!hf.state || (hf.state === 'on') === x.active)), L = hAll ? a : a.slice(0, 30);
  mount($('#hlist'), h`<div class="listbar"><p>พบ ${S.num(a.length)} แห่ง</p></div>${a.length ? h`<div class="tablewrap"><table class="reg"><thead><tr><th>โรงพยาบาล</th><th>เขต</th><th>ระดับ</th><th class="n">ผู้ใช้</th><th class="n">เคสที่ยังไม่ปิด</th><th>สถานะ</th><th class="c-act">จัดการ</th></tr></thead><tbody>${L.map(x => h`<tr data-code="${x.code}"><td data-l="โรงพยาบาล"><b>${x.name}</b><small>รหัส ${x.code}</small></td><td data-l="เขต">เขต ${x.region}</td><td data-l="ระดับ">${D.LEVEL[x.level]}<small>${x.level}</small></td><td data-l="ผู้ใช้" class="n">${x.users}</td><td data-l="เคสที่ยังไม่ปิด" class="n">${x.open}</td><td data-l="สถานะ"><span class="badge u-${x.active ? 'on' : 'off'}">${x.active ? 'ใช้งาน' : 'ปิดใช้งาน'}</span></td>
    <td data-l="จัดการ" class="c-act"><div class="row-act flat"><button class="btn ghost sm" data-act="hosp-edit" aria-label="แก้ไข ${x.name}">${icon('edit')}แก้ไข</button><button class="btn ghost sm ${x.active ? 'bad' : ''}" data-act="hosp-toggle" aria-label="${x.active ? 'ปิดใช้งาน' : 'เปิดใช้งาน'} ${x.name}">${x.active ? 'ปิดใช้งาน' : 'เปิดใช้งาน'}</button>${!x.users && !x.total ? h`<button class="btn ghost sm bad" data-act="hosp-del" aria-label="ลบ ${x.name}">ลบ</button>` : ''}</div></td></tr>`)}</tbody></table></div>${a.length > L.length ? h`<button class="btn ghost" data-act="hosp-all">แสดงครบทั้ง ${a.length} แห่ง</button>` : ''}` : h`<p class="empty">ไม่พบโรงพยาบาลตามเงื่อนไขนี้</p>`}`);
}
const hospOf = b => hlist.find(x => x.code === b.closest('tr').dataset.code);
async function hospForm(x) {
  let v = x ? { ...x } : { code: '', name: '', region: hf.region, level: '' }, err = '';
  for (;;) {
    const d = await dialog({ title: x ? `แก้ไข รพ.${x.name}` : 'เพิ่มโรงพยาบาล', ok: x ? 'บันทึก' : 'เพิ่มโรงพยาบาล', body: h`<div class="fields one">${err && h`<p class="alert" role="alert">${err}</p>`}<label>รหัสโรงพยาบาล 5 หลัก<input name="code" value="${v.code}" inputmode="numeric" pattern="[0-9]{5}" maxlength="5" required ${x ? h`readonly` : ''}>${x && h`<small>รหัสแก้ไม่ได้ เพราะผูกกับเคสและผู้ใช้</small>`}</label><label>ชื่อโรงพยาบาล<input name="name" value="${v.name}" required minlength="2" autocomplete="off"><small>ไม่ต้องพิมพ์คำว่า โรงพยาบาล หรือ รพ. นำหน้า</small></label>
      <label>เขตสุขภาพ<select name="region" required>${opts(Object.fromEntries([...Array(12)].map((_, i) => [i + 1, `เขต ${i + 1}`])), v.region, 'เลือกเขต')}</select></label><label>ระดับ<select name="level" required>${opts(Object.fromEntries(Object.entries(D.LEVEL).map(([k, t]) => [k, `${t} (${k})`])), v.level, 'เลือกระดับ')}</select></label></div>` });
    if (!d) return;
    try { await api.saveHospital({ ...d, new: !x }); } catch (e) { if (/NOT_SIGNED_IN|CODE_REQUIRED/.test(e.message)) throw e; v = { ...v, ...d }; err = D.errText(e); continue; }
    if (!x) hf = { q: d.code, region: '', state: '' };
    toast(x ? 'บันทึกข้อมูลโรงพยาบาลแล้ว' : 'เพิ่มโรงพยาบาลแล้ว ขั้นต่อไปให้ผู้ดูแลระบบกลางเชิญผู้ดูแลระดับโรงพยาบาล'); await route(); return;
  }
}
async function hospToggle(b) {
  const x = hospOf(b);
  if (x.active) {
    if (x.open) return dialog({ title: `ยังปิดใช้งาน รพ.${x.name} ไม่ได้`, body: h`<p>มีเคสที่ยังไม่ปิด ${x.open} ราย ให้โรงพยาบาลปิดเคสหรือส่งต่อให้ครบก่อน เพื่อไม่ให้ผู้ป่วยหลุดจากการติดตาม</p>`, ok: 'รับทราบ', cancel: 'ปิด' });
    if (!(await dialog({ title: `ปิดใช้งาน รพ.${x.name}`, body: h`<p>ผู้ใช้ ${x.users} บัญชีของโรงพยาบาลนี้จะเข้าระบบไม่ได้ และชื่อจะหายจากตัวเลือก ข้อมูลเดิมยังอยู่ และเปิดใช้งานใหม่ได้</p>`, ok: 'ปิดใช้งาน', danger: true }))) return;
  }
  await api.setHospitalActive(x.code, !x.active); toast(x.active ? 'ปิดใช้งานแล้ว' : 'เปิดใช้งานแล้ว'); await route();
}
async function hospDel(b) { const x = hospOf(b); if (await dialog({ title: `ลบ รพ.${x.name} ถาวร`, body: h`<p>ใช้เมื่อเพิ่มผิดเท่านั้น โรงพยาบาลนี้ยังไม่มีผู้ใช้และเคส การลบย้อนกลับไม่ได้</p>`, ok: 'ลบถาวร', danger: true })) { await api.deleteHospital(x.code); toast('ลบแล้ว'); await route(); } }

let ulist = [], uf = { q: '', state: '', role: '' };
async function users() { ulist = await api.listUsers(); return () => { page('ผู้ใช้งาน', h`<section class="panel"><p class="hint">กด เชิญผู้ใช้ เพื่อเพิ่มเจ้าหน้าที่ใหม่ ผู้ที่ได้รับเชิญตั้งรหัสผ่านจากลิงก์ในอีเมลแล้วเข้าใช้ได้ทันที เมื่อเจ้าหน้าที่ย้ายหรือลาออกให้ปิดบัญชีทันที</p><div class="filters"><label class="grow">ค้นหา<input type="search" data-uf="q" value="${uf.q}" placeholder="ชื่อ อีเมล หรือโรงพยาบาล"></label><label>สถานะบัญชี<select data-uf="state">${opts({ wait: 'รออนุมัติ', inv: 'รอตอบรับคำเชิญ', on: 'เปิดใช้งาน', off: 'ปิดแล้ว' }, uf.state, 'ทั้งหมด')}</select></label><label>บทบาท<select data-uf="role">${opts(D.ROLE, uf.role, 'ทุกบทบาท')}</select></label></div><div id="ulist"></div></section>`, { sub: scopeName(), actions: h`<button class="btn primary" data-act="invite">${icon('plus')}เชิญผู้ใช้</button>` }); drawUsers(); }; }
const uState = u => (u.active ? (u.invited ? 'inv' : 'on') : u.role ? 'off' : 'wait');
function drawUsers() {
  const q = uf.q.trim().toLowerCase(), a = ulist.filter(u => (!uf.state || uState(u) === uf.state) && (!uf.role || u.role === uf.role) && (!q || `${u.full_name} ${u.email} ${D.hospName(u.hospital_code)}`.toLowerCase().includes(q))).sort((x, y) => (uState(y) === 'wait') - (uState(x) === 'wait'));
  mount($('#ulist'), h`<div class="listbar"><p>พบ ${S.num(a.length)} บัญชี${a.length > 50 ? ' แสดง 50 รายการแรก พิมพ์ค้นหาเพื่อเจาะจง' : ''}</p></div>${a.length ? h`<div class="tablewrap"><table class="reg"><thead><tr><th>ผู้ใช้</th><th>บทบาท</th><th>สังกัด</th><th>สถานะ</th><th class="c-act">จัดการ</th></tr></thead><tbody>${a.slice(0, 50).map(u => h`<tr><td data-l="ผู้ใช้"><b>${u.full_name || 'ยังไม่แจ้งชื่อ'}</b><small>${u.email}</small></td><td data-l="บทบาท">${D.ROLE[u.role] || '–'}</td><td data-l="สังกัด">${u.hospital_code ? D.hospName(u.hospital_code) : u.region ? `เขตสุขภาพที่ ${u.region}` : '–'}</td><td data-l="สถานะ"><span class="badge u-${uState(u)}">${{ on: 'เปิดใช้งาน', off: 'ปิดแล้ว', wait: 'รออนุมัติ', inv: 'รอตอบรับคำเชิญ' }[uState(u)]}</span></td><td data-l="จัดการ" class="c-act">${u.email === me.email ? h`<span class="muted nw">บัญชีของคุณ</span>` : h`<div class="row-act flat">${uState(u) === 'inv' ? h`<button class="btn ghost sm" data-act="reinvite" data-id="${u.id}">ส่งคำเชิญอีกครั้ง</button>` : ''}<button class="btn ${u.role ? 'ghost' : 'primary'} sm" data-act="user" data-id="${u.id}">${u.role ? 'แก้ไขสิทธิ์' : 'กำหนดสิทธิ์'}</button></div>`}</td></tr>`)}</tbody></table></div>` : h`<p class="empty">ไม่พบบัญชีตามเงื่อนไขนี้</p>`}`);
}
const HOSP_ROLES = ['staff', 'viewer', 'hospital_admin'];
async function inviteUser() {
  const sys = me.role === 'sysadmin', rs = sys ? Object.keys(D.ROLE) : HOSP_ROLES; let v = { email: '', full_name: '', role: sys ? 'hospital_admin' : 'staff', hospital_code: '', region: '' }, err = '';
  for (;;) {
    const d = await dialog({ title: sys ? 'เชิญผู้ใช้' : `เชิญผู้ใช้เข้า ${scopeName()}`, ok: 'ส่งคำเชิญ', body: h`<div class="fields one">${err && h`<p class="alert" role="alert">${err}</p>`}<label>ชื่อ-สกุล<input name="full_name" value="${v.full_name}" minlength="3" required autocomplete="off"></label><label>อีเมลรายบุคคล<input name="email" type="email" value="${v.email}" required autocomplete="off"><small>ตรวจให้ถูกต้อง ผู้ที่เปิดอีเมลนี้ได้จะเข้าระบบได้ ห้ามใช้อีเมลกลางของกลุ่มงาน</small></label>
      <label>บทบาท<select name="role" data-invrole required>${opts(Object.fromEntries(rs.map(x => [x, `${D.ROLE[x]}: ${D.PORTAL[x][3]}`])), v.role)}</select></label>${sys && h`<label data-for-role="staff viewer hospital_admin">โรงพยาบาล<select name="hospital_code">${hospOptions(v.hospital_code)}</select></label><label data-for-role="region">เขต<select name="region">${opts(Object.fromEntries([...Array(12)].map((_, i) => [i + 1, `เขต ${i + 1}`])), v.region, 'เลือกเขต')}</select></label>`}</div>` });
    if (!d) return;
    v = { ...v, ...d }; const u = { ...v, hospital_code: HOSP_ROLES.includes(v.role) ? (sys ? v.hospital_code : me.hospital_code) : null, region: v.role === 'region' ? Number(v.region) || null : null };
    if (HOSP_ROLES.includes(v.role) && !u.hospital_code) { err = 'กรุณาเลือกโรงพยาบาล'; continue; }
    if (v.role === 'region' && !u.region) { err = 'กรุณาเลือกเขต'; continue; }
    try { await api.inviteUser(u); } catch (e) { if (/NOT_SIGNED_IN|CODE_REQUIRED/.test(e.message)) throw e; err = D.errText(e); continue; }
    toast(api.demo ? 'ตัวอย่าง: เพิ่มคำเชิญแล้ว ไม่มีการส่งอีเมลจริง' : `ส่งคำเชิญไปที่ ${v.email} แล้ว`); uf = { q: '', state: '', role: '' }; await route(); return;
  }
}
async function reinvite(b) { const u = ulist.find(x => x.id === b.dataset.id); await api.inviteUser({ email: u.email, full_name: u.full_name, role: u.role, hospital_code: u.hospital_code, region: u.region }); toast(api.demo ? 'ตัวอย่าง ไม่มีการส่งอีเมลจริง' : `ส่งคำเชิญไปที่ ${u.email} อีกครั้งแล้ว`); }
const syncInvite = () => { const s = $('[data-invrole]'); if (s) $$('[data-for-role]').forEach(x => { x.hidden = !x.dataset.forRole.split(' ').includes(s.value); }); };
async function editUser(b) {
  const u = ulist.find(x => x.id === b.dataset.id), sys = me.role === 'sysadmin', rs = sys ? Object.keys(D.ROLE) : ['staff', 'viewer', 'hospital_admin'];
  const d = await dialog({ title: u.full_name || u.email, ok: 'บันทึกสิทธิ์', body: h`<div class="fields one"><p class="hint">${u.email}</p><label>บทบาท<select name="role" required>${opts(Object.fromEntries(rs.map(x => [x, D.ROLE[x]])), u.role, 'เลือกบทบาท')}</select></label>${sys && h`<label>โรงพยาบาล (บทบาทระดับโรงพยาบาล)<select name="hospital_code">${hospOptions(u.hospital_code)}</select></label><label>เขต (ผู้ประสานงานเขต)<select name="region">${optList([...Array(12)].map((_, i) => String(i + 1)), u.region, 'ไม่ระบุ')}</select></label>`}<label class="check"><input type="checkbox" name="active" ${u.active || !u.role ? h`checked` : ''}>เปิดใช้งานบัญชี</label></div>` });
  if (!d) return;
  const hosp = sys ? d.hospital_code : me.hospital_code, reg = Number(d.region) || null;
  if (['staff', 'viewer', 'hospital_admin'].includes(d.role) && !hosp) return toast('กรุณาเลือกโรงพยาบาลสำหรับบทบาทนี้', true);
  if (d.role === 'region' && !reg) return toast('กรุณาเลือกเขตสำหรับบทบาทนี้', true);
  await api.setUser({ id: u.id, role: d.role, hospital_code: hosp, region: reg, active: !!d.active }); toast('บันทึกสิทธิ์แล้ว'); await route();
}
async function manualView() {
  manuals = await loadManuals(); const ks = Object.keys(D.ROLE).filter(k => manuals[k]).sort((a, b) => (b === me.role) - (a === me.role));
  return () => page('คู่มือการใช้งาน', h`<section class="panel">${ks.length ? h`<ul class="manuals">${ks.map(k => h`<li>${icon('book')}<div><b>คู่มือสำหรับ${D.ROLE[k]}</b><small>${new URL(manuals[k]).hostname}</small></div><a class="btn ${k === me.role ? 'primary' : 'ghost'}" href="${manuals[k]}" target="_blank" rel="noopener noreferrer">เปิดคู่มือ<span class="sr"> ${D.ROLE[k]} (แท็บใหม่)</span></a></li>`)}</ul><p class="hint">คู่มือเปิดในแท็บใหม่ ถ้าเปิดไม่ได้หรือระบบขอสิทธิ์ ให้แจ้งผู้ดูแลระบบ</p>` : h`<p class="empty">ยังไม่มีคู่มือสำหรับบทบาทนี้</p>`}</section>`, { sub: D.ROLE[me.role] });
}
const manualForm = c => h`<section class="panel"><h2>ลิงก์คู่มือ</h2>${c.manuals ? h`<p>วางลิงก์ของแต่ละบทบาท ผู้ใช้จะเห็นเมนู "คู่มือ" หลังเข้าระบบ เว้นว่างไว้ถ้ายังไม่มี</p>${c.manuals_at && h`<p class="hint">แก้ไขล่าสุด ${D.thDateTime(c.manuals_at)} โดย ${c.manuals_by}</p>`}
      <form data-form="manuals"><div class="fields two">${Object.entries(D.ROLE).map(([k, t]) => h`<label>${t}<input name="${k}" type="url" value="${c.manuals[k] || ''}" pattern="https://.+" title="ลิงก์ต้องขึ้นต้นด้วย https://" maxlength="1000" placeholder="https://" autocomplete="off" spellcheck="false">${k === 'staff' && h`<small>ผู้ดูแลระดับโรงพยาบาลเห็นฉบับนี้ด้วย</small>`}${k === 'sysadmin' && h`<small>เห็นเฉพาะผู้ดูแลระบบกลาง</small>`}</label>`)}</div><p class="alert" role="alert" hidden></p><div class="actions"><button class="btn primary">บันทึกลิงก์คู่มือ</button></div></form>
      <ul class="plainlist"><li>ระบบซ่อนลิงก์จากผู้ที่ยังไม่เข้าระบบ แต่ไม่ได้ล็อกตัวไฟล์ ผู้ที่ได้ลิงก์ไปเปิดได้ตามสิทธิ์ที่ตั้งไว้ในที่เก็บไฟล์</li><li>ก่อนบันทึก ให้ลองเปิดลิงก์ในหน้าต่างไม่ระบุตัวตน เพื่อดูว่าผู้ใช้เปิดได้จริง</li></ul>` : h`<p class="alert">ฐานข้อมูลยังไม่รองรับลิงก์คู่มือ ให้รัน 02_functions.sql ใน Supabase ก่อน</p>`}</section>`;
async function systemView() {
  const c = await api.getSystem(), url = location.href.split('#')[0] + '#/demo';
  return () => page('ตั้งค่าระบบ', h`<section class="panel"><div class="sw"><div><h2>โหมดสาธิต <span class="badge u-${c.demo_enabled ? 'on' : 'off'}">${c.demo_enabled ? 'เปิดอยู่' : 'ปิดอยู่'}</span></h2><p>${c.demo_enabled ? 'ผู้ที่เปิดเว็บนี้เห็นปุ่ม "ทดลองโหมดสาธิต" และลองใช้ด้วยข้อมูลสมมติได้โดยไม่ต้องมีบัญชี' : 'ไม่มีทางเข้าโหมดสาธิตบนเว็บนี้ ลิงก์สาธิตที่เคยส่งไปก็เข้าไม่ได้'}</p>${c.changed_at && h`<p class="hint">เปลี่ยนล่าสุด ${D.thDateTime(c.changed_at)} โดย ${c.changed_by}</p>`}</div>
      <button class="btn ${c.demo_enabled ? 'danger' : 'primary'}" data-act="demo-set" data-on="${String(!c.demo_enabled)}">${c.demo_enabled ? 'ปิดโหมดสาธิต' : 'เปิดโหมดสาธิต'}</button></div>
      ${c.demo_enabled && !api.demo && h`<p>ลิงก์เข้าโหมดสาธิตโดยตรง: <code>${url}</code></p>`}
      <ul class="plainlist"><li>โหมดสาธิตไม่ติดต่อกับข้อมูลผู้ป่วยจริง การเปิดหรือปิดไม่กระทบเคสและบัญชีในระบบ</li><li>เมื่อปิด ผู้ที่กำลังลองใช้อยู่จะถูกพากลับหน้าเข้าระบบภายใน 1 นาที</li><li>มีผลเฉพาะเว็บนี้ ลิงก์หรือไฟล์ตัวอย่างที่แชร์แยกไว้ที่อื่น ต้องยกเลิกการแชร์ที่ต้นทาง</li></ul>${api.demo && h`<p class="demo-note">ขณะนี้อยู่ในโหมดสาธิต ปุ่มนี้ทดลองกดได้ แต่ไม่มีผลกับเว็บจริง</p>`}</section>${manualForm(c)}`, { sub: 'ผู้ดูแลระบบกลาง' });
}
async function setDemo(b) {
  const on = b.dataset.on === 'true';
  if (dirty) return toast('มีลิงก์คู่มือที่ยังไม่บันทึก กดบันทึกลิงก์คู่มือก่อน', true);
  if (!on && !(await dialog({ title: 'ปิดโหมดสาธิต', body: h`<p>ปุ่มและลิงก์โหมดสาธิตบนเว็บนี้จะใช้ไม่ได้ทันที เปิดใหม่ได้ทุกเมื่อ</p>`, ok: 'ปิดโหมดสาธิต', danger: true }))) return;
  await api.setDemoEnabled(on); toast(api.demo ? 'ตัวอย่าง ไม่มีผลกับเว็บจริง' : on ? 'เปิดโหมดสาธิตแล้ว' : 'ปิดโหมดสาธิตแล้ว'); await route();
}
async function auditView() {
  const a = await api.listAudit();
  return () => page('บันทึกการเข้าถึงข้อมูล', h`<section class="panel"><p class="hint">แสดง 300 รายการล่าสุด บันทึกนี้แก้ไขหรือลบไม่ได้</p>${a.length ? h`<div class="tablewrap"><table class="reg"><thead><tr><th>เวลา</th><th>ผู้ใช้</th><th>รายการ</th><th>เคส</th><th>รายละเอียด</th></tr></thead><tbody>${a.map(x => h`<tr><td data-l="เวลา">${D.thDateTime(x.at)}</td><td data-l="ผู้ใช้">${x.actor_email}<small>${D.ROLE[x.role]}</small></td><td data-l="รายการ">${R.actionText(x.action)}</td><td data-l="เคส">${x.case_no || '–'}</td><td data-l="รายละเอียด">${R.eventDetail(x.detail || {}) || '–'}</td></tr>`)}</tbody></table></div>` : h`<p class="empty">ยังไม่มีรายการ</p>`}</section>`, { sub: scopeName() });
}

/* ======================= เหตุการณ์ ======================= */
const reasonDialog = (title, ok, danger) => dialog({ title, ok, danger, body: h`<label>เหตุผล / วัตถุประสงค์<input name="reason" minlength="5" required autocomplete="off"></label><p class="hint">ข้อความนี้จะอยู่ในบันทึกการเข้าถึงข้อมูล</p>` });
const ACT = {
  retry: start, 'demo-on': enterDemo, 'demo-set': setDemo,
  'demo-off': async () => { if (dirty && !(await dialog({ title: 'ออกจากโหมดสาธิต?', body: h`<p>ข้อมูลที่ลองกรอกจะหายไป</p>`, ok: 'ออกจากโหมดสาธิต' }))) return; await exitDemo(); },
  logout: async () => { if (dirty && !(await dialog({ title: 'ออกจากระบบโดยไม่บันทึก?', body: h`<p>ข้อมูลในแบบฟอร์มจะหายไป</p>`, ok: 'ออกจากระบบ', danger: true }))) return; await logout(); },
  forgot: async () => { const d = await dialog({ title: 'ลืมรหัสผ่าน', ok: 'ส่งลิงก์', body: h`<label>อีเมลหน่วยงาน<input name="email" type="email" required></label>` }); if (d) { await api.forgot(d.email); toast('หากมีบัญชีนี้ในระบบ จะได้รับลิงก์ตั้งรหัสผ่านทางอีเมล'); } },
  resend: async () => { if (!api.demo) await api.resend(); resendAt = Date.now() + 60e3; tickResend(); toast(api.demo ? 'ตัวอย่าง ไม่มีการส่งอีเมลจริง' : 'ส่งรหัสใหม่แล้ว ใช้รหัสจากอีเมลฉบับล่าสุด'); },
  reveal: async () => { reveal = !reveal; await route(); if (reveal) toast('แสดงชื่อเต็มแล้ว ระบบบันทึกการเข้าถึงครั้งนี้'); },
  clear: () => { filt = { ...f0, scope: 'all' }; route(); },
  'add-letter': () => { letters.push({ letter_no: '', letter_date: D.today(), agency: '', status: 'sent' }); dirty = true; drawLetters(); const r = $$('.letter-row input[data-k=letter_no]'); r[r.length - 1].focus(); },
  'jump-letter': () => { ACT['add-letter'](); $('.sub').scrollIntoView({ block: 'center' }); },
  'del-letter': b => { letters.splice(Number(b.closest('.letter-row').dataset.i), 1); dirty = true; drawLetters(); },
  focus: b => $('#' + b.dataset.id).focus(),
  delete: async () => { const d = await reasonDialog(`ลบเคส ${cur.case_no} ออกจากทะเบียน`, 'ลบเคส', true); if (d) { await api.deleteCase(cur.id, d.reason); toast('ลบเคสแล้ว'); go('/cases'); } },
  'rep-kind': b => { rep.kind = b.dataset.kind; drawReport(); $(`[data-kind=${rep.kind}]`).focus({ preventScroll: true }); },
  'rep-csv': () => downloadCSV(`${shown.title}_${me.hospital_code || (me.region ? 'เขต' + me.region : 'ส่วนกลาง')}_${D.today()}.csv`.replace(/[\\/:*?"<>|()% ]+/g, '_'), [[shown.title], [shown.sub], ...(api.demo ? [['ข้อมูลสมมติจากโหมดสาธิต']] : []), [], ...reportRows(shown)]),
  'load-full': async () => { const r = R.hospitalReport(rows, rep, critical()).rows; if (!r.length) return toast('ไม่มีข้อมูลตามเงื่อนไขนี้', true); const d = await reasonDialog(`เปิดรายชื่อเต็ม ${r.length} ราย`, 'เปิดรายงาน'); if (d) { full = await api.exportCases(r.map(c => c.id), d.reason); drawReport(); } },
  print: () => window.print(), user: editUser, invite: inviteUser, reinvite,
  'ov-all': () => { ovAll = true; drawOverview(); },
  'opt-tab': b => { tab = b.dataset.k2; drawOpts(); $(`[data-k2=${tab}]`).focus(); }, 'opt-add': addOpt, 'opt-up': moveOpt(-1), 'opt-down': moveOpt(1),
  'opt-del': b => { edit[tab].splice(Number(b.closest('li').dataset.i), 1); dirty = true; drawOpts(); $('#newopt').focus(); },
  'hosp-add': () => hospForm(), 'hosp-edit': b => hospForm(hospOf(b)), 'hosp-toggle': hospToggle, 'hosp-del': hospDel, 'hosp-all': () => { hAll = true; drawHosp(); },
  region: b => { const r = Number(b.dataset.r); selRegion = selRegion === r ? null : r; drawOverview(); $(`[data-r="${r}"]`).focus({ preventScroll: true }); },
  import: async () => { let i = 0, d = 0; const bad = []; for (let k = 0; k < imp.rows.length; k += 100) { const r = await api.importCases(imp.rows.slice(k, k + 100)); i += r.imported; d += r.duplicate; r.failed.forEach(x => bad.push({ ...x, hn: imp.rows[k + x.row - 1].hn })); }
    mount($('#imp'), h`<section class="panel"><h2>นำเข้าเสร็จแล้ว</h2>${stats([['นำเข้าใหม่', i, 'ราย'], ['ข้ามเพราะมีอยู่แล้ว', d, 'ราย'], ['ไม่สำเร็จ', bad.length, 'ราย', bad.length ? 'hot' : '']])}${bad.length ? h`<ul class="plainlist">${bad.map(x => h`<li>HN ลงท้าย ${x.hn.slice(-4)}: ${D.errText({ message: x.error })}</li>`)}</ul>` : ''}<a class="btn primary" href="#/cases">ไปที่ทะเบียนเคส</a></section>`); }
};
const FORM = {
  'demo-login': async () => { demoCode = true; show({ step: 'login' }); }, 'demo-code': async () => show(await api.enter(portal())),
  login: async f => show(await api.login(f.email.value.trim(), f.password.value)), code: async f => { try { show(await api.verify(f.code.value)); } catch (x) { if (/PASSWORD_FIRST/.test(x.message)) { await api.logout(); await start(); toast(D.errText(x), true); return; } f.code.select(); throw x; } },
  password: async f => { if (f.password.value !== f.again.value) throw new Error('รหัสผ่านสองช่องไม่ตรงกัน'); show(await api.setPassword(f.password.value)); toast('ตั้งรหัสผ่านแล้ว เข้าสู่ระบบด้วยรหัสผ่านใหม่ได้เลย'); },
  request: async f => { await api.requestAccess(f.name.value, f.hospital.value); await start(); toast('ส่งคำขอแล้ว'); },
  progress: async f => { const d = Object.fromEntries(new FormData(f)); if (d.status === 'closed' && cur.status !== 'closed' && !d.outcome) throw new Error('OUTCOME_REQUIRED');
    if (letters.some(l => !l.letter_no.trim() && !l.agency.trim())) throw new Error('หนังสือฉบับใหม่ต้องมีเลขที่หนังสือหรือหน่วยงานปลายทาง');
    d.letters = [...cur.letters.map(l => ({ ...l, status: $(`[data-lid="${l.id}"]`, f).value })), ...letters]; await api.addProgress(cur.id, d); dirty = false; letters = []; toast('บันทึกความคืบหน้าแล้ว'); await route(); },
  case: async f => { const d = validate(f); if (!d) return; const id = await api.saveCase({ ...d, id: cur.id, version: cur.version, letters: letters.filter(l => l.letter_no || l.agency) }); dirty = false; toast('บันทึกเคสแล้ว'); go('/case/' + id); },
  manuals: async f => { await api.setManuals(Object.fromEntries(new FormData(f))); dirty = false; manuals = await loadManuals(); await route(); toast(api.demo ? 'ตัวอย่าง: บันทึกแล้ว ไม่มีผลกับเว็บจริง' : 'บันทึกลิงก์คู่มือแล้ว'); },
  settings: async f => {
    if ($('#newopt').value.trim()) addOpt();
    const L = Object.fromEntries(Object.entries(edit).map(([k, a]) => [k, a.map(x => x.trim()).filter(Boolean)])), dup = Object.entries(L).find(([, a]) => new Set(a).size < a.length); if (dup) { tab = dup[0]; drawOpts(); throw new Error(`หมวด${LISTS[dup[0]][0]}มีรายการซ้ำกัน`); }
    await api.saveSettings(L); dirty = false; toast('บันทึกการตั้งค่าแล้ว'); await route();
  }
};
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (b) { busy(b, async () => ACT[b.dataset.act](b)); return; }
  const r = e.target.closest('tr[data-href]'); if (r && !e.target.closest('a') && !String(getSelection())) go(r.dataset.href.length === 6 ? '//' + r.dataset.href.slice(1) : r.dataset.href);
  const a = e.target.closest('a[href^="#"]');
  if (!a || e.ctrlKey || e.metaKey || e.shiftKey) return;
  e.preventDefault();
  if (a.classList.contains('skip')) { if ($('#main')) $('#main').focus(); return; }
  const to = a.getAttribute('href').slice(1);
  if (!dirty) { go(to); return; }
  dialog({ title: 'ออกโดยไม่บันทึก?', body: h`<p>ข้อมูลในแบบฟอร์มจะหายไป</p>`, ok: 'ออกโดยไม่บันทึก', cancel: 'กลับไปกรอกต่อ', danger: true }).then(x => { if (x) { dirty = false; go(to); } });
});
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'newopt') { e.preventDefault(); addOpt(); } });
document.addEventListener('submit', e => {
  const f = e.target; if (!f.dataset.form) return; e.preventDefault();
  const al = $('.alert:not(.summary)', f); if (al) al.hidden = true;
  busy(e.submitter, async () => { try { await FORM[f.dataset.form](f); } catch (x) { if (al && f.isConnected) { al.textContent = /[ก-๙]/.test(x.message) ? x.message : D.errText(x); al.hidden = false; if (/NOT_SIGNED_IN|JWT/.test(x.message)) throw x; } else { if (/[ก-๙]/.test(x.message)) toast(x.message, true); else throw x; } } });
});
let qt;
document.addEventListener('input', e => {
  const t = e.target;
  if (t.closest('[data-form=case], [data-form=settings], [data-form=manuals]')) dirty = true;
  if (t.closest('[data-form=progress]') && (t.name === 'note' || t.closest('.letter-row'))) dirty = true;
  if (t.dataset.k || t.closest('.letter-row')) { const r = t.closest('.letter-row'); if (r) letters[Number(r.dataset.i)][t.dataset.k] = t.value; }
  if ('opt' in t.dataset) edit[tab][Number(t.closest('li').dataset.i)] = t.value;
  if (t.dataset.uf) { uf[t.dataset.uf] = t.value; drawUsers(); }
  if (t.dataset.hf) { hf[t.dataset.hf] = t.value; drawHosp(); }
  if (t.type === 'date') syncDates(t.parentElement.parentElement);
  if (t.id === 'q') { filt.q = t.value; clearTimeout(qt); qt = setTimeout(async () => { const q = t.value; try { const r = await api.listCases({ q, reveal }); if (filt.q === q && $('#list')) { rows = r; if (q && filt.scope !== 'all') { filt.scope = 'all'; $('[data-filt=scope]').value = 'all'; } drawList(); } } catch (x) { onError(x); } }, 350); }
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.filt) { filt[t.dataset.filt] = t.value; drawList(); }
  if (t.dataset.col) { rep.cols = t.checked ? [...rep.cols, t.dataset.col] : rep.cols.filter(x => x !== t.dataset.col); drawReport(); $(`[data-col=${t.dataset.col}]`).focus({ preventScroll: true }); }
  if (t.dataset.rep) { const k = t.dataset.rep; rep[k] = t.value; if (k === 'fy' && !t.value) rep.period = ''; full = null; busy(null, async () => { if (!isHosp()) await loadRep(); drawReport(); const n = $(`[data-rep=${k}]`); if (n) n.focus({ preventScroll: true }); }); }
  if ('ovsort' in t.dataset) { ovSort = t.value; drawOverview(); $('[data-ovsort]').focus(); }
  if ('invrole' in t.dataset) syncInvite();
  if ('reason' in t.dataset) syncOther();
  if ('status' in t.dataset) syncStatus(t.form);
  if ('import' in t.dataset && t.files.length) busy(null, () => readImport(t.files));
});
new MutationObserver(syncInvite).observe($('#dialog'), { childList: true });
new MutationObserver(() => { const f = $('[data-form=progress]'); if (f && !f.dataset.ready) { f.dataset.ready = '1'; syncStatus(f); drawLetters(); syncDates(f); } }).observe(app, { childList: true, subtree: true });
window.addEventListener('beforeunload', e => { if (dirty) e.preventDefault(); });

/* ======================= หมดเวลาอัตโนมัติ ======================= */
let idleAt = 0, warned = false;
function clearState() { dirty = false; demoCode = false; cur = full = ov = imp = repData = shown = null; repKey = ''; rep = {}; settings = {}; manuals = {}; ulist = []; hlist = []; letters = []; rows = []; selRegion = null; me = null; }
async function logout() { const d = $('#dialog'); if (d.open) d.close(); const role = me && me.role; clearState(); await api.logout(); setUrl(role && api.demo ? '/login/' + role : '/login', true); await start(); }
function resetIdle() { idleAt = Date.now() + (cfg.idleMinutes || 15) * 60e3; warned = false; }
['pointerdown', 'keydown', 'scroll'].forEach(x => document.addEventListener(x, () => { if (me) resetIdle(); }, { passive: true, capture: true }));
setInterval(() => {
  if (!me) return; const left = idleAt - Date.now();
  if (left <= 0) logout().then(() => toast('ออกจากระบบอัตโนมัติเพราะไม่มีการใช้งาน', true));
  else if (left < 60e3 && !warned) { warned = true; toast('จะออกจากระบบใน 1 นาที แตะหน้าจอเพื่อใช้งานต่อ', true); }
}, 5000);

start();
