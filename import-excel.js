/*!
 * import-excel.js — นำเข้ารายชื่อและตารางเวรจากไฟล์ Excel เดิมของหอ
 * รองรับ: ไฟล์ที่ส่งออกจากโปรแกรมนี้ (ทุกรุ่น) และแบบฟอร์มตารางเวรทั่วไป
 *   (แถวหัวตารางมีเลขวันที่ 1..28–31 · คอลัมน์ชื่อ · คนละ 1–2 แถว: เวรหลัก + OT · รหัสแบบ "ช/บ" ได้)
 * อ่านไฟล์ในเครื่องเท่านั้น ไม่ส่งข้อมูลออกไปไหน · Credit : Witsanukorn Oya
 */
'use strict';

const IMP_SYNONYM = {
  'เช้า': 'ช', 'บ่าย': 'บ', 'ดึก': 'ด',
  'พักร้อน': 'Va', 'พร': 'Va', 'va': 'Va', 'vac': 'Va', 'ลาพักผ่อน': 'Va',
  'ลาป่วย': 'ลป', 'ป่วย': 'ลป', 'ลากิจ': 'ลก', 'กิจ': 'ลก', 'ประชุม': 'ปช', 'อบรม': 'ปช',
  'off': '0', 'หยุด': '0', '🔒': '0', 'n/a': '0', 'x': '0', '-': '0', '–': '0', '0': '0', 'o': '0',
};
let IMP = null;   // ผลการอ่านไฟล์ล่าสุด (รอผู้ใช้ยืนยัน)

const impClean = v => String(v ?? '').replace(/\s+/g, ' ').trim();
const impNameKey = s => impClean(s).replace(/^(นางสาว|น\.ส\.|นส\.|นาง|นาย|ว่าที่\s*ร\.?ต\.?\s*(หญิง)?|พว\.?|พย\.?)\s*/u, '').replace(/\s/g, '');
function impCleanName(s) {
  return impClean(s).replace(/←.*$/u, '').replace(/\[.*?\]/g, '').replace(/👑|หนต\.\s*$/gu, '').trim();
}
function impPos(raw, name) {
  const s = impClean(raw) + ' ' + impClean(name);
  if (/หนต|หัวหน้า/.test(s)) return { pos: 'หนต.', ok: true };
  let m = s.match(/level\s*(\d)/i) || s.match(/\bL\s*(\d)\b/i) || s.match(/ระดับ\s*(\d)/);
  if (m && +m[1] >= 1 && +m[1] <= 5) return { pos: 'L' + m[1], ok: true };
  if (/\bPN\b|พยาบาลเทคนิค|พต\./i.test(s)) return { pos: 'PN', ok: true };
  if (/\bNA\b|ผู้ช่วย|ผช\./i.test(s)) return { pos: 'NA', ok: true };
  return { pos: 'L1', ok: false };
}
function impCode(tok, unknown) {
  const t = impClean(tok);
  if (!t) return '0';
  if (shiftOf(t) || leaveOf(t)) return t;
  if (offText() && t.toLowerCase() === offText().toLowerCase()) return '0';     // วันขอหยุดที่โปรแกรมส่งออกไว้
  const low = t.toLowerCase();
  if (has(IMP_SYNONYM, low)) { const c = IMP_SYNONYM[low]; return (c === '0' || shiftOf(c) || leaveOf(c)) ? c : (unknown.add(t), '0'); }
  if (has(IMP_SYNONYM, t)) { const c = IMP_SYNONYM[t]; return (c === '0' || shiftOf(c) || leaveOf(c)) ? c : (unknown.add(t), '0'); }
  const ci = DB.shifts.find(s => s.c.toLowerCase() === low) || DB.leaves.find(l => l.c.toLowerCase() === low);
  if (ci) return ci.c;
  unknown.add(t); return '0';
}

/* หาแถวหัวตารางที่มีเลขวันที่เรียงกัน 1,2,3,... */
function impFindHeader(rows) {
  for (let r = 0; r < Math.min(rows.length, 40); r++) {
    const row = rows[r] || [];
    for (let c = 0; c < row.length; c++) {
      if (String(row[c]).trim() !== '1') continue;
      let n = 1;
      while (n < 31 && String(row[c + n] ?? '').trim() === String(n + 1)) n++;
      if (n >= 28) return { r, c, n };
    }
  }
  return null;
}
function impDetectMonth(text, fileName) {
  const all = text + ' ' + fileName;
  let m = -1;
  MONTHS_TH.forEach((nm, k) => { if (m < 0 && all.includes(nm)) m = k; });
  let y = null;
  const be = all.match(/(25[5-9]\d)/); if (be) y = +be[1] - 543;
  if (!y) { const ce = all.match(/(20[2-9]\d)/); if (ce) y = +ce[1]; }
  return { m, y };
}

