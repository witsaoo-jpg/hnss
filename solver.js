/*!
 * solver.js — ตัวจัดเวรอัตโนมัติ (ไม่มี dependency)
 * หลักการ:
 *   1) วันทำการ (main row) เป็นหลัก: แต่ละคนได้ target วันทำการตามที่ตั้งค่า (รวมวันลา)
 *   2) ที่เหลือ (ความต้องการที่วันทำการไม่พอ) ใช้ OT (แถวบน) และนับค่า OT แยก
 *   3) ค้นหาด้วย simulated annealing โดยมีค่าปรับ:
 *        - กฎแข็ง (ละเมิดไม่ได้)  น้ำหนักสูงมาก
 *        - คนไม่พอต่อกะ           น้ำหนักสูง
 *        - ค่า OT (บาท)           น้ำหนักตามจริง
 *        - ความเป็นธรรม (เวรดึก/OT) น้ำหนักกลาง
 *   4) ผลลัพธ์ซ้ำได้ด้วย seed เดิม
 *
 * ใช้ได้ทั้งใน browser (window.Solver) และ Node (require)
 */
(function (root) {
  'use strict';

  const ZERO = '0';

  function mulberry32(seed) {
    let a = seed | 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---------- เตรียมข้อมูล ----------
  function prepare(cfg) {
    const D = cfg.days;
    const shiftMap = {};
    cfg.shifts.forEach(s => { shiftMap[s.c] = s; });
    const leaveMap = {};
    (cfg.leaves || []).forEach(l => { leaveMap[l.c] = l; });
    const holidays = new Set(cfg.holidays || []);
    const offWeekdays = new Set(cfg.offWeekdays || []);
    const dayInfo = [];
    for (let d = 0; d < D; d++) {
      const wd = new Date(cfg.year, cfg.month, d + 1).getDay();
      const hol = holidays.has(d + 1) || offWeekdays.has(wd);
      dayInfo.push({ wd, hol, mainOK: !hol || cfg.holidayMain !== false });
    }
    return {
      D, shiftMap, leaveMap, dayInfo,
      shiftCodes: cfg.shifts.map(s => s.c)
    };
  }

  // หนต. ลงเวรได้เฉพาะวันทำการ (ไม่ใช่วันหยุด) · คนอื่นลงวันหยุดได้ถ้า holidayMain !== false
  // พยาบาลที่กะถูกกำหนดไว้ (หนต. หรือ "เฉพาะกะ" เช่น รอง หนต./ป่วย/เตรียมคลอด) → ไม่ลงชุดเวร ไม่นับการกระจายเวร
  const fixedN = nur => !!(nur.head || nur.only || nur.reserve || nur.extra);
  const canMain = (P, nur, d) => P.dayInfo[d].mainOK && !((nur.head || nur.noHol) && P.dayInfo[d].hol);
  const isShift = (P, c) => c !== ZERO && !!P.shiftMap[c];
  const isLeave = (P, c) => c !== ZERO && !!P.leaveMap[c];
  const startAbs = (P, d, c) => d * 24 + P.shiftMap[c].start;
  const endAbs = (P, d, c) => d * 24 + P.shiftMap[c].start + P.shiftMap[c].hours;

  function allowedPair(cfg, x, y) {
    return (cfg.rules.allowedDouble || []).some(p =>
      (p[0] === x && p[1] === y) || (p[0] === y && p[1] === x));
  }
  function forbidNext(cfg, x, y) {
    return (cfg.rules.forbidPairs || []).some(p => p.from === x && p.to === y);
  }

  // ---------- การประเมินคะแนน (ยิ่งต่ำยิ่งดี) ----------
  // otEach: ค่าปรับต่อ OT 1 ครั้ง (ใช้ OT เท่าที่จำเป็น แม้อัตรา OT = 0) · excess: คนเกินเป้าในเวรทำการ
  // request: ค่าปรับต่อคำขอที่ทำตามไม่ได้ (น้อยกว่าคนขาดเวร แต่มากกว่าค่า OT)
  // pattern: ค่าปรับต่อช่องที่ไม่ตรงชุดเวร (เช่น ด-ด-บ-บ)
  // cluster: ค่าปรับต่อวันที่กะเดียวกันติดกันเกิน 2 วัน · spread: ค่าปรับเมื่อกะใดกองอยู่ช่วงเดียวของเดือน · fairShift: จำนวนแต่ละกะต่างกันระหว่างคน
  const W = { hard: 10000, deficit: 5000, request: 3000, pattern: 500, otEach: 400, excess: 60, fairNight: 120, fairOT: 60, cluster: 150, spread: 40, fairShift: 150, fairPaid: 600, fairPaidShift: 200, learn: 200, otLate: 1200, extraUse: 2500 };   // extraUse: ใช้เวรเสริมเฉพาะเมื่อคนในหอเติมไม่ได้

  /* ความหมายของหมวดกฎแข็ง (ใช้อธิบายเหตุผลให้ผู้ใช้) */
  const RULE_TH = {
    target: 'วันทำการไม่ตรงเป้า', head: 'กฎ หนต.', otOff: 'ปิด OT อยู่', holiday: 'หนต. ลงวันหยุดไม่ได้', noHol: 'ไม่ขึ้นวันหยุด (รายบุคคล)', reqLock: 'ล็อกคำขอไว้', only: 'ลงได้เฉพาะกะที่กำหนด / ไม่รับ OT (รายบุคคล)',
    double: 'ควงเวรไม่ได้ (คู่กะ/ระดับ)', pair: 'ห้ามดึกต่อเช้า', dbl2: 'ห้ามควง 2 วันติด',
    streak: 'ทำงานติดกันเกินกำหนด', run: 'เวรดึกติดกันเกินกำหนด', restN: 'ต้องหยุดหลังลงดึก 2 เวร', rest: 'พักไม่พอ/เวลาซ้อน', lock: 'ช่องที่ล็อก',
  };

  /* ชุดเวรแบบหัวหน้าหอ เช่น ด-ด-บ-บ: วัดว่าแถวเวรหลักเรียงเป็นชุดตามแบบหรือไม่ (ต่อเนื่องจากเดือนก่อน) */
  function patternCost(cfg, prevMain, main, D) {
    const pat = cfg.pattern; if (!pat || !pat.length) return 0;
    const inSet = c => pat.includes(c), K = prevMain ? prevMain.length : 0;
    const seq = (prevMain || []).concat(main);
    let cost = 0, t = 0;
    while (t < seq.length) {
      if (!inSet(seq[t])) { t++; continue; }
      let e = t; while (e < seq.length && inSet(seq[e])) e++;
      if (e > K) {                                        // ชุดที่มีส่วนอยู่ในเดือนนี้
        const R = seq.slice(t, e), cut = e === seq.length;  // ชนสิ้นเดือน = ยังไม่จบชุด
        const L = Math.min(R.length, pat.length);
        let mis = 0; for (let k = 0; k < L; k++) if (R[k] !== pat[k]) mis++;
        cost += mis + (cut ? Math.max(0, R.length - pat.length) : Math.abs(R.length - pat.length));
      }
      t = e;
    }
    return cost;
  }

  // ข้อมูลคงที่ระหว่างค้นหา: ช่องล็อก/คำขอ แยกรายคน และเวรท้ายเดือนก่อน
  function ctxOf(cfg, N, D) {
    const locks = Array.from({ length: N }, () => []), reqs = Array.from({ length: N }, () => []);
    for (const lk of (cfg._lockList || [])) if (lk.i < N) locks[lk.i].push(lk);
    for (const q of (cfg.requests || [])) if (q.i < N) reqs[q.i].push(q);
    const prev = cfg.prev || null, K = prev && prev.r1 && prev.r1[0] ? prev.r1[0].length : 0;
    return { N, D, locks, reqs, prev, K, maxRun: cfg.maxRun || {}, doSpread: cfg.spread !== false };
  }

  // ค่าปรับของพยาบาล 1 คน (ใช้คำนวณใหม่เฉพาะคนที่ถูกแก้ ระหว่างค้นหา → เร็วขึ้นมาก)
  function evalNurse(P, cfg, X, S, i, wantBy) {
    const D = X.D, K = X.K, prev = X.prev, nur = cfg.nurses[i];
    const r0 = S.r0[i], r1 = S.r1[i];
    const by = wantBy ? {} : null;
    // เวรเสริม: คนจัดใส่เอง AI ไม่แตะ ไม่คิดกฎ/ความเป็นธรรม (แต่นับเป็นคนในกะ)
    if (nur.reserve) return { hard: 0, by, patMiss: 0, otBaht: 0, night: 0, ot: 0, sh: {}, cluster: 0, spread: 0, reqMiss: 0, paid: 0, paidBy: {}, learn: 0, otLate: 0 };
    let hard = 0;
    const H = (k, n) => { n = n || 1; if (by) by[k] = (by[k] || 0) + n; hard += n * W.hard; };
    for (const lk of X.locks[i]) if ((lk.row === 1 ? r1 : r0)[lk.d] !== lk.v) H('lock');
    let mainWork = 0, otBaht = 0, night = 0, ot = 0, patMiss = 0, cluster = 0, spread = 0, reqMiss = 0, paid = 0, otLate = 0;
    const sh = {}, paidBy = {};
    for (let d = 0; d < D; d++) { const v = r1[d]; if (isShift(P, v) || isLeave(P, v)) mainWork++; }
    if (mainWork !== (nur.target || 0)) H('target', Math.abs(mainWork - (nur.target || 0)));
    if (cfg.pattern && cfg.pattern.length && !fixedN(nur)) patMiss = patternCost(cfg, prev && prev.r1[i] ? prev.r1[i] : null, r1, D);
    if (nur.head) {
      for (let d = 0; d < D; d++) {
        if (r0[d] !== ZERO) H('head');
        if (r1[d] !== ZERO && r1[d] !== cfg.headShift && !isLeave(P, r1[d])) H('head');
      }
    }
    // L = เวรของแต่ละวัน · ต่อท้ายจากเวรช่วงปลายเดือนก่อน (prev) เพื่อตรวจกฎข้ามเดือน
    const L = new Array(K + D);
    for (let k = 0; k < K; k++) {
      const arr = [];
      const a = prev.r0[i] ? prev.r0[i][k] : ZERO, b = prev.r1[i] ? prev.r1[i][k] : ZERO;
      if (isShift(P, a)) arr.push(a);
      if (isShift(P, b)) arr.push(b);
      L[k] = arr;
    }
    for (let d = 0; d < D; d++) {
      const arr = [], a = r0[d], b = r1[d];
      if (isShift(P, a)) {                       // แถวบน = OT
        arr.push(a);
        if (nur.noOT || (nur.only && a !== nur.only)) H('only');
        if (!cfg.rules.otEnabled) H('otOff');
        otBaht += P.shiftMap[a].ot; ot++;
        if (cfg.otFirst && a !== cfg.otFirst && !nur.only && (!nur.extra || nur.otStaff)) otLate++;   // OT ที่ไม่ใช่เวรเช้า (ใช้เมื่อเวรเช้าไม่พอเท่านั้น)
      }
      if (isShift(P, b)) {                       // แถวล่าง = วันทำการ
        arr.push(b);
        if (!canMain(P, nur, d) && !(nur.noHol && P.dayInfo[d].hol)) H('holiday');
        if (nur.only && b !== nur.only) H('only');
        if (P.shiftMap[b].start >= 19 || P.shiftMap[b].start < 7) night++;
        if (P.shiftMap[b].norm > 0) { paid++; paidBy[b] = (paidBy[b] || 0) + 1; }   // เวรที่มีค่าเวร (เช่น บ/ด)
      }
      // ไม่ขึ้นวันหยุด (รายบุคคล): ห้ามทั้งวันทำการและ OT · ยกเว้นช่องที่หัวหน้าหอล็อกไว้เอง
      if (nur.noHol && arr.length && P.dayInfo[d].hol) {
        const lk = row => X.locks[i].some(k => k.d === d && k.row === row);
        if (isShift(P, a) && !lk(0)) H('noHol');
        if (isShift(P, b) && !lk(1)) H('noHol');
      }
      if (arr.length === 2) {
        const x = arr[0], y = arr[1];
        if (x === y || nur.noDouble || !allowedPair(cfg, x, y)) H('double');
      }
      L[K + d] = arr;
    }
    // ลำดับวันต่อวัน (รวมรอยต่อเดือนก่อน → วันที่ 1)
    for (let t = Math.max(0, K - 1); t + 1 < K + D; t++) {
      for (const x of L[t]) for (const y of L[t + 1]) if (forbidNext(cfg, x, y)) H('pair');
      if (cfg.rules.forbidConsecutiveDouble && L[t].length === 2 && L[t + 1].length === 2) H('dbl2');
    }
    // ทำงานติดกันสูงสุด (นับเป็นจำนวนเวร · วันควง = 2 เวร · นับต่อจากเดือนก่อน)
    let streak = 0;
    for (let t = 0; t < K + D; t++) {
      if (L[t].length > 0) {
        streak += L[t].length;
        if (t >= K && cfg.rules.maxConsecutive > 0 && streak > cfg.rules.maxConsecutive) H('streak');
      } else streak = 0;
    }
    // กะเดียวกันติดกัน (นับรวม OT): ดึกเกินกำหนด = กฎแข็ง · กะใดติดกันเกิน 2 วัน = ปรับเบาๆ
    // และกระจายแต่ละกะให้สม่ำเสมอทั้งเดือน (แบ่ง 4 ช่วง) ไม่ให้กองอยู่ช่วงเดียว
    for (const c of P.shiftCodes) {
      let run = 0, cnt = 0; const lim = X.maxRun[c] || 0, blk = [0, 0, 0, 0];
      const free = !fixedN(nur);                       // คนที่ล็อกกะ/เวรเสริม: ตรวจกฎดึกติดกัน แต่ไม่คิดการกระจาย
      for (let t = 0; t < K + D; t++) {
        if (L[t].includes(c)) {
          run++;
          if (t >= K) {
            cnt++; blk[Math.min(3, Math.floor((t - K) * 4 / D))]++;
            if (lim && run > lim) H('run');
            if (free && X.doSpread && run > 2) cluster++;
          }
        } else run = 0;
      }
      sh[c] = cnt;
      if (free && X.doSpread && cnt > 1) { const m = cnt / 4; for (const b of blk) spread += (b - m) * (b - m); }
    }
    // หยุด 1 วันหลังลงดึกติดกันตั้งแต่ 2 เวร (นับรวม OT · ต่อจากเดือนก่อน)
    if (cfg.rules.restAfterNights) {
      const NC = cfg.rules.nightCodes || P.shiftCodes.filter(c => P.shiftMap[c].start >= 19 || P.shiftMap[c].start < 5);
      let nr = 0;
      for (let t = 0; t + 1 < K + D; t++) {
        nr = L[t].some(c => NC.includes(c)) ? nr + 1 : 0;
        if (nr >= 2 && t + 1 >= K && !L[t + 1].some(c => NC.includes(c)) && L[t + 1].length > 0) H('restN');
      }
    }
    // ซ้อนเวลา / พักขั้นต่ำ
    const list = [];
    for (let t = 0; t < K + D; t++) for (const c of L[t]) list.push([startAbs(P, t - K, c), endAbs(P, t - K, c), t >= K]);
    list.sort((p, q) => p[0] - q[0]);
    const minRest = cfg.rules.minRestHours || 0;
    for (let k = 1; k < list.length; k++) {
      if (!list[k][2]) continue;
      const gap = list[k][0] - list[k - 1][1];
      if (gap < 0 || gap < minRest) H('rest');
    }
    // คำขอรายบุคคล (ความชอบ · ไม่ใช่กฎแข็ง)
    for (const q of X.reqs[i]) {
      const a = r0[q.d], b = r1[q.d];
      let miss = false;
      if (q.t === 'ONLY') miss = isShift(P, a) && a !== q.c;
      else if (q.t === 'OFF') miss = isShift(P, a) || isShift(P, b);
      else if (q.t === 'W') miss = b !== q.c;
      else if (q.t === 'N') miss = a === q.c || b === q.c;
      if (miss) { if (q.hard) H('reqLock'); else reqMiss++; }
    }
    // สิ่งที่เรียนรู้จากเดือนก่อนๆ: คะแนนความชอบ (วันในสัปดาห์ × กะ) ของคนนี้ · บวก = ชอบ → ลดค่าปรับ
    let learn = 0;
    const LP = cfg.learn && cfg.learn[i];
    if (LP) for (let d = 0; d < D; d++) {
      const pw = LP[P.dayInfo[d].wd]; if (!pw) continue;
      if (isShift(P, r0[d]) && pw[r0[d]]) learn -= pw[r0[d]];
      if (isShift(P, r1[d]) && pw[r1[d]]) learn -= pw[r1[d]];
    }
    return { hard, by, patMiss, otBaht, night, ot, sh, cluster, spread, reqMiss, paid, paidBy, learn, otLate };
  }

  // จำนวนคนต่อกะต่อวัน (cov) และคนอาวุโส (sen)
  function coverOf(P, cfg, S, N, D) {
    const cov = {}, sen = {};
    P.shiftCodes.forEach(c => { cov[c] = new Array(D).fill(0); sen[c] = new Array(D).fill(0); });
    for (let i = 0; i < N; i++) for (let d = 0; d < D; d++) for (const v of [S.r0[i][d], S.r1[i][d]]) {
      if (!isShift(P, v)) continue;
      cov[v][d]++; if (cfg.nurses[i].senior) sen[v][d]++;
    }
    return { cov, sen };
  }

  const varOf = arr => {
    if (!arr.length) return 0;
    const m = arr.reduce((a, b) => a + b, 0) / arr.length;
    return arr.reduce((a, x) => a + (x - m) * (x - m), 0);
  };

  // รวมค่าปรับทุกคน + ความครบของเวร + ความเป็นธรรม
  function combine(P, cfg, NU, C, D, X) {
    let hard = 0, otBaht = 0, reqMiss = 0, patMiss = 0, cluster = 0, spread = 0, deficit = 0, excess = 0, learn = 0, otLate = 0;
    const by = {}, exCnt = [], nightCnt = [], otCnt = [], sh = {}, paidCnt = [], paidSh = {};
    P.shiftCodes.forEach(c => { sh[c] = []; paidSh[c] = []; });
    NU.forEach((o, i) => {
      otLate += o.otLate || 0; hard += o.hard; otBaht += o.otBaht; learn += o.learn || 0; reqMiss += o.reqMiss; patMiss += o.patMiss; cluster += o.cluster; spread += o.spread;
      if (cfg.nurses[i].extra && !cfg.nurses[i].otStaff) exCnt.push(o.ot); else if (!cfg.nurses[i].reserve) otCnt.push(o.ot);
      if (!fixedN(cfg.nurses[i])) {
        nightCnt.push(o.night); paidCnt.push(o.paid);
        P.shiftCodes.forEach(c => { sh[c].push(o.sh[c]); paidSh[c].push(o.paidBy[c] || 0); });
      }
      if (o.by) for (const k in o.by) by[k] = (by[k] || 0) + o.by[k];
    });
    for (let d = 0; d < D; d++) {
      const hol = P.dayInfo[d].hol;
      for (const s of cfg.shifts) {
        const min = hol && s.minHoliday != null ? s.minHoliday : s.min;
        const tgt = hol && s.tgtHoliday != null ? s.tgtHoliday : s.tgt;
        const v = C.cov[s.c][d];
        if (v < min) deficit += min - v;
        if (tgt != null && v > tgt) excess += v - tgt;
        if (s.minSenior > 0 && C.sen[s.c][d] < s.minSenior) deficit += s.minSenior - C.sen[s.c][d];
      }
    }
    // เกลี่ยเวรวันทำการที่มีค่าเวร (บ/ด) ให้แต่ละคนใกล้เคียงกัน ทั้งรวมและแยกกะ (ไม่นับ หนต./คนที่ล็อกกะ)
    let fair = varOf(nightCnt) * W.fairNight + varOf(otCnt) * W.fairOT + varOf(exCnt) * W.fairOT + varOf(paidCnt) * W.fairPaid;
    for (const c of P.shiftCodes) if (P.shiftMap[c].norm > 0) fair += varOf(paidSh[c]) * W.fairPaidShift;
    if (X.doSpread) for (const c of P.shiftCodes) fair += varOf(sh[c]) * W.fairShift;
    fair += cluster * W.cluster + spread * W.spread + learn * W.learn;
    const otTotal = otCnt.reduce((a, b) => a + b, 0) + exCnt.reduce((a, b) => a + b, 0);
    const total = hard * (X.hardK || 1) + deficit * W.deficit + otBaht + otTotal * W.otEach + exCnt.reduce((a, b) => a + b, 0) * W.extraUse + excess * W.excess + fair + reqMiss * W.request + patMiss * (cfg.patternWeight || W.pattern) + otLate * (X.otW != null ? X.otW : W.otLate);
    return { total, hard, deficit, excess, otBaht, fair, reqMiss, patMiss, cluster, otLate, by };
  }

  function evaluate(P, cfg, S, N, D, opt) {
    const X = ctxOf(cfg, N, D), wantBy = !!(opt && opt.by);
    if (opt && opt.otW != null) X.otW = opt.otW;
    const NU = []; for (let i = 0; i < N; i++) NU.push(evalNurse(P, cfg, X, S, i, wantBy));
    return combine(P, cfg, NU, coverOf(P, cfg, S, N, D), D, X);
  }

  // ---------- คำนวณตำแหน่งเริ่มต้น ----------
  function initial(P, cfg, N, D, rng) {
    const S = { r0: [], r1: [] };
    const locks = cfg.locks || {};
    for (let i = 0; i < N; i++) {
      const nur = cfg.nurses[i];
      const r0 = new Array(D).fill(ZERO), r1 = new Array(D).fill(ZERO);
      const lockedRow1 = new Array(D).fill(false);
      let lockedMain = 0;
      for (let d = 0; d < D; d++) {
        const k0 = `${i}|0|${d}`, k1 = `${i}|1|${d}`;
        if (Object.prototype.hasOwnProperty.call(locks, k0)) r0[d] = locks[k0];
        if (Object.prototype.hasOwnProperty.call(locks, k1)) {
          r1[d] = locks[k1];
          lockedRow1[d] = true;
          if (isShift(P, r1[d]) || isLeave(P, r1[d])) lockedMain++;
        }
      }
      const need = Math.max(0, (nur.target || 0) - lockedMain);
      const free = [];
      for (let d = 0; d < D; d++) if (canMain(P, nur, d) && !lockedRow1[d]) free.push(d);
      for (let k = free.length - 1; k > 0; k--) {
        const j = Math.floor(rng() * (k + 1));
        [free[k], free[j]] = [free[j], free[k]];
      }
      free.slice(0, need).forEach((d, k) => {
        r1[d] = nur.head ? cfg.headShift : nur.only ? nur.only : P.shiftCodes[(k + i) % P.shiftCodes.length];
      });
      S.r0.push(r0);
      S.r1.push(r1);
    }
    return S;
  }

  /* ตั้งต้นแบบหัวหน้าหอ: วางชุดเวร (เช่น ด-ด-บ-บ) ให้ครอบคลุมกะแรกของชุดทุกวันก่อน แล้วเติมเวรอื่นให้ครบวันทำการ */
  function patternInit(P, cfg, N, D, rng) {
    const pat = cfg.pattern, L = pat.length;
    // กะหลักของชุด = กะที่ต้องใช้จำนวนชุดน้อยที่สุดต่อวัน (เช่น ด ใน บ-บ-ด-ด) → วางชุดตามกะนี้ แล้วกะอื่นเติมทีหลัง
    const occ = c => pat.filter(x => x === c).length, sMin = c => { const x = cfg.shifts.find(s => s.c === c); return x ? (x.min || 0) : 0; };
    const P0 = pat.slice().sort((a, b) => sMin(a) / occ(a) - sMin(b) / occ(b))[0], A = pat.indexOf(P0);
    const S = initial(P, cfg, N, D, rng);
    const locks = cfg.locks || {};
    const lockedAt = (i, r, d) => Object.prototype.hasOwnProperty.call(locks, `${i}|${r}|${d}`);
    // ล้างเวรทำการที่ initial สุ่มไว้ (ยกเว้นช่องล็อก/ลา/หนต.)
    for (let i = 0; i < N; i++) {
      if (fixedN(cfg.nurses[i])) continue;
      for (let d = 0; d < D; d++) if (!lockedAt(i, 1, d) && isShift(P, S.r1[i][d])) S.r1[i][d] = ZERO;
    }
    const reqOff = new Set(), reqNo = new Set();
    (cfg.requests || []).forEach(q => { if (q.t === 'OFF') reqOff.add(q.i + '|' + q.d); if (q.t === 'N') reqNo.add(q.i + '|' + q.d + '|' + q.c); });
    const cover = {}; P.shiftCodes.forEach(c => { cover[c] = new Array(D).fill(0); });
    const count = i => S.r1[i].filter(v => isShift(P, v) || isLeave(P, v)).length;
    for (let i = 0; i < N; i++) for (let d = 0; d < D; d++) { const v = S.r1[i][d]; if (isShift(P, v)) cover[v][d]++; }
    const prev = cfg.prev && cfg.prev.r1 ? cfg.prev : null, K = prev && prev.r1[0] ? prev.r1[0].length : 0;
    const dayCodes = (i, d) => d < 0 ? (prev ? [prev.r0[i][K + d], prev.r1[i][K + d]].filter(c => isShift(P, c)) : []) : [S.r0[i][d], S.r1[i][d]].filter(c => isShift(P, c));
    const free = (i, d, c) => d < D && S.r1[i][d] === ZERO && !lockedAt(i, 1, d) && canMain(P, cfg.nurses[i], d)
      && !reqOff.has(i + '|' + d) && !reqNo.has(i + '|' + d + '|' + c);
    const streakBefore = (i, d) => { let s = 0; for (let t = d - 1; t >= -K; t--) { const n = dayCodes(i, t).length; if (!n) break; s += n; } return s; };
    const okBefore = (i, d, c) => dayCodes(i, d - 1).every(x => !forbidNext(cfg, x, c));
    const maxRun = cfg.maxRun || {};
    // ถ้าวาง codes เริ่มวันที่ s แล้ว กะที่จำกัดจำนวนติดกัน (เช่น ด ≤ 2) ยังไม่เกิน
    const runOK = (i, s, codes) => {
      const has = (t, c) => (t >= s && t < s + codes.length && codes[t - s] === c) || dayCodes(i, t).includes(c);
      for (const c of Object.keys(maxRun)) {
        const lim = maxRun[c]; if (!lim || !codes.includes(c)) continue;
        let run = 0;
        for (let t = Math.max(-K, s - lim - 1); t < Math.min(D, s + codes.length + lim + 1); t++) {
          if (has(t, c)) { run++; if (run > lim) return false; } else run = 0;
        }
      }
      return true;
    };
    const minOf = (c, d) => { const s = cfg.shifts.find(x => x.c === c); const h = P.dayInfo[d].hol; return s ? ((h && s.minHoliday != null) ? s.minHoliday : s.min) : 0; };
    const blocks = new Array(N).fill(0), lastEnd = new Array(N).fill(-9);
    const place = (i, d, codes) => { codes.forEach((c, k) => { if (d + k < D) { S.r1[i][d + k] = c; cover[c][d + k]++; } }); blocks[i]++; lastEnd[i] = d + codes.length - 1; };

    // ต่อชุดจากปลายเดือนก่อน (เช่น 31 = ด → 1 = ด, 2–3 = บ บ)
    if (prev) for (let i = 0; i < N; i++) {
      if (fixedN(cfg.nurses[i])) continue;
      const pv = prev.r1[i] || [];
      for (let k = L - 1; k >= 1; k--) {
        if (pv.length < k) continue;
        const tail = pv.slice(pv.length - k);
        if (tail.every((c, j) => c === pat[j]) && (pv.length === k || pv[pv.length - k - 1] !== pat[0] || k === L - 1)) {
          const rest = pat.slice(k);
          if (rest.every((c, j) => free(i, j, c)) && count(i) + rest.length <= (cfg.nurses[i].target || 0)) place(i, 0, rest);
          break;
        }
      }
    }
    // วางชุดทีละวันให้กะแรกของชุดครบตามขั้นต่ำ
    const maxC = cfg.rules.maxConsecutive > 0 ? cfg.rules.maxConsecutive : 99;
    for (let d = 0; d < D; d++) {
      let need = minOf(P0, d) - cover[P0][d];
      while (need > 0) {
        const st = Math.max(0, d - A), codes = pat.slice(st - (d - A), st - (d - A) + (D - st)), len = codes.length;
        let best = -1, bestScore = Infinity;
        for (let i = 0; i < N; i++) {
          const nur = cfg.nurses[i];
          if (fixedN(nur)) continue;
          if (count(i) + len > (nur.target || 0)) continue;
          if (!codes.every((c, k) => free(i, st + k, c))) continue;
          if (!okBefore(i, st, codes[0])) continue;
          if (streakBefore(i, st) + len > maxC) continue;
          if (!runOK(i, st, codes)) continue;
          const gap = st - lastEnd[i];
          const score = blocks[i] * 10 - Math.min(gap, 6) * 2 + rng();
          if (score < bestScore) { bestScore = score; best = i; }
        }
        if (best < 0) break;
        place(best, st, codes); need--;
      }
    }
    // เติมเวรอื่นให้ครบวันทำการ (เลือกกะที่ยังขาดมากที่สุดในวันนั้น และไม่ผิดลำดับกะ)
    // แบบเคร่ง: กะในชุด (เช่น บ/ด) ลงวันทำการเฉพาะในชุดเท่านั้น ส่วนที่ขาดให้ OT เติม
    const others = cfg.patternStrict !== false && P.shiftCodes.some(c => !pat.includes(c)) ? P.shiftCodes.filter(c => !pat.includes(c)) : P.shiftCodes;
    for (let i = 0; i < N; i++) {
      const nur = cfg.nurses[i]; if (fixedN(nur)) continue;
      const days = []; for (let d = 0; d < D; d++) days.push(d);
      for (let k = days.length - 1; k > 0; k--) { const j = Math.floor(rng() * (k + 1)); [days[k], days[j]] = [days[j], days[k]]; }
      for (const d of days) {
        if (count(i) >= (nur.target || 0)) break;
        let pick = null, gapBest = -Infinity;
        for (const c of others) {
          if (!free(i, d, c)) continue;
          if (!okBefore(i, d, c)) continue;
          if (d + 1 < D && dayCodes(i, d + 1).some(x => forbidNext(cfg, c, x))) continue;
          if (!runOK(i, d, [c])) continue;
          const g = minOf(c, d) - cover[c][d] - (pat.includes(c) ? 0.5 : 0);
          if (g > gapBest) { gapBest = g; pick = c; }
        }
        if (pick) { S.r1[i][d] = pick; cover[pick][d]++; }
      }
    }
    return S;
  }

  // เทียบผล: ผิดกฎน้อยกว่า → คนขาดน้อยกว่า → คะแนนรวมต่ำกว่า (ให้คนครบสำคัญกว่าความสวยของตารางเสมอ)
  const better = (a, b) => !b || a.hard < b.hard || (a.hard === b.hard && (a.deficit < b.deficit || (a.deficit === b.deficit && a.total < b.total - 1e-9)));

  const clone = S => ({ r0: S.r0.map(a => a.slice()), r1: S.r1.map(a => a.slice()) });

  // ---------- simulated annealing (คำนวณค่าปรับใหม่เฉพาะคนที่ถูกแก้) ----------
  function anneal(P, cfg, S, N, D, rng, opts) {
    const maxIter = opts.iters || 400000;
    const locks = cfg.locks || {};
    const lockedAt = (i, row, d) => Object.prototype.hasOwnProperty.call(locks, `${i}|${row}|${d}`);
    const X = ctxOf(cfg, N, D);
    if (opts.hardK) X.hardK = opts.hardK;
    if (opts.loose && !opts.lexi) X.otW = 100;          // ช่วงหาคนให้ครบ: ยังไม่เน้นว่ากะไหนเป็น OT
    const C = coverOf(P, cfg, S, N, D);
    const covUpd = (i, d, c, s) => { if (isShift(P, c)) { C.cov[c][d] += s; if (cfg.nurses[i].senior) C.sen[c][d] += s; } };
    const touched = [];
    const setCell = (row, i, d, v, ch) => {
      const arr = row ? S.r1[i] : S.r0[i];
      ch.push([row, i, d, arr[d]]);
      covUpd(i, d, arr[d], -1); covUpd(i, d, v, 1);
      arr[d] = v;
      if (!touched.includes(i)) touched.push(i);
    };
    const revert = ch => {
      for (let k = ch.length - 1; k >= 0; k--) {
        const [row, i, d, old] = ch[k], arr = row ? S.r1[i] : S.r0[i];
        covUpd(i, d, arr[d], -1); covUpd(i, d, old, 1);
        arr[d] = old;
      }
    };
    const minOf = (sc, d) => (P.dayInfo[d].hol && sc.minHoliday != null) ? sc.minHoliday : sc.min;
    // หาช่องที่คนยังขาด (สุ่มจุดเริ่ม)
    const pickShort = () => {
      const T = D * cfg.shifts.length, st = Math.floor(rng() * T);
      for (let k = 0; k < T; k++) {
        const q = (st + k) % T, d = Math.floor(q / cfg.shifts.length), sc = cfg.shifts[q % cfg.shifts.length];
        if (C.cov[sc.c][d] < minOf(sc, d)) return { d, c: sc.c };
      }
      return null;
    };
    const mostShort = d => {
      let best = null, g = 0;
      for (const sc of cfg.shifts) { const x = minOf(sc, d) - C.cov[sc.c][d]; if (x > g) { g = x; best = sc.c; } }
      return best;
    };

    const pat = cfg.pattern && cfg.pattern.length ? cfg.pattern : null;
    const PC = new Set(pat || []), strict = !!pat && cfg.patternStrict !== false && !opts.loose;
    const npCodes = P.shiftCodes.filter(c => !PC.has(c)).length ? P.shiftCodes.filter(c => !PC.has(c)) : P.shiftCodes;
    const minOfC = (c, d) => { const sc = cfg.shifts.find(x => x.c === c); return sc ? minOf(sc, d) : 0; };
    const shortOf = (d, codes) => { let b = null, g = 0; for (const c of codes) { const x = minOfC(c, d) - C.cov[c][d]; if (x > g) { g = x; b = c; } } return b; };
    const mainCnt = i => { let n = 0; for (let d = 0; d < D; d++) { const v = S.r1[i][d]; if (isShift(P, v) || isLeave(P, v)) n++; } return n; };
    const freeMain = (i, d) => !lockedAt(i, 1, d) && !isLeave(P, S.r1[i][d]) && canMain(P, cfg.nurses[i], d);
    // ปรับวันทำการให้ตรงเป้า: ย้ายเวรระหว่างแถววันทำการ ↔ OT ก่อน (คนต่อกะไม่เปลี่ยน) · ไม่แตะช่วง [A,B)
    const rebalance = (i, ch, A, B) => {
      const tgt = cfg.nurses[i].target || 0; let cnt = mainCnt(i), guard = 0;
      while (cnt !== tgt && guard++ < 40) {
        const c1 = [], c2 = [];
        for (let d = 0; d < D; d++) {
          if (d >= A && d < B) continue;
          if (cnt < tgt) {
            if (S.r1[i][d] !== ZERO || !freeMain(i, d)) continue;
            const o = S.r0[i][d];
            if (isShift(P, o) && !lockedAt(i, 0, d) && npCodes.includes(o)) c1.push(d); else if (o === ZERO) c2.push(d);
          } else {
            const v = S.r1[i][d];
            if (!isShift(P, v) || !npCodes.includes(v) || lockedAt(i, 1, d)) continue;
            if (S.r0[i][d] === ZERO && !lockedAt(i, 0, d) && cfg.rules.otEnabled) c1.push(d); else c2.push(d);
          }
        }
        const pool = c1.length && (rng() < 0.85 || !c2.length) ? c1 : c2;
        if (!pool.length) return false;
        const d = pool[Math.floor(rng() * pool.length)];
        if (cnt < tgt) {
          const o = S.r0[i][d];
          if (isShift(P, o)) { setCell(0, i, d, ZERO, ch); setCell(1, i, d, o, ch); }
          else setCell(1, i, d, shortOf(d, npCodes) || npCodes[Math.floor(rng() * npCodes.length)], ch);
          cnt++;
        } else {
          const c = S.r1[i][d];
          setCell(1, i, d, ZERO, ch);
          if (S.r0[i][d] === ZERO && !lockedAt(i, 0, d) && cfg.rules.otEnabled && C.cov[c][d] < minOfC(c, d)) setCell(0, i, d, c, ch);
          cnt--;
        }
      }
      return cnt === tgt;
    };
    const runsOf = i => { const out = [], r1 = S.r1[i]; let t = 0; while (t < D) { if (!PC.has(r1[t])) { t++; continue; } let e = t; while (e < D && PC.has(r1[e])) e++; out.push([t, e]); t = e; } return out; };

    const NU = []; for (let i = 0; i < N; i++) NU.push(evalNurse(P, cfg, X, S, i, false));
    let ev = combine(P, cfg, NU, C, D, X);
    let best = { cost: ev.total, S: clone(S), ev };
    const T0 = opts.T0 || 300, T1 = opts.T1 || 0.5;
    let T = T0, iter = 0;
    const b0 = strict ? 0.25 : pat ? 0.10 : 0;

    while (true) {
      iter++;
      if ((iter & 255) === 0) {
        const f = Math.min(1, iter / maxIter);
        if (f >= 1) break;
        T = T0 * Math.pow(T1 / T0, f);
      }
      const ch = [];
      touched.length = 0;
      const r = rng();
      const i = Math.floor(rng() * N), nur = cfg.nurses[i];
      const d1 = Math.floor(rng() * D), d2 = Math.floor(rng() * D);

      if (pat && r < b0) {                               // ย้ายชุดเวร (เช่น บ-บ-ด-ด): วาง / เลื่อน / โอนให้คนอื่น / ถอน แล้วปรับวันทำการให้ตรงเป้า
        if (fixedN(nur)) continue;
        const kind = rng(), runs = runsOf(i), L = pat.length;
        let ok = true;
        const okWin = (k, a, b, skipA, skipB) => {        // ช่วง [a,b) ของคน k ลงชุดได้ และไม่ไปชิดชุดอื่น
          if (a < 0 || b > D || a >= b) return false;
          for (let d = a; d < b; d++) if (!freeMain(k, d) || (lockedAt(k, 0, d) && S.r0[k][d] !== ZERO)) return false;
          const nb = d => d >= 0 && d < D && !(d >= skipA && d < skipB) && PC.has(S.r1[k][d]);
          return !nb(a - 1) && !nb(b);
        };
        const putBlock = (k, a, codes) => {
          for (let q = 0; q < codes.length; q++) {
            const d = a + q;
            if (S.r1[k][d] !== codes[q]) setCell(1, k, d, codes[q], ch);
            if (S.r0[k][d] !== ZERO && !lockedAt(k, 0, d)) setCell(0, k, d, ZERO, ch);
          }
        };
        if (kind < 0.3 || !runs.length) {                  // วางชุดใหม่
          const len = Math.min(L, D - d1);
          if (len < L && rng() < 0.7) continue;
          if (!okWin(i, d1, d1 + len, -1, -1)) continue;
          for (let d = d1; d < d1 + len; d++) if (PC.has(S.r1[i][d])) ok = false;
          if (!ok) continue;
          putBlock(i, d1, pat.slice(0, len));
          ok = rebalance(i, ch, d1, d1 + len);
        } else if (kind < 0.6) {                           // เลื่อนชุด ±1–2 วัน
          const [t, e] = runs[Math.floor(rng() * runs.length)];
          const ns = t + [-2, -1, 1, 2][Math.floor(rng() * 4)], len = Math.min(L, D - ns);
          if (ns < 0 || len <= 0 || (len < L && ns + L <= D)) continue;
          let lk = false; for (let d = t; d < e; d++) if (lockedAt(i, 1, d)) lk = true;
          if (lk || !okWin(i, ns, ns + len, t, e)) continue;
          for (let d = t; d < e; d++) if (d < ns || d >= ns + len) setCell(1, i, d, ZERO, ch);
          putBlock(i, ns, pat.slice(0, len));
          ok = rebalance(i, ch, ns, ns + len);
        } else if (kind < 0.88) {                          // โอนชุดให้อีกคน (วันเดิม)
          const j = Math.floor(rng() * N);
          if (j === i || fixedN(cfg.nurses[j])) continue;
          const [t, e] = runs[Math.floor(rng() * runs.length)];
          let lk = false; for (let d = t; d < e; d++) if (lockedAt(i, 1, d) || PC.has(S.r1[j][d])) lk = true;
          if (lk || !okWin(j, t, e, -1, -1)) continue;
          for (let d = t; d < e; d++) {
            const o = S.r0[j][d];
            if (isShift(P, o) && S.r0[i][d] === ZERO && !lockedAt(i, 0, d)) setCell(0, i, d, o, ch);   // OT ของอีกคนย้ายมาแทน
            setCell(1, j, d, S.r1[i][d], ch); setCell(1, i, d, ZERO, ch);
            if (S.r0[j][d] !== ZERO) setCell(0, j, d, ZERO, ch);
          }
          ok = rebalance(i, ch, t, e) && rebalance(j, ch, t, e);
        } else {                                           // ถอนชุด
          const [t, e] = runs[Math.floor(rng() * runs.length)];
          let lk = false; for (let d = t; d < e; d++) if (lockedAt(i, 1, d)) lk = true;
          if (lk) continue;
          for (let d = t; d < e; d++) setCell(1, i, d, ZERO, ch);
          ok = rebalance(i, ch, t, e);
        }
        if (!ok) { revert(ch); continue; }
      } else if (r < b0 + 0.14) {                         // เติมช่องที่ขาดด้วย OT
        if (!cfg.rules.otEnabled || nur.head) continue;
        const q = pickShort(); if (!q) continue;
        if (nur.noOT || (nur.only && q.c !== nur.only)) continue;
        if (nur.noDouble && S.r1[i][q.d] !== ZERO) continue;
        if (S.r0[i][q.d] !== ZERO || lockedAt(i, 0, q.d) || isLeave(P, S.r1[i][q.d]) || S.r1[i][q.d] === q.c) continue;
        setCell(0, i, q.d, q.c, ch);
      } else if (r < b0 + 0.22) {                         // ปัดเวร: ลงวันทำการในช่องที่ขาด แล้วย้ายวันทำการอีกวันขึ้นเป็น OT (วันทำการคงเดิม)
        if (!cfg.rules.otEnabled || nur.head) continue;
        const q = pickShort(); if (!q) continue;
        const d = q.d;
        if (strict && (PC.has(q.c) || PC.has(S.r1[i][d2]))) continue;
        if (nur.noOT || (nur.only && q.c !== nur.only)) continue;
        if (S.r1[i][d] !== ZERO || lockedAt(i, 1, d) || !canMain(P, nur, d) || S.r0[i][d] === q.c) continue;
        if (d2 === d || !isShift(P, S.r1[i][d2]) || lockedAt(i, 1, d2) || S.r0[i][d2] !== ZERO || lockedAt(i, 0, d2)) continue;
        setCell(1, i, d, q.c, ch);
        const c2 = S.r1[i][d2];
        setCell(1, i, d2, ZERO, ch); setCell(0, i, d2, c2, ch);
      } else if (r < b0 + 0.28) {                         // สลับแถว: วันทำการ ↔ OT ของคนเดียวกัน (คนต่อกะไม่เปลี่ยน)
        if (nur.head) continue;
        const a = S.r1[i][d1], b = S.r0[i][d2];
        if (cfg.otFirst && isShift(P, a) && isShift(P, S.r0[i][d1]) && a === cfg.otFirst && S.r0[i][d1] !== a) {   // วันควง: ให้เวรเช้าอยู่แถว OT
          if (lockedAt(i, 1, d1) || lockedAt(i, 0, d1)) continue;
          const o = S.r0[i][d1]; setCell(0, i, d1, a, ch); setCell(1, i, d1, o, ch);
        } else {
        if (d1 === d2 || !isShift(P, a) || S.r0[i][d1] !== ZERO || !isShift(P, b) || S.r1[i][d2] !== ZERO) continue;
        if (strict && !(cfg.otFirst && a === cfg.otFirst) && (PC.has(a) || PC.has(b))) continue;
        if (lockedAt(i, 1, d1) || lockedAt(i, 0, d1) || lockedAt(i, 1, d2) || lockedAt(i, 0, d2) || !canMain(P, nur, d2)) continue;
        setCell(1, i, d1, ZERO, ch); setCell(0, i, d1, a, ch);
        setCell(0, i, d2, ZERO, ch); setCell(1, i, d2, b, ch);
        }
      } else if (r < b0 + 0.36) {                         // สลับช่วงเวร 1–5 วัน (ทั้งวันทำการและ OT) ระหว่างสองคน · คนต่อกะไม่เปลี่ยน
        const j = Math.floor(rng() * N), len = 1 + Math.floor(rng() * 5);
        if (j === i || fixedN(nur) || fixedN(cfg.nurses[j]) || d1 + len > D) continue;
        let ci = 0, cj = 0, bad = false;
        for (let d = d1; d < d1 + len && !bad; d++) {
          if (lockedAt(i, 0, d) || lockedAt(i, 1, d) || lockedAt(j, 0, d) || lockedAt(j, 1, d)) bad = true;
          else if (isLeave(P, S.r1[i][d]) || isLeave(P, S.r1[j][d]) || !canMain(P, nur, d) || !canMain(P, cfg.nurses[j], d)) bad = true;
          if (isShift(P, S.r1[i][d])) ci++; if (isShift(P, S.r1[j][d])) cj++;
        }
        if (bad || ci !== cj) continue;
        for (let d = d1; d < d1 + len; d++) {
          const a0 = S.r0[i][d], a1 = S.r1[i][d], b0_ = S.r0[j][d], b1 = S.r1[j][d];
          if (a0 !== b0_) { setCell(0, i, d, b0_, ch); setCell(0, j, d, a0, ch); }
          if (a1 !== b1) { setCell(1, i, d, b1, ch); setCell(1, j, d, a1, ch); }
        }
      } else if (r < b0 + 0.42) {                         // สลับกะวันทำการของสองคนในวันเดียวกัน
        const j = Math.floor(rng() * N);
        if (j === i || lockedAt(i, 1, d1) || lockedAt(j, 1, d1)) continue;
        const a = S.r1[i][d1], b = S.r1[j][d1];
        if (a === b || !isShift(P, a) || !isShift(P, b)) continue;
        if (fixedN(nur) || fixedN(cfg.nurses[j]) || (strict && (PC.has(a) || PC.has(b)))) continue;
        setCell(1, i, d1, b, ch); setCell(1, j, d1, a, ch);
      } else if (r < b0 + 0.47) {                         // สลับ/ย้าย OT ระหว่างสองคนในวันเดียวกัน
        const j = Math.floor(rng() * N);
        if (j === i || fixedN(nur) || fixedN(cfg.nurses[j]) || lockedAt(i, 0, d1) || lockedAt(j, 0, d1)) continue;
        const a = S.r0[i][d1], b = S.r0[j][d1];
        if (a === b) continue;
        if ((isShift(P, b) && isLeave(P, S.r1[i][d1])) || (isShift(P, a) && isLeave(P, S.r1[j][d1]))) continue;
        setCell(0, i, d1, b, ch); setCell(0, j, d1, a, ch);
      } else if (r < b0 + 0.62) {                         // สลับวันทำการของคนเดียวกัน
        if (d1 === d2 || lockedAt(i, 1, d1) || lockedAt(i, 1, d2)) continue;
        const a = S.r1[i][d1], b = S.r1[i][d2];
        if (a === b || (strict && (PC.has(a) || PC.has(b)))) continue;
        setCell(1, i, d1, b, ch); setCell(1, i, d2, a, ch);
      } else if (r < b0 + 0.73) {                         // เปลี่ยนกะของวันทำการ (เลือกกะที่ขาดก่อน)
        const cur = S.r1[i][d1];
        if (!isShift(P, cur) || lockedAt(i, 1, d1) || nur.only) continue;
        const nv = (rng() < 0.5 && mostShort(d1)) || P.shiftCodes[Math.floor(rng() * P.shiftCodes.length)];
        if (nv === cur || (strict && PC.has(nv))) continue;
        setCell(1, i, d1, nv, ch);
      } else if (r < b0 + 0.84) {                         // ย้ายวันทำการไปวันว่าง
        if (d1 === d2 || !isShift(P, S.r1[i][d1]) || S.r1[i][d2] !== ZERO) continue;
        if (lockedAt(i, 1, d1) || lockedAt(i, 1, d2) || !canMain(P, nur, d2)) continue;
        const v = nur.only || (rng() < 0.4 && mostShort(d2)) || S.r1[i][d1];
        if (strict && (PC.has(v) || PC.has(S.r1[i][d1]))) continue;
        setCell(1, i, d2, v, ch); setCell(1, i, d1, ZERO, ch);
      } else {                                            // เปิด/ปิด/เปลี่ยนกะ OT
        if (!cfg.rules.otEnabled || nur.head || nur.noOT || lockedAt(i, 0, d1)) continue;
        if (isLeave(P, S.r1[i][d1])) continue;
        const cur = S.r0[i][d1];
        if (nur.noDouble && cur === ZERO && S.r1[i][d1] !== ZERO) continue;
        if (cur !== ZERO && d1 !== d2 && rng() < 0.35) {     // ย้าย OT ไปอีกวัน (เลือกกะที่ขาดก่อน)
          if (S.r0[i][d2] !== ZERO || lockedAt(i, 0, d2) || isLeave(P, S.r1[i][d2]) || (nur.noDouble && S.r1[i][d2] !== ZERO)) continue;
          setCell(0, i, d1, ZERO, ch); setCell(0, i, d2, nur.only || mostShort(d2) || cur, ch);
        } else
        if (cur !== ZERO && rng() < 0.6) setCell(0, i, d1, ZERO, ch);
        else {
          const nv = nur.only || (rng() < 0.5 && mostShort(d1)) || P.shiftCodes[Math.floor(rng() * P.shiftCodes.length)];
          if (nv === cur) continue;
          setCell(0, i, d1, nv, ch);
        }
      }
      if (ch.length === 0) continue;

      const saved = touched.map(k => NU[k]);
      for (const k of touched) NU[k] = evalNurse(P, cfg, X, S, k, false);
      const nev = combine(P, cfg, NU, C, D, X);
      const delta = nev.total - ev.total;
      // lexi: ห้ามแลกความครบของเวร/กฎแข็ง กับความสวยของตาราง (ใช้ช่วงขัดเกลา)
      const blocked = opts.lexi && (nev.hard > ev.hard || nev.deficit > ev.deficit);
      if (!blocked && (delta <= 0 || rng() < Math.exp(-delta / T))) {
        ev = nev;
        if (better(ev, best.ev)) best = { cost: ev.total, S: clone(S), ev };
      } else {
        revert(ch);
        touched.forEach((k, j) => { NU[k] = saved[j]; });
      }
    }
    return { best, iter, last: S };
  }

  // ---------- ซ่อมช่องที่ขาด: ลอง OT ทีละช่อง ถ้าติดกฎให้ถอน/โอน OT วันอื่นของคนนั้นไปให้คนอื่น (ejection chain 3 ขั้น) ----------
  function repair(P, cfg, S, N, D, rng) {
    if (!cfg.rules.otEnabled) return S;
    const X = ctxOf(cfg, N, D);
    const locks = cfg.locks || {};
    const lockedAt = (i, row, d) => Object.prototype.hasOwnProperty.call(locks, `${i}|${row}|${d}`);
    const NU = []; for (let i = 0; i < N; i++) NU.push(evalNurse(P, cfg, X, S, i, false));
    const C = coverOf(P, cfg, S, N, D);
    const minOfC = (c, d) => { const sc = cfg.shifts.find(x => x.c === c); return sc ? ((P.dayInfo[d].hol && sc.minHoliday != null) ? sc.minHoliday : sc.min) : 0; };
    const setOT = (i, d, v) => { const o = S.r0[i][d]; if (isShift(P, o)) { C.cov[o][d]--; if (cfg.nurses[i].senior) C.sen[o][d]--; } if (isShift(P, v)) { C.cov[v][d]++; if (cfg.nurses[i].senior) C.sen[v][d]++; } S.r0[i][d] = v; };
    const canOT = (i, d) => !cfg.nurses[i].head && !cfg.nurses[i].noOT && S.r0[i][d] === ZERO && !lockedAt(i, 0, d) && !isLeave(P, S.r1[i][d]);
    const hardOf = i => evalNurse(P, cfg, X, S, i, false).hard;
    let cur = combine(P, cfg, NU, C, D, X).total;
    const tryCommit = touchedList => {
      const save = touchedList.map(k => NU[k]);
      touchedList.forEach(k => { NU[k] = evalNurse(P, cfg, X, S, k, false); });
      const t = combine(P, cfg, NU, C, D, X).total;
      if (t < cur - 1e-9) { cur = t; return true; }
      touchedList.forEach((k, j) => { NU[k] = save[j]; });
      return false;
    };
    const order = a => { for (let k = a.length - 1; k > 0; k--) { const j = Math.floor(rng() * (k + 1)); [a[k], a[j]] = [a[j], a[k]]; } return a; };
    for (let pass = 0; pass < 3; pass++) {
      let improved = false;
      for (let d = 0; d < D; d++) for (const sc of cfg.shifts) {
        const c = sc.c;
        if (C.cov[c][d] >= minOfC(c, d)) continue;
        let done = false;
        for (const i of order([...Array(N).keys()])) {
          if (done) break;
          if (!canOT(i, d) || S.r1[i][d] === c || (cfg.nurses[i].only && cfg.nurses[i].only !== c)) continue;
          const h0 = NU[i].hard;
          setOT(i, d, c);
          if (hardOf(i) <= h0) { if (tryCommit([i])) { done = true; break; } setOT(i, d, ZERO); continue; }
          // ติดกฎ → ลองถอน OT วันอื่นของคนนี้ (ช่วง ±8 วัน) แล้วโอนให้คนอื่น
          for (let e = Math.max(0, d - 8); e <= Math.min(D - 1, d + 8) && !done; e++) {
            const ce = S.r0[i][e];
            if (e === d || !isShift(P, ce) || lockedAt(i, 0, e)) continue;
            setOT(i, e, ZERO);
            if (hardOf(i) <= h0) {
              if (C.cov[ce][e] >= minOfC(ce, e) && tryCommit([i])) { done = true; break; }
              for (const j of order([...Array(N).keys()])) {
                if (j === i || !canOT(j, e) || S.r1[j][e] === ce || (cfg.nurses[j].only && cfg.nurses[j].only !== ce)) continue;
                const hj = NU[j].hard;
                setOT(j, e, ce);
                if (hardOf(j) <= hj && tryCommit([i, j])) { done = true; break; }
                setOT(j, e, ZERO);
              }
            }
            if (!done) setOT(i, e, ce);
          }
          if (!done) setOT(i, d, ZERO);
        }
        if (done) improved = true;
      }
      if (!improved) break;
    }
    return S;
  }

  // ---------- เติมคนให้ครบ: คำนวณแนวเวรทั้งเดือนที่ดีที่สุดของทีละคน (DP ภายใต้กฎแข็งทุกข้อ) วนทุกคนจนช่องขาดน้อยที่สุด ----------
  function lineSearch(P, cfg, S, N, D, rng, ms) {
    if (!cfg.rules.otEnabled) return S;
    let ev = evaluate(P, cfg, S, N, D); if (!ev.deficit) return S;
    const end = Date.now() + ms, X = ctxOf(cfg, N, D), locks = cfg.locks || {}, R = cfg.rules, codes = P.shiftCodes;
    const NC = R.nightCodes || codes.filter(c => P.shiftMap[c].start >= 19 || P.shiftMap[c].start < 5), isN = o => o.some(c => NC.includes(c));
    const MR = cfg.maxRun || {}, lim = Math.min(...NC.map(c => MR[c] || 99), 99), maxC = R.maxConsecutive > 0 ? R.maxConsecutive : 99;
    const F = cfg.otFirst || codes[0];
    const OPT = [[]].concat(codes.map(c => [c]));
    for (let a = 0; a < codes.length; a++) for (let b = a + 1; b < codes.length; b++) if (allowedPair(cfg, codes[a], codes[b])) OPT.push([codes[a], codes[b]]);
    const nO = OPT.length, ok2 = OPT.map(x => OPT.map(y => !x.some(p => y.some(q => forbidNext(cfg, p, q))) && !(R.forbidConsecutiveDouble && x.length === 2 && y.length === 2)));
    const need = {}; for (const sc of cfg.shifts) need[sc.c] = P.dayInfo.map(x => (x.hol && sc.minHoliday != null) ? sc.minHoliday : sc.min);
    const lk = (i, r, d) => locks[`${i}|${r}|${d}`];
    // ตัวเลือกที่ลงได้ของแต่ละคนแต่ละวัน (ช่องล็อก · ลา · เฉพาะกะ · ไม่ขึ้นวันหยุด · คำขอที่ล็อก)
    const who = [], can = [], st0 = [], tgt = [];
    for (let i = 0; i < N; i++) {
      const nur = cfg.nurses[i]; can.push(null); st0.push(null); tgt.push(0);
      if (nur.head || nur.reserve || nur.noOT) continue;
      const rq = X.reqs[i], days = [];
      for (let d = 0; d < D; d++) {
        const L0 = lk(i, 0, d), L1 = lk(i, 1, d), leave = isLeave(P, S.r1[i][d]), v1 = leave ? S.r1[i][d] : L1;
        const fixS = [L0, v1].filter(c => c != null && isShift(P, c)), room = (L0 == null ? 1 : 0) + (v1 == null ? 1 : 0);
        const list = [];
        OPT.forEach((o, k) => {
          if (!fixS.every(c => o.includes(c)) || o.length - fixS.length > (leave ? 0 : room)) return;
          const free = o.filter(c => !fixS.includes(c));
          if (free.length) {
            if (nur.noHol && P.dayInfo[d].hol) return;
            if (nur.only && free.some(c => c !== nur.only)) return;
            if (rq.some(q => q.d === d && q.hard && ((q.t === 'N' && free.includes(q.c)) || (q.t === 'ONLY' && free.some(c => c !== q.c))))) return;
          }
          if (o.length === 2 && nur.noDouble && !fixS.length) return;
          list.push(k);
        });
        days.push(list);
      }
      let sk = 0, nr = 0, last = 0;                         // ต่อจากเดือนก่อน
      for (let k = 0; k < X.K; k++) {
        const o = [X.prev.r0[i] ? X.prev.r0[i][k] : ZERO, X.prev.r1[i] ? X.prev.r1[i][k] : ZERO].filter(c => isShift(P, c));
        sk = o.length ? sk + o.length : 0; nr = isN(o) ? nr + 1 : 0;
        last = OPT.findIndex(z => z.length === o.length && z.every(c => o.includes(c))); if (last < 0) last = 0;
      }
      can[i] = days; st0[i] = [Math.min(sk, 20), Math.min(nr, 3), last]; tgt[i] = nur.target || 0; who.push(i);
    }
    if (!who.length) return S;
    const SK = Math.min(maxC, 60) + 1, NS = SK * 4 * nO, boost = {}; codes.forEach(c => { boost[c] = new Float64Array(D); });
    const solveLine = (i, val, lam) => {
      let cur = new Float64Array(NS).fill(-1e9); const back = [];
      cur[(Math.min(st0[i][0], SK - 1) * 4 + st0[i][1]) * nO + st0[i][2]] = 0;
      for (let d = 0; d < D; d++) {
        const nx = new Float64Array(NS).fill(-1e9), bk = new Int32Array(NS).fill(-1), list = can[i][d];
        for (let q = 0; q < NS; q++) {
          const v = cur[q]; if (v < -1e8) continue;
          const oi = q % nO, h = (q - oi) / nO, nr = h % 4, sk = (h - nr) / 4;
          for (const j of list) {
            const o = OPT[j]; if (!ok2[oi][j]) continue;
            const n = isN(o); if (R.restAfterNights && nr >= 2 && o.length && !n) continue;
            const ns = o.length ? sk + o.length : 0, nn = n ? nr + 1 : 0;
            if (ns >= SK || nn > lim) continue;
            const q2 = (ns * 4 + Math.min(nn, 3)) * nO + j; let w = v + (o.length ? lam : 0);
            for (const c of o) w += val[c][d];
            if (w > nx[q2]) { nx[q2] = w; bk[q2] = q; }
          }
        }
        back.push(bk); cur = nx;
      }
      let b = -1, bv = -1e8; for (let q = 0; q < NS; q++) if (cur[q] > bv) { bv = cur[q]; b = q; }
      if (b < 0) return null;
      const line = new Array(D); for (let d = D - 1; d >= 0; d--) { line[d] = OPT[b % nO]; b = back[d][b]; }
      return line;
    };
    // แยกแถว: วันทำการให้ครบเป้าพอดี ที่เหลือเป็น OT (เวรเช้าขึ้น OT ก่อน)
    const split = (i, line) => {
      const r0 = new Array(D).fill(ZERO), r1 = new Array(D).fill(ZERO), free = []; let main = 0;
      for (let d = 0; d < D; d++) {
        const L0 = lk(i, 0, d), L1 = lk(i, 1, d), o = line[d];
        if (isLeave(P, S.r1[i][d])) { r1[d] = S.r1[i][d]; main++; if (o.length) r0[d] = o[0]; continue; }
        if (!o.length) continue;
        if (L1 != null) { if (isShift(P, L1)) { r1[d] = L1; main++; } const x = o.find(c => c !== L1); if (x) r0[d] = x; continue; }
        if (L0 != null) { if (isShift(P, L0)) r0[d] = L0; const x = o.find(c => c !== L0); if (x) { r1[d] = x; main++; } continue; }
        if (o.length === 2) { const x = o.includes(F) ? F : o[0]; r0[d] = x; r1[d] = o.find(c => c !== x); main++; } else free.push(d);
      }
      let k = tgt[i] - main; if (k < 0 || k > free.length) return null;
      free.map(d => [(line[d][0] === F ? 1 : 0) + rng() * 0.5, d]).sort((a, b) => a[0] - b[0]).forEach(([, d]) => { if (k > 0) { r1[d] = line[d][0]; k--; } else r0[d] = line[d][0]; });
      return [r0, r1];
    };
    let best = clone(S), bev = ev, it = 0, last = 0;
    const cov = coverOf(P, cfg, S, N, D).cov;
    while (bev.deficit > 0 && Date.now() < end) {
      it++;
      const i = who[Math.floor(rng() * who.length)], val = {};
      for (let d = 0; d < D; d++) for (const v of [S.r0[i][d], S.r1[i][d]]) if (isShift(P, v)) cov[v][d]--;
      for (const c of codes) { val[c] = new Float64Array(D); for (let d = 0; d < D; d++) val[c][d] = (cov[c][d] < need[c][d] ? 1 + boost[c][d] : -0.3) + rng() * 0.15; }
      for (const q of X.reqs[i]) { if (q.t === 'OFF') codes.forEach(c => { val[c][q.d] -= 0.4; }); else if (q.t === 'N') val[q.c][q.d] -= 0.4; else if (q.t === 'W') val[q.c][q.d] += 0.4; }
      let rows = null; for (const lam of [0, 0.3, 0.8, 2]) { const ln = solveLine(i, val, lam); rows = ln && split(i, ln); if (rows) break; }
      const o0 = S.r0[i], o1 = S.r1[i];
      if (rows) {
        S.r0[i] = rows[0]; S.r1[i] = rows[1];
        const e2 = evaluate(P, cfg, S, N, D);
        if (e2.hard > ev.hard || e2.deficit > bev.deficit + 3) { S.r0[i] = o0; S.r1[i] = o1; }
        else { ev = e2; if (ev.hard < bev.hard || (ev.hard === bev.hard && (ev.deficit < bev.deficit || (ev.deficit === bev.deficit && ev.total < bev.total)))) { if (ev.deficit < bev.deficit || ev.hard < bev.hard) last = it; bev = ev; best = clone(S); } }
      }
      for (let d = 0; d < D; d++) for (const v of [S.r0[i][d], S.r1[i][d]]) if (isShift(P, v)) cov[v][d]++;
      if (it % who.length === 0) for (const c of codes) for (let d = 0; d < D; d++) boost[c][d] = cov[c][d] < need[c][d] ? Math.min(boost[c][d] + 0.08, 1.2) : boost[c][d] * 0.9;   // ช่องที่ขาดค้างนาน → สำคัญขึ้น
      if (it - last > 1500) { last = it; for (let k = 0; k < N; k++) { S.r0[k] = best.r0[k].slice(); S.r1[k] = best.r1[k].slice(); } ev = bev; codes.forEach(c => { cov[c] = coverOf(P, cfg, S, N, D).cov[c]; boost[c].fill(0); }); }
    }
    for (let k = 0; k < N; k++) { S.r0[k] = best.r0[k]; S.r1[k] = best.r1[k]; }
    lineSearch.it = it;
    return S;
  }

  // ---------- คืนเวรเสริมที่ไม่จำเป็น: ถอนทีละเวร แล้วให้คนในหอรับแทนถ้าทำได้โดยไม่ผิดกฎและคนยังครบเท่าเดิม ----------
  function relieveExtra(P, cfg, S, N, D, rng) {
    const ex = cfg.nurses.map((n, i) => n.extra && !n.otStaff ? i : -1).filter(i => i >= 0); if (!ex.length) return S;
    const locks = cfg.locks || {}, blocked = Object.assign({}, cfg, { nurses: cfg.nurses.map((n, i) => ex.includes(i) ? Object.assign({}, n, { noOT: true }) : n) });
    let ev = evaluate(P, cfg, S, N, D); const end = Date.now() + 1500;
    for (const i of ex) for (let d = 0; d < D; d++) {
      if (Date.now() > end) return S;
      if (!isShift(P, S.r0[i][d]) || Object.prototype.hasOwnProperty.call(locks, `${i}|0|${d}`)) continue;
      const T = clone(S); T.r0[i][d] = ZERO;
      let e2 = evaluate(P, cfg, T, N, D);
      if (e2.deficit > ev.deficit) { repair(P, blocked, T, N, D, rng); e2 = evaluate(P, cfg, T, N, D); }
      if (e2.hard <= ev.hard && e2.deficit <= ev.deficit && e2.total < ev.total) { S = T; ev = e2; }
    }
    return S;
  }

  // ---------- จัดแถวขั้นสุดท้าย: ดึงเวรเช้าขึ้นเป็น OT ก่อน แล้วเอาบ่าย/ดึกลงแถววันทำการ (คนต่อกะและลำดับเวรจริงไม่เปลี่ยน) ----------
  function relabelOT(P, cfg, S, N, D) {
    const F = cfg.otFirst; if (!F) return S;
    const locks = cfg.locks || {};
    const lockedAt = (i, d) => [0, 1].some(r => Object.prototype.hasOwnProperty.call(locks, `${i}|${r}|${d}`));
    let cur = evaluate(P, cfg, S, N, D, { otW: 6000 });
    for (let pass = 0; pass < 3; pass++) {
      let moved = false;
      for (let i = 0; i < N; i++) {
        const nur = cfg.nurses[i]; if (fixedN(nur)) continue;
        const r0 = S.r0[i], r1 = S.r1[i];
        for (let d = 0; d < D; d++) {
          if (!isShift(P, r0[d]) || r0[d] === F || lockedAt(i, d) || !(r1[d] === ZERO || r1[d] === F) || !canMain(P, nur, d)) continue;
          let best = null;
          for (let e = 0; e < D; e++) {
            if (r1[e] !== F || lockedAt(i, e) || (e !== d && (r0[e] !== ZERO || r1[d] === F))) continue;
            const s0 = r0.slice(), s1 = r1.slice(), o = r0[d];
            r0[d] = ZERO; r1[d] = o; r0[e] = F; if (e !== d) r1[e] = ZERO;
            const t = evaluate(P, cfg, S, N, D, { otW: 6000 });
            if (t.hard <= cur.hard && t.deficit <= cur.deficit && t.total < cur.total - 1e-9 && (!best || t.total < best.t.total)) best = { t, a: r0.slice(), b: r1.slice() };
            for (let k = 0; k < D; k++) { r0[k] = s0[k]; r1[k] = s1[k]; }
          }
          if (best) { for (let k = 0; k < D; k++) { r0[k] = best.a[k]; r1[k] = best.b[k]; } cur = best.t; moved = true; }
        }
      }
      if (!moved) break;
    }
    return S;
  }

  // ---------- ตรวจความเป็นไปได้ก่อนสร้าง ----------
  function precheck(cfg) {
    const P = prepare(cfg);
    const D = cfg.days;
    let demand = 0;
    const perDay = [];
    for (let d = 0; d < D; d++) {
      let need = 0;
      for (const s of cfg.shifts) {
        const hol = P.dayInfo[d].hol;
        need += hol && s.minHoliday != null ? s.minHoliday : s.min;
      }
      perDay.push(need);
      demand += need;
    }
    const supply = cfg.nurses.reduce((a, n) => a + (n.target || 0), 0);
    const otNeeded = Math.max(0, demand - supply);
    const warnings = [];
    if (otNeeded > 0 && !cfg.rules.otEnabled) {
      warnings.push(`ต้องการ ${demand} เวร แต่วันทำการรวมมี ${supply} เวร และ OT ปิดอยู่ จะขาดอย่างน้อย ${otNeeded} เวร`);
    } else if (otNeeded > 0) {
      warnings.push(`วันทำการรวม ${supply} เวร ต้องพึ่ง OT อย่างน้อย ${otNeeded} เวร`);
    }
    const maxPerDay = cfg.nurses.filter(n => !n.head).length + cfg.nurses.filter(n => n.head).length;
    perDay.forEach((need, d) => {
      if (need > maxPerDay * (cfg.rules.otEnabled ? 2 : 1)) {
        warnings.push(`วันที่ ${d + 1}: ต้องการ ${need} คน แต่มีบุคลากรเพียง ${maxPerDay} คน`);
      }
    });
    const wdays = P.dayInfo.filter(x => !x.hol).length;
    cfg.nurses.forEach(n => { if (n.noHol && (n.target || 0) > wdays) warnings.push(`${n.name}: ไม่ขึ้นวันหยุด แต่เป้า ${n.target} มากกว่าวันทำการของเดือน (${wdays} วัน)`); });
    const lockedMain = {};
    const lockTypes = new Set([...cfg.shifts.map(x => x.c), ...(cfg.leaves || []).map(x => x.c)]);
    Object.keys(cfg.locks || {}).forEach(k => {
      const [i, row] = k.split('|').map(Number);
      if (row === 1 && lockTypes.has(cfg.locks[k])) lockedMain[i] = (lockedMain[i] || 0) + 1;
    });
    Object.keys(lockedMain).forEach(i => {
      const n = cfg.nurses[i];
      if (lockedMain[i] > (n.target || 0)) warnings.push(`${n.name}: ล็อกวันทำการ ${lockedMain[i]} วัน เกินเป้า ${n.target}`);
    });
    return { demand, supply, otNeeded, warnings };
  }

  // ---------- ฟังก์ชันหลัก ----------
  function generateSchedule(cfg, opts) {
    opts = opts || {};
    const P = prepare(cfg);
    const D = cfg.days, N = cfg.nurses.length;
    cfg._lockList = Object.keys(cfg.locks || {}).map(k => {
      const [i, row, d] = k.split('|').map(Number);
      return { i, row, d, v: cfg.locks[k] };
    });
    const pre = precheck(cfg);

    // หลายรอบเริ่มต้นต่างกัน เลือกผลที่ค่าปรับต่ำสุด
    const totalIters = opts.iters || 400000;
    const restarts = opts.restarts || 2;
    let bestRes = null;
    for (let r = 0; r < restarts; r++) {
      const rng = mulberry32((cfg.seed || 1) * 1000 + r);
      let S0;
      if (r === 0 && opts.init && opts.init.r0 && opts.init.r0.length === N) {
        // เริ่มจากตารางปัจจุบัน (กดซ้ำ = ต่อยอดให้ดีขึ้น) แล้วบังคับค่าช่องที่ล็อก
        S0 = { r0: opts.init.r0.map(a => a.slice(0, D)), r1: opts.init.r1.map(a => a.slice(0, D)) };
        for (const lk of cfg._lockList) (lk.row === 1 ? S0.r1 : S0.r0)[lk.i][lk.d] = lk.v;
      } else {
        S0 = (cfg.pattern && cfg.pattern.length) ? patternInit(P, cfg, N, D, rng) : initial(P, cfg, N, D, rng);
      }
      const per = Math.floor(totalIters / restarts);
      let res;
      if (opts.T0) res = anneal(P, cfg, S0, N, D, rng, { iters: per, T0: opts.T0, T1: opts.T1 });
      else {
        const sp = opts.split || 0.55, it1 = Math.floor(per * sp), it2 = per - it1;
        if (opts.strategy === 'tight') {
          // แบบ D (หอที่คนตึงมาก): ช่วงแรกยอมผิดกฎชั่วคราวเพื่อข้ามทางตัน แล้วบีบกลับให้ถูกกฎทั้งหมด
          const a = anneal(P, cfg, S0, N, D, rng, { iters: Math.floor(per * 0.6), T0: 2500, T1: 60, loose: true, hardK: opts.hardK || 0.4 });
          const b = anneal(P, cfg, clone(a.last), N, D, rng, { iters: Math.floor(per * 0.2), T0: 600, T1: 20, loose: true });
          repair(P, cfg, b.best.S, N, D, rng);
          lineSearch(P, cfg, b.best.S, N, D, rng, opts.lineMs || 1200);
          res = anneal(P, cfg, clone(b.best.S), N, D, rng, { iters: Math.floor(per * 0.2), T0: 300, T1: 0.5, lexi: true });
        } else if (opts.strategy === 'mix') {
          // แบบ C: วางชุดเวรก่อน → ค้นหากว้างให้คนครบ (เริ่มจากตารางที่มีชุดเวรแล้ว) → ขัดเกลาโดยห้ามคนขาดเพิ่ม
          const f1 = opts.m1 || 0.35, f2 = opts.m2 || 0.35;
          const a = anneal(P, cfg, S0, N, D, rng, { iters: Math.floor(per * f1), T0: 300, T1: 0.5 });
          const b = anneal(P, cfg, clone(a.best.S), N, D, rng, { iters: Math.floor(per * f2), T0: opts.cT0 || 1500, T1: 1, loose: opts.cLoose !== false });
          repair(P, cfg, b.best.S, N, D, rng);
          lineSearch(P, cfg, b.best.S, N, D, rng, opts.lineMs || 1200);
          res = anneal(P, cfg, clone(b.best.S), N, D, rng, { iters: Math.floor(per * (1 - f1 - f2)), T0: opts.pT0 || 300, T1: 0.5, lexi: true });
        } else if (opts.strategy === 'pattern') {
          // แบบ A: วางชุดเวรให้สวยก่อน → เติมช่องที่ขาด (ยอมแยกชุด แต่ห้ามคนขาดเพิ่ม/ผิดกฎ)
          const a = anneal(P, cfg, S0, N, D, rng, { iters: it1, T0: 300, T1: 0.5 });
          repair(P, cfg, a.best.S, N, D, rng);
          lineSearch(P, cfg, a.best.S, N, D, rng, opts.lineMs || 1200);
          res = anneal(P, cfg, clone(a.best.S), N, D, rng, { iters: it2, T0: 1000, T1: 0.5, lexi: true, loose: true });
        } else {
          // แบบ B (ค่าตั้งต้น): ให้คนครบทุกกะก่อน (ค้นหากว้าง) → ขัดเกลาชุดเวร/การกระจายเวร โดยห้ามคนขาดเพิ่ม/ผิดกฎ
          const a = anneal(P, cfg, S0, N, D, rng, { iters: it1, T0: opts.cT0 || 2000, T1: 1, loose: opts.cLoose !== false });
          repair(P, cfg, a.best.S, N, D, rng);
          lineSearch(P, cfg, a.best.S, N, D, rng, opts.lineMs || 1200);
          res = anneal(P, cfg, clone(a.best.S), N, D, rng, { iters: it2, T0: opts.pT0 || 300, T1: 0.5, lexi: true });
        }
      }
      if (opts.repair !== false) {                       // เก็บตกช่องที่ยังขาดด้วย OT
        repair(P, cfg, res.best.S, N, D, rng);
        res.best.S = relieveExtra(P, cfg, res.best.S, N, D, rng);
        relabelOT(P, cfg, res.best.S, N, D);
        res.best.ev = evaluate(P, cfg, res.best.S, N, D); res.best.cost = res.best.ev.total;
      }
      if (!bestRes || better(res.best.ev, bestRes.best.ev)) bestRes = res;
    }
    const iter = totalIters;
    const final = bestRes.best.S;
    const ev = evaluate(P, cfg, final, N, D);

    // สรุปผล
    const perNurse = cfg.nurses.map((n, i) => {
      let main = 0, normalPay = 0, leavePay = 0, ot = 0, otPay = 0, night = 0;
      for (let d = 0; d < D; d++) {
        const b = final.r1[i][d];
        if (isShift(P, b)) {
          main++; normalPay += P.shiftMap[b].norm;
          if (P.shiftMap[b].start >= 19 || P.shiftMap[b].start < 7) night++;
        } else if (isLeave(P, b)) {
          main++; leavePay += P.leaveMap[b].pay || 0;
        }
        const a = final.r0[i][d];
        if (isShift(P, a) && !n.head) { ot++; otPay += P.shiftMap[a].ot; }
      }
      return {
        id: n.id, name: n.name, pos: n.pos,
        mainWork: main, target: n.target, normalPay, leavePay, otCount: ot, otPay,
        total: normalPay + leavePay + otPay, nightCount: night
      };
    });

    const coverage = [];
    const shortages = [];
    for (let d = 0; d < D; d++) {
      const info = P.dayInfo[d];
      const row = {};
      for (const s of cfg.shifts) {
        let v = 0;
        for (let i = 0; i < N; i++) {
          if (final.r0[i][d] === s.c) v++;
          if (final.r1[i][d] === s.c) v++;
        }
        row[s.c] = v;
        const min = info.hol && s.minHoliday != null ? s.minHoliday : s.min;
        if (v < min) shortages.push({ day: d + 1, shift: s.c, short: min - v });
        if (s.minSenior > 0) {
          let sv = 0;
          for (let i = 0; i < N; i++) if (cfg.nurses[i].senior && (final.r0[i][d] === s.c || final.r1[i][d] === s.c)) sv++;
          if (sv < s.minSenior) shortages.push({ day: d + 1, shift: s.c, short: s.minSenior - sv, senior: true });
        }
      }
      coverage.push(row);
    }

    return {
      schedule: final,
      report: {
        iterations: iter,
        score: Math.round(ev.total),
        hardViolations: ev.hard,
        deficitTotal: ev.deficit,
        otCountTotal: perNurse.reduce((a, p) => a + p.otCount, 0),
        otPayTotal: perNurse.reduce((a, p) => a + p.otPay, 0),
        perNurse, coverage, shortages,
        reqTotal: (cfg.requests || []).length,
        reqMiss: ev.reqMiss,
        reqUnmet: (cfg.requests || []).filter(q => {
          const a = final.r0[q.i][q.d], b = final.r1[q.i][q.d];
          return q.t === 'OFF' ? (isShift(P, a) || isShift(P, b)) : q.t === 'W' ? b !== q.c : (a === q.c || b === q.c);
        }),
      },
      precheck: pre
    };
  }

  /* ---------- ประมาณความจุ: พยาบาล 1 คนทำได้สูงสุดกี่เวรต่อเดือนภายใต้กฎ (DP) ---------- */
  // จำนวนเวรสูงสุดที่คนหนึ่งทำได้ในเดือน (แม่นยำรายคน: วันลา · ล็อกวันหยุด · เฉพาะกะ · ไม่ขึ้นวันหยุด · ดึกติดกัน · หยุดหลังดึก)
  function maxShiftsFor(cfg, P, D, canDouble, i) {
    const codes = P.shiftCodes, nur = i == null ? {} : cfg.nurses[i], locks = cfg.locks || {};
    const opts = [[]];
    codes.forEach(c => opts.push([c]));
    if (canDouble && cfg.rules.otEnabled)
      for (let a = 0; a < codes.length; a++) for (let b = a + 1; b < codes.length; b++)
        if (allowedPair(cfg, codes[a], codes[b])) opts.push([codes[a], codes[b]]);
    const K = cfg.rules.maxConsecutive > 0 ? cfg.rules.maxConsecutive : 99;
    const MR = cfg.maxRun || {}, NC = cfg.rules.nightCodes || codes.filter(c => P.shiftMap[c].start >= 19 || P.shiftMap[c].start < 5);
    const lim = Math.min(...NC.map(c => MR[c] || 99), 99), isN = o => o.some(c => NC.includes(c));
    const okSeq = (x, y, nr) => {
      for (const p of x) for (const q of y) if (forbidNext(cfg, p, q)) return false;
      if (cfg.rules.forbidConsecutiveDouble && x.length === 2 && y.length === 2) return false;
      if (cfg.rules.restAfterNights && nr >= 2 && y.length && !isN(y)) return false;
      return true;
    };
    const okDay = (d, o) => {
      if (!o.length) return true;
      if (nur.noHol && P.dayInfo[d].hol) return false;
      if (nur.only && o.some(c => c !== nur.only)) return false;
      if (i != null) {
        const a = locks[`${i}|0|${d}`], b = locks[`${i}|1|${d}`];
        if (b != null && isLeave(P, b)) return false;
        if (a === ZERO && b === ZERO) return false;
        if (o.length === 2 && (a === ZERO || b === ZERO)) return false;
      }
      return true;
    };
    let dp = new Map([['0|0|0', 0]]);                     // เวรติดกัน | ดึกติดกัน | ตัวเลือกวันก่อน
    for (let d = 0; d < D; d++) {
      const nx = new Map();
      for (const [key, val] of dp) {
        const [st, nr, oi] = key.split('|').map(Number);
        opts.forEach((o, j) => {
          if (!okDay(d, o) || !okSeq(opts[oi], o, nr)) return;
          const ns = o.length ? st + o.length : 0, nn = isN(o) ? nr + 1 : 0;
          if (ns > K || nn > lim) return;
          const k2 = `${ns}|${Math.min(nn, 3)}|${j}`, v2 = val + o.length;
          if (!nx.has(k2) || nx.get(k2) < v2) nx.set(k2, v2);
        });
      }
      dp = nx;
    }
    let best = 0; for (const v of dp.values()) best = Math.max(best, v);
    return best;
  }

  /* ---------- วิเคราะห์ว่าทำไมยังไม่ครบ + ประมาณกำลังคนที่ต้องมี ---------- */
  function diagnose(cfg, S) {
    const P = prepare(cfg), D = cfg.days, N = cfg.nurses.length;
    cfg._lockList = Object.keys(cfg.locks || {}).map(k => { const [i, row, d] = k.split('|').map(Number); return { i, row, d, v: cfg.locks[k] }; });
    const base = evaluate(P, cfg, S, N, D, { by: true });
    const lockedAt = (i, r, d) => Object.prototype.hasOwnProperty.call(cfg.locks || {}, `${i}|${r}|${d}`);
    const shortages = [];
    for (let d = 0; d < D; d++) {
      const info = P.dayInfo[d];
      for (const sc of cfg.shifts) {
        const min = info.hol && sc.minHoliday != null ? sc.minHoliday : sc.min;
        let v = 0;
        for (let i = 0; i < N; i++) { if (S.r0[i][d] === sc.c) v++; if (S.r1[i][d] === sc.c) v++; }
        if (v >= min) continue;
        const reasons = {}, okList = [];
        const bump = k => { reasons[k] = (reasons[k] || 0) + 1; };
        for (let i = 0; i < N; i++) {
          const nur = cfg.nurses[i];
          if (nur.head) { bump('head'); continue; }
          if (nur.reserve) { bump('reserve'); continue; }
          if ((cfg.reqLocked || {})[`${i}|${d}`]) { bump('reqLock'); continue; }
          if (S.r1[i][d] === sc.c || S.r0[i][d] === sc.c) { bump('same'); continue; }
          if (isLeave(P, S.r1[i][d])) { bump('leave'); continue; }
          if (S.r0[i][d] !== ZERO || lockedAt(i, 0, d)) { bump('busy'); continue; }
          const old = S.r0[i][d];
          S.r0[i][d] = sc.c;                               // ลองให้คนนี้รับ OT กะนี้
          const ev = evaluate(P, cfg, S, N, D, { by: true });
          S.r0[i][d] = old;
          const grew = Object.keys(ev.by).filter(k => (ev.by[k] || 0) > (base.by[k] || 0));
          if (!grew.length) { okList.push(nur.name); bump('ok'); }
          else grew.forEach(bump);
        }
        shortages.push({ day: d + 1, shift: sc.c, short: min - v, reasons, ok: okList });
      }
    }
    // ความจุโดยประมาณ
    let demand = 0;
    for (let d = 0; d < D; d++) for (const sc of cfg.shifts) demand += (P.dayInfo[d].hol && sc.minHoliday != null) ? sc.minHoliday : sc.min;
    const heads = cfg.nurses.filter(n => n.head), regs = cfg.nurses.filter(n => !n.head && !n.reserve);
    const resCnt = cfg.nurses.filter(n => n.reserve).reduce((a, n) => { const i = cfg.nurses.indexOf(n); for (let d = 0; d < D; d++) { if (isShift(P, S.r0[i][d])) a++; if (isShift(P, S.r1[i][d])) a++; } return a; }, 0);
    const maxDbl = maxShiftsFor(cfg, P, D, true), maxSgl = maxShiftsFor(cfg, P, D, false);
    const cap = n => { const m = maxShiftsFor(cfg, P, D, !n.noDouble, cfg.nurses.indexOf(n)); return cfg.rules.otEnabled && !n.noOT ? m : Math.min(n.target || 0, m); };
    const headCap = heads.reduce((a, n) => a + (n.target || 0), 0);
    const capacity = headCap + resCnt + regs.reduce((a, n) => a + cap(n), 0);
    const per = cfg.rules.otEnabled ? (regs.length && regs.every(n => n.noDouble) ? maxSgl : maxDbl) : Math.min(...regs.map(n => n.target || 0).concat([maxSgl]));
    const needNurses = heads.length + regs.length + Math.ceil(Math.max(0, demand - capacity) / Math.max(1, per));
    return { shortages, capacity: { demand, capacity, maxPerNurse: per, needNurses, haveNurses: N - cfg.nurses.filter(n => n.reserve).length }, ruleNames: RULE_TH };
  }

  const api = { better, generateSchedule, lineSearch, precheck, evaluate, prepare, mulberry32, diagnose, RULE_TH };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Solver = api;
})(typeof window !== 'undefined' ? window : globalThis);
