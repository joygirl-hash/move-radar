/* ---------- trend + confirmation setup, ATR exits, walk-forward graded ---------- */
function emaArr(x, n){ const k = 2 / (n + 1), o = new Float64Array(x.length); o[0] = x[0]; for (let i = 1; i < x.length; i++) o[i] = o[i - 1] + k * (x[i] - o[i - 1]); return o; }
function trendIndicators(K){
  const n = K.length, c = K.map(b => b.c);
  const e20 = emaArr(c, 20), e50 = emaArr(c, 50), e200 = emaArr(c, 200);
  const atr = new Float64Array(n), rsi = new Float64Array(n).fill(50), er = new Float64Array(n);
  let ag = 0, al = 0;
  for (let i = 1; i < n; i++) {
    const tr = Math.max(K[i].h - K[i].l, Math.abs(K[i].h - c[i - 1]), Math.abs(K[i].l - c[i - 1]));
    atr[i] = i < 15 ? (atr[i - 1] * (i - 1) + tr) / i : (atr[i - 1] * 13 + tr) / 14;
    const d = c[i] - c[i - 1], g = Math.max(d, 0), l = Math.max(-d, 0);
    if (i <= 14) { ag += g / 14; al += l / 14; } else { ag = (ag * 13 + g) / 14; al = (al * 13 + l) / 14; }
    if (i >= 14) rsi[i] = al === 0 ? 100 : 100 - 100 / (1 + ag / al);
    if (i >= 20) { let p = 0; for (let k = i - 19; k <= i; k++) p += Math.abs(c[k] - c[k - 1]); er[i] = p > 0 ? Math.abs(c[i] - c[i - 20]) / p : 0; }
  }
  return { c, e20, e50, e200, atr, rsi, er };
}
// direction the trend setup gives on bar i (1 buy, -1 sell, 0 none) and why it was blocked, if it was
function trendCheck(K, I, i, fee, opt = {}){
  const { c, e20, e50, e200, atr, rsi, er } = I, b = K[i], p = K[i - 1];
  if (i < 210) return { dir: 0, why: "warming up" };
  const up = e50[i] > e200[i] && c[i] > e200[i] && e50[i] > e50[i - 5];
  const dn = e50[i] < e200[i] && c[i] < e200[i] && e50[i] < e50[i - 5];
  if (!up && !dn) return { dir: 0, why: "no clear trend" };
  const d = up ? 1 : -1;
  if (er[i] < (opt.erMin ?? 0.2)) return { dir: 0, why: "choppy market", trend: d };
  const atrPct = atr[i] / c[i];
  if (atrPct * (opt.tpM ?? 2) < 3 * fee) return { dir: 0, why: "moves too small to beat fees", trend: d };
  let pulled = false;
  for (let k = i - 5; k < i; k++) if (d > 0 ? K[k].l <= e20[k] : K[k].h >= e20[k]) pulled = true;
  if (!pulled) return { dir: 0, why: "waiting for a pullback", trend: d };
  const conf = d > 0 ? (b.c > p.h && b.c > b.o && rsi[i] > 45 && rsi[i] < 72) : (b.c < p.l && b.c < b.o && rsi[i] < 55 && rsi[i] > 28);
  if (!conf) return { dir: 0, why: "waiting for a confirming candle", trend: d };
  return { dir: d, trend: d };
}
// simulate non-overlapping trades: SL first if both touched in one candle, max hold MAXH candles
function trendSim(K, I, from, to, fee, tpM, slM, MAXH, opt){
  const trades = [];
  for (let i = Math.max(from, 210); i < to - 1; i++) {
    const s = trendCheck(K, I, i, fee, { ...opt, tpM }); if (!s.dir) continue;
    const d = s.dir, e = K[i].c, a = I.atr[i], tp = e + d * tpM * a, sl = e - d * slM * a;
    let out = null, j = i + 1;
    for (; j < Math.min(to, i + 1 + MAXH); j++) {
      const bj = K[j];
      if (d > 0 ? bj.l <= sl : bj.h >= sl) { out = -slM * a / e; break; }
      if (d > 0 ? bj.h >= tp : bj.l <= tp) { out = tpM * a / e; break; }
    }
    if (out === null) { j = Math.min(to - 1, i + MAXH); out = d * (K[j].c - e) / e; }
    trades.push({ i, t: K[i].t, dir: d, ret: out - fee, exitI: j, tp, sl, entry: e });
    i = j; // one trade at a time
  }
  return trades;
}
function tradeStats(tr){
  const n = tr.length; if (!n) return { n: 0 };
  let w = 0, s = 0, gp = 0, gl = 0, eq = 0, pk = 0, dd = 0;
  for (const t of tr) { if (t.ret > 0) { w++; gp += t.ret; } else gl -= t.ret; s += t.ret; eq += t.ret; pk = Math.max(pk, eq); dd = Math.max(dd, pk - eq); }
  return { n, win: w / n, avg: s / n, total: s, pf: gl > 0 ? gp / gl : Infinity, dd };
}
function trendStudy(K, fee){
  const I = trendIndicators(K), n = K.length, nTr = Math.floor(n * 0.7), MAXH = 24, opt = { erMin: 0.2 };
  let best = null;
  for (const tpM of [1, 1.5, 2, 3]) for (const slM of [1, 1.5, 2]) {
    const st = tradeStats(trendSim(K, I, 0, nTr, fee, tpM, slM, MAXH, opt));
    if (st.n < 15) continue;
    if (!best || st.avg > best.train.avg) best = { tpM, slM, train: st };
  }
  if (!best) best = { tpM: 2, slM: 1.5, train: tradeStats(trendSim(K, I, 0, nTr, fee, 2, 1.5, MAXH, opt)) };
  const testTr = trendSim(K, I, nTr, n, fee, best.tpM, best.slM, MAXH, opt);
  // baseline for comparison: same exits, entry on any confirming candle with no trend, chop or pullback filter
  const base = [];
  for (let i = Math.max(nTr, 210); i < n - 1; i++) {
    const b = K[i], p = K[i - 1]; const d = b.c > p.h && b.c > b.o ? 1 : b.c < p.l && b.c < b.o ? -1 : 0; if (!d) continue;
    const e = b.c, a = I.atr[i], tp = e + d * best.tpM * a, sl = e - d * best.slM * a; let out = null, j = i + 1;
    for (; j < Math.min(n, i + 1 + MAXH); j++) { const bj = K[j]; if (d > 0 ? bj.l <= sl : bj.h >= sl) { out = -best.slM * a / e; break; } if (d > 0 ? bj.h >= tp : bj.l <= tp) { out = best.tpM * a / e; break; } }
    if (out === null) { j = Math.min(n - 1, i + MAXH); out = d * (K[j].c - e) / e; }
    base.push({ ret: out - fee }); i = j;
  }
  const live = trendCheck(K, I, n - 1, fee, { ...opt, tpM: best.tpM });
  const a = I.atr[n - 1], e = K[n - 1].c;
  return { tpM: best.tpM, slM: best.slM, MAXH, train: best.train, test: tradeStats(testTr), testTrades: testTr, base: tradeStats(base),
    live, atr: a, atrPct: a / e, testFrom: K[nTr].t, testTo: K[n - 1].t, n, I,
    marks: trendSim(K, I, 0, n, fee, best.tpM, best.slM, MAXH, opt).map(t => ({ t: t.t, dir: t.dir, kind: "trend", ret: t.exitI < n - 1 ? t.ret + fee : null, test: t.i >= nTr })) };
}