function parseRosterWorkbook(wb, fileName) {
  for (const sn of wb.SheetNames) {
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, raw: true, defval: '' });
    const H = impFindHeader(rows);
    if (!H) continue;
    const near = [rows[H.r - 1] || [], rows[H.r] || [], rows[H.r + 1] || []];
    const findCol = re => { for (const rw of near) for (let c = 0; c < H.c; c++) if (re.test(impClean(rw[c]))) return c; return -1; };
    let nameCol = findCol(/ชื่อ/); if (nameCol < 0) nameCol = Math.max(0, H.c - 2);
    const posCol = findCol(/ตำแหน่ง|ระดับ/);
    const headText = rows.slice(0, H.r).map(r => r.map(impClean).join(' ')).join(' ');
    const when = impDetectMonth(headText, fileName || '');

    const nurses = []; let cur = null, blank = 0;
    for (let r = H.r + 1; r < rows.length; r++) {
      const row = rows[r] || [];
      const days = Array.from({ length: H.n }, (_, k) => impClean(row[H.c + k]));
      const labels = row.slice(0, H.c).map(impClean).join(' ');
      const rawName = impClean(row[nameCol]);
      if (/รวม|สัญลักษณ์|ลงชื่อ|หมายเหตุ/.test(rawName) || /รวมจำนวน|รวมเวร(เช้า|บ่าย|ดึก)/.test(labels)) break;
      if (r === H.r + 1 && days.filter(Boolean).every(v => WD.includes(v.replace('.', '')) || /\(หยุด\)/.test(v))) continue;   // แถววันในสัปดาห์
      const name = impCleanName(rawName);
      const hasDays = days.some(v => v && v !== '0');
      if (name && !/^\d+$/.test(name) && !/^(OT|หลัก)$/i.test(name)) {
        cur = { name, posRaw: '', rows: [] }; nurses.push(cur); blank = 0;
      }
      if (!cur) continue;
      const pv = posCol >= 0 ? impClean(row[posCol]) : '';                      // ตำแหน่งอาจอยู่แถวที่ 2 (แถว OT อยู่บน)
      if (!cur.posRaw && pv && !/^(OT|โอที|หลัก)$/i.test(pv) && cur.rows.length < 2) cur.posRaw = pv;
      if (!hasDays && !labels.trim()) { if (++blank >= 4 && nurses.length) break; continue; }
      blank = 0;
      if (cur.rows.length < 3) cur.rows.push({ labels, days });
    }
    if (!nurses.length) continue;
    return { sheet: sn, days: H.n, when, nurses };
  }
  return null;
}

/* แปลงแถวของแต่ละคนเป็น เวรหลัก (r1) + OT (r0) */
function impBuild(parsed, D) {
  const unknown = new Set();
  const out = parsed.nurses.map(n => {
    const rs = n.rows;
    let mi = rs.findIndex(x => /หลัก/.test(x.labels));
    let oi = rs.findIndex(x => /\bOT\b|โอที/i.test(x.labels) && !/หลัก/.test(x.labels));
    if (oi < 0 && mi < 0 && rs.length > 1 && !rs[0].days.some(Boolean) && rs[1].days.some(Boolean)) oi = 0;   // แถวบนว่าง = แถว OT (เช่น หนต.)
    if (mi < 0) mi = rs.findIndex((x, k) => k !== oi);
    if (oi < 0 && rs.length > 1) oi = rs.findIndex((x, k) => k !== mi);
    const r1 = Array(D).fill('0'), r0 = Array(D).fill('0');
    for (let d = 0; d < Math.min(D, parsed.days); d++) {
      const mt = mi >= 0 ? rs[mi].days[d].split(/[\/,+]/).map(impClean).filter(Boolean) : [];
      const ot = oi >= 0 ? rs[oi].days[d].split(/[\/,+]/).map(impClean).filter(Boolean) : [];
      if (mt[0]) r1[d] = impCode(mt[0], unknown);
      if (ot[0]) r0[d] = impCode(ot[0], unknown);
      if (mt[1] && r0[d] === '0') r0[d] = impCode(mt[1], unknown);           // "ช/บ" = เวรหลัก + OT
      if (r0[d] !== '0' && !shiftOf(r0[d])) r0[d] = '0';                     // แถว OT รับเฉพาะกะ
    }
    const p = impPos(n.posRaw, n.name);
    return { name: n.name, pos: p.pos, posOk: p.ok, r0, r1, filled: r1.filter(v => v !== '0').length + r0.filter(v => v !== '0').length };
  });
  return { list: out, unknown: [...unknown] };
}

