/*!
 * app.js — ระบบจัดตารางเวรพยาบาล AI (v2)
 * Credit : Witsanukorn Oya
 * ข้อมูลทั้งหมดเก็บใน localStorage ของเบราว์เซอร์เครื่องนี้เท่านั้น
 */
'use strict';

/* ══════════════ ค่าคงที่ ══════════════ */
const LS_KEY = 'hnss_v2';
const LS_OLD = 'ระบบเวรชลบุรี_v42_Masterpiece';
const LEVELS = ['หนต.', 'L5', 'L4', 'L3', 'L2', 'L1', 'PN', 'NA'];
const LEVEL_RANK = { 'หนต.': 6, L5: 5, L4: 4, L3: 3, L2: 2, L1: 1, PN: 0, NA: -1 };
const DOUBLE_OK = ['L5', 'L4', 'L3', 'L2', 'L1'];          // ระดับที่ควงเวรได้ (ตามโค้ดเดิม)
const MONTHS_TH = ['มกราคม','กุมภาพันธ์','มีนาคม','เมษายน','พฤษภาคม','มิถุนายน','กรกฎาคม','สิงหาคม','กันยายน','ตุลาคม','พฤศจิกายน','ธันวาคม'];
const WD = ['อา','จ','อ','พ','พฤ','ศ','ส'];
const WD_FULL = ['อาทิตย์','จันทร์','อังคาร','พุธ','พฤหัสบดี','ศุกร์','เสาร์'];
const NURSE_COLORS = ['#FBBF24','#22D3EE','#E879F9','#A3E635','#FB923C','#2DD4BF','#818CF8','#F472B6','#60A5FA','#F59E0B'];

const PRESETS = {
  gov: {
    shifts: [
      { c:'ช', n:'เช้า', t:'08:00–16:00', norm:0,   ot:800, min:5, tgt:5, minSenior:0, col:'#FBBF24' },
      { c:'บ', n:'บ่าย', t:'16:00–24:00', norm:360, ot:800, min:3, tgt:3, minSenior:0, col:'#E879F9' },
      { c:'ด', n:'ดึก',  t:'24:00–08:00', norm:360, ot:800, min:2, tgt:2, minSenior:0, col:'#22D3EE' },
    ],
    workWeekdays: [1,2,3,4,5],
    autoTarget: true,
    target: 20,
    rules: { noNightToMorning:true, allowDouble:true, noDoubleTwoDays:true, maxConsec:7, minRest:0, otEnabled:true, pattern:'บ,บ,ด,ด', maxNightRun:2, spread:true, restAfterNights:true },
  },
  priv: {
    shifts: [
      { c:'D', n:'Day',   t:'08:00–20:00', norm:0, ot:0, min:4, tgt:4, minSenior:0, col:'#FBBF24' },
      { c:'N', n:'Night', t:'20:00–08:00', norm:0, ot:0, min:3, tgt:3, minSenior:0, col:'#22D3EE' },
    ],
    workWeekdays: [1,2,3,4,5],
    autoTarget: true,
    target: 20,
    rules: { noNightToMorning:true, allowDouble:false, noDoubleTwoDays:true, maxConsec:5, minRest:0, otEnabled:true, pattern:'', maxNightRun:2, spread:true, restAfterNights:true },
  },
};
const DEFAULT_LEAVES = [
  { c:'Va', n:'พักร้อน', pay:0, col:'#A3E635' },
  { c:'ลป', n:'ลาป่วย',  pay:0, col:'#FB7185' },
  { c:'ลก', n:'ลากิจ',   pay:0, col:'#FB923C' },
  { c:'ปช', n:'ประชุม',  pay:0, col:'#2DD4BF' },
];
const DEMO_NURSES = [
  ['นางสมใจ รักษาดี','หนต.'],['นายภูผา มั่นคง','L5'],['น.ส.ดวงดาว สว่างไสว','L5'],
  ['น.ส.พิมพ์ใจ สดใส','L4'],['น.ส.อรุณรัตน์ ฟ้าใหม่','L4'],['น.ส.นภัสสร กว้างไกล','L4'],
  ['น.ส.ธารทิพย์ ร่มเย็น','L4'],['น.ส.วิภาวดี ดีเลิศ','L2'],['น.ส.กานต์ธิดา เมตตา','L2'],['น.ส.มาลี สวยงาม','L1'],
];

/* วันหยุดราชการไทย (เดือนนับจาก 1) — ตรวจสอบกับประกาศจริงทุกปี กดหัววันที่เพื่อแก้ได้
   2569: ตามประกาศ ครม. · 2570: ใช้ประกาศวันหยุดธนาคาร ธปท. ที่ 37/2569 ไปก่อน (ประกาศราชการฉบับเต็มยังไม่ออก) */
const TH_HOLIDAYS = {
  2026: {
    '1-1':'วันขึ้นปีใหม่', '1-2':'วันหยุดพิเศษ', '3-3':'วันมาฆบูชา', '4-6':'วันจักรี',
    '4-13':'วันสงกรานต์', '4-14':'วันสงกรานต์', '4-15':'วันสงกรานต์', '5-1':'วันแรงงาน', '5-4':'วันฉัตรมงคล',
    '5-31':'วันวิสาขบูชา', '6-1':'ชดเชยวันวิสาขบูชา', '6-3':'วันเฉลิมฯ พระราชินี', '7-28':'วันเฉลิมฯ ร.10',
    '7-29':'วันอาสาฬหบูชา', '7-30':'วันเข้าพรรษา', '8-12':'วันแม่แห่งชาติ', '10-13':'วันนวมินทรมหาราช',
    '10-23':'วันปิยมหาราช', '12-5':'วันพ่อแห่งชาติ', '12-7':'ชดเชยวันพ่อแห่งชาติ', '12-10':'วันรัฐธรรมนูญ', '12-31':'วันสิ้นปี',
  },
  2027: {
    '1-1':'วันขึ้นปีใหม่', '2-21':'วันมาฆบูชา', '2-22':'ชดเชยวันมาฆบูชา', '4-6':'วันจักรี',
    '4-13':'วันสงกรานต์', '4-14':'วันสงกรานต์', '4-15':'วันสงกรานต์', '5-1':'วันแรงงาน', '5-3':'ชดเชยวันแรงงาน',
    '5-4':'วันฉัตรมงคล', '5-20':'วันวิสาขบูชา', '6-3':'วันเฉลิมฯ พระราชินี', '7-18':'วันอาสาฬหบูชา', '7-19':'ชดเชยวันอาสาฬหบูชา',
    '7-28':'วันเฉลิมฯ ร.10', '8-12':'วันแม่แห่งชาติ', '10-13':'วันนวมินทรมหาราช', '10-23':'วันปิยมหาราช', '10-25':'ชดเชยวันปิยมหาราช',
    '12-5':'วันพ่อแห่งชาติ', '12-6':'ชดเชยวันพ่อแห่งชาติ', '12-10':'วันรัฐธรรมนูญ', '12-31':'วันสิ้นปี',
  },
};
/* ปีอื่นๆ: ใช้เฉพาะวันหยุดวันที่ตายตัว (ไม่มีวันพระและวันชดเชย) */
const TH_FIXED = { '1-1':'วันขึ้นปีใหม่', '4-6':'วันจักรี', '4-13':'วันสงกรานต์', '4-14':'วันสงกรานต์', '4-15':'วันสงกรานต์',
  '5-1':'วันแรงงาน', '5-4':'วันฉัตรมงคล', '6-3':'วันเฉลิมฯ พระราชินี', '7-28':'วันเฉลิมฯ ร.10', '8-12':'วันแม่แห่งชาติ',
  '10-13':'วันนวมินทรมหาราช', '10-23':'วันปิยมหาราช', '12-5':'วันพ่อแห่งชาติ', '12-10':'วันรัฐธรรมนูญ', '12-31':'วันสิ้นปี' };

const clone = o => JSON.parse(JSON.stringify(o));
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const baht = n => n ? '฿' + n.toLocaleString('th-TH') : '–';

/* ══════════════ สถานะ (DB) ══════════════ */
function freshDB() {
  const now = new Date();
  const p = PRESETS.gov;
  return {
    v: 2,
    org: { hospital: '', ward: 'หอผู้ป่วย' },
    profile: 'gov',
    shifts: clone(p.shifts),
    leaves: clone(DEFAULT_LEAVES),
    rules: clone(p.rules),
    seniorLevel: 'L4',
    useThaiHolidays: true,
    headShift: null,                 // null = กะแรก
    workWeekdays: clone(p.workWeekdays),
    autoTarget: p.autoTarget,
    defaultTarget: p.target,
    nurses: DEMO_NURSES.map(([name, pos], k) => ({ id: k + 1, name, pos })),
    nextId: DEMO_NURSES.length + 1,
    months: {},
    cur: { y: now.getFullYear(), m: now.getMonth() },
  };
}
let DB = freshDB();
let lockMode = false, reqMode = false, BUSY = false, RUN = 0, editingId = null, saveTimer = null;
const PREV_K = 7;            // จำนวนวันท้ายเดือนก่อนที่ใช้ตรวจกฎข้ามเดือน (เบื้องหลัง)
const PREV_SHOW = 1;         // แสดงบนตารางเฉพาะวันสุดท้ายของเดือนก่อน

function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { localStorage.setItem(LS_KEY, JSON.stringify(DB)); }
    catch (e) { toast('⚠️ บันทึกไม่ได้ (พื้นที่เบราว์เซอร์เต็มหรือถูกปิด) — กรุณาสำรองเป็นไฟล์', 'warn', 5000); }
  }, 150);
}
function load() {
  let raw = null;
  try { raw = localStorage.getItem(LS_KEY); } catch (e) {}
  if (raw) {
    try { DB = Object.assign(freshDB(), JSON.parse(raw)); if (DB.rules && DB.rules.pattern === undefined) DB.rules.pattern = DB.profile === 'gov' ? 'บ,บ,ด,ด' : ''; if (DB.rules && DB.rules.maxNightRun === undefined) DB.rules.maxNightRun = 2; if (DB.rules && DB.rules.spread === undefined) DB.rules.spread = true; if (DB.rules && DB.rules.restAfterNights === undefined) DB.rules.restAfterNights = true; return 'loaded'; } catch (e) {}
  }
  try {
    const old = localStorage.getItem(LS_OLD);
    if (old) { migrateV42(JSON.parse(old)); save(); return 'migrated'; }
  } catch (e) { console.warn('migrate failed', e); }
  return 'new';
}

/* ย้ายข้อมูลจากเวอร์ชันเดิม (script.js v42) */
function migrateV42(o) {
  const db = freshDB();
  if (o.ชื่อหอ) db.org.ward = o.ชื่อหอ;
  if (Array.isArray(o.วันทำการปกติ)) db.workWeekdays = o.วันทำการปกติ.slice();
  if (o.เป้าวันทำการต่อเดือน) { db.defaultTarget = +o.เป้าวันทำการต่อเดือน; db.autoTarget = false; }
  const sh = db.shifts;
  if (o.เป้าจำนวนเช้าต่อวัน != null) { sh[0].min = sh[0].tgt = +o.เป้าจำนวนเช้าต่อวัน; }
  if (o.เป้าจำนวนบ่ายต่อวัน != null) { sh[1].min = sh[1].tgt = +o.เป้าจำนวนบ่ายต่อวัน; }
  if (o.เป้าจำนวนดึกต่อวัน  != null) { sh[2].min = sh[2].tgt = +o.เป้าจำนวนดึกต่อวัน; }
  if (o.อัตราค่าเวรปกติ != null) { sh[1].norm = sh[2].norm = +o.อัตราค่าเวรปกติ; }
  if (o.อัตราค่าโอที != null) { sh.forEach(s => s.ot = +o.อัตราค่าโอที); }
  if (Array.isArray(o.รายชื่อพยาบาล) && o.รายชื่อพยาบาล.length) {
    db.nurses = o.รายชื่อพยาบาล.map(n => ({ id: n.รหัส, name: n.ชื่อ, pos: n.ตำแหน่ง }));
    db.nextId = Math.max(...db.nurses.map(n => n.id)) + 1;
  }
  Object.entries(o.วันหยุดพิเศษ || {}).forEach(([mk, list]) => { monthOf(db, mk).holidays = list.slice(); });
  Object.entries(o.ข้อมูลเวร || {}).forEach(([k, v]) => {
    const [mk, id, row, day] = k.split('|');
    const [y, m] = mk.split('-').map(Number);
    const days = new Date(y, m + 1, 0).getDate();
    const mo = monthOf(db, mk);
    if (!mo.sched[id]) mo.sched[id] = { r0: Array(days).fill('0'), r1: Array(days).fill('0') };
    const d = +day - 1;
    if (d >= 0 && d < days) mo.sched[id][+row === 0 ? 'r0' : 'r1'][d] = v;
  });
  DB = db;
  setTimeout(() => toast('📦 ย้ายข้อมูลจากเวอร์ชันเดิมเรียบร้อย (รายชื่อ วันหยุด และตารางเวร)', 'ok', 5000), 300);
}

/* ══════════════ เดือน / วัน ══════════════ */
const mKey = () => `${DB.cur.y}-${DB.cur.m}`;
function monthOf(db, key) {
  if (!db.months[key]) db.months[key] = { override: {}, target: null, sched: {}, locks: {} };
  const mo = db.months[key];
  mo.sched = mo.sched || {}; mo.locks = mo.locks || {}; mo.override = mo.override || {}; mo.req = mo.req || {}; mo.reqLock = mo.reqLock || {};
  if (Array.isArray(mo.holidays)) { mo.holidays.forEach(d => { mo.override[d] = true; }); delete mo.holidays; }   // ย้ายจากรุ่นก่อน
  return mo;
}
const M = () => monthOf(DB, mKey());
const DAYS = () => new Date(DB.cur.y, DB.cur.m + 1, 0).getDate();
function holidayName(day, y = DB.cur.y, m = DB.cur.m) {
  if (DB.useThaiHolidays === false) return '';
  const k = `${m + 1}-${day}`;
  return (TH_HOLIDAYS[y] ? TH_HOLIDAYS[y][k] : TH_FIXED[k]) || '';
}
function baseHol(day) {                    // วันหยุดตามปกติ (เสาร์-อาทิตย์ + วันหยุดราชการ)
  const wd = new Date(DB.cur.y, DB.cur.m, day).getDay();
  return !DB.workWeekdays.includes(wd) || !!holidayName(day);
}
function isHol(day) {
  const ov = M().override;
  return has(ov, day) ? !!ov[day] : baseHol(day);
}
// จำนวนคนต่อกะของแต่ละวัน: วันหยุด/เสาร์-อาทิตย์ใช้ค่า "วันหยุด" ถ้ากำหนดไว้ (เว้นว่าง = เท่าวันปกติ)
const numOrNull = v => (v === '' || v == null || isNaN(+v)) ? null : Math.max(0, +v);
const minHolOf = s => numOrNull(s.minH);
const tgtHolOf = s => numOrNull(s.tgtH) ?? minHolOf(s);
const minOn = (s, d) => (isHol(d + 1) && minHolOf(s) != null) ? minHolOf(s) : (+s.min || 0);
const tgtOn = (s, d) => (isHol(d + 1) && tgtHolOf(s) != null) ? tgtHolOf(s) : (+s.tgt || 0);
// เงื่อนไขรายบุคคล: ลงได้เฉพาะกะเดียว (เช่น รอง หนต./ป่วย/เตรียมคลอด) และ/หรือ ไม่รับ OT
const onlyOf = n => (!isHead(n) && n.only && shiftOf(n.only)) ? n.only : '';
const noOTOf = n => !isHead(n) && !!n.noOT;
const noHolOf = n => !isHead(n) && !!n.noHol;
// คนที่ไม่มีวันทำการ ลงได้เฉพาะแถว OT มี 3 แบบ
//   reserve = เวรเสริม รอคนจัดใส่ให้ · resAuto = เวรเสริม AI จัดให้เฉพาะช่องที่ขาด · otOnly = ดึงอัตรากำลังมาส่งเวร OT (AI เกลี่ย OT ร่วมกับคนในหอ)
const isReserve = n => !isHead(n) && !!(n.reserve || n.resAuto || n.otOnly);
const isOtStaff = n => !isHead(n) && !!n.otOnly && !n.reserve && !n.resAuto;
const isAiRes = n => !isHead(n) && !n.reserve && !!(n.resAuto || n.otOnly);      // AI จัดให้ได้เลย
const condText = n => [isOtStaff(n) ? '💰 เฉพาะ OT' : isAiRes(n) ? '🙋 เสริมที่ขาด' : isReserve(n) ? '🙋 เวรเสริม' : '', onlyOf(n) ? 'เฉพาะ ' + onlyOf(n) : '', noOTOf(n) ? 'ไม่มี OT' : '', noHolOf(n) ? 'หยุดวันหยุด' : ''].filter(Boolean);
const holList = () => { const a = []; for (let d = 1; d <= DAYS(); d++) if (isHol(d)) a.push(d); return a; };
function workDaysInMonth() { let n = 0; for (let d = 1; d <= DAYS(); d++) if (!isHol(d)) n++; return n; }
function monthTarget() {
  const mo = M();
  if (mo.target != null) return mo.target;
  return DB.autoTarget ? workDaysInMonth() : DB.defaultTarget;
}
const isHead = n => !!n && String(n.pos || '').includes('หนต');
const headShiftCode = () => (DB.headShift && shiftOf(DB.headShift)) ? DB.headShift : (DB.shifts[0] ? DB.shifts[0].c : '');
const isSenior = n => (LEVEL_RANK[n.pos] ?? 0) >= (LEVEL_RANK[DB.seniorLevel] ?? 4);
// ไม่มีใครในหอถึงระดับอาวุโสที่ตั้งไว้ → ไม่ใช้เงื่อนไขอาวุโส (ไม่งั้นจะขาดทุกกะตลอดเดือน)
const seniorUsable = () => DB.nurses.some(n => !isHead(n) && (!isReserve(n) || isAiRes(n)) && isSenior(n));
const minSenOf = s => (+s.minSenior > 0 && seniorUsable()) ? +s.minSenior : 0;
const canDouble = n => DOUBLE_OK.includes(n.pos) || !!DB.rules.doublePN;
function nurseTarget(n) {
  if (isReserve(n)) return 0;
  let t = (n.target != null && n.target !== '') ? +n.target : monthTarget();
  if (isHead(n)) t = Math.min(t, workDaysInMonth());
  return t;
}
function row(n) {                       // ตารางของพยาบาลคนนี้ในเดือนปัจจุบัน
  const mo = M(), D = DAYS();
  let r = mo.sched[n.id];
  if (!r) r = mo.sched[n.id] = { r0: Array(D).fill('0'), r1: Array(D).fill('0') };
  if (r.r0.length !== D) { r.r0 = r.r0.slice(0, D).concat(Array(Math.max(0, D - r.r0.length)).fill('0')); }
  if (r.r1.length !== D) { r.r1 = r.r1.slice(0, D).concat(Array(Math.max(0, D - r.r1.length)).fill('0')); }
  return r;
}
const lockKey = (id, r, d) => `${id}|${r}|${d}`;
const isLocked = (id, r, d) => has(M().locks, lockKey(id, r, d));

