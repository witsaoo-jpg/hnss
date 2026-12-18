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
  const canMain = (P, nur, d) => P.dayInfo[d].mainOK && !(nur.head && P.dayInfo[d].hol);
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
  const W = { hard: 10000, deficit: 5000, request: 3000, otEach: 400, excess: 60, fairNight: 120, fairOT: 60 };

  /* ความหมายของหมวดกฎแข็ง (ใช้อธิบายเหตุผลให้ผู้ใช้) */
  const RULE_TH = {
    target: 'วันทำการไม่ตรงเป้า', head: 'กฎ หนต.', otOff: 'ปิด OT อยู่', holiday: 'หนต. ลงวันหยุดไม่ได้',
    double: 'ควงเวรไม่ได้ (คู่กะ/ระดับ)', pair: 'ห้ามดึกต่อเช้า', dbl2: 'ห้ามควง 2 วันติด',
    streak: 'ทำงานติดกันเกินกำหนด', rest: 'พักไม่พอ/เวลาซ้อน', lock: 'ช่องที่ล็อก',
  };

  function evaluate(P, cfg, S, N, D, opt) {
    const wantBy = opt && opt.by;                 // เก็บรายละเอียดตามหมวด (ใช้ตอนวิเคราะห์)
    const by = {};
    const H = (k, n) => { const v = (n || 1) * W.hard; if (wantBy) by[k] = (by[k] || 0) + (n || 1); return v; };
    let hard = 0, deficit = 0, excess = 0, otBaht = 0, reqMiss = 0;
    for (const lk of (cfg._lockList || [])) {
      if ((lk.row === 1 ? S.r1 : S.r0)[lk.i][lk.d] !== lk.v) hard += H('lock');
    }
    const cov = {}, sen = {};
    P.shiftCodes.forEach(c => { cov[c] = new Array(D).fill(0); sen[c] = new Array(D).fill(0); });
    const nightCnt = new Array(N).fill(0);
    const otCnt = new Array(N).fill(0);
    const prev = cfg.prev || null, K = prev && prev.r1 && prev.r1[0] ? prev.r1[0].length : 0;

    for (let i = 0; i < N; i++) {
      const nur = cfg.nurses[i];
      const r0 = S.r0[i], r1 = S.r1[i];

      // วันทำการ (รวมวันลา) ต้องเท่ากับ target
      let mainWork = 0;
      for (let d = 0; d < D; d++) {
        const v = r1[d];
        if (isShift(P, v) || isLeave(P, v)) mainWork++;
      }
      if (mainWork !== (nur.target || 0)) hard += H('target', Math.abs(mainWork - (nur.target || 0)));

      if (nur.head) {
        for (let d = 0; d < D; d++) {
          if (r0[d] !== ZERO) hard += H('head');
          if (r1[d] !== ZERO && r1[d] !== cfg.headShift && !isLeave(P, r1[d])) hard += H('head');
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
        const arr = [];
        const a = r0[d], b = r1[d];

        if (isShift(P, a)) {                       // แถวบน = OT
          arr.push(a);
          cov[a][d]++;
          if (nur.senior) sen[a][d]++;
          if (!cfg.rules.otEnabled) hard += H('otOff');
          otBaht += P.shiftMap[a].ot;
          otCnt[i]++;
        }
        if (isShift(P, b)) {                       // แถวล่าง = วันทำการ
          arr.push(b);
          cov[b][d]++;
          if (nur.senior) sen[b][d]++;
          if (!canMain(P, nur, d)) hard += H('holiday');
          if (P.shiftMap[b].start >= 19 || P.shiftMap[b].start < 7) nightCnt[i]++;
        }
        if (arr.length === 2) {
          const x = arr[0], y = arr[1];
          if (x === y || nur.noDouble || !allowedPair(cfg, x, y)) hard += H('double');
        }
        L[K + d] = arr;
      }

      // ลำดับวันต่อวัน (รวมรอยต่อเดือนก่อน → วันที่ 1)
      for (let t = Math.max(0, K - 1); t + 1 < K + D; t++) {
        for (const x of L[t]) for (const y of L[t + 1]) {
          if (forbidNext(cfg, x, y)) hard += H('pair');
        }
        if (cfg.rules.forbidConsecutiveDouble && L[t].length === 2 && L[t + 1].length === 2) hard += H('dbl2');
      }

      // ทำงานติดกันสูงสุด (นับเป็นจำนวนเวร · วันควง = 2 เวร · นับต่อจากเดือนก่อน)
      let streak = 0;
      for (let t = 0; t < K + D; t++) {
        if (L[t].length > 0) {
          streak += L[t].length;
          if (t >= K && cfg.rules.maxConsecutive > 0 && streak > cfg.rules.maxConsecutive) hard += H('streak');
        } else streak = 0;
      }

      // ซ้อนเวลา / พักขั้นต่ำ
      const list = [];
      for (let t = 0; t < K + D; t++) for (const c of L[t]) list.push([startAbs(P, t - K, c), endAbs(P, t - K, c), t >= K]);
      list.sort((p, q) => p[0] - q[0]);
      const minRest = cfg.rules.minRestHours || 0;
      for (let k = 1; k < list.length; k++) {
        if (!list[k][2]) continue;
        const gap = list[k][0] - list[k - 1][1];
        if (gap < 0 || gap < minRest) hard += H('rest');
      }
    }

    // คำขอรายบุคคล (ความชอบ · ไม่ใช่กฎแข็ง)
    for (const q of (cfg.requests || [])) {
      const a = S.r0[q.i][q.d], b = S.r1[q.i][q.d];
      let miss = false;
      if (q.t === 'OFF') miss = isShift(P, a) || isShift(P, b);
      else if (q.t === 'W') miss = b !== q.c;
      else if (q.t === 'N') miss = a === q.c || b === q.c;
      if (miss) reqMiss++;
    }

    // คนไม่พอ / เกินเป้า ต่อกะต่อวัน
    for (let d = 0; d < D; d++) {
      const info = P.dayInfo[d];
      for (const s of cfg.shifts) {
        const min = info.hol && s.minHoliday != null ? s.minHoliday : s.min;
        const tgt = info.hol && s.tgtHoliday != null ? s.tgtHoliday : s.tgt;
        const v = cov[s.c][d];
        if (v < min) deficit += min - v;
        if (tgt != null && v > tgt) excess += v - tgt;
        if (s.minSenior > 0 && sen[s.c][d] < s.minSenior) deficit += s.minSenior - sen[s.c][d];
      }
    }

    const varOf = arr => {
      const m = arr.reduce((a, b) => a + b, 0) / arr.length;
      return arr.reduce((a, x) => a + (x - m) * (x - m), 0);
    };
    const fair = varOf(nightCnt) * W.fairNight + varOf(otCnt) * W.fairOT;
    const otTotal = otCnt.reduce((a, b) => a + b, 0);
    const total = hard * 1 + deficit * W.deficit + otBaht + otTotal * W.otEach + excess * W.excess + fair + reqMiss * W.request;
    return { total, hard, deficit, excess, otBaht, fair, reqMiss, by };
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
        r1[d] = nur.head ? cfg.headShift : P.shiftCodes[(k + i) % P.shiftCodes.length];
      });
      S.r0.push(r0);
      S.r1.push(r1);
    }
    return S;
  }

  const clone = S => ({ r0: S.r0.map(a => a.slice()), r1: S.r1.map(a => a.slice()) });

  // ---------- simulated annealing ----------
  function anneal(P, cfg, S, N, D, rng, opts) {
    const maxIter = opts.iters || 400000;
    const locks = cfg.locks || {};
    const lockedAt = (i, row, d) => Object.prototype.hasOwnProperty.call(locks, `${i}|${row}|${d}`);
    const setCell = (row, i, d, v, ch) => {
      const arr = row ? S.r1[i] : S.r0[i];
      ch.push([row, i, d, arr[d]]);
      arr[d] = v;
    };
    const revert = ch => {
      for (let k = ch.length - 1; k >= 0; k--) {
        const [row, i, d, old] = ch[k];
        (row ? S.r1[i] : S.r0[i])[d] = old;
      }
    };

    let ev = evaluate(P, cfg, S, N, D);
    let best = { cost: ev.total, S: clone(S), ev };
    const T0 = opts.T0 || 300, T1 = opts.T1 || 0.5;
    let T = T0, iter = 0;

    while (true) {
      iter++;
      if ((iter & 255) === 0) {
        const f = Math.min(1, iter / maxIter);
        if (f >= 1) break;
        T = T0 * Math.pow(T1 / T0, f);
      }
      const ch = [];
      const r = rng();
      const i = Math.floor(rng() * N);
      const d1 = Math.floor(rng() * D), d2 = Math.floor(rng() * D);

      if (r < 0.12) {                                   // เติมกะที่ขาด: เพิ่ม OT ตรงจุด
        const sc = cfg.shifts[Math.floor(rng() * cfg.shifts.length)];
        const hol = P.dayInfo[d1].hol;
        const min = hol && sc.minHoliday != null ? sc.minHoliday : sc.min;
        let v = 0;
        for (let k = 0; k < N; k++) { if (S.r0[k][d1] === sc.c) v++; if (S.r1[k][d1] === sc.c) v++; }
        if (v >= min || !cfg.rules.otEnabled || cfg.nurses[i].head) continue;
        if (S.r0[i][d1] !== ZERO || lockedAt(i, 0, d1) || isLeave(P, S.r1[i][d1])) continue;
        setCell(0, i, d1, sc.c, ch);
      } else if (r < 0.22) {                            // สลับกะวันทำการของสองคนในวันเดียวกัน
        const j = Math.floor(rng() * N);
        if (j === i || lockedAt(i, 1, d1) || lockedAt(j, 1, d1)) continue;
        const a = S.r1[i][d1], b = S.r1[j][d1];
        if (a === b || !isShift(P, a) || !isShift(P, b)) continue;
        if (cfg.nurses[i].head || cfg.nurses[j].head) continue;
        setCell(1, i, d1, b, ch); setCell(1, j, d1, a, ch);
      } else if (r < 0.45) {                            // สลับวันทำการของคนเดียวกัน
        if (d1 === d2 || lockedAt(i, 1, d1) || lockedAt(i, 1, d2)) continue;
        const a = S.r1[i][d1], b = S.r1[i][d2];
        if (a === b) continue;
        setCell(1, i, d1, b, ch); setCell(1, i, d2, a, ch);
      } else if (r < 0.62) {                            // เปลี่ยนกะของวันทำการ
        const cur = S.r1[i][d1];
        if (!isShift(P, cur) || lockedAt(i, 1, d1)) continue;
        const nv = P.shiftCodes[Math.floor(rng() * P.shiftCodes.length)];
        if (nv === cur) continue;
        setCell(1, i, d1, nv, ch);
      } else if (r < 0.8) {                             // ย้ายวันทำการไปวันว่าง
        if (d1 === d2 || !isShift(P, S.r1[i][d1]) || S.r1[i][d2] !== ZERO) continue;
        if (lockedAt(i, 1, d1) || lockedAt(i, 1, d2)) continue;
        if (!canMain(P, cfg.nurses[i], d2)) continue;
        const v = S.r1[i][d1];
        setCell(1, i, d2, v, ch); setCell(1, i, d1, ZERO, ch);
      } else {                                          // เปิด/ปิด OT
        if (!cfg.rules.otEnabled || cfg.nurses[i].head || lockedAt(i, 0, d1)) continue;
        if (isLeave(P, S.r1[i][d1])) continue;
        if (S.r0[i][d1] !== ZERO) setCell(0, i, d1, ZERO, ch);
        else setCell(0, i, d1, P.shiftCodes[Math.floor(rng() * P.shiftCodes.length)], ch);
      }
      if (ch.length === 0) continue;

      const nev = evaluate(P, cfg, S, N, D);
      const delta = nev.total - ev.total;
      if (delta <= 0 || rng() < Math.exp(-delta / T)) {
        ev = nev;
        if (ev.total < best.cost) best = { cost: ev.total, S: clone(S), ev };
      } else {
        revert(ch);
      }
    }
    return { best, iter };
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
        S0 = initial(P, cfg, N, D, rng);
      }
      const res = anneal(P, cfg, S0, N, D, rng, { iters: Math.floor(totalIters / restarts), T0: opts.T0, T1: opts.T1 });
      if (!bestRes || res.best.cost < bestRes.best.cost) bestRes = res;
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
  function maxShiftsFor(cfg, P, D, canDouble) {
    const codes = P.shiftCodes;
    const opts = [[]];                                   // ตัวเลือกต่อวัน: หยุด / กะเดียว / ควงที่อนุญาต
    codes.forEach(c => opts.push([c]));
    if (canDouble && cfg.rules.otEnabled) {
      for (let a = 0; a < codes.length; a++) for (let b = a + 1; b < codes.length; b++)
        if (allowedPair(cfg, codes[a], codes[b])) opts.push([codes[a], codes[b]]);
    }
    const K = cfg.rules.maxConsecutive > 0 ? cfg.rules.maxConsecutive : 99;
    const okSeq = (x, y) => {
      for (const p of x) for (const q of y) if (forbidNext(cfg, p, q)) return false;
      if (cfg.rules.forbidConsecutiveDouble && x.length === 2 && y.length === 2) return false;
      return true;
    };
    let dp = new Map([['0|0', 0]]);                       // key = streak|option → จำนวนเวรสูงสุด
    for (let d = 0; d < D; d++) {
      const nx = new Map();
      for (const [key, val] of dp) {
        const [st, oi] = key.split('|').map(Number);
        opts.forEach((o, j) => {
          if (!okSeq(opts[oi], o)) return;
          const ns = o.length ? st + o.length : 0;
          if (ns > K) return;
          const k2 = ns + '|' + j, v2 = val + o.length;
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
    const heads = cfg.nurses.filter(n => n.head), regs = cfg.nurses.filter(n => !n.head);
    const maxDbl = maxShiftsFor(cfg, P, D, true), maxSgl = maxShiftsFor(cfg, P, D, false);
    const cap = n => cfg.rules.otEnabled ? (n.noDouble ? maxSgl : maxDbl) : Math.min(n.target || 0, maxSgl);
    const headCap = heads.reduce((a, n) => a + (n.target || 0), 0);
    const capacity = headCap + regs.reduce((a, n) => a + cap(n), 0);
    const per = cfg.rules.otEnabled ? maxDbl : Math.min(...regs.map(n => n.target || 0).concat([maxSgl]));
    const needNurses = heads.length + Math.ceil(Math.max(0, demand - headCap) / Math.max(1, per));
    return { shortages, capacity: { demand, capacity, maxPerNurse: per, needNurses, haveNurses: N }, ruleNames: RULE_TH };
  }

  const api = { generateSchedule, precheck, evaluate, prepare, mulberry32, diagnose, RULE_TH };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Solver = api;
})(typeof window !== 'undefined' ? window : globalThis);
