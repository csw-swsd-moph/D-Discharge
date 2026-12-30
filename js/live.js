// เชื่อมต่อฐานข้อมูลจริงผ่าน Supabase (Auth + RPC เท่านั้น ไม่อ่านตารางตรง)
export function createLive(cfg) {
  const linkType = (location.hash.match(/type=(invite|recovery)/) || [])[1];
  const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
    auth: { storage: sessionStorage, persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });
  let needPassword = !!linkType, me = null, email = '';
  const un = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
  const rpc = async (fn, args) => un(await sb.rpc(fn, args));
  const out = () => sb.auth.signOut({ scope: 'local' });
  async function sendCode() {
    const { error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
    // ขอซ้ำภายใน 60 วินาที: รหัสฉบับก่อนยังใช้ได้ ให้ไปหน้ากรอกรหัสต่อ
    if (error && !/only request this after/i.test(error.message)) throw new Error(error.message);
  }

  // คืนขั้นตอนที่ผู้ใช้ต้องทำต่อ: login | password | code | pending | ready
  async function stage() {
    const { session } = un(await sb.auth.getSession());
    if (linkType && location.hash.includes('access_token')) history.replaceState(null, '', location.pathname);
    if (!session) return { step: 'login' };
    if (needPassword) return { step: 'password' };
    me = await rpc('me');
    if (!me.code_ok) {
      if (email) return { step: 'code', email };
      await out(); return { step: 'login' };            // โหลดหน้าใหม่กลางคัน หรือเซสชันครบ 12 ชั่วโมง ให้เริ่มใหม่
    }
    if (!me.active || !me.role) return { step: 'pending', me };
    if (me.hospital_active === false) return { step: 'closed', me };
    return { step: 'ready', me };
  }
  return {
    demo: false, stage,
    async login(addr, password) {
      email = ''; un(await sb.auth.signInWithPassword({ email: addr, password })); me = await rpc('me');
      if (!me.code_ok) { await rpc('login_password_ok'); email = addr; await sendCode(); }
      return stage();
    },
    resend: sendCode,
    async verify(token) { un(await sb.auth.verifyOtp({ email, token, type: 'email' })); await rpc('login_code_ok'); email = ''; return stage(); },
    async setPassword(password) { un(await sb.auth.updateUser({ password })); needPassword = false; await out(); return { step: 'login' }; },
    async forgot(addr) { un(await sb.auth.resetPasswordForEmail(addr, { redirectTo: location.origin + location.pathname })); },
    async logout() { email = ''; await out(); sessionStorage.clear(); },
    requestAccess: (name, hospital) => rpc('request_access', { p_full_name: name, p_hospital: hospital }),
    listCases: ({ q = '', reveal = false } = {}) => rpc('list_cases', { p_q: q, p_reveal: reveal }),
    openCase: id => rpc('open_case', { p_id: id }),
    saveCase: c => rpc('save_case', { p_case: c }),
    addProgress: (id, d) => rpc('add_progress', { p_id: id, p_data: d }),
    deleteCase: (id, reason) => rpc('delete_case', { p_id: id, p_reason: reason }),
    exportCases: (ids, reason) => rpc('export_cases', { p_ids: ids, p_reason: reason }),
    importCases: rows => rpc('import_cases', { p_cases: rows }),
    getSettings: () => rpc('get_settings'),
    saveSettings: s => rpc('save_settings', { p_settings: s }),
    overview: fy => rpc('overview', { p_fy: fy }),
    regionCases: code => rpc('region_cases', { p_hospital: code }),
    areaReport: (from, to, basis) => rpc('area_report', { p_from: from, p_to: to, p_basis: basis }),
    adminReport: (from, to) => rpc('admin_report', { p_from: from, p_to: to }),
    async publicConfig() { try { return await rpc('public_config'); } catch (e) { throw new Error(/could not find the function/i.test(e.message) ? 'DB_NOT_READY' : e.message); } },
    getSystem: () => rpc('get_system'),
    setDemoEnabled: on => rpc('set_demo_enabled', { p_enabled: on }),
    myManuals: () => rpc('my_manuals'),
    setManuals: links => rpc('set_manuals', { p_links: links }),
    listHospitals: () => rpc('list_hospitals'),
    saveHospital: h => rpc('save_hospital', { p_data: h }),
    setHospitalActive: (code, active) => rpc('set_hospital_active', { p_code: code, p_active: active }),
    deleteHospital: code => rpc('delete_hospital', { p_code: code }),
    async inviteUser(u) {
      const { error } = await sb.functions.invoke('invite-user', { body: u });
      if (!error) return;
      let m = '', st = error.context && error.context.status;
      try { m = (await error.context.json()).error || ''; } catch { /* ไม่มีเนื้อหา */ }
      throw new Error(m || (st === 404 || error.name === 'FunctionsFetchError' ? 'INVITE_NOT_INSTALLED' : error.message));
    },
    listUsers: () => rpc('list_users'),
    setUser: u => rpc('set_user', { p_id: u.id, p_role: u.role, p_hospital: u.hospital_code || null, p_region: u.region || null, p_active: u.active }),
    listAudit: () => rpc('list_audit', { p_limit: 300 })
  };
}