/* ══════════════ กะ ══════════════ */
function parseT(t) {
  const parts = String(t).split(/[–\-]/).map(x => x.trim());
  const p = x => { const [h, m] = x.split(':').map(Number); return (h || 0) + (m || 0) / 60; };
  const st = p(parts[0] || '0'), en = p(parts[1] || '0');
  let hrs = ((en - st) % 24 + 24) % 24; if (hrs === 0) hrs = 24;
  return { start: st, hours: hrs };
}
const shiftOf = c => DB.shifts.find(s => s.c === c);
const leaveOf = c => DB.leaves.find(l => l.c === c);
const isNight = s => { const { start } = parseT(s.t); return start >= 19 || start < 5; };
const nightCodes = () => DB.shifts.filter(isNight).map(s => s.c);
// กะที่ใช้เป็น OT ก่อน = กะกลางวันกะแรก (เช้า / Day)
const otFirstCode = () => { const s = DB.shifts.find(x => { const { start } = parseT(x.t); return start >= 5 && start < 12; }); return s ? s.c : null; };
const maxNightRun = () => (DB.rules.maxNightRun === undefined ? 2 : +DB.rules.maxNightRun || 0);
function derivedRules() {
  const R = DB.rules, S = DB.shifts.map(s => ({ ...s, ...parseT(s.t) }));
  const nights = S.filter(s => s.start >= 19 || s.start < 5 || s.start >= 24);
  const days = S.filter(s => !nights.includes(s));
  const morning = days.length ? days.reduce((a, b) => (a.start <= b.start ? a : b)) : null;
  const forbidPairs = [];
  if (R.noNightToMorning && morning) nights.forEach(n => forbidPairs.push({ from: n.c, to: morning.c }));
  const allowedDouble = [];
  if (R.allowDouble) {
    for (const a of S) for (const b of S) {
      if (a === b || nights.includes(b) || nights.includes(a)) continue;
      if (Math.abs(((a.start + a.hours) % 24) - (b.start % 24)) < 1e-6) allowedDouble.push([a.c, b.c]);
    }
  }
  // ควง เช้า+ดึก (ช 08–16 แล้วขึ้น ด 24:00): มีเวลาพักระหว่างเวรอย่างน้อย 8 ชม.
  if (R.allowDouble && R.doubleMN && morning) for (const n of nights) {
    const st = n.start < morning.start ? n.start + 24 : n.start;
    if (st - (morning.start + morning.hours) >= 8 - 1e-6) allowedDouble.push([morning.c, n.c]);
  }
  return {
    maxConsecutive: +R.maxConsec || 0,
    forbidPairs, allowedDouble,
    forbidConsecutiveDouble: !!R.noDoubleTwoDays,
    minRestHours: +R.minRest || 0,
    otEnabled: !!R.otEnabled,
    nightCodes: nights.map(n => n.c),
    restAfterNights: !!R.restAfterNights,
  };
}

/* ชุดเวรแบบหัวหน้าหอ (เช่น ด,ด,บ,บ) */
function patternArr() {
  const a = String(DB.rules.pattern || '').split(/[,\s\-–]+/).map(x => x.trim()).filter(Boolean);
  return a.length >= 2 && a.every(c => shiftOf(c)) ? a : null;
}
/* ══════════════ 🧠 เรียนรู้จากเดือนก่อนๆ (เก็บในเครื่องนี้เท่านั้น) ══════════════
   1) การแก้ไขของหัวหน้าหอหลัง AI จัด (เทียบกับภาพตาราง AI ที่เก็บไว้ตอนจัดเสร็จ) → น้ำหนักมาก
   2) ตารางที่ไม่ได้มาจาก AI (นำเข้าจาก Excel / จัดเอง) → นิสัยการลงเวรตามวันในสัปดาห์ → น้ำหนักน้อย
   ผลลัพธ์: คะแนนความชอบ −1…+1 ของ (คน · วันในสัปดาห์ · กะ) ให้ AI ใช้เป็นตัวตัดสินเมื่อทางเลือกอื่นเท่ากัน */
const WD_TH = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
function learnProfile() {
  const codes = DB.shifts.map(s => s.c), cur = mKey();
  const since = DB.learnSince || '';
  const keyNum = k => { const [y, m] = k.split('-').map(Number); return y * 12 + m; };
  const ids = new Set(DB.nurses.filter(n => !isHead(n) && !onlyOf(n) && !isReserve(n)).map(n => n.id));
  const st = {};                                   // id → {obs[7], cnt[7][c], all{c}, total, edit[7][c]}
  const S0 = id => st[id] || (st[id] = { obs: Array(7).fill(0), cnt: Array.from({ length: 7 }, () => ({})), all: {}, total: 0, edit: Array.from({ length: 7 }, () => ({})), edits: 0 });
  let months = 0, edits = 0;
  for (const key of Object.keys(DB.months)) {
    if (key === cur || (since && keyNum(key) < keyNum(since))) continue;
    const mo = DB.months[key]; if (!mo || !mo.sched) continue;
    const [y, m] = key.split('-').map(Number), D = new Date(y, m + 1, 0).getDate();
    let used = false;
    for (const idStr of Object.keys(mo.sched)) {
      const id = +idStr; if (!ids.has(id)) continue;
      const r = mo.sched[idStr], a = mo.ai && mo.ai[idStr];
      if (!r || !r.r1 || !r.r1.some(v => v && v !== '0')) continue;
      const x = S0(id); used = true;
      for (let d = 0; d < D; d++) {
        const wd = new Date(y, m, d + 1).getDay();
        const fin = [r.r0 && r.r0[d], r.r1[d]].filter(v => codes.includes(v));
        if (a) {                                   // มีภาพตาราง AI → เรียนเฉพาะช่องที่หัวหน้าหอแก้
          for (const row of ['r0', 'r1']) {
            const f = r[row] && r[row][d], o = a[row] && a[row][d];
            if (f === o) continue;
            if (codes.includes(f)) { x.edit[wd][f] = (x.edit[wd][f] || 0) + 1; }
            if (codes.includes(o)) { x.edit[wd][o] = (x.edit[wd][o] || 0) - 1; }
            if (codes.includes(f) || codes.includes(o)) { x.edits++; edits++; }
          }
        } else {                                   // ตารางจัดเอง/นำเข้า → นิสัยตามวันในสัปดาห์
          x.obs[wd]++; x.total++;
          for (const c of fin) { x.cnt[wd][c] = (x.cnt[wd][c] || 0) + 1; x.all[c] = (x.all[c] || 0) + 1; }
        }
      }
    }
    if (used) months++;
  }
  const byId = {}, insights = [];
  const clip = v => Math.max(-1, Math.min(1, v));
  for (const [idStr, x] of Object.entries(st)) {
    const prof = Array.from({ length: 7 }, () => ({}));
    let any = false;
    for (let wd = 0; wd < 7; wd++) for (const c of codes) {
      let v = 0;
      if (x.total >= 20 && x.obs[wd] >= 3) v += 0.6 * ((x.cnt[wd][c] || 0) / x.obs[wd] - (x.all[c] || 0) / x.total);
      if (x.edit[wd][c]) v += 0.5 * x.edit[wd][c];
      v = clip(v);
      if (Math.abs(v) >= 0.05) { prof[wd][c] = +v.toFixed(3); any = true; }
    }
    if (!any) continue;
    byId[idStr] = prof;
    const n = DB.nurses.find(q => q.id === +idStr);
    for (let wd = 0; wd < 7; wd++) for (const [c, v] of Object.entries(prof[wd])) {
      if (Math.abs(v) < 0.35) continue;
      const sh = shiftOf(c), e = x.edit[wd][c] || 0;
      insights.push({ v: Math.abs(v), text: `${n ? n.name : '#' + idStr} · วัน${WD_TH[wd]} ${v > 0 ? 'มักได้' : 'มักไม่ได้'} ${sh ? sh.n : c} (${c})${e ? ` · คุณแก้ ${Math.abs(e)} ครั้ง` : ''}` });
    }
  }
  insights.sort((p, q) => q.v - p.v);
  return { byId, months, edits, insights: insights.map(i => i.text) };
}
function resetLearning() {
  if (!confirm('ล้างสิ่งที่ AI เรียนรู้ทั้งหมด? (ตารางเวรไม่หาย · จะเริ่มเรียนรู้ใหม่จากเดือนนี้เป็นต้นไป)')) return;
  DB.learnSince = mKey();
  Object.values(DB.months).forEach(mo => { if (mo) delete mo.ai; });
  save(); toast('🧠 ล้างสิ่งที่เรียนรู้แล้ว', 'ok'); renderDrawer && renderDrawer();
}

function patStats() {                      // จำนวนชุดที่ตรงแบบ / ชุดทั้งหมด ในเดือนนี้
  const pat = patternArr(); if (!pat) return null;
  let tot = 0, ok = 0;
  DB.nurses.forEach(n => {
    if (isHead(n)) return;
    const pv = prevTail(n).r1, seq = pv.concat(row(n).r1), K = pv.length;
    let t = 0;
    while (t < seq.length) {
      if (!pat.includes(seq[t])) { t++; continue; }
      let e = t; while (e < seq.length && pat.includes(seq[e])) e++;
      if (e > K) {
        tot++;
        const R = seq.slice(t, e), cut = e === seq.length;
        const good = cut ? R.every((c, k) => k < pat.length && c === pat[k]) : (R.length === pat.length && R.every((c, k) => c === pat[k]));
        if (good) ok++;
      }
      t = e;
    }
  });
  return { tot, ok, pat };
}

/* ══════════════ ค่าตอบแทน (ใช้ร่วมกันทั้งหน้าจอและ Excel) ══════════════ */
function payOf(n) {
  const r = row(n), head = isHead(n);
  const res = { work: 0, mainCnt: 0, paidCnt: 0, mainPay: 0, otCnt: 0, otPay: 0, leaveCnt: 0, leavePay: 0, byShift: {}, byLeave: {} };
  DB.shifts.forEach(s => res.byShift[s.c] = { main: 0, ot: 0 });
  DB.leaves.forEach(l => res.byLeave[l.c] = 0);
  r.r1.forEach(c => {
    const s = shiftOf(c), l = leaveOf(c);
    if (s) { res.work++; res.mainCnt++; res.byShift[c].main++; if ((+s.norm || 0) > 0) { res.paidCnt++; res.mainPay += +s.norm; } }
    else if (l) { res.work++; res.leaveCnt++; res.leavePay += +l.pay || 0; res.byLeave[c]++; }
  });
  if (!head) r.r0.forEach(c => {
    const s = shiftOf(c);
    if (s) { res.otCnt++; res.otPay += +s.ot || 0; res.byShift[c].ot++; }
  });
  res.total = res.mainPay + res.otPay + res.leavePay;
  return res;
}
function dayCount(d, c) {
  let n = 0;
  DB.nurses.forEach(nu => { const r = row(nu); if (r.r0[d] === c) n++; if (r.r1[d] === c) n++; });
  return n;
}
function seniorCount(d, c) {
  let n = 0;
  DB.nurses.forEach(nu => { if (!isSenior(nu)) return; const r = row(nu); if (r.r0[d] === c || r.r1[d] === c) n++; });
  return n;
}

/* ══════════════ เวรปลายเดือนก่อน (ใช้ตรวจกฎข้ามเดือน · แก้ได้เพราะมีการแลกเวร) ══════════════ */
function prevYM() { let { y, m } = DB.cur; m--; if (m < 0) { m = 11; y--; } return { y, m }; }
function prevDays() {                       // วันที่ของเดือนก่อน เช่น [25..31]
  const { y, m } = prevYM(), last = new Date(y, m + 1, 0).getDate();
  return Array.from({ length: PREV_K }, (_, k) => last - PREV_K + 1 + k);
}
function prevTail(n) {
  const mo = M();
  if (mo.prev && mo.prev[n.id]) return mo.prev[n.id];
  const { y, m } = prevYM(), pm = DB.months[`${y}-${m}`], src = pm && pm.sched && pm.sched[n.id];
  const last = new Date(y, m + 1, 0).getDate();
  const cut = a => Array.from({ length: PREV_K }, (_, k) => (a && a[last - PREV_K + k]) || '0');
  return { r0: cut(src && src.r0), r1: cut(src && src.r1), auto: true };
}
function prevClick(id, r, k) {
  const n = DB.nurses.find(x => x.id === id); if (!n || (isHead(n) && r === 0)) return;
  const mo = M(); mo.prev = mo.prev || {};
  const t = prevTail(n);
  const cur = mo.prev[id] || (mo.prev[id] = { r0: t.r0.slice(), r1: t.r1.slice() });
  const seq = ['0', ...DB.shifts.map(s => s.c), ...(r ? DB.leaves.map(l => l.c) : [])];
  const arr = cur[r ? 'r1' : 'r0'];
  arr[k] = seq[(seq.indexOf(arr[k]) + 1) % seq.length];
  render();
}
function resetPrev() {
  if (!M().prev || !Object.keys(M().prev).length) { toast('เวรเดือนก่อนดึงจากตารางเดือนก่อนอยู่แล้ว'); return; }
  if (!confirm('ดึงเวรปลายเดือนก่อนจากตารางเดือนก่อนใหม่? (ที่แก้ไว้จะหาย)')) return;
  delete M().prev; render(); toast('↺ ดึงเวรเดือนก่อนใหม่แล้ว');
}
const prevEdited = n => !!(M().prev && M().prev[n.id]);

/* ══════════════ คำขอรายบุคคล ══════════════ */
const reqKey = (id, d) => `${id}|${d}`;
function reqOf(id, d) { return M().req[reqKey(id, d)] || ''; }
const isReqLocked = (id, d) => !!M().reqLock[reqKey(id, d)];
// ล็อกคำขอแล้วลงตารางให้ทันที: ขอหยุด = ว่างทั้งวัน · ขอเวร = ลงกะนั้น
function applyReqLock(n, d) {
  const q = reqOf(n.id, d); if (!q || !isReqLocked(n.id, d) || isHead(n)) return;
  const r = row(n), set = (k, v) => { const rr = k === 'r1' ? 1 : 0; if (!isLocked(n.id, rr, d) && !(rr && leaveOf(r.r1[d]))) r[k][d] = v; };
  if (q === 'OFF') { set('r0', '0'); set('r1', '0'); }
  else { const [t, c] = q.split(':');
    if (t === 'W' && shiftOf(c)) { if (isReserve(n)) set('r0', c); else { if (r.r0[d] === c) set('r0', '0'); set('r1', c); } }
    if (t === 'N') { if (r.r0[d] === c) set('r0', '0'); if (r.r1[d] === c) set('r1', '0'); } }
}
function toggleReqLock(id, d) {
  const n = DB.nurses.find(x => x.id === id), k = reqKey(id, d), q = reqOf(id, d); if (!n || !q) return;
  const el = document.getElementById('reqMenu'); if (el) el.remove();
  if (M().reqLock[k]) { delete M().reqLock[k]; toast('🔓 ปลดล็อกคำขอ · AI จะพยายามทำตาม แต่ให้คนครบก่อน'); }
  else {
    if (q.startsWith('W:') && onlyOf(n) && q.slice(2) !== onlyOf(n)) { toast(`⚠️ ${n.name} ตั้งไว้ "เฉพาะ ${onlyOf(n)}" จึงล็อกขอเวร ${q.slice(2)} ไม่ได้`, 'warn', 5000); return; }
    M().reqLock[k] = 1; applyReqLock(n, d); toast(`🔒 ล็อกคำขอ: ${n.name} วันที่ ${d + 1} · ${reqLabel(q).text}`, 'ok');
  }
  render();
}
// คำที่แสดงในวันขอหยุดที่ได้หยุดจริง (ค่าตั้งต้น off) · ไม่นับเป็นวันทำการ · เว้นว่าง = ไม่แสดง
const offText = () => {
  const v = DB.excel && DB.excel.offText, t = v == null ? 'off' : String(v).trim(), low = t.toLowerCase();
  // ซ้ำกับรหัสกะ/ลา → สูตร COUNTIF ใน Excel จะนับผิด จึงใช้คำว่า "หยุด" แทน
  return t && [...DB.shifts, ...DB.leaves].some(x => String(x.c).trim().toLowerCase() === low) ? 'หยุด' : t;
};
const isOffLeave = l => /^off$/i.test(String(l.c).trim()) || /ขอหยุด/.test(l.n);
/* ย้าย "off/ขอหยุด" ที่เคยเพิ่มไว้ในรายการลา → เป็นคำขอหยุด (ไม่นับเป็นวันทำการ) ทุกเดือน */
function moveOffLeave() {
  const cs = DB.leaves.filter(isOffLeave).map(l => l.c); if (!cs.length) return;
  let k = 0;
  Object.values(DB.months || {}).forEach(mo => { if (!mo || !mo.sched) return;
    Object.entries(mo.sched).forEach(([id, r]) => { r.r1.forEach((c, d) => { if (!cs.includes(c)) return;
      r.r1[d] = '0'; (mo.req = mo.req || {})[id + '|' + d] = 'OFF'; k++; }); }); });
  DB.leaves = DB.leaves.filter(l => !cs.includes(l.c));
  save(); render(); renderDrawer();
  toast(`✅ ย้าย "${cs.join(', ')}" ไปเป็นคำขอหยุดแล้ว${k ? ` ${k} วัน` : ''} · ไม่นับเป็นวันทำการ`, 'ok', 6000);
}
const offMark = (n, d) => { const r = row(n); return reqOf(n.id, d) === 'OFF' && r.r1[d] === '0' && (isHead(n) || r.r0[d] === '0') ? offText() : ''; };
function reqMet(n, d, q) {
  if (isReserve(n) && q.startsWith('W:')) return true;      // เวรเสริม: ♥ = วันที่ส่งชื่อมาว่ารับได้
  const r = row(n), a = r.r0[d], b = r.r1[d];
  if (q === 'OFF') return !shiftOf(a) && !shiftOf(b);
  const [t, c] = q.split(':');
  return t === 'W' ? b === c : (a !== c && b !== c);
}
function reqLabel(q) {
  if (q === 'OFF') return { icon: '🏖', text: 'ขอหยุด' };
  const [t, c] = q.split(':'), s = shiftOf(c);
  return t === 'W' ? { icon: '♥' + c, text: `ขอเวร ${s ? s.n : c}` } : { icon: '⛔' + c, text: `ไม่เอาเวร ${s ? s.n : c}` };
}
function toggleReqMode() {
  reqMode = !reqMode; if (reqMode) lockMode = false; render();
  toast(reqMode ? '📝 โหมดคำขอ: คลิกช่องแถวล่างเพื่อใส่คำขอ · คลิกขวาที่คำขอ = 🔒 ล็อก (AI ห้ามผิด)' : 'ปิดโหมดคำขอ', '', 4000);
}
function openReqMenu(id, d, ev) {
  const n = DB.nurses.find(x => x.id === id); if (!n) return;
  let el = document.getElementById('reqMenu');
  if (!el) { el = document.createElement('div'); el.id = 'reqMenu'; document.body.appendChild(el); }
  const cur = reqOf(id, d);
  const opt = (q, label) => `<button class="btn ${q === cur ? 'gold' : 'ghost'} mini" style="display:block;width:100%;text-align:left;margin:2px 0" onclick="setReq(${id},${d},'${q}')">${label}</button>`;
  el.innerHTML = `<div style="font-size:11px;color:var(--dim);margin-bottom:4px">${esc(n.name)} · วันที่ ${d + 1}</div>`
    + opt('OFF', '🏖 ขอหยุด')
    + DB.shifts.map(s => opt('W:' + s.c, `♥ ขอเวร ${esc(s.c)} ${esc(s.n)}`)).join('')
    + DB.shifts.map(s => opt('N:' + s.c, `⛔ ไม่เอาเวร ${esc(s.c)} ${esc(s.n)}`)).join('')
    + (cur && !isHead(n) ? `<button class="btn ${isReqLocked(id, d) ? 'gold' : ''} mini" style="display:block;width:100%;margin-top:6px" onclick="toggleReqLock(${id},${d})">${isReqLocked(id, d) ? '🔓 ปลดล็อกคำขอ' : '🔒 ล็อกคำขอนี้'}</button>` : '')
    + (cur ? `<button class="btn danger mini" style="display:block;width:100%;margin-top:4px" onclick="setReq(${id},${d},'')">ลบคำขอ</button>` : '');
  const x = Math.min(ev.clientX, window.innerWidth - 220), y = Math.min(ev.clientY, window.innerHeight - 40 - 34 * (DB.shifts.length * 2 + 3));
  el.style.cssText = `position:fixed;left:${x}px;top:${Math.max(8, y)}px;z-index:80;width:210px;padding:8px;border-radius:10px;background:#0A0D20;border:1px solid var(--cyan);box-shadow:0 0 24px rgba(34,211,238,.35)`;
  setTimeout(() => document.addEventListener('click', closeReqMenu, { once: true }), 0);
}
function closeReqMenu(e) { const el = document.getElementById('reqMenu'); if (el && (!e || !el.contains(e.target))) el.remove(); else if (el) document.addEventListener('click', closeReqMenu, { once: true }); }
function setReq(id, d, q) {
  const k = reqKey(id, d);
  if (q) M().req[k] = q; else { delete M().req[k]; delete M().reqLock[k]; }
  const nn = DB.nurses.find(x => x.id === id); if (nn && q) applyReqLock(nn, d);
  const el = document.getElementById('reqMenu'); if (el) el.remove();
  render();
}
function reqStats() {
  let tot = 0, met = 0;
  Object.entries(M().req).forEach(([k, q]) => {
    const [id, d] = k.split('|').map(Number), n = DB.nurses.find(x => x.id === id);
    if (!n || d >= DAYS() || isReserve(n)) return; tot++; if (reqMet(n, d, q)) met++;
  });
  return { tot, met };
}

