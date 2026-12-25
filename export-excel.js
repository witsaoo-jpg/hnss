/*!
 * export-excel.js — ส่งออก Excel แบบฟอร์มทางการ (จัดรูปแบบสวยงาม พร้อมพิมพ์)
 * ใช้ ExcelJS (vendor/exceljs.min.js) · ถ้าโหลดไม่ได้จะกลับไปใช้แบบพื้นฐาน (SheetJS)
 * Credit : Witsanukorn Oya
 */
'use strict';

const EXCEL_DEFAULTS = () => ({
  title: 'ตารางปฏิบัติงานของพยาบาลวิชาชีพ นอกเวลาราชการและวันหยุดราชการ',
  font: 'TH Sarabun New',
  color: true,
  signers: [
    { label: 'ผู้จัดตารางเวร', name: '' },
    { label: 'หัวหน้าหอผู้ป่วย', name: '' },
    { label: 'หัวหน้าพยาบาล', name: '' },
  ],
});
function excelCfg() {
  DB.excel = Object.assign(EXCEL_DEFAULTS(), DB.excel || {});
  if (!Array.isArray(DB.excel.signers)) DB.excel.signers = EXCEL_DEFAULTS().signers;
  return DB.excel;
}

/* ---------- ตัวช่วย ---------- */
const XL = {
  col(n) { let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; },
  argb(hex) { return 'FF' + String(hex || '#000000').replace('#', '').toUpperCase().padStart(6, '0'); },
  tint(hex, t) {                                   // ผสมสีกับสีขาว (t = สัดส่วนสีขาว) — พิมพ์แล้วยังอ่านออก
    const h = String(hex || '#999999').replace('#', '');
    const c = [0, 2, 4].map(i => parseInt(h.substr(i, 2), 16) || 0).map(v => Math.round(v + (255 - v) * t));
    return 'FF' + c.map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase();
  },
  fill(argb) { return { type: 'pattern', pattern: 'solid', fgColor: { argb } }; },
  thin: { style: 'thin', color: { argb: 'FF7F7F7F' } },
  hair: { style: 'hair', color: { argb: 'FFBFBFBF' } },
  med: { style: 'medium', color: { argb: 'FF1F3864' } },
};
const posLabel = p => /^L\d$/.test(p) ? 'Level ' + p.slice(1) : p;
function rateLine() {
  const paid = DB.shifts.filter(s => (+s.norm || 0) > 0);
  const sameNorm = paid.length && paid.every(s => +s.norm === +paid[0].norm);
  const sameOT = DB.shifts.every(s => +s.ot === +DB.shifts[0].ot);
  const normTxt = !paid.length ? '' : sameNorm
    ? `อัตราค่าตอบแทนเวร${paid.map(s => s.n).join('-')} ${(+paid[0].norm).toLocaleString('th-TH')} บาท/เวร`
    : 'อัตราค่าตอบแทนเวร ' + paid.map(s => `${s.n} ${(+s.norm).toLocaleString('th-TH')}`).join(' · ') + ' บาท/เวร';
  const otTxt = !DB.rules.otEnabled ? '' : sameOT
    ? `อัตราค่าตอบแทน OT ${(+DB.shifts[0].ot || 0).toLocaleString('th-TH')} บาท/เวร`
    : 'อัตราค่าตอบแทน OT ' + DB.shifts.map(s => `${s.n} ${(+s.ot || 0).toLocaleString('th-TH')}`).join(' · ') + ' บาท/เวร';
  return [otTxt, normTxt].filter(Boolean).join('          ');
}

