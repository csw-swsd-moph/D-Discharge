// ตั้งค่าการเชื่อมต่อฐานข้อมูล
//
//   ใส่ครบสองค่าแรก  = โหมดใช้งานจริง (มีปุ่มเข้าโหมดสาธิต ซึ่งผู้ดูแลระบบกลางเปิด/ปิดได้ที่เมนู ตั้งค่าระบบ)
//   ปล่อยว่าง         = โหมดสาธิตอย่างเดียว (ข้อมูลสมมติ ปิดหน้าแล้วหาย)
//
// ใส่ได้เฉพาะ "anon" หรือ "publishable" key  ห้ามใส่ service_role / sb_secret_ เด็ดขาด ไฟล์นี้ทุกคนที่เปิดเว็บมองเห็น
window.DTRACK_CONFIG = {
  supabaseUrl: 'https://ljkkjrudhrgvtmtrioik.supabase.co',      // เช่น https://xxxx.supabase.co หรือที่อยู่เซิร์ฟเวอร์บน GDCC
  supabaseAnonKey: 'sb_publishable_PPM5lTmHPY93RL8Gb1FCcw_8gubibtV',
  idleMinutes: 15       // ออกจากระบบอัตโนมัติเมื่อไม่มีการใช้งาน
};
