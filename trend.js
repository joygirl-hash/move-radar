/* ---------- Trend breakout setup: tested on long history ----------
   Entry: candle closes above the highest high of the previous 20 candles while above the 200 EMA (buy),
          or below the lowest low of the previous 20 while below the 200 EMA (sell).
   Exit:  stop starts 2.5 ATR(14) away and trails 2.5 ATR behind each close. No fixed target: winners run.
   One trade at a time. Fees charged on every trade. */
function emaArr(x, n){ const k = 2 / (n + 1), o = new Float64Array(x.length); o[0] = x[0]; for (let i = 1; i < x.length; i++) o[i] = o[i - 1] + k * (x[i] - o[i - 1]); return o; }
function boIndicators(K){
  const n = K.length, c = K.map(b => b.c), e200 = emaArr(c, 200), atr = new Float64Array(n);
  for (let i = 1; i < n; i++) {
    const tr = Math.max(K[i].h - K[i].l, Math.abs(K[i].h - c[i - 1]), Math.abs(K[i].l - c[i - 1]));
    atr[i] = i < 15 ? (atr[i - 1] * (i - 1) + tr) / i : (atr[i - 1] * 13 + tr) / 14;
  }
  return { c, e200, atr };
}
const BO = { LOOK: 20, ATRM: 2.5, MAXH: 200, WARM: 220 };
function boRange(K, i){ let hh = -Infinity, ll = Infinity; for (let k = i - BO.LOOK; k < i; k++) { hh = Math.max(hh, K[k].h); ll = Math.min(ll, K[k].l); } return { hh, ll }; }
function boCheck(K, I, i){
  const { hh, ll } = boRange(K, i), c = K[i].c, up = c > I.e200[i];
  if (c > hh) return up ? { dir: 1, hh, ll } : { dir: 0, hh, ll, why: "Broke above its range, but the bigger trend (200 EMA) is down, so it's skipped." };
  if (c < ll) return !up ? { dir: -1, hh, ll } : { dir: 0, hh, ll, why: "Broke below its range, but the bigger trend (200 EMA) is up, so it's skipped." };
  return { dir: 0, hh, ll, why: "No breakout. Price is inside its 20-candle range.", up };
}
function boSim(K, I, fee){
  const n = K.length, trades = [];
  for (let i = BO.WARM; i < n; i++) {
    const s = boCheck(K, I, i); if (!s.dir) continue;
    const d = s.dir, e = K[i].c; let stop = e - d * BO.ATRM * I.atr[i], j = i + 1, out = null;
    const stop0 = stop;
    for (; j < n; j++) {
      const b = K[j];
      if (d > 0 ? b.l <= stop : b.h >= stop) { out = d * (stop - e) / e; break; }
      stop = d > 0 ? Math.max(stop, b.c - BO.ATRM * I.atr[j]) : Math.min(stop, b.c + BO.ATRM * I.atr[j]);
      if (j - i >= BO.MAXH) { out = d * (b.c - e) / e; break; }
    }
    const open = out === null;
    trades.push({ i, t: K[i].t, dir: d, entry: e, stop0, stop, exitI: open ? null : j, exitT: open ? null : K[j].t,
      ret: open ? d * (K[n - 1].c - e) / e - fee : out - fee, open });
    if (open) break;
    i = j;
  }
  return trades;
}
function boStats(tr){
  const n = tr.length; if (!n) return { n: 0 };
  let w = 0, s = 0, gp = 0, gl = 0, eq = 0, pk = 0, dd = 0;
  for (const t of tr) { if (t.ret > 0) { w++; gp += t.ret; } else gl -= t.ret; s += t.ret; eq += t.ret; pk = Math.max(pk, eq); dd = Math.max(dd, pk - eq); }
  return { n, win: w / n, avg: s / n, total: s, pf: gl > 0 ? gp / gl : Infinity, dd, avgWin: w ? gp / w : 0, avgLoss: n - w ? gl / (n - w) : 0 };
}
function boStudy(K, fee){
  const I = boIndicators(K), n = K.length;
  const all = boSim(K, I, fee), closed = all.filter(t => !t.open), h = Math.floor(closed.length / 2);
  const last = all[all.length - 1];
  const live = last && last.open ? { inTrade: true, ...last } : { inTrade: false, ...boCheck(K, I, n - 1) };
  return { all, closed, stats: boStats(closed), first: boStats(closed.slice(0, h)), second: boStats(closed.slice(h)),
    hold: (K[n - 1].c / K[BO.WARM].c - 1), days: (K[n - 1].t - K[BO.WARM].t) / 864e5, live, atr: I.atr[n - 1], e200: I.e200[n - 1], last: K[n - 1] };
}