/* ---------- ชีต 1: ตารางปฏิบัติงาน (แบบฟอร์มทางการ) ---------- */
function buildRosterSheet(wb) {
  const X = excelCfg(), D = DAYS(), F = X.font;
  const ws = wb.addWorksheet('ตารางเวร', {
    properties: { defaultRowHeight: 20 },
    views: [{ state: 'frozen', xSplit: 3, ySplit: 5, showGridLines: false }],
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 1,
      horizontalCentered: true, margins: { left: 0.25, right: 0.25, top: 0.35, bottom: 0.45, header: 0.15, footer: 0.2 },
      printTitlesRow: '4:5' },
    headerFooter: { oddFooter: '&R&8Credit : Witsanukorn Oya   หน้า &P/&N' },
  });
  const C0 = 4, CL = C0 + D - 1;                     // คอลัมน์วันที่ D..
  const S = { bd: CL + 1, bdPay: CL + 2, ot: CL + 3, otPay: CL + 4, work: CL + 5, total: CL + 6 };
  const LAST = S.total;
  ws.columns = [{ width: 5 }, { width: 30 }, { width: 10.5 },
    ...Array.from({ length: D }, () => ({ width: 4.3 })),
    { width: 7.5 }, { width: 10 }, { width: 7.5 }, { width: 10 }, { width: 11 }, { width: 11 }];
  const font = (o = {}) => ({ name: F, size: 14, ...o });
  const center = { horizontal: 'center', vertical: 'middle', wrapText: true };
  const box = (cell, b = {}) => { cell.border = { top: XL.thin, left: XL.thin, bottom: XL.thin, right: XL.thin, ...b }; };

  /* หัวกระดาษ */
  const monthName = MONTHS_TH[DB.cur.m], yearBE = DB.cur.y + 543;
  ws.mergeCells(1, 1, 1, LAST);
  Object.assign(ws.getCell(1, 1), { value: X.title, font: font({ size: 20, bold: true, color: { argb: 'FF1F3864' } }), alignment: center });
  ws.getRow(1).height = 30;
  ws.mergeCells(2, 1, 2, LAST);
  Object.assign(ws.getCell(2, 1), {
    value: `ส่วนราชการ ${DB.org.hospital || '..............................'}     ${/^หอ/.test(DB.org.ward || '') ? DB.org.ward : 'หอผู้ป่วย ' + (DB.org.ward || '....................')}     ประจำเดือน ${monthName}  พ.ศ. ${yearBE}`,
    font: font({ size: 16, bold: true }), alignment: center });
  ws.getRow(2).height = 24;
  ws.mergeCells(3, 1, 3, LAST);
  Object.assign(ws.getCell(3, 1), { value: rateLine(), font: font({ size: 14, color: { argb: 'FF404040' } }), alignment: center });

  /* หัวตาราง 2 แถว */
  const HEAD = 'FFD9E2F3', HOLH = 'FFFCE4E4', HOLC = 'FFFDF0F0', HOLT = 'FFF8CBCB';
  const head = (r, c, v, o = {}) => { const cell = ws.getCell(r, c); cell.value = v; cell.font = font({ bold: true, size: o.size || 14, color: { argb: o.red ? 'FFC00000' : 'FF1F3864' } }); cell.alignment = center; cell.fill = XL.fill(o.fill || HEAD); box(cell); return cell; };
  [[1, 'ที่'], [2, 'ชื่อ - สกุล'], [3, 'ตำแหน่ง']].forEach(([c, v]) => { ws.mergeCells(4, c, 5, c); head(4, c, v); box(ws.getCell(5, c)); });
  for (let d = 1; d <= D; d++) {
    const hol = isHol(d), wd = new Date(DB.cur.y, DB.cur.m, d).getDay();
    head(4, C0 + d - 1, d, { red: hol, fill: hol ? HOLH : HEAD });
    head(5, C0 + d - 1, WD[wd], { red: hol, fill: hol ? HOLH : HEAD, size: 12 });
  }
  const paidCodes = DB.shifts.filter(s => (+s.norm || 0) > 0);
  const bdName = paidCodes.length ? paidCodes.map(s => s.c).join('-') : 'ค่าเวร';
  [[S.bd, 'รวมเวร', bdName], [S.bdPay, 'ค่าเวร', `${bdName} (บาท)`], [S.ot, 'รวมเวร', 'OT'], [S.otPay, 'ค่าเวร', 'OT (บาท)'],
   [S.work, 'วันทำการ', '(วัน)'], [S.total, 'รวมได้รับ', '(บาท)']].forEach(([c, a, b]) => { head(4, c, a, { size: 13 }); head(5, c, b, { size: 12 }); });
  ws.getRow(4).height = 22; ws.getRow(5).height = 20;

  /* รายชื่อ: คนละ 2 แถว — แถวบน = OT · แถวล่าง = เวรทำการ (เหมือนบนหน้าจอ) */
  const shiftFill = c => { const s = shiftOf(c), l = leaveOf(c); if (!X.color) return null; return s ? XL.tint(s.col, 0.72) : l ? XL.tint(l.col, 0.75) : null; };
  const R0 = 6;
  DB.nurses.forEach((n, i) => {
    const ro = R0 + i * 2, rm = ro + 1, r = row(n), p = payOf(n), headN = isHead(n);
    ws.mergeCells(ro, 1, rm, 1); ws.mergeCells(ro, 2, rm, 2);
    Object.assign(ws.getCell(ro, 1), { value: i + 1, font: font({ size: 15 }), alignment: center });
    Object.assign(ws.getCell(ro, 2), { value: n.name, font: font({ size: 15 }), alignment: { vertical: 'middle', horizontal: 'left', indent: 1, wrapText: true } });
    Object.assign(ws.getCell(rm, 3), { value: posLabel(n.pos), font: font({ size: 13, bold: headN }), alignment: center });
    Object.assign(ws.getCell(ro, 3), { value: headN ? '' : 'OT', font: font({ size: 11, color: { argb: 'FFC00000' } }), alignment: center });
    for (let d = 0; d < D; d++) {
      const hol = isHol(d + 1), col = C0 + d;
      const cm = ws.getCell(rm, col), co = ws.getCell(ro, col);
      const off = offMark(n, d), vm = r.r1[d] !== '0' ? r.r1[d] : off, vo = (!headN && r.r0[d] !== '0') ? r.r0[d] : '';
      cm.value = vm; co.value = vo;
      cm.font = off ? font({ size: 11, color: { argb: 'FF7F7F7F' } }) : font({ bold: true }); co.font = font({ bold: true, color: { argb: 'FFC00000' } });
      cm.alignment = co.alignment = center;
      const fm = vm ? shiftFill(vm) : null, fo = vo ? shiftFill(vo) : null;
      cm.fill = XL.fill(fm || (hol ? HOLC : 'FFFFFFFF'));
      co.fill = XL.fill(headN ? 'FFEDEDED' : (fo || (hol ? HOLC : 'FFFFFFFF')));
      co.border = { top: XL.thin, left: XL.thin, right: XL.thin, bottom: XL.hair };
      cm.border = { top: XL.hair, left: XL.thin, right: XL.thin, bottom: XL.thin };
    }
    const mRange = `${XL.col(C0)}${rm}:${XL.col(CL)}${rm}`, oRange = `${XL.col(C0)}${ro}:${XL.col(CL)}${ro}`;
    const cnt = (rg, codes, mult) => codes.length ? codes.map(s => `COUNTIF(${rg},"${s.c}")${mult ? '*' + (+mult(s) || 0) : ''}`).join('+') : '0';
    const leavePayF = DB.leaves.filter(l => (+l.pay || 0) !== 0).map(l => `COUNTIF(${mRange},"${l.c}")*${+l.pay}`).join('+');
    const set = (r_, c, formula, result, o = {}) => {
      const cell = ws.getCell(r_, c);
      cell.value = { formula, result };
      cell.font = font({ bold: !!o.bold, color: o.color ? { argb: o.color } : undefined });
      cell.alignment = center; if (o.fmt) cell.numFmt = o.fmt; box(cell);
      if (o.fill) cell.fill = XL.fill(o.fill);
    };
    set(rm, S.bd, cnt(mRange, paidCodes), p.paidCnt);
    set(rm, S.bdPay, cnt(mRange, paidCodes, s => s.norm), p.mainPay, { fmt: '#,##0' });
    if (headN) { [S.ot, S.otPay].forEach(c => { const cell = ws.getCell(ro, c); cell.value = '–'; cell.font = font({ color: { argb: 'FF7F7F7F' } }); cell.alignment = center; box(cell); }); }
    else {
      set(ro, S.ot, cnt(oRange, DB.shifts), p.otCnt, { color: 'FFC00000' });
      set(ro, S.otPay, cnt(oRange, DB.shifts, s => s.ot), p.otPay, { fmt: '#,##0', color: 'FFC00000' });
    }
    [S.bd, S.bdPay].forEach(c => box(ws.getCell(ro, c)));
    [S.ot, S.otPay].forEach(c => box(ws.getCell(rm, c)));
    ws.mergeCells(ro, S.work, rm, S.work); ws.mergeCells(ro, S.total, rm, S.total);
    const tg = nurseTarget(n);
    set(ro, S.work, cnt(mRange, [...DB.shifts, ...DB.leaves]), p.work, { bold: true, color: p.work === tg ? 'FF00602B' : 'FFC00000' });
    const totF = `SUM(${XL.col(S.bdPay)}${rm},${XL.col(S.otPay)}${ro})${leavePayF ? '+' + leavePayF : ''}`;
    set(ro, S.total, totF, p.total, { bold: true, fmt: '#,##0', fill: 'FFE2EFDA' });
    [1, 2, 3].forEach(c => { box(ws.getCell(rm, c)); box(ws.getCell(ro, c)); });
    ws.getRow(rm).height = 21; ws.getRow(ro).height = 19;
  });

  /* รวมจำนวนบุคลากรรายวัน */
  const RE = R0 + DB.nurses.length * 2 - 1;
  let rr = RE + 1;
  const covStart = rr;
  DB.shifts.forEach(s => {
    const c3 = ws.getCell(rr, 3);
    Object.assign(c3, { value: `${s.n}`, font: font({ size: 12, bold: true }), alignment: center, fill: XL.fill(X.color ? XL.tint(s.col, 0.72) : 'FFF2F2F2') }); box(c3);
    for (let d = 0; d < D; d++) {
      const col = C0 + d, L = XL.col(col), v = dayCount(d, s.c);
      const short = v < minOn(s, d), senBad = minSenOf(s) > 0 && seniorCount(d, s.c) < minSenOf(s);
      const cell = ws.getCell(rr, col);
      cell.value = { formula: `COUNTIF(${L}${R0}:${L}${RE},"${s.c}")`, result: v };
      cell.font = font({ size: 12, bold: true, color: { argb: short || senBad ? 'FFC00000' : 'FF00602B' } });
      cell.alignment = center; box(cell);
      cell.fill = XL.fill(isHol(d + 1) ? HOLT : 'FFFFFFFF');           // วันหยุดไฮไลท์ต่อเนื่องลงมาจากหัววันที่
      if (short || senBad) { cell.fill = XL.fill('FFC00000'); cell.font = font({ size: 12, bold: true, color: { argb: 'FFFFFFFF' } }); }
    }
    rr++;
  });
  ws.mergeCells(covStart, 1, rr - 1, 2);
  Object.assign(ws.getCell(covStart, 1), { value: 'รวมจำนวนบุคลากร (คน)', font: font({ bold: true }), alignment: center, fill: XL.fill(HEAD) });
  for (let r_ = covStart; r_ < rr; r_++) [1, 2].forEach(c => box(ws.getCell(r_, c)));

  /* ยอดรวมทั้งหน่วย */
  const sumCol = c => `SUM(${XL.col(c)}${R0}:${XL.col(c)}${RE})`;
  const tot = DB.nurses.reduce((a, n) => { const p = payOf(n); a.bd += p.paidCnt; a.bdPay += p.mainPay; a.ot += isHead(n) ? 0 : p.otCnt; a.otPay += isHead(n) ? 0 : p.otPay; a.all += p.total; return a; }, { bd: 0, bdPay: 0, ot: 0, otPay: 0, all: 0 });
  const tr = covStart;
  ws.mergeCells(tr, S.bd, tr, S.work);
  Object.assign(ws.getCell(tr, S.bd), { value: 'รวมทั้งหน่วย', font: font({ bold: true }), alignment: center, fill: XL.fill(HEAD) });
  [[S.bd, sumCol(S.bd), tot.bd], [S.bdPay, sumCol(S.bdPay), tot.bdPay], [S.ot, sumCol(S.ot), tot.ot], [S.otPay, sumCol(S.otPay), tot.otPay], [S.total, sumCol(S.total), tot.all]]
    .forEach(([c, f, v]) => {
      const cell = ws.getCell(tr + 1, c);
      cell.value = { formula: f, result: v }; cell.font = font({ bold: true }); cell.alignment = center; box(cell);
      if (c !== S.bd && c !== S.ot) cell.numFmt = '#,##0';
      if (c === S.total) cell.fill = XL.fill('FFC6E0B4');
    });
  box(ws.getCell(tr, S.total));
  box(ws.getCell(tr + 1, S.work));
  for (let c = S.bd; c <= S.work; c++) box(ws.getCell(tr, c));

  /* เส้นขอบหนารอบตาราง */
  for (let c = 1; c <= LAST; c++) {
    ws.getCell(4, c).border = { ...ws.getCell(4, c).border, top: XL.med };
    ws.getCell(RE, c).border = { ...ws.getCell(RE, c).border, bottom: XL.med };
  }
  for (let r_ = 4; r_ <= RE; r_++) {
    ws.getCell(r_, 1).border = { ...ws.getCell(r_, 1).border, left: XL.med };
    ws.getCell(r_, LAST).border = { ...ws.getCell(r_, LAST).border, right: XL.med };
    ws.getCell(r_, 3).border = { ...ws.getCell(r_, 3).border, right: XL.med };
  }

  /* คำอธิบายสัญลักษณ์ */
  rr += 1;
  ws.mergeCells(rr, 1, rr, LAST);
  const legend = 'สัญลักษณ์:  ' + DB.shifts.map(s => `${s.c} = ${s.n} ${s.t}`).join('   ·   ')
    + '   ·   ' + DB.leaves.map(l => `${l.c} = ${l.n}`).join('   ·   ')
    + '   ·   แถวบน (สีแดง) = OT   ·   แถวล่าง = เวรทำการ   ·   แถบสีชมพู = วันหยุด' + (offText() ? `   ·   ${offText()} = ขอหยุด` : '');
  Object.assign(ws.getCell(rr, 1), { value: legend, font: font({ size: 12, color: { argb: 'FF404040' } }), alignment: { vertical: 'middle', horizontal: 'left', wrapText: true } });
  ws.getRow(rr).height = 22;

  /* ช่องลงชื่อ */
  rr += 2;
  const signers = X.signers.filter(s => s && (s.label || s.name));
  const block = Math.floor(LAST / Math.max(1, signers.length));
  signers.forEach((sg, k) => {
    const c1 = 1 + k * block, c2 = k === signers.length - 1 ? LAST : c1 + block - 1;
    const lines = ['ลงชื่อ ......................................................', `( ${sg.name || '......................................................'} )`, sg.label || '', 'วันที่ ........ / ........ / ........'];
    lines.forEach((t, j) => {
      ws.mergeCells(rr + j, c1, rr + j, c2);
      Object.assign(ws.getCell(rr + j, c1), { value: t, font: font({ size: 15, bold: j === 2 }), alignment: { horizontal: 'center', vertical: 'middle' } });
    });
  });
  rr += 5;
  ws.mergeCells(rr, LAST - 8, rr, LAST);
  Object.assign(ws.getCell(rr, LAST - 8), { value: 'Credit : Witsanukorn Oya', font: font({ size: 11, italic: true, color: { argb: 'FF7F7F7F' } }), alignment: { horizontal: 'right' } });
  ws.pageSetup.printArea = `A1:${XL.col(LAST)}${rr}`;
  return ws;
}

