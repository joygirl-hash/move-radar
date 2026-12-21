/* ---------- Trend breakout setup: tested on long history ----------
   Entry: candle closes above the highest high of the previous 20 candles while above the 200 EMA (buy),
          or below the lowest low of the previous 20 while below the 200 EMA (sell).
   Exit:  stop starts a few ATR(14) away and trails the same distance behind each close. No fixed target: winners run.
          4h uses 3.5 ATR, shorter candles 2.5 ATR (chosen on Feb 2024 - May 2026, checked on Jun - Dec 2026).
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
const BO_ATRM = { "15m": 2.5, "1h": 2.5, "4h": 3.5 };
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
      if (d > 0 ? b.l <= stop : b.h >= stop) { const fill = d > 0 ? Math.min(stop, b.o) : Math.max(stop, b.o); out = d * (fill - e) / e; break; } // a gap fills at the open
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
  // levels the candle now in progress has to close beyond
  const nx = boRange(K, n), e2 = I.e200[n - 1], next = { buy: Math.max(nx.hh, e2), sell: Math.min(nx.ll, e2) };
  return { all, closed, I, next, stats: boStats(closed), first: boStats(closed.slice(0, h)), second: boStats(closed.slice(h)),
    hold: (K[n - 1].c / K[BO.WARM].c - 1), days: (K[n - 1].t - K[BO.WARM].t) / 864e5, live, atr: I.atr[n - 1], e200: I.e200[n - 1], last: K[n - 1] };
}

/* ---------- Big picture: daily trend, distance from the 1-year high, volatility ranked against the past year ---------- */
function bigPicture(K){ // K: closed daily candles, oldest first
  const n = K.length; if (n < 215) return null;
  const c = K.map(b => b.c), lr = c.map((x, i) => i ? Math.log(x / c[i - 1]) : 0);
  const ma200 = c.slice(-200).reduce((a, x) => a + x, 0) / 200, hi = Math.max(...K.slice(-365).map(b => b.h));
  const rv = i => { let m = 0, s = 0; for (let k = i - 13; k <= i; k++) m += lr[k] / 14; for (let k = i - 13; k <= i; k++) s += (lr[k] - m) ** 2; return Math.sqrt(s / 14 * 365); };
  const now = rv(n - 1), past = []; for (let i = Math.max(14, n - 366); i < n - 1; i++) past.push(rv(i));
  return { ma200, up: c[n - 1] > ma200, hi, rv: now, rvPct: past.filter(x => x <= now).length / past.length };
}
/* Deribit's monthly options expire at 08:00 UTC on the last Friday of the month. */
function nextExpiry(now){
  const d = new Date(now);
  for (let k = 0; k < 2; k++) {
    const e = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + k + 1, 0, 8));
    e.setUTCDate(e.getUTCDate() - (e.getUTCDay() + 2) % 7);
    if (+e > now) return +e;
  }
}
/* Scheduled US releases, checked 21 Dec 2026 (BEA, BLS and Federal Reserve calendars). Past ones drop off by themselves. */
const EVENTS = [
  ["2026-12-23T13:30:00Z", "US PCE inflation and GDP"],
  ["2027-01-08T13:30:00Z", "US jobs report"],
  ["2027-01-13T13:30:00Z", "US CPI inflation"],
  ["2027-01-27T19:00:00Z", "Fed interest rate decision"],
];
function upcoming(now){
  return EVENTS.map(([t, name]) => ({ t: Date.parse(t), name })).concat({ t: nextExpiry(now), name: "Monthly Bitcoin and Ether options expiry" })
    .filter(e => e.t > now).sort((a, b) => a.t - b.t);
}