/* ---------- UI ---------- */
function openImportExcel() {
  let inp = document.getElementById('importXlsx');
  if (!inp) {
    inp = document.createElement('input');
    inp.type = 'file'; inp.id = 'importXlsx'; inp.accept = '.xlsx,.xls,.xlsm'; inp.style.display = 'none';
    inp.onchange = () => readImportExcel(inp);
    document.body.appendChild(inp);
  }
  inp.value = ''; inp.click();
}
function readImportExcel(inp) {
  const f = inp.files[0]; if (!f) return;
  if (typeof XLSX === 'undefined') { toast('❌ โหลดตัวอ่าน Excel ไม่สำเร็จ', 'warn'); return; }
  const rd = new FileReader();
  rd.onload = () => {
    try {
      const wb = XLSX.read(new Uint8Array(rd.result), { type: 'array' });
      const parsed = parseRosterWorkbook(wb, f.name);
      if (!parsed) { toast('⚠️ ไม่พบตารางเวรในไฟล์นี้ (ต้องมีแถวหัวตารางเลขวันที่ 1, 2, 3, … และคอลัมน์ชื่อ)', 'warn', 7000); return; }
      IMP = { file: f.name, parsed };
      showImportDialog();
    } catch (e) { console.error(e); toast('❌ อ่านไฟล์ไม่ได้: ' + e.message, 'warn', 6000); }
  };
  rd.readAsArrayBuffer(f);
}
function impDialogEl() {
  let el = document.getElementById('impDlg');
  if (!el) {
    el = document.createElement('div');
    el.id = 'impDlg';
    el.style.cssText = 'position:fixed;inset:0;z-index:70;background:rgba(2,3,10,.7);display:flex;align-items:center;justify-content:center;padding:16px';
    document.body.appendChild(el);
  }
  return el;
}
function closeImportDialog() { const el = document.getElementById('impDlg'); if (el) el.remove(); IMP = null; }
function showImportDialog() {
  const P = IMP.parsed, el = impDialogEl();
  const y = P.when.y || DB.cur.y, m = P.when.m >= 0 ? P.when.m : DB.cur.m;
  const D = new Date(y, m + 1, 0).getDate();
  const B = impBuild(P, D);
  IMP.built = B;
  const existing = new Set(DB.nurses.map(n => impNameKey(n.name)));
  const matched = B.list.filter(n => existing.has(impNameKey(n.name))).length;
  const years = []; for (let k = DB.cur.y - 2; k <= DB.cur.y + 2; k++) years.push(k);
  el.innerHTML = `
  <div class="sec" style="background:#0A0D20;max-width:680px;width:100%;max-height:90vh;overflow:auto;box-shadow:0 0 40px rgba(34,211,238,.25)">
    <h4 style="font-size:15px">📥 นำเข้าตารางเวรจาก Excel</h4>
    <p class="hint" style="margin-bottom:8px">ไฟล์: <b>${esc(IMP.file)}</b> · ชีต "${esc(P.sheet)}" · พบพยาบาล <b>${B.list.length}</b> คน · ตรงกับรายชื่อเดิม ${matched} คน</p>
    <div class="row"><label>นำตารางไปใส่เดือน</label>
      <select id="impM">${MONTHS_TH.map((n, k) => `<option value="${k}" ${k === m ? 'selected' : ''}>${n}</option>`).join('')}</select>
      <select id="impY">${years.map(k => `<option value="${k}" ${k === y ? 'selected' : ''}>${k + 543}</option>`).join('')}</select>
      ${P.when.m < 0 || !P.when.y ? '<span class="hint" style="color:var(--amber)">ไม่พบเดือนในไฟล์ กรุณาเลือก</span>' : '<span class="hint">ตรวจพบจากหัวกระดาษ</span>'}</div>
    <div class="row" style="align-items:flex-start"><label>รายชื่อ</label>
      <div style="display:flex;flex-direction:column;gap:4px">
        <label><input type="radio" name="impMode" value="add" checked> เพิ่มเฉพาะคนที่ยังไม่มี (คนเดิมจับคู่ด้วยชื่อ)</label>
        <label><input type="radio" name="impMode" value="replace"> แทนที่รายชื่อทั้งหมดด้วยรายชื่อในไฟล์</label>
        <label><input type="radio" name="impMode" value="match"> ไม่เพิ่มคน · นำเข้าตารางเฉพาะคนที่ชื่อตรงกัน</label>
      </div></div>
    <div class="row"><label class="tog"><input type="checkbox" id="impSched" checked> นำเข้าตารางเวรด้วย</label>
      <span class="hint">ตารางเดือนนั้นของคนที่นำเข้าจะถูกแทนที่ · ช่องล็อกของคนนั้นจะถูกปลด</span></div>
    ${B.unknown.length ? `<p class="hint" style="color:var(--amber);margin:6px 0">⚠ รหัสที่ไม่รู้จัก (จะเว้นว่างไว้): <b>${B.unknown.map(esc).join(', ')}</b> — ถ้าเป็นกะหรือการลา ให้เพิ่มรหัสนี้ใน ⚙️ ตั้งค่า ก่อนนำเข้าอีกครั้ง</p>` : ''}
    <table style="margin-top:6px"><tr><th>#</th><th>ชื่อ-สกุล</th><th>ระดับ</th><th>ช่องที่มีเวร</th><th>สถานะ</th></tr>
      ${B.list.map((n, i) => `<tr><td>${i + 1}</td><td>${esc(n.name)}</td>
        <td><select data-k="${i}" class="impPos">${LEVELS.map(l => `<option ${l === n.pos ? 'selected' : ''}>${l}</option>`).join('')}</select>${n.posOk ? '' : ' <span class="hint" style="color:var(--amber)">ตรวจ</span>'}</td>
        <td>${n.filled}</td><td class="hint">${existing.has(impNameKey(n.name)) ? 'มีอยู่แล้ว' : 'ใหม่'}</td></tr>`).join('')}
    </table>
    <div class="row" style="justify-content:flex-end;margin-top:10px">
      <button class="btn ghost" onclick="closeImportDialog()">ยกเลิก</button>
      <button class="btn gold" onclick="applyImportExcel()">📥 นำเข้า</button>
    </div>
  </div>`;
}
function applyImportExcel() {
  if (!IMP) return;
  const y = +document.getElementById('impY').value, m = +document.getElementById('impM').value;
  const mode = (document.querySelector('input[name=impMode]:checked') || {}).value || 'add';
  const withSched = document.getElementById('impSched').checked;
  const D = new Date(y, m + 1, 0).getDate();
  const B = impBuild(IMP.parsed, D);
  document.querySelectorAll('.impPos').forEach(s => { B.list[+s.dataset.k].pos = s.value; });
  if (mode === 'replace' && !confirm(`แทนที่รายชื่อทั้งหมด ${DB.nurses.length} คน ด้วย ${B.list.length} คนจากไฟล์?\nตารางเดือนอื่นของคนที่ไม่อยู่ในไฟล์จะถูกลบ`)) return;

  if (mode === 'replace') {
    const keep = new Map(DB.nurses.map(n => [impNameKey(n.name), n]));
    DB.nurses = B.list.map(x => { const old = keep.get(impNameKey(x.name)); return old ? Object.assign(old, { name: x.name, pos: x.pos }) : { id: DB.nextId++, name: x.name, pos: x.pos }; });
    const ids = new Set(DB.nurses.map(n => String(n.id)));
    Object.values(DB.months).forEach(mo => {
      Object.keys(mo.sched || {}).forEach(id => { if (!ids.has(String(id))) delete mo.sched[id]; });
      Object.keys(mo.locks || {}).forEach(k => { if (!ids.has(k.split('|')[0])) delete mo.locks[k]; });
    });
  }
  const byKey = new Map(DB.nurses.map(n => [impNameKey(n.name), n]));
  let added = 0, sched = 0, skipped = 0;
  const key = `${y}-${m}`, mo = monthOf(DB, key);
  B.list.forEach(x => {
    let n = byKey.get(impNameKey(x.name));
    if (!n && mode === 'add') { n = { id: DB.nextId++, name: x.name, pos: x.pos }; DB.nurses.push(n); byKey.set(impNameKey(x.name), n); added++; }
    if (!n) { skipped++; return; }
    if (withSched) {
      mo.sched[n.id] = { r0: isHead(n) ? Array(D).fill('0') : x.r0.slice(), r1: x.r1.slice() };
      Object.keys(mo.locks).forEach(k => { if (k.startsWith(n.id + '|')) delete mo.locks[k]; });
      sched++;
    }
  });
  closeImportDialog();
  DB.cur = { y, m }; editingId = null;
  render(); if (drawerOpen()) renderDrawer();
  toast(`📥 นำเข้าแล้ว · ${MONTHS_TH[m]} ${y + 543}\nเพิ่มรายชื่อใหม่ ${added} คน · ใส่ตาราง ${sched} คน${skipped ? ` · ข้าม ${skipped} คน (ชื่อไม่ตรง)` : ''}\nตรวจทานแล้วกด 🔐 ล็อกที่จัดแล้ว หากต้องการเก็บตารางนี้ไว้`, 'ok', 8000);
}