/* ---------- ชีตตารางทั่วไป (ค่าตอบแทน / ความครอบคลุม / การตั้งค่า) ---------- */
function addTableSheet(wb, name, title, header, rows, widths, opts = {}) {
  const F = excelCfg().font;
  const ws = wb.addWorksheet(name, {
    views: [{ state: 'frozen', ySplit: 3, showGridLines: false }],
    pageSetup: { paperSize: 9, orientation: opts.portrait ? 'portrait' : 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0,
      margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.45, header: 0.15, footer: 0.2 }, printTitlesRow: '3:3' },
    headerFooter: { oddFooter: '&R&8Credit : Witsanukorn Oya   หน้า &P/&N' },
  });
  ws.columns = widths.map(w => ({ width: w }));
  const n = header.length;
  ws.mergeCells(1, 1, 1, n);
  Object.assign(ws.getCell(1, 1), { value: title, font: { name: F, size: 18, bold: true, color: { argb: 'FF1F3864' } }, alignment: { horizontal: 'center', vertical: 'middle' } });
  ws.getRow(1).height = 28;
  const hr = ws.getRow(3);
  header.forEach((h, k) => {
    const c = hr.getCell(k + 1);
    Object.assign(c, { value: h, font: { name: F, size: 13, bold: true, color: { argb: 'FF1F3864' } }, alignment: { horizontal: 'center', vertical: 'middle', wrapText: true }, fill: XL.fill('FFD9E2F3') });
    c.border = { top: XL.thin, left: XL.thin, bottom: XL.thin, right: XL.thin };
  });
  hr.height = 48;
  rows.forEach((vals, i) => {
    const r = ws.getRow(4 + i);
    const band = vals.__band || (i % 2 ? 'FFF7F9FC' : 'FFFFFFFF');
    (Array.isArray(vals) ? vals : vals.v).forEach((v, k) => {
      const c = r.getCell(k + 1);
      c.value = v;
      c.font = { name: F, size: 13, bold: !!vals.__bold };
      c.alignment = { horizontal: typeof v === 'number' ? 'center' : (k === 1 ? 'left' : 'center'), vertical: 'middle', wrapText: true };
      if (typeof v === 'number' && opts.money && opts.money.includes(k)) c.numFmt = '#,##0';
      c.border = { top: XL.thin, left: XL.thin, bottom: XL.thin, right: XL.thin };
      c.fill = XL.fill(band);
      if (opts.cellStyle) opts.cellStyle(c, i, k, v);
    });
    r.height = 20;
  });
  const last = 4 + rows.length + 1;
  ws.mergeCells(last, 1, last, n);
  Object.assign(ws.getCell(last, 1), { value: 'Credit : Witsanukorn Oya', font: { name: F, size: 11, italic: true, color: { argb: 'FF7F7F7F' } }, alignment: { horizontal: 'right' } });
  return ws;
}

