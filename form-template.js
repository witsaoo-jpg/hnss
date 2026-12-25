/*!
 * form-template.js — อัปโหลดแบบฟอร์ม Excel ของหน่วยงาน แล้วส่งออกตารางเวรลงฟอร์มนั้น
 * เก็บไฟล์ฟอร์มใน IndexedDB ของเบราว์เซอร์ (ไม่ส่งออกนอกเครื่อง) · การจับคู่ตำแหน่งเก็บใน DB.form
 * หัวกระดาษ สี เส้น ฟอนต์ สูตร และช่องลงชื่อของฟอร์มเดิมคงไว้ทั้งหมด
 * Credit : Witsanukorn Oya
 */
'use strict';

/* ---------- IndexedDB (เก็บไฟล์ฟอร์ม) ---------- */
const FT_DB = 'hnss_files', FT_STORE = 'files', FT_KEY = 'formTemplate';
function ftIdb(mode, fn) {
  return new Promise((res, rej) => {
    const rq = indexedDB.open(FT_DB, 1);
    rq.onupgradeneeded = () => rq.result.createObjectStore(FT_STORE);
    rq.onerror = () => rej(rq.error);
    rq.onsuccess = () => {
      const tx = rq.result.transaction(FT_STORE, mode), st = tx.objectStore(FT_STORE);
      const r = fn(st);
      tx.oncomplete = () => res(r && r.result); tx.onerror = () => rej(tx.error);
    };
  });
}
const ftSave = buf => ftIdb('readwrite', st => st.put(buf, FT_KEY));
const ftLoad = () => ftIdb('readonly', st => st.get(FT_KEY));
const ftDel = () => ftIdb('readwrite', st => st.delete(FT_KEY));

/* ---------- ตัวช่วย ---------- */
const ftColL = n => { let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
const ftColN = L => String(L || '').toUpperCase().replace(/[^A-Z]/g, '').split('').reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0);
function ftText(v) {
  if (v == null) return '';
  if (typeof v === 'object') {
    if (v.richText) return v.richText.map(t => t.text).join('');
    if ('result' in v) return ftText(v.result);
    if (v.text) return String(v.text);
    if (v instanceof Date) return '';
    return '';
  }
  return String(v).trim();
}
const ftHasFormula = c => c && c.value && typeof c.value === 'object' && ('formula' in c.value || 'sharedFormula' in c.value);

/* แถวของแต่ละคน: ใช้แถวที่มีเลขลำดับเป็น "แถวหลัก" · แถว OT อยู่เหนือหรือใต้ (ดูจากสูตร/ป้าย OT และขอบตาราง) */
function ftLayout(ws, first, last, noCol, H) {
  const isNum = r => noCol && /^\d+$/.test(ftText(ws.getCell(r, noCol).value));
  const mainRows = [];
  for (let r = first; r <= last; r++) if (isNum(r)) mainRows.push(r);
  if (mainRows.length < 2) return { mainRows: [], otPos: 'below' };
  const gap = mainRows[1] - mainRows[0];
  if (gap === 1) return { mainRows, otPos: 'none' };
  // คอลัมน์ OT: หัวตารางที่มีคำว่า OT
  let otCol = 0;
  for (const r of [H.r, H.r + 1, H.r - 1]) for (let c = H.c + 28; c <= H.c + 50 && !otCol; c++) if (/\bOT\b|โอที/i.test(ftText(ws.getCell(r, c).value))) otCol = c;
  const otLike = r => r >= first && r <= last && !isNum(r) && (
    (otCol && ftHasFormula(ws.getCell(r, otCol))) || /\bOT\b/i.test(ftText(ws.getCell(r, 3).value)) || /\bOT\b/i.test(ftText(ws.getCell(r, 2).value)));
  let above = 0, below = 0;
  mainRows.forEach(r => { if (otLike(r - 1)) above++; if (otLike(r + 1)) below++; });
  // เสมอกัน: ดูขอบตาราง (แถวแรกไม่มีแถวเหนือ / แถวสุดท้ายไม่มีแถวใต้)
  if (above === below) {
    const lastM = mainRows[mainRows.length - 1];
    if (lastM + 1 > last) above++; else if (mainRows[0] - 1 < first) below++;
  }
  return { mainRows, otPos: above > below ? 'above' : 'below' };
}

