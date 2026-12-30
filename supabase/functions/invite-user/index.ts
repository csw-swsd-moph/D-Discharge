// ส่งอีเมลเชิญผู้ใช้ใหม่ (Supabase Edge Function ชื่อ invite-user)
//
// ฟังก์ชันนี้ไม่ตัดสินสิทธิ์เอง: ส่งคำขอในนามผู้เชิญไปให้ฐานข้อมูลตรวจ (prepare_invite) ก่อน
// ผ่านแล้วจึงใช้กุญแจลับสั่งส่งอีเมล  กุญแจลับอยู่ในเซิร์ฟเวอร์เท่านั้น ไม่ผ่านเบราว์เซอร์
//
// ตั้งค่า Secret ก่อนใช้: SITE_URL = ที่อยู่เว็บเต็ม เช่น https://ชื่อบัญชี.github.io/ชื่อrepo/
import { createClient } from 'npm:@supabase/supabase-js@2';

const env = (k: string) => Deno.env.get(k) ?? '';
const secretKey = () => {
  try { const k = JSON.parse(env('SUPABASE_SECRET_KEYS')).default; if (k) return k; } catch { /* โครงการที่ยังใช้กุญแจแบบเดิม */ }
  return env('SUPABASE_SERVICE_ROLE_KEY');
};

Deno.serve(async (req: Request) => {
  const site = env('SITE_URL');
  const headers: Record<string, string> = { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': site ? new URL(site).origin : 'null',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS', Vary: 'Origin' };
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers });
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (req.method !== 'POST') return reply(405, { error: 'METHOD' });
  if (!site) return reply(500, { error: 'INVITE_SITE_URL' });

  const authorization = req.headers.get('Authorization') ?? '', apikey = req.headers.get('apikey') ?? '';
  if (!authorization || !apikey) return reply(401, { error: 'NOT_SIGNED_IN' });
  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return reply(400, { error: 'REQUIRED_FIELDS' }); }

  const options = { auth: { persistSession: false, autoRefreshToken: false } };
  const caller = createClient(env('SUPABASE_URL'), apikey, { ...options, global: { headers: { Authorization: authorization } } });
  const { data: email, error } = await caller.rpc('prepare_invite', {
    p_email: String(b.email ?? ''), p_full_name: String(b.full_name ?? ''), p_role: String(b.role ?? ''), p_hospital: b.hospital_code || null, p_region: b.region || null });
  if (error) return reply(400, { error: error.message });

  const admin = createClient(env('SUPABASE_URL'), secretKey(), options);
  const sent = await admin.auth.admin.inviteUserByEmail(email, { redirectTo: site });
  if (sent.error) {
    console.error('invite failed:', sent.error.code ?? sent.error.message);
    await caller.rpc('cancel_invite', { p_email: email });
    return reply(502, { error: /rate limit/i.test(sent.error.message) ? 'INVITE_RATE_LIMIT' : 'INVITE_SEND_FAILED' });
  }
  return reply(200, { ok: true });
});