/* ---------- ส่งออก ---------- */
async function exportExcelPretty() {
  if (typeof ExcelJS === 'undefined') return exportExcelBasic();
  try {
    const D = DAYS(), monthName = `${MONTHS_TH[DB.cur.m]} ${DB.cur.y + 543}`;
    const wb = new ExcelJS.Workbook();
    wb.creator = 'ระบบจัดตารางเวรอัจฉริยะ · Witsanukorn Oya';
    wb.created = new Date();
    buildRosterSheet(wb);

    /* ค่าตอบแทน */
    const h2 = ['ที่', 'ชื่อ - สกุล', 'ตำแหน่ง'], money = [];
    DB.shifts.forEach(s => {
      h2.push(`${s.n} (ครั้ง)`);
      if ((+s.norm || 0) > 0) { money.push(h2.length); h2.push(`ค่าเวร ${s.n}\n×${s.norm}`); }
      if (DB.rules.otEnabled) { h2.push(`OT ${s.n} (ครั้ง)`); money.push(h2.length); h2.push(`ค่า OT ${s.n}\n×${s.ot}`); }
    });
    DB.leaves.forEach(l => h2.push(`${l.n} (วัน)`));
    h2.push('วันทำการ'); money.push(h2.length); h2.push('ค่าการลา'); money.push(h2.length); h2.push('รวมได้รับ');
    const rows2 = DB.nurses.map((n, i) => {
      const p = payOf(n), hd = isHead(n), r = [i + 1, n.name, posLabel(n.pos)];
      DB.shifts.forEach(s => {
        const m = p.byShift[s.c].main, o = hd ? 0 : p.byShift[s.c].ot;
        r.push(m); if ((+s.norm || 0) > 0) r.push(m * (+s.norm));
        if (DB.rules.otEnabled) r.push(o, o * (+s.ot || 0));
      });
      DB.leaves.forEach(l => r.push(p.byLeave[l.c]));
      r.push(p.work, p.leavePay, p.total);
      return r;
    });
    const totRow = h2.map((_, k) => k < 3 ? (k === 1 ? 'รวมทั้งหน่วย' : '') : rows2.reduce((a, r) => a + (typeof r[k] === 'number' ? r[k] : 0), 0));
    rows2.push(Object.assign({ v: totRow }, { __bold: true, __band: 'FFE2EFDA' }));
    addTableSheet(wb, 'ค่าตอบแทน', `สรุปค่าตอบแทน · ${DB.org.ward || ''} · ${monthName}`, h2, rows2,
      [5, 24, 9, ...Array(h2.length - 3).fill(10)], { money });

    /* ความครอบคลุม */
    const h3 = ['กะ', 'ชื่อกะ', 'ขั้นต่ำ', 'เป้า', ...Array.from({ length: D }, (_, d) => `${d + 1}\n${WD[new Date(DB.cur.y, DB.cur.m, d + 1).getDay()]}`), 'วันที่ขาด'];
    const rows3 = DB.shifts.map(s => {
      const v = Array.from({ length: D }, (_, d) => dayCount(d, s.c));
      return [s.c, s.n, s.min + (minHolOf(s) != null ? ` / หยุด ${minHolOf(s)}` : ''), s.tgt + (tgtHolOf(s) != null ? ` / หยุด ${tgtHolOf(s)}` : ''), ...v, v.filter((x, d) => x < minOn(s, d)).length];
    });
    addTableSheet(wb, 'ความครอบคลุม', `จำนวนบุคลากรรายวัน · ${monthName}`, h3, rows3, [6, 12, 7, 6, ...Array(D).fill(4.5), 9], {
      cellStyle: (c, i, k, v) => {
        const s = DB.shifts[i];
        if (k >= 4 && k < 4 + D) {
          if (isHol(k - 3)) c.fill = XL.fill('FFF8CBCB');
          if (v < minOn(s, k - 4)) { c.fill = XL.fill('FFC00000'); c.font = { ...c.font, color: { argb: 'FFFFFFFF' }, bold: true }; }
        }
      },
    });

    /* การตั้งค่า */
    const R = DB.rules;
    const rows4 = [
      ['หน่วยงาน', DB.org.hospital || '-'], ['หอผู้ป่วย', DB.org.ward || '-'], ['เดือน', monthName],
      ['รูปแบบเวร', DB.profile === 'gov' ? 'รัฐ 8 ชม.' : DB.profile === 'priv' ? 'เอกชน 12 ชม.' : 'กำหนดเอง'],
      ['วันทำการในสัปดาห์', DB.workWeekdays.slice().sort().map(w => WD_FULL[w]).join(', ')],
      ['วันหยุดเดือนนี้', holList().map(d => d + (holidayName(d) ? ` ${holidayName(d)}` : '')).join(', ') || '-'],
      ['วันทำการเดือนนี้ / เป้า', `${workDaysInMonth()} วัน / ${monthTarget()} วันต่อคน`],
      ['กะของ หนต.', headShiftCode()],
      ...DB.shifts.map(s => [`กะ ${s.c} · ${s.n}`, `${s.t} · คน ${s.min}–${s.tgt}${minHolOf(s) != null ? ` (วันหยุด ${minHolOf(s)}–${tgtHolOf(s)})` : ''} · อาวุโสขั้นต่ำ ${s.minSenior || 0} · ค่าเวร ${s.norm} · OT ${s.ot} บาท`]),
      ...DB.leaves.map(l => [`ลา ${l.c} · ${l.n}`, `${l.pay} บาท/วัน (นับเป็นวันทำการ)`]),
      ['ห้ามดึกต่อเช้า', R.noNightToMorning ? 'ใช่' : 'ไม่'], ['ควงเวรได้ (L1–L5)', R.allowDouble ? 'ใช่' : 'ไม่'],
      ['ห้ามควง 2 วันติด', R.noDoubleTwoDays ? 'ใช่' : 'ไม่'], ['ทำงานติดกันสูงสุด', R.maxConsec ? `${R.maxConsec} เวร (วันควง = 2)` : 'ไม่จำกัด'],
      ['พักขั้นต่ำ', R.minRest ? `${R.minRest} ชม.` : 'ปิด'], ['เปิด OT', R.otEnabled ? 'ใช่' : 'ไม่'], ['ใช้เวรเช้าเป็น OT ก่อน', R.otMorningFirst !== false ? 'ใช่' : 'ไม่'], ['ระดับอาวุโสตั้งแต่', DB.seniorLevel],
    ];
    addTableSheet(wb, 'การตั้งค่า', 'การตั้งค่าที่ใช้จัดตารางนี้', ['หัวข้อ', 'ค่า'], rows4, [30, 90], { portrait: true });

    const buf = await wb.xlsx.writeBuffer();
    const safe = s => String(s || '').replace(/[\\/:*?"<>|]/g, '').trim();
    download(`ตารางเวร_${safe(DB.org.ward) || 'หอผู้ป่วย'}_${MONTHS_TH[DB.cur.m]}_${DB.cur.y + 543}.xlsx`,
      new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    toast('📊 ส่งออก Excel แบบฟอร์มแล้ว (พร้อมพิมพ์ A4 แนวนอน · 4 ชีต)', 'ok', 4000);
  } catch (e) {
    console.error(e);
    toast('⚠️ ส่งออกแบบจัดรูปแบบไม่สำเร็จ ใช้แบบพื้นฐานแทน: ' + e.message, 'warn', 6000);
    exportExcelBasic();
  }
}

/* ใช้แทนปุ่ม Excel เดิม (แบบพื้นฐานยังเรียกได้ผ่าน exportExcelBasic) */
const exportExcelBasic = exportExcel;
exportExcel = exportExcelPretty;   // eslint-disable-line no-global-assign
excelCfg();