/* ---------- ตรวจหาโครงฟอร์มอัตโนมัติ ---------- */
function ftDetect(wb) {
  for (const ws of wb.worksheets) {
    const maxR = Math.min(ws.rowCount || 60, 80), maxC = Math.min(ws.columnCount || 60, 80);
    let H = null;
    for (let r = 1; r <= Math.min(maxR, 40) && !H; r++) {
      for (let c = 1; c <= maxC; c++) {
        if (ftText(ws.getCell(r, c).value) !== '1') continue;
        let n = 1;
        while (n < 31 && ftText(ws.getCell(r, c + n).value) === String(n + 1)) n++;
        if (n >= 28) { H = { r, c, n }; break; }
      }
    }
    if (!H) continue;
    const near = [H.r - 1, H.r, H.r + 1].filter(x => x >= 1);
    const find = re => { for (const r of near) for (let c = 1; c < H.c; c++) if (re.test(ftText(ws.getCell(r, c).value))) return c; return 0; };
    const nameCol = find(/ชื่อ/) || Math.max(1, H.c - 2);
    const posCol = find(/ตำแหน่ง|ระดับ/);
    const noCol = find(/^(NO|ที่|ลำดับ|#|No\.?)$/i) || (nameCol > 1 ? nameCol - 1 : 0);
    // แถววันในสัปดาห์
    const wdRow = [H.r + 1, H.r - 1].find(r => { let k = 0; for (let d = 0; d < 7; d++) if (WD.includes(ftText(ws.getCell(r, H.c + d).value).replace('.', ''))) k++; return k >= 5; }) || 0;
    // แถวแรกของรายชื่อ: แถวที่ช่องลำดับเป็น 1 (หรือมีชื่อ/สูตรสรุป)
    let first = 0;
    for (let r = H.r + 1; r <= H.r + 12 && !first; r++) {
      if (r === wdRow) continue;
      if (noCol && ftText(ws.getCell(r, noCol).value) === '1') first = r;
    }
    if (!first) for (let r = H.r + 1; r <= H.r + 12 && !first; r++) { if (r !== wdRow && ftText(ws.getCell(r, nameCol).value)) first = r; }
    if (!first) first = Math.max(H.r, wdRow) + 1;
    // แถวสุดท้าย (ก่อนแถวรวม/ลงชื่อ)
    let last = first;
    for (let r = first; r <= maxR + 60; r++) {
      const t = [nameCol, posCol, noCol].filter(Boolean).map(c => ftText(ws.getCell(r, c).value)).join(' ');
      if (r > first && /รวม|ลงชื่อ|สัญลักษณ์|หมายเหตุ/.test(t)) break;
      last = r;
      if (r > first + 160) break;
    }
    const lay = ftLayout(ws, first, last, noCol, H);
    const slots = lay.mainRows.length || Math.max(1, Math.floor((last - first + 1) / 2));
    // ช่องที่มีเดือน/ปี ในหัวกระดาษ
    const headCells = [];
    for (let r = 1; r < H.r; r++) for (let c = 1; c <= maxC; c++) {
      const t = ftText(ws.getCell(r, c).value);
      if (t && (MONTHS_TH.some(m => t.includes(m)) || /25\d\d/.test(t))) headCells.push(ftColL(c) + r);
    }
    return { sheet: ws.name, headerRow: H.r, dayCol: ftColL(H.c), days: H.n, wdRow, nameCol: ftColL(nameCol), posCol: posCol ? ftColL(posCol) : '', noCol: noCol ? ftColL(noCol) : '',
      firstRow: first, lastRow: last, otPos: lay.otPos, slots, headCells };
  }
  return null;
}

/* ---------- การตั้งค่าฟอร์ม ---------- */
function formCfg() {
  DB.form = DB.form || null;
  if (DB.form && !DB.form.codeMap) DB.form.codeMap = {};
  return DB.form;
}
function ftOutCode(c) {
  if (!c || c === '0') return '';
  const F = formCfg(), m = F && F.codeMap && F.codeMap[c];
  return (m != null && m !== '') ? m : c;
}
function openFormUpload() {
  if (typeof ExcelJS === 'undefined') { toast('❌ โหลดตัวอ่าน Excel ไม่สำเร็จ', 'warn'); return; }
  let inp = document.getElementById('formXlsx');
  if (!inp) {
    inp = document.createElement('input'); inp.type = 'file'; inp.id = 'formXlsx'; inp.accept = '.xlsx'; inp.style.display = 'none';
    inp.onchange = () => readFormUpload(inp); document.body.appendChild(inp);
  }
  inp.value = ''; inp.click();
}
async function readFormUpload(inp) {
  const f = inp.files[0]; if (!f) return;
  if (!/\.xlsx$/i.test(f.name)) { toast('⚠️ รองรับเฉพาะไฟล์ .xlsx (ถ้าเป็น .xls ให้เปิดใน Excel แล้ว Save As เป็น .xlsx ก่อน)', 'warn', 7000); return; }
  try {
    const buf = await f.arrayBuffer();
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buf);
    const map = ftDetect(wb);
    if (!map) { toast('⚠️ ไม่พบตารางเวรในฟอร์ม (ต้องมีแถวเลขวันที่ 1, 2, 3, … ต่อกัน)', 'warn', 7000); return; }
    await ftSave(buf);
    const codeMap = {};
    if (DB.leaves.some(l => l.c === 'Va')) codeMap.Va = 'พักร้อน';
    DB.form = Object.assign({ fileName: f.name, size: f.size, use: true, codeMap }, map);
    save(); renderDrawer();
    toast(`✅ อัปโหลดแบบฟอร์มแล้ว · ตรวจพบตารางที่ชีต "${map.sheet}" รองรับ ${map.slots} คน\nตรวจการจับคู่ในหัวข้อ 🏥 แบบฟอร์มของหน่วยงาน แล้วกด "ทดลองส่งออก"`, 'ok', 7000);
  } catch (e) { console.error(e); toast('❌ อ่านไฟล์ฟอร์มไม่ได้: ' + e.message, 'warn', 6000); }
}
async function removeForm() {
  if (!confirm('ลบแบบฟอร์มของหน่วยงาน? (กลับไปใช้แบบฟอร์มมาตรฐานของโปรแกรม)')) return;
  try { await ftDel(); } catch (e) {}
  DB.form = null; save(); renderDrawer(); toast('ลบแบบฟอร์มแล้ว');
}
function setFormField(k, v) {
  const F = formCfg(); if (!F) return;
  if (['headerRow', 'firstRow', 'lastRow', 'slots', 'wdRow'].includes(k)) v = Math.max(0, parseInt(v, 10) || 0);
  if (['dayCol', 'nameCol', 'posCol', 'noCol'].includes(k)) v = String(v || '').toUpperCase().replace(/[^A-Z]/g, '');
  F[k] = v; if (['firstRow', 'lastRow', 'otPos', 'noCol'].includes(k)) F.slots = ftSlotsEstimate(F); save(); renderDrawer();
}
function ftSlotsEstimate(F) {
  const span = Math.max(1, (F.lastRow || F.firstRow) - F.firstRow + 1);
  return F.otPos === 'none' ? span : Math.ceil(span / 2);
}
function formDrawerHTML() {
  const F = formCfg();
  if (!F) return `
  <div class="sec"><h4>🏥 แบบฟอร์มของหน่วยงาน</h4>
    <p class="hint" style="margin-bottom:8px">อัปโหลดไฟล์ตารางเวรเปล่า (.xlsx) ที่โรงพยาบาลใช้อยู่ ระบบจะหาตำแหน่งช่องให้อัตโนมัติ แล้วเวลากด 📊 Excel จะเติมชื่อและเวรลงในฟอร์มนั้น โดยหัวกระดาษ สี สูตร และช่องลงชื่อเดิมยังอยู่ครบ · ไฟล์เก็บในเครื่องนี้เท่านั้น</p>
    <div class="row"><button class="btn gold" onclick="openFormUpload()">⬆️ อัปโหลดแบบฟอร์ม (.xlsx)</button></div>
  </div>`;
  const inp = (k, w, t) => `<input type="text" value="${esc(F[k] ?? '')}" style="width:${w}px" title="${esc(t || '')}" onchange="setFormField('${k}',this.value)">`;
  const codes = [...DB.shifts.map(s => s.c), ...DB.leaves.map(l => l.c)];
  return `
  <div class="sec"><h4>🏥 แบบฟอร์มของหน่วยงาน</h4>
    <div class="rule"><span>ใช้ฟอร์ม <b>${esc(F.fileName)}</b> เมื่อกด 📊 Excel</span><label class="tog"><input type="checkbox" ${F.use ? 'checked' : ''} onchange="setFormField('use',this.checked)"></label></div>
    <p class="hint" style="margin-bottom:6px">การจับคู่ตำแหน่ง (ระบบหาให้อัตโนมัติ · แก้ได้ถ้าไม่ตรง)</p>
    <table>
      <tr><td>ชีต</td><td>${inp('sheet', 120)}</td><td>แถวเลขวันที่</td><td>${inp('headerRow', 44)}</td></tr>
      <tr><td>คอลัมน์วันที่ 1</td><td>${inp('dayCol', 44)}</td><td>แถววันในสัปดาห์</td><td>${inp('wdRow', 44, '0 = ไม่มี')}</td></tr>
      <tr><td>คอลัมน์ลำดับ</td><td>${inp('noCol', 44)}</td><td>คอลัมน์ชื่อ</td><td>${inp('nameCol', 44)}</td></tr>
      <tr><td>คอลัมน์ตำแหน่ง</td><td>${inp('posCol', 44, 'เว้นว่าง = ไม่เขียน')}</td><td>แถวแรกของรายชื่อ</td><td>${inp('firstRow', 44)}</td></tr>
      <tr><td>แถว OT</td><td colspan="3"><select onchange="setFormField('otPos',this.value)">
          <option value="below" ${F.otPos === 'below' ? 'selected' : ''}>อยู่ใต้แถวที่มีเลขลำดับ</option>
          <option value="above" ${F.otPos === 'above' ? 'selected' : ''}>อยู่เหนือแถวที่มีเลขลำดับ</option>
          <option value="none" ${F.otPos === 'none' ? 'selected' : ''}>ไม่มี (คนละ 1 แถว · รวมเป็น ช/บ)</option></select>
          · แถวสุดท้ายของตาราง ${inp('lastRow', 44)} · รองรับ <b>${F.slots}</b> คน</td></tr>
    </table>
    ${DB.nurses.length > F.slots ? `<p class="hint" style="color:var(--amber);margin-top:6px">⚠ ฟอร์มมีที่ ${F.slots} คน แต่มีพยาบาล ${DB.nurses.length} คน — เพิ่มแถวว่างในไฟล์ฟอร์ม (คัดลอกแถวเดิมพร้อมเลขลำดับ) แล้วอัปโหลดใหม่</p>` : ''}
    <p class="hint" style="margin:8px 0 4px">รหัสที่จะเขียนลงฟอร์ม (ให้ตรงกับสูตรนับในฟอร์ม เช่น Va → พักร้อน)</p>
    <div class="row">${codes.map(c => `<span style="white-space:nowrap">${esc(c)} → <input type="text" value="${esc(F.codeMap[c] ?? '')}" placeholder="${esc(c)}" style="width:68px" onchange="DB.form.codeMap['${esc(c)}']=this.value.trim();save()"></span>`).join('')}</div>
    <p class="hint" style="margin-top:4px">เดือน/ปีในหัวกระดาษ (${F.headCells && F.headCells.length ? esc(F.headCells.join(', ')) : 'ไม่พบ'}) จะเปลี่ยนเป็นเดือนที่ส่งออกให้อัตโนมัติ · วันหยุดแรเงาเทาและตัวแดงตามปฏิทินของเดือนนั้น</p>
    <div class="row" style="margin-top:8px">
      <button class="btn gold" onclick="exportToForm()">📊 ทดลองส่งออกลงฟอร์ม</button>
      <button class="btn ghost" onclick="openFormUpload()">⬆️ อัปโหลดฟอร์มใหม่</button>
      <button class="btn danger" onclick="removeForm()">ลบฟอร์ม</button>
    </div>
  </div>`;
}

/* ---------- เขียนตารางลงฟอร์ม ---------- */
async function exportToForm() {
  const F = formCfg();
  if (!F) return exportExcelPretty();
  let buf;
  try { buf = await ftLoad(); } catch (e) { buf = null; }
  if (!buf) { toast('⚠️ ไม่พบไฟล์ฟอร์มในเครื่องนี้ (อาจถูกล้าง) กรุณาอัปโหลดใหม่', 'warn', 6000); return; }
  try {
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buf);
    const ws = wb.getWorksheet(F.sheet) || wb.worksheets[0];
    const D = DAYS(), C0 = ftColN(F.dayCol), nameC = ftColN(F.nameCol), posC = ftColN(F.posCol), noC = ftColN(F.noCol);
    const first = F.firstRow, lastRow = F.lastRow || (F.firstRow + 2 * (F.slots || 1) - 1);
    const lay = ftLayout(ws, first, lastRow, noC, { r: F.headerRow, c: C0 });
    const otPos = F.otPos || lay.otPos;
    let mainRows = lay.mainRows;
    if (!mainRows.length) {                           // ฟอร์มไม่มีเลขลำดับ: เรียงตามจำนวนแถวต่อคน
      const step = otPos === 'none' ? 1 : 2;
      for (let r = first + (otPos === 'above' ? 1 : 0); r <= lastRow; r += step) mainRows.push(r);
    }
    const slots = mainRows.length;
    const NDAY = Math.max(F.days || 31, 31);

    // ยกเลิกเซลล์ผสานที่อยู่ในช่องเวร (ไม่ให้เวรเขียนทับกัน)
    const merges = (ws.model && ws.model.merges) || [];
    merges.forEach(rg => {
      const m = rg.match(/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/); if (!m) return;
      const c1 = ftColN(m[1]), r1 = +m[2], c2 = ftColN(m[3]), r2 = +m[4];
      if (r2 >= F.firstRow && r1 <= lastRow && c2 >= C0 && c1 <= C0 + NDAY - 1) { try { ws.unMergeCells(rg); } catch (e) {} }
    });

    const setVal = (r, c, v) => { const cell = ws.getCell(r, c); if (ftHasFormula(cell)) return; cell.value = (v === '' || v == null) ? null : v; };
    const tint = (cell, holiday) => {
      cell.fill = holiday ? { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE7E6E6' } } : { type: 'pattern', pattern: 'none' };
    };
    const redFont = (cell, red) => { cell.font = Object.assign({}, cell.font || {}, { color: { argb: red ? 'FFC00000' : 'FF000000' } }); };

    // หัวตาราง: เลขวัน + วันในสัปดาห์ + สีวันหยุด
    for (let d = 1; d <= NDAY; d++) {
      const c = C0 + d - 1, inMonth = d <= D;
      const hc = ws.getCell(F.headerRow, c);
      if (!ftHasFormula(hc)) hc.value = inMonth ? d : null;
      redFont(hc, inMonth && isHol(d));
      if (F.wdRow) {
        const wc = ws.getCell(F.wdRow, c);
        if (!ftHasFormula(wc)) wc.value = inMonth ? WD[new Date(DB.cur.y, DB.cur.m, d).getDay()] : null;
        redFont(wc, inMonth && isHol(d));
      }
    }
    // เดือน/ปีในหัวกระดาษ
    (F.headCells || []).forEach(addr => {
      const cell = ws.getCell(addr); if (ftHasFormula(cell)) return;
      let t = ftText(cell.value); if (!t) return;
      MONTHS_TH.forEach(m => { t = t.split(m).join(MONTHS_TH[DB.cur.m]); });
      t = t.replace(/25\d\d/g, String(DB.cur.y + 543));
      cell.value = t;
    });

    // รายชื่อ + เวร
    const posTxt = p => /^L\d$/.test(p) ? 'Level ' + p.slice(1) : p;
    let over = 0;
    for (let k = 0; k < slots; k++) {
      const n = DB.nurses[k], mainR = mainRows[k];
      let otR = otPos === 'above' ? mainR - 1 : otPos === 'below' ? mainR + 1 : 0;
      if (otR && (otR < first || otR > lastRow || mainRows.includes(otR))) otR = 0;   // ไม่มีแถว OT สำหรับช่องนี้
      const rpn = otR ? 2 : 1;
      if (noC) setVal(mainR, noC, n ? k + 1 : (lay.mainRows.length ? k + 1 : null));
      if (nameC) setVal(mainR, nameC, n ? n.name : null);
      if (posC) setVal(mainR, posC, n ? posTxt(n.pos) : null);
      const r = n ? row(n) : null, head = n && isHead(n);
      for (let d = 0; d < NDAY; d++) {
        const c = C0 + d, inMonth = d < D, hol = inMonth && isHol(d + 1);
        const mv = r && inMonth ? (offMark(n, d) || ftOutCode(r.r1[d])) : '', ov = r && inMonth && !head ? ftOutCode(r.r0[d]) : '';
        if (rpn === 1) {
          // ไม่มีแถว OT → รวมเป็นช่องเดียว เรียงตามลำดับกะ (เช่น ช/บ, ปช/ด) ให้ตรงกับสูตร COUNTIF ทั่วไป
          let combo = mv || ov || '';
          if (mv && ov) {
            const ord = c0 => { const i = DB.shifts.findIndex(s => s.c === c0); return i < 0 ? -1 : i; };
            const mi = ord(r.r1[d]), oi = ord(r.r0[d]);
            combo = (mi <= oi) ? `${mv}/${ov}` : `${ov}/${mv}`;
          }
          setVal(mainR, c, combo || null);
          tint(ws.getCell(mainR, c), hol);
        } else {
          setVal(mainR, c, mv || null); setVal(otR, c, ov || null);
          tint(ws.getCell(mainR, c), hol); tint(ws.getCell(otR, c), hol);
        }
      }
    }
    if (DB.nurses.length > slots) over = DB.nurses.length - slots;

    wb.calcProperties = Object.assign({}, wb.calcProperties, { fullCalcOnLoad: true });
    const out = await wb.xlsx.writeBuffer();
    const safe = s => String(s || '').replace(/[\\/:*?"<>|]/g, '').trim();
    download(`ตารางเวร_${safe(DB.org.ward) || 'หอผู้ป่วย'}_${MONTHS_TH[DB.cur.m]}_${DB.cur.y + 543}.xlsx`,
      new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    toast(`📊 ส่งออกลงแบบฟอร์มของหน่วยงานแล้ว${over ? `\n⚠ ฟอร์มมีที่ ${slots} คน · ${over} คนสุดท้ายไม่ได้ใส่` : ''}\nสูตรในฟอร์มจะคำนวณใหม่เมื่อเปิดใน Excel`, over ? 'warn' : 'ok', 6000);
  } catch (e) {
    console.error(e);
    toast('❌ ส่งออกลงฟอร์มไม่สำเร็จ: ' + e.message + '\nใช้แบบฟอร์มมาตรฐานแทน', 'warn', 7000);
    exportExcelPretty();
  }
}

/* ปุ่ม 📊 Excel: ใช้ฟอร์มของหน่วยงานถ้าเปิดใช้ ไม่งั้นใช้แบบมาตรฐาน */
exportExcel = function () { const F = formCfg(); return (F && F.use) ? exportToForm() : exportExcelPretty(); };   // eslint-disable-line no-global-assign
