// ทำงานก่อนหน้าแรกปรากฏ: เลือกว่าจะโชว์หน้าเข้าระบบทันที หรือพื้นเปล่า (กรณีล็อกอินค้างไว้ เปิดจากลิงก์ในอีเมล หรือโหมดสาธิต)
(function () {
  var c = window.DTRACK_CONFIG || {}, h = location.hash, root = document.documentElement, session = false;
  try { session = Object.keys(sessionStorage).some(function (k) { return /auth-token/.test(k); }); } catch (e) { /* ปิด storage ไว้ */ }
  try { if (localStorage.getItem('dd_demo') === '0') root.classList.add('no-demo'); } catch (e) { /* ปิด storage ไว้ */ }
  if (!c.supabaseUrl || !c.supabaseAnonKey || session || /access_token|error=|demo$/.test(h)) root.classList.add('boot-plain');
})();