/* วันที่ผิดกฎ (ทำงานติดกันเกิน · ดึกต่อเช้า · ควง 2 วันติด) รวมรอยต่อจากเดือนก่อน → ชุด index วัน */
function streakBad(n) {
  const max = +DB.rules.maxConsec || 0, bad = new Set(), head = isHead(n), r = row(n), pv = prevTail(n), D = DAYS();
  const dr = derivedRules();
  const day = t => {                      // t < PREV_K = เดือนก่อน
    const a = t < PREV_K ? pv.r0[t] : r.r0[t - PREV_K], b = t < PREV_K ? pv.r1[t] : r.r1[t - PREV_K];
    const out = []; if (!head && shiftOf(a)) out.push(a); if (shiftOf(b)) out.push(b); return out;
  };
  let run = 0, start = 0;
  const NC = nightCodes(), NR = maxNightRun(); let nrun = 0;
  for (let t = 0; t < PREV_K + D; t++) {
    const L = day(t);
    if (NR && L.some(c => NC.includes(c))) { nrun++; if (nrun > NR && t >= PREV_K) for (let x = Math.max(t - nrun + 1, PREV_K); x <= t; x++) bad.add(x - PREV_K); } else nrun = 0;
    if (!L.length) { run = 0; start = t + 1; continue; }
    run += L.length;
    if (max && run > max && t >= PREV_K) for (let x = Math.max(start, PREV_K); x <= t; x++) bad.add(x - PREV_K);
    if (t >= PREV_K && t > 1 && DB.rules.restAfterNights && L.length && !L.some(c => NC.includes(c))) {   // หยุดหลังดึก 2 เวร
      const P1 = day(t - 1), P2 = day(t - 2);
      if (P1.some(c => NC.includes(c)) && P2.some(c => NC.includes(c))) bad.add(t - PREV_K);
    }
    if (t >= PREV_K && t > 0) {
      const P0 = day(t - 1);
      if (P0.some(x => L.some(y => dr.forbidPairs.some(p => p.from === x && p.to === y)))) bad.add(t - PREV_K);
      if (dr.forbidConsecutiveDouble && P0.length === 2 && L.length === 2) bad.add(t - PREV_K);
    }
  }
  return bad;
}
/* เวรที่มีค่าเวร (เช่น บ/ด) — ใช้เป็นหัวคอลัมน์ */
const paidLabel = () => { const c = DB.shifts.filter(s => (+s.norm || 0) > 0).map(s => s.c); return c.length ? c.join('/') + ' ครั้ง' : 'เวรมีค่าเวร'; };

/* ══════════════ วาดหน้าจอ ══════════════ */
function render() {
  const D = DAYS();
  document.getElementById('monthLbl').textContent = `${MONTHS_TH[DB.cur.m]} ${DB.cur.y + 543}`;
  document.getElementById('wardName').textContent = DB.org.ward || 'หอผู้ป่วย';
  document.getElementById('orgLine').textContent = DB.org.hospital || 'กฎเหล็ก SSS · ข้อมูลเก็บในเครื่องนี้';
  document.getElementById('targetDays').value = monthTarget();
  document.getElementById('profileSel').value = DB.profile;
  document.getElementById('lockBtn').classList.toggle('on', lockMode);
  document.getElementById('lockBtn').textContent = '🔒 ล็อกช่อง' + (lockMode ? ': เปิด' : '');
  const rb = document.getElementById('reqBtn'); if (rb) { rb.classList.toggle('on', reqMode); rb.textContent = '📝 คำขอ' + (reqMode ? ': เปิด' : ''); }
  const pd = prevDays(), pYM = prevYM(), showPrev = DB.showPrev !== false;

  let h = `<thead><tr><th class="s1">#</th><th class="s2">ชื่อ-สกุล</th><th class="s3">ระดับ</th>`;
  if (showPrev) pd.forEach((d, k) => {
    if (k < PREV_K - PREV_SHOW) return;
    const wd = new Date(pYM.y, pYM.m, d).getDay();
    h += `<th class="prevh ${k === PREV_K - 1 ? 'prevend' : ''}" ${k === PREV_K - PREV_SHOW ? `onclick="resetPrev()" title="เวรวันสุดท้ายของเดือน${MONTHS_TH[pYM.m]} (ใช้ตรวจกฎข้ามเดือน · คลิกช่องเพื่อแก้ถ้ามีการแลกเวร) · คลิกหัวคอลัมน์นี้เพื่อดึงจากตารางเดือนก่อนใหม่"` : ''}>${k === PREV_K - PREV_SHOW ? '↺' : ''}${d}<span class="wd">${WD[wd]}</span></th>`;
  });
  for (let d = 1; d <= D; d++) {
    const wd = new Date(DB.cur.y, DB.cur.m, d).getDay();
    const hol = isHol(d), nm = holidayName(d), changed = has(M().override, d);
    const tip = (nm ? nm + ' · ' : '') + (changed ? 'แก้จากค่าปกติ · ' : '') + 'คลิกเพื่อสลับ วันทำการ/วันหยุด';
    h += `<th class="dayh ${hol ? 'hol spec' : ''} ${changed ? 'chg' : ''}" onclick="toggleHoliday(${d})" title="${esc(tip)}">${d}<span class="wd">${WD[wd]}</span></th>`;
  }
  h += `<th>วันทำการ</th><th title="จำนวนเวรที่มีค่าเวร (อัตรามากกว่า 0)">${esc(paidLabel())}</th><th>ค่าเวร</th><th>OT ครั้ง</th><th>ค่า OT</th><th>รวมได้รับ</th></tr></thead>`;

  let b = '<tbody>';
  DB.nurses.forEach((n, i) => {
    const r = row(n), t = payOf(n), head = isHead(n), tg = nurseTarget(n);
    BAD = streakBad(n);
    const col = NURSE_COLORS[i % NURSE_COLORS.length];
    const alt = i % 2 ? ' nr-alt' : '';
    b += `<tr class="nr-top${alt}"><td class="s1" rowspan="2" style="color:${col};border-left:3px solid ${col}">${i + 1}</td>${nameCell(n)}`;
    const pv = prevTail(n), pe = prevEdited(n);
    if (showPrev) for (let k = PREV_K - PREV_SHOW; k < PREV_K; k++) b += prevCellHTML(n, 0, k, pv.r0[k], pe);
    for (let d = 0; d < D; d++) {
      if (head) { b += `<td class="lockrow" title="หนต. ไม่มีแถว OT">🔒</td>`; continue; }
      b += cellHTML(n, 0, d, r.r0[d]);
    }
    const wcol = t.work === tg ? 'var(--lime)' : 'var(--red)';
    b += `<td rowspan="2" style="color:${wcol};font-weight:800" title="เป้า ${tg} วัน">${t.work}${t.work !== tg ? `<br><span style="font-size:9px">เป้า ${tg}</span>` : ''}</td>`;
    b += `<td rowspan="2">${t.paidCnt || '–'}</td><td rowspan="2" class="money">${baht(t.mainPay)}</td>`;
    b += `<td rowspan="2">${head ? 'N/A' : (t.otCnt || '–')}</td><td rowspan="2" class="money">${head ? '–' : baht(t.otPay)}</td>`;
    b += `<td rowspan="2" class="money" style="color:var(--lime);text-shadow:0 0 8px rgba(163,230,53,.6)">${baht(t.total)}</td></tr><tr class="nr-bot${alt}">`;
    if (showPrev) for (let k = PREV_K - PREV_SHOW; k < PREV_K; k++) b += prevCellHTML(n, 1, k, pv.r1[k], pe);
    for (let d = 0; d < D; d++) b += cellHTML(n, 1, d, r.r1[d]);
    b += `</tr>`;
  });
  b += '</tbody>';

  let f = '<tfoot>';
  DB.shifts.forEach(s => {
    f += `<tr><td colspan="3" class="s1">รวม ${esc(s.n)} (${esc(s.c)}) เป้า ${s.tgt}${tgtHolOf(s) != null ? ` · หยุด ${tgtHolOf(s)}` : ''}${minSenOf(s) > 0 ? ` · อาวุโส ≥${minSenOf(s)}` : ''}</td>${showPrev ? `<td colspan="${PREV_SHOW}" class="prevf"></td>` : ''}`;
    for (let d = 0; d < D; d++) {
      const v = dayCount(d, s.c);
      const senOk = !(minSenOf(s) > 0) || seniorCount(d, s.c) >= minSenOf(s);
      const cls = (v < minOn(s, d) || !senOk) ? 'tot-short' : v === tgtOn(s, d) ? 'tot-ok' : 'tot-over';
      f += `<td class="${cls}${isHol(d + 1) ? ' holf' : ''}" title="${senOk ? '' : 'ระดับอาวุโสไม่พอ'}">${v}${senOk ? '' : '*'}</td>`;
    }
    f += `<td colspan="6"></td></tr>`;
  });
  f += '</tfoot>';
  document.getElementById('grid').innerHTML = h + b + f;
  renderStats(); renderLegend(); save();
}
function nameCell(n) {
  if (editingId === n.id) {
    return `<td class="s2" rowspan="2"><div class="nm">
        <input type="text" class="nm-in" id="inlName" value="${esc(n.name)}" onkeydown="if(event.key==='Enter')commitInline(${n.id});if(event.key==='Escape')cancelInline()">
        <button class="ed" style="opacity:1" onclick="commitInline(${n.id})" title="บันทึก">✅</button>
        <button class="ed" style="opacity:1" onclick="cancelInline()" title="ยกเลิก">✖️</button></div></td>
      <td class="s3" rowspan="2"><select id="inlPos" style="padding:2px 3px;font-size:11px">${LEVELS.map(l => `<option ${l === n.pos ? 'selected' : ''}>${l}</option>`).join('')}</select></td>`;
  }
  return `<td class="s2" rowspan="2"><div class="nm"><b ondblclick="startInline(${n.id})" title="${esc(n.name)} · ดับเบิลคลิกเพื่อแก้ไข">${esc(n.name)}</b>
      <button class="ed" onclick="startInline(${n.id})" title="แก้ไขชื่อ/ระดับ">✏️</button></div></td>
    <td class="s3" rowspan="2"><span class="badge ${isHead(n) ? 'head' : ''}">${esc(n.pos)}</span>${condText(n).length ? `<div class="hint" style="font-size:10px;line-height:1.25;margin-top:2px;white-space:nowrap" title="เงื่อนไขรายบุคคล (ตั้งได้ที่ ⚙️ รายชื่อพยาบาล)">${condText(n).map(esc).join('<br>')}</div>` : ''}</td>`;
}
let BAD = new Set();
function prevCellHTML(n, r, k, c, edited) {
  if (isHead(n) && r === 0) return `<td class="prevc lockrow ${k === PREV_K - 1 ? 'prevend' : ''}"></td>`;
  const s = shiftOf(c), l = leaveOf(c), col = (s || l || {}).col;
  const inner = (s || l) ? `<span class="cell" style="color:${col};border-color:${col}55">${esc(c)}</span>` : `<span class="cell z">·</span>`;
  return `<td class="prevc ${edited ? 'pedit' : ''} ${k === PREV_K - 1 ? 'prevend' : ''}" onclick="prevClick(${n.id},${r},${k})" title="เวรเดือนก่อน${edited ? ' (แก้ไขแล้ว)' : ''} · คลิกเพื่อแก้">${inner}</td>`;
}
function cellHTML(n, r, d, c) {
  const s = shiftOf(c), l = leaveOf(c), lk = isLocked(n.id, r, d);
  const hol = (isHol(d + 1) ? 'holc' : '') + (s && BAD.has(d) ? ' bad' : '');
  const ev = `onclick="cellClick(${n.id},${r},${d},event)" oncontextmenu="return toggleLockCell(${n.id},${r},${d})"`;
  const q = r === 1 ? reqOf(n.id, d) : '';
  const rq = q ? (() => { const L = reqLabel(q), ok = reqMet(n, d, q); const kl = isReqLocked(n.id, d); return `<i class="rq ${ok ? 'ok' : 'no'} ${kl ? 'rlk' : ''}" title="${esc(L.text)}${kl ? ' · ล็อกแล้ว' : ''} · ${ok ? 'ทำตามได้' : 'ยังทำตามไม่ได้'}">${kl ? '🔒' : ''}${esc(L.icon)}</i>`; })() : '';
  const om = r === 1 && !s && !l ? offMark(n, d) : '';
  if (om) return `<td class="${hol}"><span class="cell off ${isReqLocked(n.id, d) || lk ? 'lk' : ''}" title="ขอหยุด · ได้หยุดแล้ว${isReqLocked(n.id, d) ? ' · ล็อกแล้ว' : ''}" ${ev}>${isReqLocked(n.id, d) || lk ? '🔒' : ''}${esc(om)}</span></td>`;
  if (!s && !l) return `<td class="${hol} ${q ? 'hasrq' : ''}">${rq}<span class="cell z ${lk ? 'lk' : ''}" ${ev}>${lk ? '🔒' : '0'}</span></td>`;
  const col = (s || l).col;
  return `<td class="${hol} ${q ? 'hasrq' : ''}">${rq}<span class="cell ${lk ? 'lk' : ''}" style="color:${col};background:${col}22;border-color:${col}55;box-shadow:0 0 6px ${col}33" ${ev}>${lk ? '🔒' : ''}${esc(c)}</span></td>`;
}
function renderStats() {
  const D = DAYS();
  let short = 0;
  for (let d = 0; d < D; d++) if (DB.shifts.some(s => dayCount(d, s.c) < minOn(s, d) || (minSenOf(s) > 0 && seniorCount(d, s.c) < minSenOf(s)))) short++;
  const otTotal = DB.nurses.reduce((a, n) => a + payOf(n).otPay, 0);
  const payTotal = DB.nurses.reduce((a, n) => a + payOf(n).total, 0);
  document.getElementById('stats').innerHTML = `
    <span class="stat s-cyan">👩‍⚕️ พยาบาล<b>${DB.nurses.filter(n => !isReserve(n)).length}</b> คน${DB.nurses.some(n => isReserve(n) && !isOtStaff(n)) ? `<small style="opacity:.8"> · 🙋 เสริม ${DB.nurses.filter(n => isReserve(n) && !isOtStaff(n)).length}</small>` : ''}${DB.nurses.some(isOtStaff) ? `<small style="opacity:.8"> · 💰 OT ${DB.nurses.filter(isOtStaff).length}</small>` : ''}</span>
    <span class="stat s-lime">📅 วันทำการเดือนนี้<b>${workDaysInMonth()}</b>/${D}</span>
    ${DB.shifts.map(s => `<span class="stat" style="color:${s.col};border-color:${s.col}88">${esc(s.n)}/วัน<b>${s.tgt}</b>${tgtHolOf(s) != null ? `<small style="opacity:.75"> · หยุด ${tgtHolOf(s)}</small>` : ''}</span>`).join('')}
    ${short ? `<span class="stat s-red">⚠️ วันขาดเวร<b>${short}</b></span><button class="btn danger mini" style="padding:5px 10px" onclick="openDiagnose()">🔍 ทำไมยังไม่ครบ?</button>${canFull() ? `<button class="btn gold mini" style="padding:5px 10px" onclick="goFull()">🎯 ขอคนครบ</button>` : ''}${DB.nurses.some(isReserve) ? `<button class="btn gold mini" style="padding:5px 10px" onclick="fillReserve()">🙋 เติมเวรเสริม</button>` : ''}` : `<span class="stat s-lime">✅ ครบทุกวัน</span>`}
    ${(() => { const ps = patStats(); return ps && ps.tot ? `<span class="stat ${ps.ok === ps.tot ? 's-lime' : 's-cyan'}" title="ชุดเวรที่เรียงตามแบบ ${ps.pat.join('-')}">🔁 ชุด ${ps.pat.join('-')}<b>${ps.ok}/${ps.tot}</b></span>` : ''; })()}
    ${(() => { const q = reqStats(); return q.tot ? `<span class="stat ${q.met === q.tot ? 's-lime' : 's-mag'}" title="คำขอที่ทำตามได้">📝 คำขอ<b>${q.met}/${q.tot}</b></span>` : ''; })()}
    <span class="stat s-mag">💰 OT<b>${baht(otTotal)}</b> · รวม<b>${baht(payTotal)}</b></span>
    <span class="stat s-cyan" style="margin-left:auto">🔒 ล็อก<b>${Object.keys(M().locks).length}</b> ช่อง</span>`;
}
function renderLegend() {
  document.getElementById('legend').innerHTML =
    '<b style="color:var(--txt)">สัญลักษณ์:</b> ' +
    DB.shifts.map(s => `<span><span class="dot" style="background:${s.col};color:${s.col}"></span>${esc(s.c)} ${esc(s.n)} ${esc(s.t)}</span>`).join('') +
    `<span>แถวบน = OT</span>` +
    DB.leaves.map(l => `<span><span class="dot" style="background:${l.col};color:${l.col}"></span>${esc(l.c)} ${esc(l.n)}</span>`).join('') +
    `<span>👑 หนต.=ล็อก</span><span style="margin-left:auto">คลิกวันที่=สลับวันหยุด · คลิกช่อง=เปลี่ยนเวร · คลิกขวา=ล็อก</span>`;
}

