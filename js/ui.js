// ตัวช่วยสร้าง HTML: ทุกค่าที่แทรกถูก escape อัตโนมัติ กันสคริปต์แฝงในข้อมูลผู้ป่วย (XSS)
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const flat = v => (v === null || v === undefined || v === false || v === true ? '' : v instanceof Safe ? v.s : Array.isArray(v) ? v.map(flat).join('') : esc(v));
export const h = (st, ...vs) => new Safe(st.reduce((a, s, i) => a + s + (i < vs.length ? flat(vs[i]) : ''), ''));
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];

export function mount(el, html) {
  el.innerHTML = String(html);
  // ความกว้างแถบตั้งผ่าน CSSOM เพราะ CSP ไม่อนุญาต style แบบ inline
  $$('[data-w]', el).forEach(x => { x.style.width = Math.min(100, Math.max(0, Number(x.dataset.w))) + '%'; });
  $$('[data-h]', el).forEach(x => { x.style.height = Math.min(100, Math.max(0, Number(x.dataset.h))) + '%'; });
}

const P = {
  book: 'M12 6.500C10 5 7 4.500 3 5v14c4-.500 7 0 9 1.500 2-1.500 5-2 9-1.500V5c-4-.500-7 0-9 1.500zM12 6.500V20.500',
  mail: 'M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM3.5 6.5 12 13l8.5-6.5',
  home: 'M3 11l9-8 9 8M5 9.5V21h5v-6h4v6h5V9.5', list: 'M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01', follow: 'M12 7v5l3 2M21 12a9 9 0 11-3-6.7M21 3v5h-5', file: 'M14 3H6v18h12V7zM14 3v4h4M9 13h6M9 17h4',
  gear: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 4.5v5M8 14.5v5', users: 'M16 20v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2M9 10a3.5 3.5 0 100-7 3.5 3.5 0 000 7M22 20v-2a4 4 0 00-3-3.9M16 3.2a3.5 3.5 0 010 6.6', shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.500-1-8-4-8-9V6zM9 12l2 2 4-4',
  plus: 'M12 5v14M5 12h14', eye: 'M2 12s3.500-7 10-7 10 7 10 7-3.500 7-10 7S2 12 2 12M12 15a3 3 0 100-6 3 3 0 000 6', out: 'M9 21H4V3h5M16 17l5-5-5-5M21 12H9', back: 'M19 12H5M11 18l-6-6 6-6', upload: 'M12 16V4M7 9l5-5 5 5M4 20h16', map: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z', x: 'M6 6l12 12M18 6L6 18',
  edit: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4', chart: 'M4 20V10M10 20V4M16 20v-8M21 20H3', up: 'M12 19V5M6 11l6-6 6 6', down: 'M12 5v14M6 13l6 6 6-6', download: 'M12 4v12M7 11l5 5 5-5M4 20h16', print: 'M7 9V3h10v6M7 17H4v-7h16v7h-3M7 14h10v7H7z', alert: 'M12 3l10 18H2zM12 10v5M12 18h.01', building: 'M5 21V4h9v17M14 9h5v12M3 21h18M8 8h3M8 12h3M8 16h3', lock: 'M5 11h14v10H5zM8 11V7a4 4 0 018 0v4'
};
export const icon = n => h`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="${P[n]}"/></svg>`;

let timer;
export function toast(msg, bad) {
  const t = $('#toast'); t.textContent = msg; t.className = bad ? 'on bad' : 'on';
  clearTimeout(timer); timer = setTimeout(() => { t.className = ''; }, bad ? 7000 : 3800);
}

// กล่องโต้ตอบ: คืนข้อมูลฟอร์มเมื่อยืนยัน หรือ null เมื่อยกเลิก
export function dialog({ title, body, ok = 'ยืนยัน', danger, cancel = 'ยกเลิก' }) {
  const d = $('#dialog');
  mount(d, h`<form method="dialog"><h2 id="dlg-title">${title}</h2><div class="dlg-body">${body}</div>
    <div class="actions"><button class="btn ghost" value="no" formnovalidate>${cancel}</button><button class="btn ${danger ? 'danger' : 'primary'}" value="yes">${ok}</button></div></form>`);
  d.returnValue = 'no'; d.showModal();
  return new Promise(res => d.addEventListener('close', () => { const f = $('form', d), out = d.returnValue === 'yes' ? Object.fromEntries(new FormData(f)) : null; d.innerHTML = ''; res(out); }, { once: true }));
}

const cell = v => { const s = String(v ?? ''); return '"' + (/^[=+\-@\t\r]/.test(s) ? "'" + s : s).replace(/"/g, '""') + '"'; };  // กันสูตรแฝงใน Excel
export function downloadCSV(name, rows) {
  const file = new Blob(['\uFEFF' + rows.map(r => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  if (window.DTRACK_SAVE) { window.DTRACK_SAVE(name, file); return; }   // ลิงก์ตัวอย่างใช้วิธีบันทึกไฟล์ของแพลตฟอร์ม
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ตารางจากนิยามรายงาน: หัวที่ขึ้นต้นด้วย # ชิดขวาแบบตัวเลข
const show = (v, n) => (n && typeof v === 'number' ? v.toLocaleString('th-TH') : v);
export const reportTable = b => { const N = b.head.map(x => x[0] === '#'), row = (r, tag) => h`<tr>${r.map((v, i) => h`<td class="${N[i] ? 'n' : ''}">${show(v, N[i])}</td>`)}</tr>`;
  return h`<div class="tablewrap"><table class="plain"><thead><tr>${b.head.map((x, i) => h`<th class="${N[i] ? 'n' : ''}">${x.replace(/^#/, '')}</th>`)}</tr></thead><tbody>${b.rows.map(r => row(r))}</tbody>${b.foot && h`<tfoot>${row(b.foot)}</tfoot>`}</table></div>`; };
export const reportRows = r => r.blocks.flatMap((b, i) => [...(i ? [[]] : []), ...(b.h ? [[b.h]] : []), ...(b.kpis ? b.kpis : [b.head.map(x => x.replace(/^#/, '')), ...b.rows, ...(b.foot ? [b.foot] : [])])]);
