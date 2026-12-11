"use strict";
// Server-side scanner and DEMO-account trader.
// Every trade setting (autoTrade, stake, maxLoss, minDuration, signalMaxAge, pairs) is read LIVE from the settings store,
// so a change made on the bottom bar applies on the very next tick.
const fs = require("fs"), path = require("path"), vm = require("vm"), WebSocket = require("ws");
const BASE = "https://api.derivws.com", MIN_AMT = 0.35;

exports.create = function ({ pairs, log, settings, data }) {
  const APP_ID = process.env.DERIV_APP_ID || "", TOKEN = process.env.API_TOKEN || "";
  const cfg = () => settings.getValues();
  const on = () => cfg().autoTrade === true;
  const stake = () => { const s = Number(cfg().stake); return s >= MIN_AMT ? s : 1; };
  let ws = null, bal = null, cur = "USD", rid = 1, busy = false;
  let loaded = false, lockEnd = 0, res = null, nextScan = 0, sig = "", resAt = 0, scanErr = "", used = null, usedAt = 0, lastLock = null;
  const trades = new Map(), cb = {}, done = new Set();
  const self = {};
  const ctx = vm.createContext({ self, allPairData: {}, _preRoll: {}, currentStartTsUtc: 0, _ssMin: 1440, _ssSel: 1 });
  vm.runInContext(fs.readFileSync(path.join(__dirname, "engine.js"), "utf8") + "\n_lsWorkerMain();", ctx);
  self.postMessage = m => { if (m.ok) { res = m; resAt = Math.floor(Date.now() / 1000); scanErr = ""; } else { scanErr = String(m.err || "error"); log("SCAN_ERR", m.err); } };
  const parHash = s => { let x = 5381; for (let i = 0; i < s.length; i++) x = ((x << 5) + x + s.charCodeAt(i)) | 0; return (x >>> 0).toString(36); };
  let engHash = "";
  try { engHash = parHash((ctx._lsWorkerMain.toString() + ctx._champPlan.toString()).replace(/\s+/g, "")); } catch (e) { engHash = ""; }

  const day0 = () => Math.floor(Date.now() / 86400000) * 86400;
  const today = () => [...trades.values()].filter(t => t.t >= day0() * 1000);
  const pnl = () => today().reduce((a, t) => a + (t.profit || 0), 0);
  const limit = () => { const m = Number(cfg().maxLoss); return m > 0 && pnl() <= -m; };
  const open = () => today().some(t => t.status === "OPEN" && Date.now() / 1000 < t.exp + 30);

  function send(o, f) {
    if (!ws || ws.readyState !== 1) return false;
    o.req_id = rid++; if (f) cb[o.req_id] = f;
    ws.send(JSON.stringify(o)); return true;
  }
  function track(c) {
    if (!c || !c.contract_id) return;
    const old = trades.get(c.contract_id) || {};
    const over = !!(c.is_sold || c.status === "won" || c.status === "lost");
    const t = old.t || (c.purchase_time || Date.now() / 1000) * 1000;
    const profit = over ? Number(c.profit !== undefined ? c.profit : (c.sell_price || 0) - c.buy_price) : null;
    trades.set(c.contract_id, {
      id: c.contract_id, t, sym: c.underlying_symbol || old.sym || (/1HZ\d+V/.exec(c.shortcode || "") || ["-"])[0],
      type: c.contract_type || old.type || String(c.shortcode || "").split("_")[0],
      amt: Number(c.buy_price || old.amt || 0), exp: Number(c.date_expiry || old.exp || 0),
      live: Number(c.profit || 0), profit, status: over ? (profit > 0 ? "WON" : "LOST") : "OPEN"
    });
  }
  function history(off) {
    var skip = off || 0;
    send({ profit_table: 1, description: 1, sort: "DESC", limit: 500, offset: skip, date_from: String(day0()) }, m => {
      if (!m.profit_table) return;
      var list = m.profit_table.transactions || [];
      for (const x of list) track(Object.assign({ is_sold: 1, profit: x.sell_price - x.buy_price }, x));
      loaded = true;
      if (list.length === 500) history(skip + 500);
    });
  }
  async function connect() {
    try {
      const headers = { "Deriv-App-ID": APP_ID, Authorization: "Bearer " + TOKEN };
      const j = await (await fetch(BASE + "/trading/v1/options/accounts", { headers })).json();
      const acc = (j.data || []).find(a => a.account_type === "demo");
      if (!acc) throw new Error("no demo account");
      const o = await (await fetch(BASE + "/trading/v1/options/accounts/" + acc.account_id + "/otp", { method: "POST", headers })).json();
      ws = new WebSocket(o.data.url);
      ws.on("open", () => { send({ balance: 1, subscribe: 1 }); send({ proposal_open_contract: 1, subscribe: 1 }); history(); });
      ws.on("message", raw => {
        let m; try { m = JSON.parse(raw); } catch { return; }
        if (m.balance) { bal = Number(m.balance.balance); cur = m.balance.currency || cur; }
        if (m.proposal_open_contract) track(m.proposal_open_contract);
        const f = cb[m.req_id]; if (f) { delete cb[m.req_id]; f(m); }
      });
      ws.on("error", e => log("TRADE_WS", e.message));
      ws.on("close", () => { ws = null; bal = null; loaded = false; busy = false; setTimeout(connect, 3000); });
    } catch (e) { log("TRADE_AUTH", e.message); setTimeout(connect, 10000); }
  }
  function buy(x, dur) {
    if (!on() || busy || !loaded || open() || limit() || dur < Number(cfg().minDuration)) return false;
    const type = ctx._isBuyDir(x) ? "CALL" : "PUT", amt = stake();
    busy = send({ buy: "1", price: amt * 2, parameters: { amount: amt, basis: "stake", contract_type: type, currency: cur, duration: dur, duration_unit: "s", underlying_symbol: x.pair } }, m => {
      busy = false;
      if (m.error || !m.buy) return log("BUY_ERR", m.error && m.error.message);
      track({ contract_id: m.buy.contract_id, underlying_symbol: x.pair, contract_type: type, buy_price: amt, date_expiry: Math.floor(Date.now() / 1000) + dur });
      send({ proposal_open_contract: 1, contract_id: m.buy.contract_id, subscribe: 1 });
      log("BUY", `${x.pair} ${type} ${amt} for ${dur}s`);
    });
    return busy;
  }
  function tick(scanOnly) {
    const d = data(), c = settings.getValues(), now = Math.floor(Date.now() / 1000);
    ctx.currentStartTsUtc = d.day; ctx._ssMin = Number(c.ssMin);
    used = { minC: Number(c.minC), maxC: Number(c.maxC), ssMin: Number(c.ssMin), scanInt: Number(c.scanInt), r0Only: !!c.r0Only, auto: c.autoTrade === true, signalMaxAge: Number(c.signalMaxAge), minDuration: Number(c.minDuration), pairs: Array.isArray(c.pairs) ? c.pairs.slice() : [] };
    usedAt = now;
    for (const p of pairs) { ctx.allPairData[p] = { prices: d.dayTicks[p] }; ctx._preRoll[p] = { ts: d.day, a: d.preTicks[p] }; }
    const sess = ctx._lsSess(now, Number(c.ssMin));
    const rsig = [c.minC, c.maxC, c.ssMin, c.r0Only ? 1 : 0, d.day].join("|"), key = rsig + "|" + sess + "|" + d.ready.length;
    if (d.ready.length && (key !== sig || now >= nextScan)) {
      sig = key; res = null; nextScan = now + Math.max(5, Number(c.scanInt) || 30);
      const n = Math.min(86400, now - d.day + 1);
      self.onmessage({ data: { id: 1, pairs: d.ready.map(p => ({ pair: p, day: d.dayTicks[p].subarray(0, n), off: 0, pre: d.preTicks[p] })), dayEpoch: d.day, minC: Number(c.minC), maxC: Number(c.maxC), ssMin: Number(c.ssMin), sess, r0Only: !!c.r0Only, rsig, nowS: now } });
    }
    if (scanOnly || !res || now < lockEnd) return;
    let best = null;
    for (const x of res.pairBest.slice().sort(ctx._lsPbRank)) {
      if (!c.pairs.includes(x.pair)) continue;
      const pl = x.c > 0 ? ctx._champPlan(x) : null;
      if (!pl || pl.kind !== "FIRED") continue;
      const boxEnd = pl.idx + Number(x.c), start = d.day + pl.idx, left = boxEnd - pl.nowSec;
      const id = [x.pair, x.type, x.col, x.c, x.r, start].join("|");
      if (now - start > Number(c.signalMaxAge) || now < start - 2 || !(left > 0) || left < Number(c.minDuration) || done.has(id)) continue;
      if (!best || start > best.start) best = { x, start, left, id };
    }
    if (!best) return;
    if (!buy(best.x, Math.floor(best.left))) return;
    done.add(best.id); if (done.size > 300) done.delete(done.values().next().value);
    lockEnd = best.start + Number(best.x.c);
    const bx = best.x;
    lastLock = { id: best.id, start: best.start, end: lockEnd, sig: { pair: bx.pair, type: bx.type, col: bx.col, c: bx.c, r: bx.r, s1: bx.s1, s2: bx.s2, sess: bx.sess, pct: bx.pct, c1: bx.c1, c2: bx.c2 } };
    log("SIGNAL", best.id);
  }
  function parity() {
    const c = cfg(), now = Math.floor(Date.now() / 1000), is = [], minC = Number(c.minC), maxC = Number(c.maxC);
    if (!(minC >= 1) || !(maxC >= minC)) is.push("CYCLE RANGE INVALID");
    if (Number(c.minDuration) >= maxC) is.push("MIN DURATION >= CYCLE MAX: NO TRADE CAN FIRE");
    if (!Array.isArray(c.pairs) || !c.pairs.length) is.push("NO TRADE PAIRS");
    if (!used || now - usedAt > 5) is.push("SERVER TICK STALLED");
    if (scanErr) is.push("SCAN ERROR: " + scanErr);
    else if (res && now - resAt > Math.max(5, Number(c.scanInt) || 30) * 2 + 10) is.push("SCAN STALE");
    if (on() && TOKEN && APP_ID && !(ws && ws.readyState === 1 && loaded)) is.push("TRADE LINK DOWN");
    return { at: now, used, eng: engHash, lock: (lastLock && lastLock.end > now) ? lastLock : null, issues: is };
  }
  return {
    start() {
      if (TOKEN && APP_ID) connect(); else log("TRADE", "API_TOKEN / DERIV_APP_ID not set: scan only");
      settings.onChange(() => { sig = ""; nextScan = 0; try { tick(true); } catch (e) { log("SCAN_ERR", e.message); } });
      setInterval(() => { try { tick(); } catch (e) { log("SCAN_ERR", e.message); } }, 1000);
      setInterval(() => send({ ping: 1 }), 30000);
      setInterval(history, 60000);
    },
    setStake(v) { return settings.apply({ stake: v }, { source: "control" }); },
    rescan() { nextScan = 0; },
    parity,
    scanView() { return res ? { dayEpoch: res.dayEpoch, sess: res.sess, rsig: res.rsig, scanned: res.scanned, ms: res.ms, nextAt: nextScan, pairBest: res.pairBest, best: res.best } : null; },
    view: () => ({ bal, cur, stake: stake(), auto: on(), label: limit() ? "LIMIT" : "", trades: today().sort((a, b) => b.t - a.t) })
  };
};