/* ══════════════ แก้ไขช่อง / ล็อก ══════════════ */
function cellClick(id, r, d, ev) {
  const n = DB.nurses.find(x => x.id === id);
  if (reqMode) { if (r === 1 && ev) { ev.stopPropagation(); openReqMenu(id, d, ev); } else toast('ใส่คำขอที่แถวเวรหลัก (แถวล่าง)'); return; }
  if (isHead(n) && r === 0) return;
  if (lockMode) { toggleLockCell(id, r, d); return; }
  const seq = r === 0 ? ['0', ...DB.shifts.map(s => s.c)]
                      : ['0', ...(isHead(n) ? [headShiftCode()] : DB.shifts.map(s => s.c)), ...DB.leaves.map(l => l.c)];
  const arr = row(n)[r ? 'r1' : 'r0'];
  arr[d] = seq[(seq.indexOf(arr[d]) + 1) % seq.length];
  if (isLocked(id, r, d)) M().locks[lockKey(id, r, d)] = arr[d];
  render();
}
function toggleLockCell(id, r, d) {
  const n = DB.nurses.find(x => x.id === id);
  if (!n || (isHead(n) && r === 0)) return false;
  if (!isHead(n) && r === 1 && reqOf(id, d) && (reqMode || row(n).r1[d] === '0' || isReqLocked(id, d))) { toggleReqLock(id, d); return false; }   // มีคำขอ → ล็อกคำขอ
  const k = lockKey(id, r, d), L = M().locks;
  if (has(L, k)) delete L[k]; else L[k] = row(n)[r ? 'r1' : 'r0'][d];
  render(); return false;
}
function toggleLockMode() {
  lockMode = !lockMode; render();
  toast(lockMode ? '🔒 โหมดล็อก: คลิกช่องเพื่อล็อก/ปลดล็อก' : 'ปิดโหมดล็อก');
}
function lockAllFilled() {
  let c = 0, rq = 0, skip = 0;
  Object.keys(M().req).forEach(k => {      // คำขอก่อน: ทำตามได้อยู่แล้ว หรือช่องยังว่าง → ล็อก
    const [id, d] = k.split('|').map(Number), n = DB.nurses.find(x => x.id === id), q = M().req[k];
    if (!n || isHead(n) || isReserve(n) || d >= DAYS()) return;
    const empty = row(n).r0[d] === '0' && row(n).r1[d] === '0', badOnly = q.startsWith('W:') && onlyOf(n) && q.slice(2) !== onlyOf(n);
    if (!badOnly && (reqMet(n, d, q) || empty)) { M().reqLock[k] = 1; applyReqLock(n, d); rq++; } else skip++;
  });
  DB.nurses.forEach(n => { const r = row(n); for (let d = 0; d < DAYS(); d++) {
    if (r.r1[d] !== '0') { M().locks[lockKey(n.id, 1, d)] = r.r1[d]; c++; }
    if (r.r0[d] !== '0' && !isHead(n)) { M().locks[lockKey(n.id, 0, d)] = r.r0[d]; c++; }
  }});
  render(); toast(`🔐 ล็อกช่องที่มีเวรแล้ว ${c} ช่อง${rq ? ` · ล็อกคำขอ ${rq} ข้อ` : ''}${skip ? ` · อีก ${skip} ข้อขัดกับเวรที่ลงไว้ จึงไม่ล็อก` : ''}`);
}
function unlockAll() {
  if (!Object.keys(M().locks).length && !Object.keys(M().reqLock).length) return;
  if (!confirm('ปลดล็อกทุกช่องและทุกคำขอในเดือนนี้? (คำขอยังอยู่)')) return;
  M().locks = {}; M().reqLock = {}; render(); toast('🔓 ปลดล็อกทั้งหมดแล้ว');
}
function clearAll() {
  if (!confirm('🗑️ ล้างเวรทั้งหมดในเดือนนี้? (ช่องที่ล็อกไว้จะยังอยู่)')) return;
  DB.nurses.forEach(n => { const r = row(n); for (let d = 0; d < DAYS(); d++) {
    if (!isLocked(n.id, 0, d)) r.r0[d] = '0';
    if (!isLocked(n.id, 1, d)) r.r1[d] = '0';
    applyReqLock(n, d);
  }});
  render(); toast('🗑️ ล้างตารางแล้ว (ช่องที่ล็อกยังอยู่)');
}

/* ══════════════ วันหยุด / เป้า / เดือน ══════════════ */
function toggleHoliday(day) {
  const ov = M().override, want = !isHol(day);
  if (want === baseHol(day)) delete ov[day]; else ov[day] = want;
  if (isHol(day)) DB.nurses.forEach(n => {          // หนต. ลงวันหยุดไม่ได้
    const r = row(n);
    if (isHead(n) && shiftOf(r.r1[day - 1]) && !isLocked(n.id, 1, day - 1)) r.r1[day - 1] = '0';
  });
  render();
  const nm = holidayName(day) ? ` (${holidayName(day)})` : '';
  toast(isHol(day) ? `🔴 วันที่ ${day}${nm} เป็นวันหยุด · วันทำการเดือนนี้ ${workDaysInMonth()} วัน · เป้า ${monthTarget()}`
                   : `⚪ วันที่ ${day}${nm} เป็นวันทำการ · วันทำการเดือนนี้ ${workDaysInMonth()} วัน · เป้า ${monthTarget()}`);
}
function setTargetManual(v) {
  if (v === '' || v == null) M().target = null; else M().target = Math.max(0, +v);
  render(); if (drawerOpen()) renderDrawer();
}
function shiftMonth(k) {
  let { y, m } = DB.cur; m += k;
  if (m > 11) { m = 0; y++; } if (m < 0) { m = 11; y--; }
  DB.cur = { y, m }; editingId = null; render();
  toast(`📅 ${MONTHS_TH[m]} ${y + 543}`);
  checkBackup(false);
}

/* ══════════════ AI จัดเวร ══════════════ */
function buildCfg(o) {
  const homeOnly = !!(o && o.homeOnly);      // รอบแรกๆ: จัดคนในหอให้สุดก่อน ยังไม่ใช้เวรเสริม (จัดเวรที่ขาด)
  const useRes = n => isAiRes(n) || !!(o && o.useReserve);      // คนเวรเสริมที่ให้ AI จัดได้ (เฉพาะแถว OT)
  const D = DAYS();
  const locks = {}, hs = headShiftCode(), reqLocked = {};
  DB.nurses.forEach((n, i) => {
    for (let r = 0; r < 2; r++) for (let d = 0; d < D; d++) {
      const k = lockKey(n.id, r, d);
      if (has(M().locks, k)) locks[`${i}|${r}|${d}`] = M().locks[k];
    }
    if (isReserve(n)) {                    // เวรเสริม: ตรึงทุกช่องตามที่คนจัดใส่ไว้
      const r = row(n), offers = Object.keys(M().req).some(k => k.startsWith(n.id + '|') && M().req[k].startsWith('W:'));
      for (let d = 0; d < D; d++) {
        const q = reqOf(n.id, d), k0 = `${i}|0|${d}`;
        locks[`${i}|1|${d}`] = r.r1[d];
        if (!useRes(n)) locks[k0] = r.r0[d];
        else if (!has(locks, k0)) {
          if ((homeOnly && !isOtStaff(n)) || q === 'OFF' || r.r1[d] !== '0' || (offers && !q.startsWith('W:'))) locks[k0] = '0';
        }
      }
      return;
    }
    if (!isHead(n)) for (let d = 0; d < D; d++) {      // คำขอที่ล็อก = ห้ามผิดเด็ดขาด
      const q = reqOf(n.id, d); if (!q || !isReqLocked(n.id, d)) continue;
      const k0 = `${i}|0|${d}`, k1 = `${i}|1|${d}`;
      if (q === 'OFF') { if (!has(locks, k1)) locks[k1] = leaveOf(row(n).r1[d]) ? row(n).r1[d] : '0'; if (!has(locks, k0)) locks[k0] = '0'; reqLocked[`${i}|${d}`] = 1; }
      else if (q.startsWith('W:') && shiftOf(q.slice(2)) && !has(locks, k1)) locks[k1] = q.slice(2);
    }
    if (isHead(n)) {                       // หนต.: ลงกะของ หนต. ทุกวันทำการไว้ก่อน แล้วไม่ให้ AI ขยับ
      const r1 = row(n).r1, tgt = nurseTarget(n);
      let cnt = 0;
      for (let d = 0; d < D; d++) { const v = locks[`${i}|1|${d}`] ?? r1[d]; if (leaveOf(v)) cnt++; }
      for (let d = 0; d < D; d++) {
        const k1 = `${i}|1|${d}`;
        locks[`${i}|0|${d}`] = '0';
        if (has(locks, k1)) { if (shiftOf(locks[k1])) cnt++; continue; }
        if (leaveOf(r1[d])) { locks[k1] = r1[d]; continue; }
        if (reqOf(n.id, d) === 'OFF') { locks[k1] = '0'; continue; }
        if (!isHol(d + 1) && cnt < tgt) { locks[k1] = hs; cnt++; } else locks[k1] = '0';
      }
    }
  });
  return {
    seed: 7, year: DB.cur.y, month: DB.cur.m, days: D,
    holidays: holList(), offWeekdays: [], holidayMain: true,
    headShift: hs,
    shifts: DB.shifts.map(s => {
      const o = { c: s.c, n: s.n, ...parseT(s.t), norm: +s.norm || 0, ot: +s.ot || 0, min: +s.min || 0, tgt: +s.tgt || 0, minSenior: minSenOf(s) };
      if (minHolOf(s) != null) o.minHoliday = minHolOf(s);
      if (tgtHolOf(s) != null) o.tgtHoliday = tgtHolOf(s);
      return o;
    }),
    leaves: DB.leaves.map(l => ({ c: l.c, n: l.n, pay: +l.pay || 0 })),
    nurses: DB.nurses.map(n => ({ id: n.id, name: n.name, pos: n.pos, head: isHead(n), senior: isSenior(n), reserve: isReserve(n) && !useRes(n), extra: isReserve(n) && useRes(n), otStaff: isOtStaff(n), noDouble: !canDouble(n) || isReserve(n) || !!onlyOf(n), only: onlyOf(n) || null, noOT: noOTOf(n), noHol: noHolOf(n), target: isReserve(n) ? payOf(n).work : nurseTarget(n) })),
    reqLocked, rules: derivedRules(),
    pattern: patternArr(),
    patternWeight: DB.rules.patternMode === 'flex' ? 150 : DB.rules.patternMode === 'first' ? 1500 : 500,
    patternStrict: DB.rules.patternMode !== 'flex',
    learn: DB.learnOn === false ? null : (() => { const lp = learnProfile(); return DB.nurses.map(n => lp.byId[n.id] || null); })(),
    maxRun: maxNightRun() ? Object.fromEntries(nightCodes().map(c => [c, maxNightRun()])) : {},
    spread: DB.rules.spread !== false,
    otFirst: DB.rules.otMorningFirst !== false ? otFirstCode() : null,
    locks,
    prev: { r0: DB.nurses.map(n => prevTail(n).r0.slice()), r1: DB.nurses.map(n => prevTail(n).r1.slice()) },
    requests: Object.entries(M().req).map(([k, q]) => {
      const [id, d] = k.split('|').map(Number), i = DB.nurses.findIndex(x => x.id === id);
      if (i < 0 || d >= D) return null;
      if (isReserve(DB.nurses[i])) {             // วัน/กะที่ส่งชื่อมา: ห้ามลงกะอื่น
        if (!useRes(DB.nurses[i]) || q === 'OFF') return null;
        const [t, c] = q.split(':'); return { i, d, t: t === 'W' ? 'ONLY' : 'N', c, hard: true };
      }
      if (q === 'OFF') return { i, d, t: 'OFF' };
      const [t, c] = q.split(':'); return shiftOf(c) ? { i, d, t, c, hard: t === 'N' && isReqLocked(id, d) && !has(M().locks, lockKey(id, 0, d)) && !has(M().locks, lockKey(id, 1, d)) } : null;
    }).filter(Boolean),
  };
}
function hasSchedule() { return DB.nurses.some(n => row(n).r1.some(v => v !== '0')); }
let STOP = false;
function scoreNow() {                      // คะแนนของตารางปัจจุบัน (ไว้เทียบว่ารอบใหม่ดีขึ้นไหม)
  try {
    const cfg = buildCfg(), P = Solver.prepare(cfg);
    cfg._lockList = Object.keys(cfg.locks).map(k => { const [i, r, d] = k.split('|').map(Number); return { i, row: r, d, v: cfg.locks[k] }; });
    const S = { r0: DB.nurses.map(n => row(n).r0), r1: DB.nurses.map(n => row(n).r1) };
    return Solver.evaluate(P, cfg, S, DB.nurses.length, DAYS());
  } catch (e) { return null; }
}
function setGenBtn(text, busy) {
  const btn = document.getElementById('genBtn');
  btn.textContent = text;
  btn.classList.toggle('on', !!busy);
}
/* กดหนึ่งครั้ง = AI ค้นหาต่อเนื่องหลายรอบ (ต่อยอดจากผลดีที่สุดเสมอ) จนได้ตารางสมบูรณ์และไม่ดีขึ้นอีก
   ระหว่างค้นหา กดปุ่มเดิมอีกครั้งเพื่อหยุด */
function regen(opts) {
  opts = opts || {};
  if (BUSY) { STOP = true; setGenBtn('⏹ กำลังหยุด...', true); return; }
  if (!DB.shifts.length) { toast('⚠️ ยังไม่มีกะเวร ตั้งค่าก่อน', 'warn'); return; }
  BUSY = true; STOP = false;
  const cfg0 = buildCfg(opts), pre = Solver.precheck(cfg0);
  const maxRounds = opts.rounds || 10, iters = opts.iters || 1000000;
  const evOf = r => ({ hard: r.hardViolations, deficit: r.deficitTotal, total: r.score });
  // โหมด "ชุดเวรก่อน": ค้นหาแบบวางชุดเวรทุกรอบ และเลือกผลตามคะแนนรวม (ยอมมีช่องว่างให้หัวหน้าหอเติมเอง)
  const patFirst = !!patternArr() && DB.rules.patternMode === 'first';
  const isBetter = (a, b) => patFirst ? (a.hard < b.hard || (a.hard === b.hard && a.total < b.total)) : Solver.better(a, b);
  let boosted = false;
  const capShort = (() => { try { const c = Solver.diagnose(cfg0, { r0: DB.nurses.map(n => row(n).r0.slice()), r1: DB.nurses.map(n => row(n).r1.slice()) }).capacity; return c.capacity < c.demand; } catch (e) { return false; } })();
  const autoFill = !opts.useReserve && DB.nurses.some(n => isAiRes(n) && !isOtStaff(n));
  let round = 0, stale = 0, best = null, fresh = !!opts.fresh || !!opts.useReserve || !hasSchedule();
  const before = fresh ? null : scoreNow();
  const keep = opts.useReserve ? { sched: clone(M().sched), short: shortList().reduce((a, x) => a + x.k, 0) } : null;   // ถ้าผลไม่ดีกว่าเดิม คืนตารางเดิม
  const orig = fresh ? null : clone(M().sched);                 // กดซ้ำแล้วต้องไม่แย่กว่าเดิม
  const apply = out => { DB.nurses.forEach((n, i) => { M().sched[n.id] = { r0: out.schedule.r0[i].slice(), r1: out.schedule.r1[i].slice() }; }); };
  const finish = () => {
    BUSY = false; STOP = false;
    setGenBtn(hasSchedule() ? '🤖 AI จัดต่อ / หาดีที่สุด' : '🤖 AI สร้างตาราง', false);
    if (!best) return;
    if (keep && shortList().reduce((a, x) => a + x.k, 0) >= keep.short) { M().sched = keep.sched; render(); toast(`🙋 ลองขยับเวรคนอื่นแล้วยังไม่ดีกว่าเดิม จึงคงตารางเดิมไว้ (ขาด ${keep.short} ช่อง)`, 'warn', 7000); return; }
    if (orig && before && isBetter(before, evOf(best.report))) { M().sched = orig; render(); toast(`✅ ค้นหาอีก ${round} รอบแล้ว ตารางเดิมยังดีที่สุด จึงคงไว้${shortList().length ? ` (ขาด ${shortList().reduce((a, x) => a + x.k, 0)} เวร)\n👉 กด 🔍 ทำไมยังไม่ครบ? เพื่อดูทางแก้` : ''}`, 'ok', 7000); return; }
    // เก็บภาพตาราง AI ไว้เทียบ: ช่องที่หัวหน้าหอแก้ภายหลังคือสิ่งที่ AI จะเรียนรู้ในเดือนถัดไป
    M().ai = {}; DB.nurses.forEach(n => { const rr = row(n); M().ai[n.id] = { r0: rr.r0.slice(), r1: rr.r1.slice() }; }); save();
    const r = best.report, perfect = r.hardViolations === 0 && r.deficitTotal === 0;
    let msg = (perfect ? '✅ ตารางสมบูรณ์' : '🤖 ยังไม่สมบูรณ์ — กดอีกครั้งเพื่อค้นหาต่อ')
      + ` · ค้นหา ${round} รอบ · คะแนน ${r.score.toLocaleString('th-TH')} (ยิ่งต่ำยิ่งดี)`
      + `\nคนขาด ${r.deficitTotal} · ผิดกฎ ${Math.round(r.hardViolations / 10000)} · OT ${r.otCountTotal} ครั้ง (${baht(r.otPayTotal)}) · ล็อก ${Object.keys(M().locks).length} ช่อง`;
    if (boosted) msg += '\n🎯 เปิดควง ช/บ และ ช/ด ให้ทุกระดับแล้ว เพราะคนไม่พอ (ปิดได้ใน ⚙️ กฎการจัดเวร)';
    if (r.reqTotal) msg += `\n📝 คำขอทำตามได้ ${r.reqTotal - r.reqMiss}/${r.reqTotal}`;
    { const ps = patStats(); if (ps && ps.tot) msg += `\n🔁 ชุดเวร ${ps.pat.join('-')} ตรงแบบ ${ps.ok}/${ps.tot} ชุด`; }
    if (before && !isBetter(evOf(best.report), before)) msg += '\n(ตารางเดิมดีที่สุดแล้ว · ลอง 🎲 จัดแบบใหม่ เพื่อได้รูปแบบอื่น)';
    if (!perfect) msg += '\n👉 กด 🔍 ทำไมยังไม่ครบ? ที่แถบสรุป เพื่อดูสาเหตุและทางแก้';
    if (!perfect && pre.warnings.length) msg += '\n⚠ ' + pre.warnings.join('\n⚠ ');
    toast(msg, perfect ? 'ok' : 'warn', perfect ? 5000 : 8000);
    if (!opts.full && r.deficitTotal > 0 && canGoFull()) { const k = `${DB.cur.y}-${DB.cur.m}`; if (!FULL_ASKED.has(k)) { FULL_ASKED.add(k); goFull(true); } }   // ถามครั้งเดียวต่อเดือน (ต่อการเปิดหน้าเว็บ)
  };
  const step = () => {
    if (STOP) return finish();
    try {
      round++;
      // มีเวรเสริม (จัดเวรที่ขาด): 2 รอบแรกจัดเฉพาะคนในหอ ถ้าครบแล้วก็ไม่ต้องใช้เวรเสริมเลย
      const homeOnly = autoFill && (round <= 2 || (best && best.report.deficitTotal === 0 && !best.usedAuto));
      const cfg = buildCfg(homeOnly ? Object.assign({}, opts, { homeOnly: true }) : opts);
      RUN++; cfg.seed = 7 + RUN * 101 + (Date.now() % 997);
      const init = (fresh && round === 1) ? null : { r0: DB.nurses.map(n => homeOnly && isAiRes(n) && !isOtStaff(n) ? row(n).r0.map((v, d) => isLocked(n.id, 0, d) ? v : '0') : row(n).r0), r1: DB.nurses.map(n => row(n).r1) };
      // สลับวิธีค้นหา: รอบคี่เน้นคนครบก่อน · รอบคู่เน้นชุดเวรก่อน แล้วเลือกผลที่ คนครบ > ชุดเวร/การกระจาย
      const out = Solver.generateSchedule(cfg, { iters, init, strategy: patFirst ? 'pattern' : best && best.report.deficitTotal > 0 ? (round % 2 ? 'cover' : 'tight') : round % 2 === 0 ? 'pattern' : 'cover' });
      if (!best || isBetter(evOf(out.report), evOf(best.report))) {
        const gain = !best ? Infinity : patFirst ? best.report.score - out.report.score : (out.report.hardViolations < best.report.hardViolations || out.report.deficitTotal < best.report.deficitTotal) ? Infinity : best.report.score - out.report.score;
        best = out; best.usedAuto = !homeOnly; apply(out); render();
        stale = gain < 50 ? stale + 1 : 0;
      } else stale++;
      const r = best.report, perfect = r.hardViolations === 0 && r.deficitTotal === 0;
      setGenBtn(`⏹ หยุด · รอบ ${round}/${maxRounds} · ${perfect ? '✅' : 'ขาด ' + r.deficitTotal}`, true);
      const done = round >= maxRounds || (perfect && stale >= 2) || (!perfect && stale >= 4 && !(autoFill && round < 4));
      if (!opts.full && !boosted && r.deficitTotal > 0 && (done || (round >= 2 && capShort)) && autoFullOn() && canGoFull()) {   // คนขาด → เปิดควง แล้วค้นหาต่อจากตารางนี้
        boosted = true; Object.assign(DB.rules, FULL_ON); markCustom(); round = 0; stale = 0; render();
        toast(`🎯 คนไม่พอ (ขาด ${r.deficitTotal} เวร) → AI กำลังควง ช/บ และ ช/ด เพิ่ม`, 'ok', 5000);
        return setTimeout(step, 20);
      }
      if (done) return finish();
      setTimeout(step, 20);
    } catch (e) {
      console.error(e); toast('❌ เกิดข้อผิดพลาดในการจัดเวร: ' + e.message, 'warn', 6000);
      BUSY = false; setGenBtn('🤖 AI สร้างตาราง', false);
    }
  };
  setGenBtn('⏳ AI กำลังคิด...', true);
  setTimeout(step, 30);
}

