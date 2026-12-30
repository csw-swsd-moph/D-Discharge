-- ============================================================================
-- D-Discharge ไฟล์ 4/4 รันครั้งเดียวตอนติดตั้ง ทำทีละขั้น
-- ============================================================================

-- ขั้นที่ 1 สร้างกุญแจเข้ารหัส (ก่อนบันทึกข้อมูลแรก ห้ามรันซ้ำ)
select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'dtrack_pii_key', 'กุญแจเข้ารหัสชื่อ HN AN ของ D-Discharge');

-- ขั้นที่ 2 คัดลอกกุญแจไปเก็บในที่ปลอดภัยนอกระบบ (ตู้นิรภัย / password manager ของหน่วยงาน)
-- ถ้ากุญแจหาย ชื่อและ HN ทั้งหมดจะถอดรหัสไม่ได้อีก
select decrypted_secret from vault.decrypted_secrets where name = 'dtrack_pii_key';

-- ขั้นที่ 3 หลังเชิญผู้ดูแลระบบคนแรกทางอีเมลแล้ว ให้เปลี่ยนอีเมลด้านล่างแล้วรัน
-- update private.profiles set role = 'sysadmin', active = true, full_name = 'ชื่อ-สกุล' where email = 'admin@หน่วยงาน.go.th';