/* ══════════════ 🔍 วิเคราะห์: ทำไมยังไม่ครบ + ทางแก้ ══════════════ */
const REASON_TH = { reserve: 'เวรเสริม (รอคนจัด)', same: 'มีกะนี้อยู่แล้ว', leave: 'ลา', busy: 'มี OT วันนั้นแล้ว/ล็อก', head: 'หนต.', ok: 'ว่างและรับได้' };
function closeDlg() { const el = document.getElementById('dlg'); if (el) el.remove(); }
function showDlg(html) {
  closeDlg();
  const el = document.createElement('div'); el.id = 'dlg'; el.className = 'dlg';
  el.innerHTML = `<div class="sec">${html}</div>`;
  el.addEventListener('click', e => { if (e.target === el) closeDlg(); });
  document.body.appendChild(el);
}
/* 🎯 ขอคนครบ: เปิดควง ช+บ และ ช+ด ให้ทุกระดับ (เช้าขึ้นเป็น OT) · ไม่แตะกฎพัก/ดึกติดกัน/ทำงานติดกัน */
const FULL_ASKED = new Set();
// คนขาดแล้ว AI เปิดควง ช/บ, ช/ด ให้เองไหม · ค่าตั้งต้น = เปิด (ยกเว้นหอที่ปิด "อนุญาตควงเวร" ไว้เอง → ถามก่อน)
const autoFullOn = () => DB.rules.autoFull ?? (DB.rules.allowDouble !== false);
const FULL_ON = { allowDouble: true, doublePN: true, doubleMN: true, otEnabled: true };
function canGoFull() {
  const R = DB.rules, keep = Object.assign({}, R), n0 = derivedRules().allowedDouble.length;
  Object.assign(R, FULL_ON); const n1 = derivedRules().allowedDouble.length;
  Object.keys(FULL_ON).forEach(k => { if (k in keep) R[k] = keep[k]; else delete R[k]; });
  return n1 > n0 || !R.otEnabled || (n1 > 0 && !R.doublePN && DB.nurses.some(n => !isHead(n) && !DOUBLE_OK.includes(n.pos)));
}
const fullPeople = () => DB.nurses.filter(n => !isHead(n) && (noOTOf(n) || noHolOf(n)) && !isReserve(n));
const canFull = () => canGoFull() || fullPeople().length > 0;
function goFull(auto) {
  if (BUSY) return;
  const sh = shortList(), tot = sh.reduce((a, x) => a + x.k, 0), G = canGoFull();
  // จำนวนวันที่คนนี้ยังว่าง (ไม่นับวันที่ขอหยุด/ล็อก)
  const freeDays = (n, hol) => { const r = row(n); let k = 0; for (let d = 0; d < DAYS(); d++) if (r.r0[d] === '0' && r.r1[d] === '0' && reqOf(n.id, d) !== 'OFF' && !isLocked(n.id, 0, d) && (!hol || isHol(d + 1))) k++; return k; };
  const box = (id, on, txt) => `<label style="display:flex;gap:8px;align-items:flex-start;margin:8px 0;cursor:pointer"><input type="checkbox" id="${id}" ${on ? 'checked' : ''} style="margin-top:4px"><span>${txt}</span></label>`;
  const ppl = fullPeople();
  showDlg(`<h4>🎯 ขอคนครบ${tot ? ` · ตอนนี้ยังขาด ${tot} เวร` : ''}</h4>
    <p class="hint">${auto ? 'AI จัดเต็มที่ตามเงื่อนไขปัจจุบันแล้ว ' : ''}เลือกสิ่งที่ยอมให้ทำเพิ่ม แล้ว AI จะจัดใหม่ทั้งเดือน</p>
    ${G ? box('gfDbl', true, '<b>ให้ทุกระดับควงเวรได้ ช/บ และ ช/ด</b> (รวม PN/NA) · เวรเช้าขึ้นเป็น OT · ช/ด พัก 8 ชม.') : '<p style="color:var(--lime)">✅ เปิดควง ช/บ และ ช/ด ไว้แล้ว</p>'}
    ${ppl.length ? '<p style="margin-top:10px"><b>เงื่อนไขรายบุคคลที่กันไว้</b> <span class="hint">(ติ๊กเฉพาะคนที่ตกลงแล้ว)</span></p>' : ''}
    ${ppl.map(n => (noOTOf(n) ? box('gfO' + n.id, false, `<b>${esc(n.name)}</b>${onlyOf(n) ? ` (เฉพาะ ${esc(onlyOf(n))})` : ''} ติ๊ก "ไม่มี OT" ไว้ → ให้รับ OT ได้ <span class="hint">· ยังว่าง ${freeDays(n)} วัน</span>`) : '')
      + (noHolOf(n) ? box('gfH' + n.id, false, `<b>${esc(n.name)}</b>${onlyOf(n) ? ` (เฉพาะ ${esc(onlyOf(n))})` : ''} ติ๊ก "ไม่ขึ้นวันหยุด" ไว้ → ให้ขึ้นวันหยุดได้ <span class="hint">· วันหยุดยังว่าง ${freeDays(n, true)} วัน</span>`) : '')).join('')}
    <p class="hint" style="margin:10px 0">🛡️ กฎเดิมยังอยู่ครบ: ห้ามดึกต่อเช้า · พักหลังดึก · ดึกติดกัน · ทำงานติดกันไม่เกิน ${DB.rules.maxConsec || '-'} เวร · ช่องและคำขอที่ล็อกไม่ขยับ</p>
    <div class="row"><button class="btn gold" onclick="runFull()">🎯 จัดใหม่ให้ครบ</button><button class="btn ghost" onclick="closeDlg()">ไว้ก่อน</button></div>`);
}
function runFull() {
  const on = id => { const e = document.getElementById(id); return !!(e && e.checked); };
  if (on('gfDbl')) { Object.assign(DB.rules, FULL_ON); markCustom(); }
  fullPeople().forEach(n => { const o = on('gfO' + n.id), h = on('gfH' + n.id); if (o) n.noOT = false; if (h) n.noHol = false; });
  closeDlg(); render(); regen({ fresh: true, full: true });
}
function applyFix(kind) {
  if (kind === 'streak') { DB.rules.maxConsec = (+DB.rules.maxConsec || 7) + 1; toast(`ปรับทำงานติดกันสูงสุดเป็น ${DB.rules.maxConsec} เวร`, 'ok'); }
  if (kind === 'doublePN') { DB.rules.doublePN = true; DB.rules.allowDouble = true; toast('อนุญาตให้ PN/NA ควงเวรแล้ว', 'ok'); }
  if (kind === 'restN') { DB.rules.restAfterNights = false; toast('ปิดกฎ "หยุดหลังดึก 2 เวร" แล้ว', 'ok'); }
  if (kind === 'run') { DB.rules.maxNightRun = maxNightRun() + 1; toast(`ปรับดึกติดกันสูงสุดเป็น ${DB.rules.maxNightRun} เวร`, 'ok'); }
  if (kind === 'ot') { DB.rules.otEnabled = true; toast('เปิดใช้ OT แล้ว', 'ok'); }
  if (kind === 'double') { DB.rules.allowDouble = true; toast('อนุญาตควงเวรแล้ว', 'ok'); }
  if (kind === 'flex') { DB.rules.patternMode = 'flex'; toast('ชุดเวร: ยืดหยุ่น (ยอมแยกชุดเพื่อให้คนครบ)', 'ok'); }
  markCustom(); closeDlg(); render(); regen();
}
/* ══════════════ 🙋 เวรเสริม: ใส่คนที่ส่งชื่อไว้ลงช่องที่ขาด ══════════════ */
const shortList = () => { const out = []; for (let d = 0; d < DAYS(); d++) for (const s of DB.shifts) { const k = minOn(s, d) - dayCount(d, s.c); if (k > 0) out.push({ d, c: s.c, k }); } return out; };
function reserveCan(n, d, c) {            // คนนี้รับกะนี้ได้ไหม (คำขอ · เงื่อนไขรายบุคคล · กฎพัก/ติดกัน)
  const r = row(n), q = reqOf(n.id, d);
  if (!isReserve(n) || r.r0[d] !== '0' || r.r1[d] !== '0' || isLocked(n.id, 0, d)) return false;
  if (q === 'OFF' || q === 'N:' + c || (onlyOf(n) && onlyOf(n) !== c) || (noHolOf(n) && isHol(d + 1))) return false;
  const offers = Object.keys(M().req).some(k => k.startsWith(n.id + '|') && M().req[k].startsWith('W:'));
  if (offers && q !== 'W:' + c) return false;                       // ส่งวันมาแล้ว → ลงได้เฉพาะวัน/กะที่ส่ง
  const b0 = streakBad(n).size; r.r0[d] = c; const ok = streakBad(n).size <= b0; r.r0[d] = '0';
  return ok;
}
const reserveFor = (d, c) => DB.nurses.filter(n => reserveCan(n, d, c)).sort((a, b) => payOf(a).otCnt - payOf(b).otCnt);
function putReserve(id, d, c) {
  const n = DB.nurses.find(x => x.id === id); if (!n || !reserveCan(n, d, c)) return;
  row(n).r0[d] = c; render(); toast(`🙋 ${n.name} · วันที่ ${d + 1} กะ ${c}`, 'ok'); if (shortList().length) openDiagnose(); else closeDlg();
}
function fillReserve() {
  let put = 0;
  for (;;) {                                                        // ช่องที่มีตัวเลือกน้อยที่สุดก่อน · คนที่ได้น้อยที่สุดก่อน
    const c = shortList().map(x => ({ ...x, who: reserveFor(x.d, x.c) })).filter(x => x.who.length).sort((a, b) => a.who.length - b.who.length)[0];
    if (!c) break;
    row(c.who[0]).r0[c.d] = c.c; put++;
  }
  const left = shortList().reduce((a, x) => a + x.k, 0);
  if (left && DB.rules.otEnabled) {
    closeDlg(); render();
    if (confirm(`🙋 ลงเวรเสริมให้ ${put} ช่อง แต่ยังขาดอีก ${left} ช่อง\n\nให้ AI ขยับเวรคนอื่นช่วยด้วยไหม? (ช่องและคำขอที่ล็อกไว้จะไม่ขยับ)`)) { regen({ useReserve: true }); return; }
  }
  closeDlg(); render(); toast(`🙋 ลงเวรเสริมให้ ${put} ช่อง · ${left ? `ยังขาดอีก ${left} ช่อง` : '✅ ครบทุกกะแล้ว'}`, left ? 'warn' : 'ok', 6000);
}
function clearReserve() {
  DB.nurses.filter(n => isReserve(n) && !isOtStaff(n)).forEach(n => { const r = row(n); for (let d = 0; d < DAYS(); d++) { if (!isLocked(n.id, 0, d)) r.r0[d] = '0'; if (!isLocked(n.id, 1, d)) r.r1[d] = '0'; } });
  render(); toast('🙋 เอาเวรเสริมออกแล้ว (ช่องที่ล็อกยังอยู่)');
}
function setReserve(id, on, key) {            // key: reserve | resAuto | otOnly
  const n = DB.nurses.find(x => x.id === id); if (!n) return;
  key = key || 'reserve';
  if (on && !isReserve(n) && row(n).r0.concat(row(n).r1).some(v => shiftOf(v)) && confirm(`${n.name} มีเวรในเดือนนี้อยู่แล้ว ล้างเวรเดิมออกไหม? (ช่องที่ล็อกยังอยู่)`)) {
    const r = row(n); for (let d = 0; d < DAYS(); d++) { if (shiftOf(r.r0[d]) && !isLocked(id, 0, d)) r.r0[d] = '0'; if (shiftOf(r.r1[d]) && !isLocked(id, 1, d)) r.r1[d] = '0'; }
  }
  const p = { [key]: on };
  if (on) { p.noOT = false; if (key === 'reserve') p.resAuto = false; if (key === 'resAuto') p.reserve = false; }
  setNurse(id, p); render(); renderDrawer();
}

function openDiagnose() {
  let res;
  try {
    const cfg = buildCfg();
    const S = { r0: DB.nurses.map(n => row(n).r0.slice()), r1: DB.nurses.map(n => row(n).r1.slice()) };
    res = Solver.diagnose(cfg, S);
  } catch (e) { console.error(e); toast('❌ วิเคราะห์ไม่ได้: ' + e.message, 'warn'); return; }
  const RN = Object.assign({}, res.ruleNames, REASON_TH), cap = res.capacity, sh = res.shortages;
  const tally = {};
  sh.forEach(x => Object.entries(x.reasons).forEach(([k, v]) => { tally[k] = (tally[k] || 0) + v; }));
  const top = Object.entries(tally).filter(([k]) => !['same', 'head', 'leave', 'busy'].includes(k)).sort((a, b) => b[1] - a[1]);
  const okCount = sh.reduce((a, x) => a + x.ok.length, 0);
  const shortTotal = sh.reduce((a, x) => a + x.short, 0);

  const sugg = [];
  if (cap.capacity < cap.demand) sugg.push(`<b>กำลังคนไม่พอตามกฎปัจจุบัน:</b> ต้องการ ${cap.demand} เวร แต่พยาบาล ${cap.haveNurses} คนทำได้สูงสุดราว ${cap.capacity} เวร (คนละไม่เกิน ~${cap.maxPerNurse} เวร/เดือน) → ควรมีประมาณ <b>${cap.needNurses} คน</b> หรือลดจำนวนคนต่อกะ / ผ่อนกฎ`);
  else sugg.push(`กำลังคนรวมพอในภาพรวม (ต้องการ ${cap.demand} · ทำได้สูงสุดราว ${cap.capacity} เวร) ปัญหาอยู่ที่การกระจายบางวันบางกะ`);
  if (canFull()) sugg.unshift('<b>ดันเวรเช้าขึ้นเป็น OT ได้อีก</b> โดยให้ควง ช/บ, ช/ด หรือปลดเงื่อนไขรายบุคคล → <button class="btn gold mini" onclick="goFull()">🎯 ขอคนครบ (ไม่จำกัด OT)</button>');
  const resv = DB.nurses.filter(isReserve), canFill = sh.reduce((a, x) => a + Math.min(x.short, reserveFor(x.day - 1, x.shift).length), 0);
  if (resv.length) sugg.push(canFill ? `มีเวรเสริม ${resv.length} คน ช่วยเติมได้ → <button class="btn gold mini" onclick="fillReserve()">🙋 เติมเวรเสริมให้ช่องที่ขาด</button> <span class="hint">หรือเลือกคนเองในตารางด้านล่าง</span>` : `มีเวรเสริม ${resv.length} คน แต่ไม่ว่างในวัน/กะที่ขาด`);
  else sugg.push('ถ้ามีคนมาช่วย เพิ่มชื่อใน ⚙️ รายชื่อพยาบาล แล้วติ๊ก <b>🙋 เวรเสริม (จัดเวรที่ขาด)</b> หรือ <b>💰 OT</b> แล้วกดจัดต่อ AI จะลงให้เอง');
  if (tally.double && !DB.rules.doublePN && DB.nurses.some(n => !isHead(n) && !DOUBLE_OK.includes(n.pos))) sugg.push(`PN/NA ควงเวรไม่ได้ → <button class="btn mini" onclick="applyFix('doublePN')">อนุญาตให้ PN/NA ควงเวร (เช่น ช+บ)</button> <span class="hint">(ตรวจระเบียบหน่วยงานก่อน)</span>`);
  if (okCount) sugg.push(`ยังมีคนที่ว่างและรับได้ ${okCount} ตำแหน่ง → <button class="btn gold mini" onclick="closeDlg();regen()">🤖 ให้ AI ค้นหาต่อ</button>`);
  if (tally.streak) sugg.push(`ติดกฎ "ทำงานติดกันสูงสุด ${DB.rules.maxConsec} เวร" มากที่สุด → <button class="btn mini" onclick="applyFix('streak')">ปรับเป็น ${(+DB.rules.maxConsec || 7) + 1} เวร แล้วจัดใหม่</button> <span class="hint">(ตรวจระเบียบหน่วยงานก่อน)</span>`);
  if (tally.restN) sugg.push(`ติดกฎ "หยุด 1 วันหลังดึก 2 เวร" → <button class="btn mini" onclick="applyFix('restN')">ปิดกฎนี้ แล้วจัดใหม่</button>`);
  if (tally.run) sugg.push(`ติดกฎ "ดึกติดกันไม่เกิน ${maxNightRun()} เวร" → <button class="btn mini" onclick="applyFix('run')">ปรับเป็น ${maxNightRun() + 1} เวร แล้วจัดใหม่</button> <span class="hint">(ตรวจระเบียบหน่วยงานก่อน)</span>`);
  if (patternArr() && DB.rules.patternMode !== 'flex') sugg.push(`ชุดเวร ${patternArr().join('-')} แบบเคร่งทำให้จัดยากขึ้น → <button class="btn mini" onclick="applyFix('flex')">เปลี่ยนเป็นยืดหยุ่น แล้วจัดใหม่</button> <span class="hint">(ชุดเวรจะแยกบ้างเพื่อให้คนครบ)</span>`);
  if (tally.noHol) sugg.push(`ติดเงื่อนไข "ไม่ขึ้นวันหยุด" ของ ${DB.nurses.filter(noHolOf).map(n => esc(n.name)).join(', ')} → ลดคนต่อกะในวันหยุด หรือปลดเงื่อนไขบางคนใน ⚙️ รายชื่อพยาบาล`);
  if (tally.otOff) sugg.push(`OT ปิดอยู่ → <button class="btn mini" onclick="applyFix('ot')">เปิด OT แล้วจัดใหม่</button>`);
  if (tally.double && !DB.rules.allowDouble) sugg.push(`ไม่อนุญาตควงเวร → <button class="btn mini" onclick="applyFix('double')">อนุญาตควงเวร (L1–L5)</button>`);
  if (tally.pair) sugg.push('ติดกฎ "ห้ามดึกต่อเช้า" ในบางวัน → ลองสลับคนดึกวันก่อนหน้าด้วยมือ หรือใช้ OT จากคนที่ไม่ได้ลงดึก');
  if (tally.dbl2) sugg.push('ติดกฎ "ห้ามควง 2 วันติด" → ต้องการคนเพิ่มในวันติดกันนั้น');
  const mins = [...new Set(sh.map(x => x.shift))].map(c => shiftOf(c)).filter(Boolean);
  if (mins.length) sugg.push(`ถ้ายอมรับได้ ลดขั้นต่ำของกะ ${mins.map(s => `${s.n} (${s.min}→${Math.max(0, s.min - 1)})`).join(', ')} ใน ⚙️ ตั้งค่า`);
  const rs = reqStats();
  if (rs.tot && rs.met < rs.tot) sugg.push(`คำขอทำตามได้ ${rs.met}/${rs.tot} — คำขอเป็นความชอบ AI จะยอมผิดคำขอเพื่อให้คนครบก่อน`);

  showDlg(`
    <h4 style="font-size:15px">🔍 ทำไมยังไม่ครบ · ${MONTHS_TH[DB.cur.m]} ${DB.cur.y + 543}</h4>
    <p class="hint" style="margin-bottom:8px">ขาดรวม <b style="color:var(--red)">${shortTotal}</b> ตำแหน่ง ใน ${sh.length} กะ · วิเคราะห์โดยลองให้พยาบาลแต่ละคนรับ OT ช่องที่ขาด แล้วดูว่าติดกฎข้อไหน</p>
    ${top.length ? `<p style="margin-bottom:6px">สาเหตุหลัก: ${top.slice(0, 4).map(([k, v]) => `<span class="chipr" style="border-color:var(--red);color:#fda4af">${esc(RN[k] || k)} · ${v}</span>`).join('')}</p>` : ''}
    <h4 style="margin-top:10px">💡 ทางแก้ที่แนะนำ</h4>
    <ul style="margin:0 0 10px 18px;line-height:1.9">${sugg.map(x => `<li>${x}</li>`).join('')}</ul>
    <h4>📋 รายละเอียดแต่ละช่องที่ขาด</h4>
    <table><tr><th>วันที่</th><th>กะ</th><th>ขาด</th><th>เหตุผลที่แต่ละคนรับไม่ได้ (จำนวนคน)</th></tr>
      ${sh.slice(0, 40).map(x => { const s = shiftOf(x.shift); return `<tr><td>${x.day}${isHol(x.day) ? ' <span style="color:var(--red)">หยุด</span>' : ''}</td><td style="color:${s ? s.col : ''}">${esc(s ? s.n : x.shift)}</td><td style="color:var(--red);font-weight:800">${x.short}</td>
        <td>${Object.entries(x.reasons).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<span class="chipr" ${k === 'ok' ? 'style="border-color:var(--lime);color:var(--lime)"' : ''} title="${k === 'ok' ? esc(x.ok.join(', ')) : ''}">${esc(RN[k] || k)} ${v}</span>`).join('')}${reserveFor(x.day - 1, x.shift).slice(0, 4).map(n => `<button class="btn gold mini" onclick="putReserve(${n.id},${x.day - 1},'${esc(x.shift)}')">🙋 ${esc(n.name)}</button>`).join('')}</td></tr>`; }).join('')}
    </table>
    <p class="hint" style="margin-top:8px">ค่าประมาณกำลังคนคิดจากกฎ ${DB.rules.maxConsec ? `ทำงานติดกันไม่เกิน ${DB.rules.maxConsec} เวร` : ''}${DB.rules.noNightToMorning ? ' · ห้ามดึกต่อเช้า' : ''}${DB.rules.allowDouble ? ' · ควงได้' : ''} คิดรายคนรวมวันลา คำขอที่ล็อก และเงื่อนไขรายบุคคลแล้ว แต่ยังไม่รวมการจับคู่รายวัน จึงเป็นค่าสูงสุดโดยประมาณ</p>
    <div class="row" style="justify-content:flex-end;margin-top:8px"><button class="btn" onclick="closeDlg()">ปิด</button></div>`);
}

/* ══════════════ รายชื่อพยาบาล ══════════════ */
function startInline(id) { editingId = id; render(); setTimeout(() => document.getElementById('inlName')?.focus(), 30); }
function cancelInline() { editingId = null; render(); }
function commitInline(id) {
  const nm = document.getElementById('inlName').value.trim(), ps = document.getElementById('inlPos').value;
  if (!nm) { toast('⚠️ กรุณาใส่ชื่อ', 'warn'); return; }
  setNurse(id, { name: nm, pos: ps }); editingId = null; render();
}
function setNurse(id, patch) {
  const n = DB.nurses.find(x => x.id === id); if (!n) return;
  const wasHead = isHead(n);
  Object.assign(n, patch);
  if (!wasHead && isHead(n)) {
    Object.values(DB.months).forEach(mo => {
      if (mo.sched[id]) mo.sched[id].r0 = mo.sched[id].r0.map(() => '0');
      Object.keys(mo.locks).forEach(k => { if (k.startsWith(id + '|0|')) delete mo.locks[k]; });
    });
    toast('👑 ตั้งเป็น หนต.: ลงเฉพาะเวรแรกในวันทำการ ไม่มี OT');
  }
  save();
}
function addNurse() {
  const nm = document.getElementById('newName').value.trim(), ps = document.getElementById('newPos').value;
  if (!nm) { toast('⚠️ กรุณาใส่ชื่อ', 'warn'); return; }
  DB.nurses.push({ id: DB.nextId++, name: nm, pos: ps });
  document.getElementById('newName').value = '';
  render(); renderDrawer(); toast(`➕ เพิ่ม ${nm} (${ps})`);
}
function removeNurse(id) {
  const n = DB.nurses.find(x => x.id === id);
  if (!n || DB.nurses.length <= 1) return;
  if (!confirm(`ลบ ${n.name} ออกจากรายชื่อ? (เวรในเดือนต่างๆ ของคนนี้จะถูกลบด้วย)`)) return;
  DB.nurses = DB.nurses.filter(x => x.id !== id);
  Object.values(DB.months).forEach(mo => {
    delete mo.sched[id];
    Object.keys(mo.locks).forEach(k => { if (k.startsWith(id + '|')) delete mo.locks[k]; });
  });
  render(); renderDrawer();
}
function moveNurse(id, dir) {
  const i = DB.nurses.findIndex(x => x.id === id), j = i + dir;
  if (i < 0 || j < 0 || j >= DB.nurses.length) return;
  [DB.nurses[i], DB.nurses[j]] = [DB.nurses[j], DB.nurses[i]];
  render(); renderDrawer();
}

/* ══════════════ โปรไฟล์ ══════════════ */
function setProfile(p) {
  if (p === 'custom') { DB.profile = 'custom'; render(); openDrawer(); return; }
  if (!confirm(`เปลี่ยนเป็นโปรไฟล์ ${p === 'gov' ? 'รัฐ เวร 8 ชม.' : 'เอกชน เวร 12 ชม. (D/N)'}?\nกะเวร กฎ และวันทำการจะถูกตั้งใหม่ และตาราง/ช่องล็อกของเดือนนี้จะถูกล้าง (รายชื่อยังอยู่)`)) {
    document.getElementById('profileSel').value = DB.profile; return;
  }
  const P = PRESETS[p];
  DB.profile = p; DB.shifts = clone(P.shifts); DB.rules = clone(P.rules);
  DB.workWeekdays = clone(P.workWeekdays); DB.autoTarget = P.autoTarget; DB.defaultTarget = P.target;
  const mo = M(); mo.sched = {}; mo.locks = {}; mo.target = null;
  render(); if (drawerOpen()) renderDrawer();
  toast(`โหลดโปรไฟล์ ${p === 'gov' ? 'รัฐ 8 ชม.' : 'เอกชน 12 ชม. (D 08–20 / N 20–08)'} แล้ว · อย่าลืมตั้งอัตราค่าเวร/OT ใน ⚙️ ตั้งค่า`, 'ok', 5000);
}
function markCustom() { if (DB.profile !== 'custom') { DB.profile = 'custom'; } }

/* ══════════════ ลิ้นชักตั้งค่า ══════════════ */
const drawerOpen = () => document.getElementById('drawer').classList.contains('on');
function openDrawer() { renderDrawer(); document.getElementById('drawer').classList.add('on'); document.getElementById('scrim').classList.add('on'); }
function closeDrawer() { document.getElementById('drawer').classList.remove('on'); document.getElementById('scrim').classList.remove('on'); render(); }
function setShift(k, f, v) {
  const s = DB.shifts[k];
  if (f === 'c') {
    v = String(v).trim(); if (!v) return renderDrawer();
    if (DB.shifts.some((x, j) => j !== k && x.c === v) || leaveOf(v) || v === '0') { toast('⚠️ รหัสนี้ใช้แล้ว', 'warn'); return renderDrawer(); }
    renameCode(s.c, v);
  }
  s[f] = ['minH', 'tgtH'].includes(f) ? numOrNull(v) : ['norm','ot','min','tgt','minSenior'].includes(f) ? Math.max(0, +v || 0) : v;
  markCustom(); render(); renderDrawer();
}
function renameCode(oldC, newC) {
  Object.values(DB.months).forEach(mo => {
    Object.values(mo.sched).forEach(r => { r.r0 = r.r0.map(x => x === oldC ? newC : x); r.r1 = r.r1.map(x => x === oldC ? newC : x); });
    Object.keys(mo.locks).forEach(k => { if (mo.locks[k] === oldC) mo.locks[k] = newC; });
  });
}
function addShift() {
  let c = 'S' + (DB.shifts.length + 1); while (shiftOf(c)) c += '+';
  DB.shifts.push({ c, n:'กะใหม่', t:'08:00–16:00', norm:0, ot:0, min:1, tgt:1, minSenior:0, col:'#60A5FA' });
  markCustom(); render(); renderDrawer();
}
function removeShift(k) {
  if (DB.shifts.length <= 1) return;
  if (!confirm(`ลบกะ ${DB.shifts[k].c}? เวรกะนี้ในตารางจะถูกล้าง`)) return;
  renameCode(DB.shifts[k].c, '0'); DB.shifts.splice(k, 1); markCustom(); render(); renderDrawer();
}
function setLeave(k, f, v) {
  const l = DB.leaves[k];
  if (f === 'c') {
    v = String(v).trim(); if (!v) return renderDrawer();
    if (DB.leaves.some((x, j) => j !== k && x.c === v) || shiftOf(v) || v === '0') { toast('⚠️ รหัสนี้ใช้แล้ว', 'warn'); return renderDrawer(); }
    renameCode(l.c, v);
  }
  l[f] = f === 'pay' ? (+v || 0) : v; render(); renderDrawer();
}
function addLeave() { let c = 'ล' + (DB.leaves.length + 1); while (leaveOf(c)) c += '+'; DB.leaves.push({ c, n:'ลาอื่นๆ', pay:0, col:'#94A3B8' }); render(); renderDrawer(); }
function removeLeave(k) {
  if (!confirm(`ลบประเภทลา ${DB.leaves[k].c}?`)) return;
  renameCode(DB.leaves[k].c, '0'); DB.leaves.splice(k, 1); render(); renderDrawer();
}
function setRule(f, v) {
  if (v === false && ['allowDouble', 'doublePN', 'doubleMN'].includes(f)) DB.rules.autoFull = false;      // ปิดควงเอง = AI ต้องไม่เปิดกลับ
  DB.rules[f] = v; if (['allowDouble', 'doublePN', 'doubleMN', 'autoFull'].includes(f)) setTimeout(renderDrawer, 0); markCustom(); render(); }
function toggleWeekday(wd) {
  const k = DB.workWeekdays.indexOf(wd);
  if (k >= 0) DB.workWeekdays.splice(k, 1); else DB.workWeekdays.push(wd);
  render(); renderDrawer();
}
function renderDrawer() {
  const R = DB.rules, mo = M();
  const opt = (arr, v) => arr.map(x => `<option ${x === v ? 'selected' : ''}>${x}</option>`).join('');
  document.getElementById('drawerBody').innerHTML = `
  <div class="sec"><h4>ℹ️ เกี่ยวกับโปรแกรม</h4>
    <div class="row"><span class="hint">ระบบจัดตารางเวรอัจฉริยะ <b>v${APP_VERSION}</b> · ${APP_DATE} · สำรองล่าสุด: ${DB.lastBackup ? new Date(DB.lastBackup).toLocaleDateString('th-TH') : 'ยังไม่เคย'}</span>
    <button class="btn ghost mini" onclick="openFeedback()">💬 แจ้งปัญหา / ข้อเสนอแนะ</button><a class="btn ghost mini" href="${encodeURI('คู่มือระบบจัดตารางเวรอัจฉริยะ.pdf')}" target="_blank" rel="noopener" style="text-decoration:none">📘 คู่มือ</a></div>
  </div>

  <div class="sec"><h4>🏥 หน่วยงาน</h4>
    <div class="row"><label>ชื่อโรงพยาบาล</label><input type="text" style="flex:1" value="${esc(DB.org.hospital)}" placeholder="เช่น โรงพยาบาล..." onchange="DB.org.hospital=this.value;render()"></div>
    <div class="row"><label>ชื่อหอผู้ป่วย</label><input type="text" style="flex:1" value="${esc(DB.org.ward)}" onchange="DB.org.ward=this.value;render()"></div>
  </div>

  <div class="sec"><h4>👩‍⚕️ รายชื่อพยาบาล · ระดับ</h4>
    <p class="hint" style="margin-bottom:6px">แก้ชื่อ/ระดับได้ทันที · เป้าเว้นว่าง = ใช้เป้าของเดือน · หนต. ลงกะของ หนต. ทุกวันทำการ ไม่มี OT · PN/NA ไม่ควงเวร (เปิดได้ในกฎการจัดเวร)<br>
      <b>🙋 เวรเสริม (ยังไม่ต้องจัด)</b> = ส่งชื่อมารับเวรเพิ่ม AI ยังไม่จัดให้ คนจัดเติมเมื่อคนขาด<br>
      <b>🙋 เวรเสริม (จัดเวรที่ขาด)</b> = AI ใช้คนในหอก่อน แล้วลงคนนี้ให้เองเฉพาะช่องที่ยังขาด<br>
      <b>💰 OT</b> = ดึงอัตรากำลังมาส่งเวร OT · ไม่มีวันทำการ ทุกเวรนับเป็น OT · AI เกลี่ย OT ให้ใกล้เคียงกับคนในหอ<br>
      ทั้ง 3 แบบลงแถว OT เท่านั้น · ใส่วันที่รับได้ด้วย 📝 คำขอ → ♥ ขอเวร (ถ้าใส่ จะลงให้เฉพาะวันนั้น)<br>
      <b>กะที่ลงได้</b> = ล็อกให้บางคนลงกะเดียว (เช่น รอง หนต. · ป่วย · เตรียมคลอด) ทั้งวันทำการและ OT · ติ๊ก <b>ไม่มี OT</b> ถ้าไม่ให้รับ OT · ติ๊ก <b>ไม่ขึ้นวันหยุด</b> = ไม่ลงเวรทุกวันที่หัวคอลัมน์สีแดง (ทั้งวันทำการและ OT)</p>
    <table><tr><th>#</th><th>ชื่อ-สกุล</th><th>ระดับ</th><th>เป้า</th><th>กะที่ลงได้ · เงื่อนไข</th><th></th></tr>
    ${DB.nurses.map((n, i) => `<tr><td>${i + 1}</td>
      <td><input type="text" value="${esc(n.name)}" onchange="if(this.value.trim()){setNurse(${n.id},{name:this.value.trim()});render()}"></td>
      <td><select onchange="setNurse(${n.id},{pos:this.value});render();renderDrawer()">${opt(LEVELS, n.pos)}</select></td>
      <td><input type="number" min="0" max="31" style="width:52px" placeholder="${monthTarget()}" value="${n.target ?? ''}" onchange="setNurse(${n.id},{target:this.value===''?null:+this.value});render()"></td>
      <td style="white-space:nowrap">${isHead(n) ? '<span class="hint">กะ หนต. · หยุดวันหยุด</span>' : `<select style="width:84px" onchange="setNurse(${n.id},{only:this.value});render()"><option value="">ทุกกะ</option>${DB.shifts.map(s => `<option value="${esc(s.c)}" ${onlyOf(n) === s.c ? 'selected' : ''}>เฉพาะ ${esc(s.c)}</option>`).join('')}</select>
        <label class="hint" style="display:flex;align-items:center;gap:4px;margin-top:4px;color:#fde68a"><input type="checkbox" ${n.reserve ? 'checked' : ''} onchange="setReserve(${n.id},this.checked)">🙋 เวรเสริม (ยังไม่ต้องจัด)</label>
        <label class="hint" style="display:flex;align-items:center;gap:4px;margin-top:2px;color:#fde68a"><input type="checkbox" ${n.resAuto ? 'checked' : ''} onchange="setReserve(${n.id},this.checked,'resAuto')">🙋 เวรเสริม (จัดเวรที่ขาด)</label>
        <label class="hint" style="display:flex;align-items:center;gap:4px;margin-top:2px;color:#fda4af"><input type="checkbox" ${n.otOnly ? 'checked' : ''} onchange="setReserve(${n.id},this.checked,'otOnly')">💰 OT (มาส่งเวร OT)</label>
        ${isAiRes(n) && !DB.rules.otEnabled ? '<div class="hint" style="color:var(--red);white-space:normal;max-width:150px">⚠️ ปิด OT อยู่ในกฎการจัดเวร AI จะไม่จัดคนนี้</div>' : ''}
        <label class="hint" style="display:flex;align-items:center;gap:4px;margin-top:2px"><input type="checkbox" ${n.noOT ? 'checked' : ''} onchange="setNurse(${n.id},this.checked?{noOT:true,reserve:false,resAuto:false,otOnly:false}:{noOT:false});render();renderDrawer()">ไม่มี OT</label>
        <label class="hint" style="display:flex;align-items:center;gap:4px;margin-top:2px"><input type="checkbox" ${n.noHol ? 'checked' : ''} onchange="setNurse(${n.id},{noHol:this.checked});render();renderDrawer()">ไม่ขึ้นวันหยุด</label>
        ${noHolOf(n) && nurseTarget(n) > workDaysInMonth() ? `<div class="hint" style="color:var(--red);white-space:normal;max-width:130px">⚠️ เป้า ${nurseTarget(n)} มากกว่าวันทำการเดือนนี้ (${workDaysInMonth()} วัน) จะจัดไม่ได้ ลดเป้าคนนี้ก่อน</div>` : ''}`}</td>
      <td style="white-space:nowrap"><button class="btn ghost mini" onclick="moveNurse(${n.id},-1)">▲</button><button class="btn ghost mini" onclick="moveNurse(${n.id},1)">▼</button><button class="btn danger mini" onclick="removeNurse(${n.id})">ลบ</button></td></tr>`).join('')}
    </table>
    <div class="row" style="margin-top:8px"><input type="text" id="newName" placeholder="ชื่อ-สกุล" style="flex:1" onkeydown="if(event.key==='Enter')addNurse()">
      <select id="newPos">${opt(LEVELS, 'L1')}</select><button class="btn" onclick="addNurse()">+ เพิ่ม</button></div>
    <div class="row"><label>กะของ หนต.</label><select onchange="DB.headShift=this.value;render();renderDrawer()">${DB.shifts.map(s => `<option value="${esc(s.c)}" ${s.c === headShiftCode() ? 'selected' : ''}>${esc(s.c)} · ${esc(s.n)}</option>`).join('')}</select> <span class="hint">ลงให้ทุกวันทำการก่อน แล้ว AI จัดคนอื่นรอบๆ</span></div>
    <div class="row"><label>ระดับอาวุโสตั้งแต่</label><select onchange="DB.seniorLevel=this.value;render();renderDrawer()">${opt(LEVELS, DB.seniorLevel)}</select> <span class="hint">ใช้กับ "อาวุโสขั้นต่ำ" ของแต่ละกะ</span></div>
    ${DB.shifts.some(s => +s.minSenior > 0) && !seniorUsable() ? `<div class="hint" style="color:var(--red)">⚠️ ไม่มีใครถึงระดับ ${esc(DB.seniorLevel)} จึงยังไม่ใช้เงื่อนไขอาวุโสขั้นต่ำ · ถ้าหอมีแต่ PN/NA ให้เลือก PN</div>` : ''}
    ${DB.nurses.some(isReserve) ? '<div class="row"><button class="btn gold mini" onclick="fillReserve()">🙋 เติมเวรเสริมให้ช่องที่ขาด</button><button class="btn ghost mini" onclick="clearReserve()">เอาเวรเสริมออก</button></div>' : ''}
  </div>

  <div class="sec"><h4>🕒 กะเวร · คนต่อกะ · อัตราค่าตอบแทน</h4>
    <table><tr><th>รหัส</th><th>ชื่อ</th><th>เวลา</th><th>ขั้นต่ำ</th><th>เป้า</th><th>อาวุโส</th><th>ค่าเวร฿</th><th>OT฿</th><th></th></tr>
    ${DB.shifts.map((s, k) => `<tr>
      <td><input type="text" value="${esc(s.c)}" style="width:38px" onchange="setShift(${k},'c',this.value)"></td>
      <td><input type="text" value="${esc(s.n)}" style="width:64px" onchange="setShift(${k},'n',this.value)"></td>
      <td><input type="text" value="${esc(s.t)}" style="width:96px" title="รูปแบบ 08:00–16:00" onchange="setShift(${k},'t',this.value)"></td>
      <td><input type="number" min="0" value="${s.min}" style="width:44px" onchange="setShift(${k},'min',this.value)"></td>
      <td><input type="number" min="0" value="${s.tgt}" style="width:44px" onchange="setShift(${k},'tgt',this.value)"></td>
      <td><input type="number" min="0" value="${s.minSenior || 0}" style="width:44px" title="จำนวนคนระดับ ${DB.seniorLevel} ขึ้นไปขั้นต่ำ" onchange="setShift(${k},'minSenior',this.value)"></td>
      <td><input type="number" min="0" value="${s.norm}" style="width:58px" onchange="setShift(${k},'norm',this.value)"></td>
      <td><input type="number" min="0" value="${s.ot}" style="width:58px" onchange="setShift(${k},'ot',this.value)"></td>
      <td style="white-space:nowrap"><input type="color" class="colorin" value="${s.col}" onchange="setShift(${k},'col',this.value)"><button class="btn danger mini" onclick="removeShift(${k})">ลบ</button></td></tr>`).join('')}
    </table>
    <div class="row" style="margin-top:8px"><button class="btn" onclick="addShift()">+ เพิ่มกะ</button><span class="hint">ค่าเวร = แถวล่าง (เวรทำการ) · OT = แถวบน · ใส่ 0 ได้ · กะแรกคือกะของ หนต.</span></div>
  </div>

  <div class="sec"><h4>📅 คนต่อกะ ในวันหยุด / เสาร์-อาทิตย์</h4>
    <p class="hint" style="margin-bottom:6px">ใช้กับทุกวันที่เป็นสีแดง (เสาร์-อาทิตย์ วันหยุดราชการ และวันที่กดเปลี่ยนเป็นวันหยุด) · เว้นว่าง = เท่าวันปกติ · ใส่แค่ขั้นต่ำ เป้าจะเท่าขั้นต่ำ</p>
    <table><tr><th>กะ</th><th>วันปกติ (ขั้นต่ำ/เป้า)</th><th>วันหยุด ขั้นต่ำ</th><th>วันหยุด เป้า</th></tr>
    ${DB.shifts.map((s, k) => `<tr><td><b style="color:${s.col}">${esc(s.c)}</b> ${esc(s.n)}</td><td class="hint">${s.min} / ${s.tgt}</td>
      <td><input type="number" min="0" style="width:56px" placeholder="${s.min}" value="${minHolOf(s) ?? ''}" onchange="setShift(${k},'minH',this.value)"></td>
      <td><input type="number" min="0" style="width:56px" placeholder="${minHolOf(s) ?? s.tgt}" value="${numOrNull(s.tgtH) ?? ''}" onchange="setShift(${k},'tgtH',this.value)"></td></tr>`).join('')}
    </table>
  </div>

  <div class="sec"><h4>🏖️ การลา (นับเป็นวันทำการ)</h4>
    <div class="row"><label>คำที่แสดงในวันขอหยุด</label><input type="text" value="${esc(offText())}" style="width:70px" placeholder="ไม่แสดง" onchange="(DB.excel=DB.excel||{}).offText=this.value.trim();save();render()"> <span class="hint">มาจาก 📝 คำขอ → 🏖 ขอหยุด · ขึ้นทั้งในตารางและ Excel · <b>ไม่นับเป็นวันทำการ</b></span></div>
    ${DB.leaves.some(isOffLeave) ? '<div class="hint" style="color:var(--red);margin-bottom:6px">⚠️ มี "ขอหยุด/off" อยู่ในรายการลา ซึ่งนับเป็นวันทำการ ทำให้คนที่ขอหยุดได้เวรจริงน้อยลง · <button class="btn" onclick="moveOffLeave()">ย้ายไปเป็นคำขอหยุดให้เลย</button></div>' : ''}
    <table><tr><th>รหัส</th><th>ชื่อ</th><th>บาท/วัน</th><th></th></tr>
    ${DB.leaves.map((l, k) => `<tr>
      <td><input type="text" value="${esc(l.c)}" style="width:44px" onchange="setLeave(${k},'c',this.value)"></td>
      <td><input type="text" value="${esc(l.n)}" onchange="setLeave(${k},'n',this.value)"></td>
      <td><input type="number" value="${l.pay}" onchange="setLeave(${k},'pay',this.value)"></td>
      <td style="white-space:nowrap"><input type="color" class="colorin" value="${l.col}" onchange="setLeave(${k},'col',this.value)"><button class="btn danger mini" onclick="removeLeave(${k})">ลบ</button></td></tr>`).join('')}
    </table>
    <div class="row" style="margin-top:8px"><button class="btn" onclick="addLeave()">+ เพิ่มประเภทลา</button></div>
  </div>

  <div class="sec"><h4>🔴 กฎการจัดเวร (กฎแข็ง)</h4>
    <div class="rule"><span>🔁 ชุดเวรแบบหัวหน้าหอ — จัดชุดนี้ก่อน แล้วเติมเวรเช้าให้ครบวันทำการ (เว้นว่าง = ไม่ใช้)</span>
      <input type="text" value="${esc(DB.rules.pattern || '')}" placeholder="เช่น บ,บ,ด,ด" style="width:110px" onchange="setRule('pattern',this.value.trim());renderDrawer()">
      ${DB.shifts.some(s => s.c === 'ด') && DB.shifts.some(s => s.c === 'บ') ? `<button class="btn ghost mini" onclick="setRule('pattern','ด,ด,บ,บ');renderDrawer()">ด,ด,บ,บ</button><button class="btn ghost mini" onclick="setRule('pattern','บ,บ,ด,ด');renderDrawer()">บ,บ,ด,ด</button>` : ''}
      ${DB.shifts.some(s => s.c === 'N') ? `<button class="btn ghost mini" onclick="setRule('pattern','N,N');renderDrawer()">N,N</button>` : ''}
      ${DB.rules.pattern && !patternArr() ? '<span class="hint" style="color:var(--amber)">รหัสไม่ตรงกับกะที่ตั้งไว้</span>' : ''}
      ${patternArr() ? `<select onchange="setRule('patternMode',this.value)" title="เคร่ง = รักษาชุดเวรให้มากที่สุด · ยืดหยุ่น = ยอมแยกชุดเพื่อให้คนครบก่อน">
        <option value="strict" ${DB.rules.patternMode !== 'flex' ? 'selected' : ''}>เคร่ง (แบบหัวหน้าหอ)</option>
        <option value="flex" ${DB.rules.patternMode === 'flex' ? 'selected' : ''}>ยืดหยุ่น (คนครบก่อน)</option>
        <option value="first" ${DB.rules.patternMode === 'first' ? 'selected' : ''}>ชุดเวรก่อน (อาจเหลือช่องว่างให้เติมเอง)</option></select>` : ''}</div>
    <div class="rule"><span>ห้ามเวรดึก/กลางคืน ต่อเวรเช้าวันถัดไป</span><label class="tog"><input type="checkbox" ${R.noNightToMorning ? 'checked' : ''} onchange="setRule('noNightToMorning',this.checked)"></label></div>
    <div class="rule"><span>🎯 <b>คนขาด → AI ควงเวรให้เองจนครบที่สุด</b> (ช/บ, ช/ด ทุกระดับ · ไม่จำกัด OT · กฎพักยังอยู่ครบ)</span><label class="tog"><input type="checkbox" ${autoFullOn() ? 'checked' : ''} onchange="setRule('autoFull',this.checked)"></label></div>
    <div class="rule"><span>PN/NA ควงเวรได้ด้วย (ต้องเปิด "อนุญาตควงเวร")</span><label class="tog"><input type="checkbox" ${R.doublePN ? 'checked' : ''} onchange="setRule('doublePN',this.checked)"></label></div>
    <div class="rule"><span>อนุญาตควงเวรในวันเดียว (เช่น ช+บ) · เฉพาะ L1–L5</span><label class="tog"><input type="checkbox" ${R.allowDouble ? 'checked' : ''} onchange="setRule('allowDouble',this.checked)"></label></div>
    <div class="rule"><span>ควง เช้า+ดึก ในวันเดียวได้ (ช 08–16 แล้วขึ้น ด 24:00 · พัก 8 ชม.) · ต้องเปิด "อนุญาตควงเวร"</span><label class="tog"><input type="checkbox" ${R.doubleMN ? 'checked' : ''} onchange="setRule('doubleMN',this.checked)"></label></div>
    <div class="rule"><span>ห้ามควงเวร 2 วันติดกัน</span><label class="tog"><input type="checkbox" ${R.noDoubleTwoDays ? 'checked' : ''} onchange="setRule('noDoubleTwoDays',this.checked)"></label></div>
    <div class="rule"><span>ทำงานติดกันสูงสุด แล้วต้องหยุด 1 วัน (นับเป็นเวร · วันควง = 2 เวร · 0 = ไม่จำกัด)</span><input type="number" min="0" value="${R.maxConsec}" onchange="setRule('maxConsec',+this.value)"> เวร</div>
    <div class="rule"><span>🌙 ดึกติดกันสูงสุด (นับรวม OT · ต่อจากเดือนก่อน · 0 = ไม่จำกัด)</span><input type="number" min="0" value="${maxNightRun()}" onchange="setRule('maxNightRun',+this.value)"> เวร</div>
    <div class="rule"><span>🛌 หยุด 1 วันหลังลงดึกติดกันตั้งแต่ 2 เวร (นับรวม OT) — ปิดไว้ = วันถัดไปยังลงบ่ายได้ (พัก 8 ชม.)</span><label class="tog"><input type="checkbox" ${R.restAfterNights ? 'checked' : ''} onchange="setRule('restAfterNights',this.checked)"></label></div>
    <div class="rule"><span>☀️ ใช้เวรเช้าเป็น OT ก่อน — ถ้าเวรเช้าไม่พอ จึงใช้บ่าย/ดึกเป็น OT (บ่าย/ดึกจะลงแถววันทำการก่อน ค่าเวร บ/ด จึงมากขึ้น)</span><label class="tog"><input type="checkbox" ${R.otMorningFirst !== false ? 'checked' : ''} onchange="setRule('otMorningFirst',this.checked)"></label></div>
    <div class="rule"><span>⚖️ กระจายเวร ช/บ/ด ให้สม่ำเสมอ — ไม่ให้กะเดียวกันกองติดกันหรือรวมอยู่ช่วงเดียวของเดือน และแต่ละคนได้แต่ละกะใกล้เคียงกัน</span><label class="tog"><input type="checkbox" ${R.spread !== false ? 'checked' : ''} onchange="setRule('spread',this.checked)"></label></div>
    <div class="rule"><span>พักขั้นต่ำระหว่างเวร (0 = ปิด)</span><input type="number" min="0" value="${R.minRest}" onchange="setRule('minRest',+this.value)"> ชม.</div>
    <div class="rule"><span>เปิดใช้ OT (แถวบน) · ส่วนที่วันทำการไม่พอ AI จะเติมเป็น OT</span><label class="tog"><input type="checkbox" ${R.otEnabled ? 'checked' : ''} onchange="setRule('otEnabled',this.checked)"></label></div>
  </div>

  <div class="sec"><h4>🔗 ต่อเนื่องข้ามเดือน</h4>
    <div class="rule"><span>แสดงเวรวันสุดท้ายของเดือนก่อน (ใช้ตรวจ ดึกต่อเช้า · ทำงานติดกัน · ควง 2 วันติด ข้ามรอยต่อเดือน)</span><label class="tog"><input type="checkbox" ${DB.showPrev !== false ? 'checked' : ''} onchange="DB.showPrev=this.checked;render()"></label></div>
    <p class="hint">ระบบดึงจากตารางเดือนก่อนให้อัตโนมัติ ถ้ามีการแลกเวรจริง คลิกช่องสีเทาด้านซ้ายของวันที่ 1 เพื่อแก้ให้ตรงกับที่ทำงานจริง · การนับทำงานติดกันใช้ข้อมูล ${PREV_K} วันท้ายเดือนก่อนจากตารางเดือนก่อนเบื้องหลัง · คลิก ↺ ที่หัวคอลัมน์เพื่อดึงใหม่ · AI ใช้ข้อมูลนี้เสมอแม้ซ่อนไว้</p>
  </div>

  ${(() => { const lp = learnProfile(); return `<div class="sec"><h4>🧠 AI เรียนรู้จากเดือนก่อนๆ</h4>
    <div class="rule"><span>ใช้สิ่งที่เรียนรู้ตอนจัดเวร — จำช่องที่คุณแก้หลัง AI จัด และนิสัยจากตารางเก่าที่นำเข้า (ใช้เป็นตัวตัดสินเมื่อทางเลือกอื่นเท่ากัน ไม่ทำให้คนขาดหรือผิดกฎ)</span><label class="tog"><input type="checkbox" ${DB.learnOn !== false ? 'checked' : ''} onchange="DB.learnOn=this.checked;save();renderDrawer()"></label></div>
    <p class="hint">เรียนจาก ${lp.months} เดือน · ช่องที่คุณแก้ ${lp.edits} ช่อง${lp.insights.length ? '' : ' · ยังไม่มีรูปแบบที่ชัดเจน (ใช้ไปอีกสัก 1–2 เดือน หรือนำเข้าตารางเก่าจาก Excel)'}</p>
    ${lp.insights.length ? `<ul class="hint" style="margin:4px 0 6px 18px;line-height:1.6">${lp.insights.slice(0, 8).map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
    <div class="row"><button class="btn ghost mini" onclick="resetLearning()">🗑️ ล้างสิ่งที่เรียนรู้</button><span class="hint">ข้อมูลอยู่ในเครื่องนี้เท่านั้น · ติดไปกับไฟล์สำรอง .json</span></div>
  </div>`; })()}

  <div class="sec"><h4>📅 วันทำการ · เป้าวันทำการ</h4>
    <p class="hint" style="margin-bottom:6px">วันทำการปกติในสัปดาห์ (หนต. ลงเฉพาะวันเหล่านี้ · พยาบาลอื่นลงวันหยุดได้ตามปกติ)</p>
    <div class="row">${WD_FULL.map((n, i) => `<span class="wdchip ${DB.workWeekdays.includes(i) ? 'on' : ''}" onclick="toggleWeekday(${i})">${n}</span>`).join('')}</div>
    <div class="rule"><span>ใช้วันหยุดราชการไทยอัตโนมัติ (2569–2570 ตามประกาศ · ปีอื่นเฉพาะวันที่ตายตัว)</span><label class="tog"><input type="checkbox" ${DB.useThaiHolidays !== false ? 'checked' : ''} onchange="DB.useThaiHolidays=this.checked;render();renderDrawer()"></label></div>
    <p class="hint" style="margin:6px 0">เดือนนี้หยุด: ${holList().map(d => d + (holidayName(d) ? ` (${holidayName(d)})` : '')).filter(x => /\(/.test(x)).join(', ') || 'ไม่มีวันหยุดราชการ'}${Object.keys(mo.override).length ? ` · แก้เองแล้ว ${Object.keys(mo.override).length} วัน <button class="btn ghost mini" onclick="M().override={};render();renderDrawer()">คืนค่าปกติ</button>` : ''}<br>คลิกหัววันที่ในตารางเพื่อสลับวันทำการ/วันหยุดได้ทุกวัน (รวมเสาร์-อาทิตย์)</p>
    <div class="rule"><span>คำนวณเป้าอัตโนมัติจากวันทำการของเดือน (<b>${workDaysInMonth()}</b> วัน)</span><label class="tog"><input type="checkbox" ${DB.autoTarget ? 'checked' : ''} onchange="DB.autoTarget=this.checked;render();renderDrawer()"></label></div>
    ${DB.autoTarget ? '' : `<div class="row"><label>เป้าตั้งต้นทุกเดือน</label><input type="number" min="0" max="31" value="${DB.defaultTarget}" onchange="DB.defaultTarget=+this.value;render()"> วัน/คน</div>`}
    <div class="row"><label>เป้าเฉพาะเดือนนี้</label><input type="number" min="0" max="31" placeholder="${DB.autoTarget ? workDaysInMonth() : DB.defaultTarget}" value="${mo.target ?? ''}" onchange="setTargetManual(this.value)"> <span class="hint">เว้นว่าง = ใช้ค่าตั้งต้น</span></div>
  </div>

  ${typeof formDrawerHTML === 'function' ? formDrawerHTML() : ''}

  ${typeof excelCfg === 'function' ? (() => { const X = excelCfg(); return `
  <div class="sec"><h4>📄 แบบฟอร์มมาตรฐานของโปรแกรม</h4>${DB.form && DB.form.use ? '<p class="hint" style="color:var(--amber)">ตอนนี้ใช้แบบฟอร์มของหน่วยงานอยู่ ส่วนนี้ใช้เมื่อปิดฟอร์มของหน่วยงาน</p>' : ''}
    <div class="row"><label>หัวเรื่อง</label><input type="text" style="flex:1" value="${esc(X.title)}" onchange="DB.excel.title=this.value;save()"></div>
    <div class="row"><label>ฟอนต์</label><select onchange="DB.excel.font=this.value;save()">${['TH Sarabun New','TH SarabunPSK','Angsana New','Sarabun','Tahoma'].map(f => `<option ${f === X.font ? 'selected' : ''}>${f}</option>`).join('')}</select>
      <label class="tog" style="margin-left:8px"><input type="checkbox" ${X.color ? 'checked' : ''} onchange="DB.excel.color=this.checked;save()"> ใส่สีตามกะ</label></div>
    <p class="hint" style="margin-bottom:6px">ช่องลงชื่อท้ายตาราง (เว้นว่างทั้งแถวเพื่อไม่แสดง)</p>
    <table><tr><th>ตำแหน่ง</th><th>ชื่อ (ไม่ใส่ก็ได้)</th></tr>
    ${[0, 1, 2].map(k => { const sg = X.signers[k] || { label: '', name: '' }; return `<tr>
      <td><input type="text" value="${esc(sg.label)}" onchange="(DB.excel.signers[${k}]=DB.excel.signers[${k}]||{label:'',name:''}).label=this.value;save()"></td>
      <td><input type="text" value="${esc(sg.name)}" onchange="(DB.excel.signers[${k}]=DB.excel.signers[${k}]||{label:'',name:''}).name=this.value;save()"></td></tr>`; }).join('')}
    </table>
    <p class="hint" style="margin-top:6px">ไฟล์ตั้งค่าพิมพ์ A4 แนวนอน 1 หน้าไว้แล้ว · สูตร Excel คำนวณใหม่เมื่อแก้เวรในไฟล์</p>
  </div>`; })() : ''}

  <div class="sec"><h4>💾 สำรอง / นำเข้า</h4>
    <p class="hint" style="margin-bottom:8px">ข้อมูลอยู่ในเบราว์เซอร์เครื่องนี้เท่านั้น ถ้าล้างประวัติ/แคช ข้อมูลจะหาย ควรสำรองเป็นไฟล์เป็นระยะ</p>
    <div class="row">
      <button class="btn" onclick="exportJSON(false)">⬇️ สำรองทั้งหมด (.json)</button>
      <button class="btn ghost" onclick="exportJSON(true)" title="ไม่มีชื่อบุคลากรและตารางเวร">⬇️ แชร์เป็นแม่แบบ</button>
      <button class="btn ghost" onclick="document.getElementById('importFile').click()" title="ไฟล์สำรอง/แม่แบบ .json ของโปรแกรมนี้">⬆️ นำเข้า .json</button>
      ${typeof openImportExcel === 'function' ? `<button class="btn gold" onclick="openImportExcel()" title="ดึงรายชื่อและตารางเวรจากไฟล์ Excel ที่หอใช้อยู่เดิม">📥 นำเข้าตารางจาก Excel</button>` : ''}
      <button class="btn danger" onclick="resetAll()">♻️ เริ่มใหม่</button>
    </div>
  </div>`;
}

/* ══════════════ สำรอง / นำเข้า ══════════════ */
function download(name, blob) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
function exportJSON(template) {
  if (!template) { DB.lastBackup = Date.now(); DB.backupSnooze = 0; save(); const b = document.getElementById('bkBanner'); if (b) b.remove(); }
  const data = clone(DB); data.appVersion = APP_VERSION;
  if (template) { data.nurses = []; data.months = {}; data.nextId = 1; data.org.hospital = data.org.hospital || ''; }
  const stamp = new Date().toISOString().slice(0, 10);
  download(`hnss_${template ? 'template' : 'backup'}_${stamp}.json`, new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }));
}
function importJSON(inp) {
  const f = inp.files[0]; if (!f) return;
  if (!/\.json$/i.test(f.name)) { toast('⚠️ ปุ่มนี้นำเข้าได้เฉพาะไฟล์สำรอง .json ของโปรแกรมนี้ (ไม่ใช่ไฟล์ Excel)', 'warn', 6000); inp.value = ''; return; }
  const rd = new FileReader();
  rd.onload = () => {
    try {
      const o = JSON.parse(rd.result);
      if (o.v !== 2 || !Array.isArray(o.shifts)) throw new Error('ไม่ใช่ไฟล์ของโปรแกรมนี้');
      const tmpl = !o.nurses || !o.nurses.length;
      if (!confirm(tmpl ? 'นำเข้าแม่แบบ (กะ กฎ อัตรา)? รายชื่อและตารางเดิมยังอยู่' : 'นำเข้าข้อมูลทั้งหมด? ข้อมูลปัจจุบันจะถูกแทนที่')) { inp.value = ''; return; }
      if (tmpl) { ['org','profile','shifts','leaves','rules','seniorLevel','workWeekdays','autoTarget','defaultTarget','useThaiHolidays','headShift','excel'].forEach(k => { if (k in o) DB[k] = o[k]; }); }
      else DB = Object.assign(freshDB(), o);
      render(); renderDrawer(); toast('✅ นำเข้าเรียบร้อย', 'ok');
    } catch (e) { toast('❌ นำเข้าไม่ได้: ' + e.message, 'warn', 5000); }
    inp.value = '';
  };
  rd.readAsText(f);
}
function resetAll() {
  if (!confirm('♻️ ล้างข้อมูลทั้งหมดและเริ่มใหม่? (แนะนำให้สำรองก่อน)')) return;
  DB = freshDB(); render(); renderDrawer(); toast('เริ่มใหม่แล้ว');
}

/* ══════════════ ส่งออก Excel ══════════════ */
function exportExcel() {
  if (typeof XLSX === 'undefined') { toast('❌ โหลดไลบรารี Excel ไม่สำเร็จ (vendor/xlsx.full.min.js)', 'warn', 5000); return; }
  const D = DAYS(), monthName = `${MONTHS_TH[DB.cur.m]} ${DB.cur.y + 543}`;
  const title = `ตารางเวร ${DB.org.ward || ''}${DB.org.hospital ? ' · ' + DB.org.hospital : ''} · ${monthName}`;
  const credit = 'Credit : Witsanukorn Oya';
  const days = Array.from({ length: D }, (_, i) => i + 1);
  const wb = XLSX.utils.book_new();

  /* ชีต 1: ตารางเวร */
  const shiftCols = DB.shifts.map(s => `${s.c} ปกติ`);
  const otCols = DB.shifts.map(s => `${s.c} OT`);
  const head1 = ['#', 'ชื่อ-สกุล', 'ระดับ', 'แถว', ...days, 'วันทำการ', 'เป้า', ...shiftCols, 'วันลา', paidLabel(), 'ค่าเวร (บาท)', ...otCols, 'OT ครั้ง', 'ค่า OT (บาท)', 'ค่าการลา (บาท)', 'รวมได้รับ (บาท)'];
  const head2 = ['', '', '', '', ...days.map(d => WD[new Date(DB.cur.y, DB.cur.m, d).getDay()] + (isHol(d) ? ' (หยุด)' : '')), ...Array(head1.length - 4 - D).fill('')];
  const aoa = [[title], [`วันทำการเดือนนี้ ${workDaysInMonth()} วัน · เป้าวันทำการ ${monthTarget()} วัน/คน · แถว OT = ล่วงเวลา, แถวหลัก = เวรทำการ`], head1, head2];
  const merges = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 10 } }, { s: { r: 1, c: 0 }, e: { r: 1, c: 14 } }];
  DB.nurses.forEach((n, i) => {
    const r = row(n), p = payOf(n), head = isHead(n);
    const rOT = [i + 1, n.name, n.pos, 'OT', ...r.r0.map(v => head ? '' : (v === '0' ? '' : v))];
    const rMain = ['', '', '', 'หลัก', ...r.r1.map((v, d) => v === '0' ? offMark(n, d) : v)];
    rOT.push(p.work, nurseTarget(n), ...DB.shifts.map(s => p.byShift[s.c].main), p.leaveCnt, p.paidCnt, p.mainPay,
             ...DB.shifts.map(s => head ? 0 : p.byShift[s.c].ot), head ? 0 : p.otCnt, head ? 0 : p.otPay, p.leavePay, p.total);
    const rr = aoa.length;
    aoa.push(rOT, rMain);
    [0, 1, 2].forEach(c => merges.push({ s: { r: rr, c }, e: { r: rr + 1, c } }));
    for (let c = 4 + D; c < head1.length; c++) merges.push({ s: { r: rr, c }, e: { r: rr + 1, c } });
  });
  aoa.push([]);
  DB.shifts.forEach(s => aoa.push(['', `รวม ${s.n} (${s.c})`, `เป้า ${s.tgt}`, `ขั้นต่ำ ${s.min}`, ...days.map((_, d) => dayCount(d, s.c))]));
  const tot = DB.nurses.reduce((a, n) => { const p = payOf(n); a.main += p.mainPay; a.ot += isHead(n) ? 0 : p.otPay; a.leave += p.leavePay; a.all += p.total; return a; }, { main: 0, ot: 0, leave: 0, all: 0 });
  aoa.push([]);
  aoa.push(['', 'รวมค่าเวร', tot.main], ['', 'รวมค่า OT', tot.ot], ['', 'รวมค่าการลา', tot.leave], ['', 'รวมทั้งหมด', tot.all]);
  aoa.push([]);
  aoa.push(['', 'อัตรา: ' + DB.shifts.map(s => `${s.c} ${s.n} ${s.t} ค่าเวร ${s.norm} / OT ${s.ot} บาท`).join(' · ')]);
  aoa.push(Array(head1.length - 1).fill('').concat([credit]));
  const ws1 = XLSX.utils.aoa_to_sheet(aoa);
  ws1['!merges'] = merges;
  ws1['!cols'] = [{ wch: 4 }, { wch: 26 }, { wch: 7 }, { wch: 6 }, ...days.map(() => ({ wch: 4.5 })), ...Array(head1.length - 4 - D).fill({ wch: 11 })];
  ws1['!freeze'] = { xSplit: 4, ySplit: 4 };
  XLSX.utils.book_append_sheet(wb, ws1, 'ตารางเวร');

  /* ชีต 2: ค่าตอบแทน (แยกกะ) */
  const h2 = ['#', 'ชื่อ-สกุล', 'ระดับ'];
  DB.shifts.forEach(s => h2.push(`${s.c} ปกติ (ครั้ง)`, `${s.c} ปกติ ×${s.norm}฿`, `${s.c} OT (ครั้ง)`, `${s.c} OT ×${s.ot}฿`));
  DB.leaves.forEach(l => h2.push(`${l.c} (วัน)`));
  h2.push('ค่าการลา', 'วันทำการ', 'รวมค่าเวร', 'รวมค่า OT', 'รวมได้รับ');
  const a2 = [[`สรุปค่าตอบแทน · ${DB.org.ward || ''} · ${monthName}`], h2];
  DB.nurses.forEach((n, i) => {
    const p = payOf(n), head = isHead(n), rr = [i + 1, n.name, n.pos];
    DB.shifts.forEach(s => {
      const m = p.byShift[s.c].main, o = head ? 0 : p.byShift[s.c].ot;
      rr.push(m, m * (+s.norm || 0), o, o * (+s.ot || 0));
    });
    DB.leaves.forEach(l => rr.push(p.byLeave[l.c]));
    rr.push(p.leavePay, p.work, p.mainPay, head ? 0 : p.otPay, p.total);
    a2.push(rr);
  });
  a2.push([], ['', 'รวมทั้งหมด', '', ...Array(h2.length - 4).fill(''), tot.all], [], ['', credit]);
  const ws2 = XLSX.utils.aoa_to_sheet(a2);
  ws2['!cols'] = [{ wch: 4 }, { wch: 26 }, { wch: 7 }, ...Array(h2.length - 3).fill({ wch: 12 })];
  XLSX.utils.book_append_sheet(wb, ws2, 'ค่าตอบแทน');

  /* ชีต 3: ความครอบคลุม */
  const a3 = [[`ความครอบคลุมรายวัน · ${monthName}`], ['กะ', 'ขั้นต่ำ', 'เป้า', ...days, 'วันที่ขาด']];
  DB.shifts.forEach(s => {
    const vals = days.map((_, d) => dayCount(d, s.c));
    a3.push([`${s.c} ${s.n}`, s.min + (minHolOf(s) != null ? ` (หยุด ${minHolOf(s)})` : ''), s.tgt + (tgtHolOf(s) != null ? ` (หยุด ${tgtHolOf(s)})` : ''), ...vals, vals.filter((v, d) => v < minOn(s, d)).length]);
    if (minSenOf(s) > 0) {
      const sv = days.map((_, d) => seniorCount(d, s.c));
      a3.push([`  อาวุโส ${DB.seniorLevel}+ ใน ${s.c}`, s.minSenior, '', ...sv, sv.filter(v => v < s.minSenior).length]);
    }
  });
  a3.push(['วันหยุด', '', '', ...days.map(d => isHol(d) ? 'หยุด' : '')], [], ['', credit]);
  const ws3 = XLSX.utils.aoa_to_sheet(a3);
  ws3['!cols'] = [{ wch: 18 }, { wch: 7 }, { wch: 6 }, ...days.map(() => ({ wch: 4.5 })), { wch: 9 }];
  XLSX.utils.book_append_sheet(wb, ws3, 'ความครอบคลุม');

  /* ชีต 4: การตั้งค่า */
  const R = DB.rules;
  const a4 = [['การตั้งค่าที่ใช้จัดตารางนี้'], [],
    ['หน่วยงาน', DB.org.hospital], ['หอผู้ป่วย', DB.org.ward], ['เดือน', monthName],
    ['โปรไฟล์', DB.profile === 'gov' ? 'รัฐ 8 ชม.' : DB.profile === 'priv' ? 'เอกชน 12 ชม.' : 'กำหนดเอง'],
    ['วันทำการในสัปดาห์', DB.workWeekdays.slice().sort().map(w => WD_FULL[w]).join(', ')],
    ['วันหยุดเดือนนี้', holList().map(d => d + (holidayName(d) ? ` ${holidayName(d)}` : '')).join(', ') || '-'], ['กะของ หนต.', headShiftCode()],
    ['วันทำการเดือนนี้', workDaysInMonth()], ['เป้าวันทำการ/คน', monthTarget()], [],
    ['กะ', 'ชื่อ', 'เวลา', 'ขั้นต่ำ', 'เป้า', 'อาวุโสขั้นต่ำ', 'ค่าเวร (บาท)', 'OT (บาท)', 'ขั้นต่ำวันหยุด', 'เป้าวันหยุด'],
    ...DB.shifts.map(s => [s.c, s.n, s.t, s.min, s.tgt, s.minSenior || 0, +s.norm || 0, +s.ot || 0, minHolOf(s) ?? '', tgtHolOf(s) ?? '']), [],
    ['ประเภทลา', 'ชื่อ', 'บาท/วัน'], ...DB.leaves.map(l => [l.c, l.n, +l.pay || 0]), [],
    ['กฎ', 'ค่า'],
    ['ห้ามดึกต่อเช้า', R.noNightToMorning ? 'ใช่' : 'ไม่'], ['อนุญาตควงเวร (L1–L5)', R.allowDouble ? 'ใช่' : 'ไม่'], ['PN/NA ควงเวรได้', R.doublePN ? 'ใช่' : 'ไม่'], ['ควงเช้า+ดึกได้', R.doubleMN ? 'ใช่' : 'ไม่'],
    ['ห้ามควง 2 วันติด', R.noDoubleTwoDays ? 'ใช่' : 'ไม่'], ['ทำงานติดกันสูงสุด (เวร, วันควง = 2)', R.maxConsec || 'ไม่จำกัด'],
    ['ดึกติดกันสูงสุด (รวม OT)', maxNightRun() || 'ไม่จำกัด'], ['กระจายเวร ช/บ/ด', R.spread !== false ? 'ใช่' : 'ไม่'], ['ใช้เวรเช้าเป็น OT ก่อน', R.otMorningFirst !== false ? 'ใช่' : 'ไม่'], ['หยุดหลังดึก 2 เวร', R.restAfterNights ? 'ใช่' : 'ไม่'], ['พักขั้นต่ำ (ชม.)', R.minRest || 'ปิด'], ['เปิด OT', R.otEnabled ? 'ใช่' : 'ไม่'],
    ['ระดับอาวุโสตั้งแต่', DB.seniorLevel], [], ['', credit]];
  const ws4 = XLSX.utils.aoa_to_sheet(a4);
  ws4['!cols'] = [{ wch: 24 }, { wch: 22 }, { wch: 14 }, { wch: 8 }, { wch: 8 }, { wch: 12 }, { wch: 12 }, { wch: 10 }];
  XLSX.utils.book_append_sheet(wb, ws4, 'การตั้งค่า');

  const safe = s => String(s || '').replace(/[\\/:*?"<>|]/g, '').trim();
  XLSX.writeFile(wb, `ตารางเวร_${safe(DB.org.ward) || 'หอผู้ป่วย'}_${MONTHS_TH[DB.cur.m]}_${DB.cur.y + 543}.xlsx`);
  toast('📊 ส่งออก Excel แล้ว (4 ชีต: ตารางเวร · ค่าตอบแทน · ความครอบคลุม · การตั้งค่า)', 'ok', 4000);
}

/* ══════════════ แจ้งเตือน ══════════════ */
function toast(msg, kind, ms) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.className = 'toast on ' + (kind || '');
  clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('on'), ms || 2600);
}
document.addEventListener('keydown', e => { if (e.key === 'Escape') { if (document.getElementById('dlg')) closeDlg(); else if (document.getElementById('reqMenu')) document.getElementById('reqMenu').remove(); else if (drawerOpen()) closeDrawer(); else if (editingId) cancelInline(); } });

/* ══════════════ เวอร์ชัน · แจ้งปัญหา · เตือนสำรองข้อมูล ══════════════ */
const APP_VERSION = '3.3', APP_DATE = '25 ธ.ค. 2569';
const CONF = () => (window.HNSS_CONFIG || {});
function feedbackInfo() {
  const n = DB.nurses.length, prof = DB.profile === 'gov' ? 'รัฐ 8 ชม.' : DB.profile === 'priv' ? 'เอกชน 12 ชม.' : 'กำหนดเอง';
  return [`ระบบจัดตารางเวรอัจฉริยะ v${APP_VERSION} (${APP_DATE})`, `เดือนที่เปิด: ${MONTHS_TH[DB.cur.m]} ${DB.cur.y + 543}`,
    `รูปแบบ: ${prof} · พยาบาล ${n} คน · กะ ${DB.shifts.map(s => `${s.c} ${s.min}/${s.tgt}`).join(', ')}`,
    `ชุดเวร: ${DB.rules.pattern || '-'} (${DB.rules.patternMode || 'strict'}) · ทำงานติดกัน ${DB.rules.maxConsec || '-'} · ดึกติดกัน ${maxNightRun() || '-'}`,
    `แบบฟอร์มหน่วยงาน: ${DB.form && DB.form.use ? 'ใช้' : 'ไม่ใช้'} · เบราว์เซอร์: ${navigator.userAgent}`].join('\n');
}
function openFeedback() {
  const url = CONF().feedbackUrl;
  showDlg(`<h4>💬 แจ้งปัญหา / ข้อเสนอแนะ</h4>
    <p class="hint" style="margin:6px 0">ระบบจัดตารางเวรอัจฉริยะ <b>v${APP_VERSION}</b> · ${APP_DATE} · Credit : Witsanukorn Oya</p>
    <p style="margin:8px 0">ช่วยบอกว่าเจออะไร ทำอะไรอยู่ และแนบภาพหน้าจอ (ปิดชื่อบุคลากรก่อน) · ข้อมูลด้านล่างไม่มีชื่อบุคลากร ช่วยให้ผู้พัฒนาตรวจได้เร็วขึ้น</p>
    <textarea id="fbInfo" readonly style="width:100%;height:118px;font-size:11px">${esc(feedbackInfo())}</textarea>
    <div class="row" style="margin-top:8px">
      <button class="btn" onclick="const t=document.getElementById('fbInfo');t.select();(navigator.clipboard?navigator.clipboard.writeText(t.value):Promise.reject()).then(()=>toast('📋 คัดลอกแล้ว','ok')).catch(()=>{document.execCommand('copy');toast('📋 คัดลอกแล้ว','ok')})">📋 คัดลอกข้อมูล</button>
      ${url ? `<a class="btn gold" href="${esc(url)}" target="_blank" rel="noopener" style="text-decoration:none">📝 เปิดช่องทางแจ้งปัญหา</a>` : '<span class="hint">ส่งให้ผู้พัฒนาทางช่องทางที่คุณได้รับลิงก์โปรแกรมนี้มา</span>'}
      <button class="btn ghost" onclick="closeDlg()">ปิด</button>
    </div>`);
}
function hasAnyData() { return Object.values(DB.months || {}).some(mo => mo && mo.sched && Object.values(mo.sched).some(r => r && r.r1 && r.r1.some(v => v && v !== '0'))); }
function checkBackup(force) {
  if (!hasAnyData()) return;
  const now = Date.now(), last = DB.lastBackup || 0, days = last ? Math.floor((now - last) / 864e5) : null;
  if (!force && ((last && days < 30) || (DB.backupSnooze && DB.backupSnooze > now))) return;
  const old = document.getElementById('bkBanner'); if (old) old.remove();
  const el = document.createElement('div'); el.id = 'bkBanner';
  el.style.cssText = 'position:fixed;left:16px;bottom:44px;z-index:60;max-width:520px;padding:10px 14px;border-radius:12px;background:#1a1330;border:1px solid rgba(251,191,36,.6);box-shadow:0 0 18px rgba(251,191,36,.3);color:#fde68a;font-size:13px';
  el.innerHTML = `💾 <b>${last ? `ไม่ได้สำรองข้อมูลมา ${days} วันแล้ว` : 'ยังไม่เคยสำรองข้อมูล'}</b> — ข้อมูลอยู่ในเบราว์เซอร์เครื่องนี้เท่านั้น ถ้าล้างประวัติหรือเปลี่ยนเครื่องจะหาย
    <div class="row" style="margin-top:8px"><button class="btn gold mini" onclick="exportJSON(false)">⬇️ สำรองตอนนี้</button>
    <button class="btn ghost mini" onclick="DB.backupSnooze=Date.now()+7*864e5;save();document.getElementById('bkBanner').remove()">เตือนอีกครั้งใน 7 วัน</button></div>`;
  document.body.appendChild(el);
}

/* ══════════════ เริ่มต้น ══════════════ */
(function init() {
  const st = load();
  render();
  setGenBtn(hasSchedule() ? '🤖 AI จัดต่อ / หาดีที่สุด' : '🤖 AI สร้างตาราง', false);
  if (st === 'new') setTimeout(() => toast('👋 ยินดีต้อนรับ · ตั้งค่าหน่วยงาน รายชื่อ และอัตราค่าเวรที่ ⚙️ ตั้งค่า แล้วกด 🤖 AI สร้างตาราง', 'ok', 6000), 300);
  const vc = document.getElementById('verChip'); if (vc) vc.textContent = `💬 v${APP_VERSION} · แจ้งปัญหา`;
  setTimeout(() => checkBackup(false), 1500);
})();
