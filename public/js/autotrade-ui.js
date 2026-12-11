// Auto-trade panel (#atPanel), day history modal (#atDay), live trade overlay (#atLive), and window.onload boot.
window._drvPairs = ["1HZ10V", "1HZ15V", "1HZ25V", "1HZ30V", "1HZ50V", "1HZ75V", "1HZ90V", "1HZ100V"];
(function () {
var APP_ID = "", BASE = "https://api.derivws.com", STAKE = 1, MAX_LOSS = 10, MIN_DUR = 15, TOKEN = "";
var st = { on: true, token: TOKEN === "PASTE_TOKEN_HERE" ? "" : TOKEN, ws: null, ready: false, busy: false, cur: "USD", bal: null, pnl: 0, day: "", lbl: "", rid: 1, cb: {}, c: {}, q: [] };
function refresh() { if (window._ucRender) window._ucRender(); renderPanel(); }
var AMT_KEY = "wsTradeAmt", MIN_AMT = 0.35;
st.trades = [];
try {
var savedAmt = +localStorage.getItem(AMT_KEY);
if (isFinite(savedAmt) && savedAmt >= MIN_AMT) STAKE = savedAmt;
} catch (e) {}
function sessKey(sec) { return Math.floor(sec / 86400) + "|" + _lsSess(sec, +(srvState.scan || {}).ssMin || 0); }
function hm(sec) { return new Date(sec * 1000).toLocaleTimeString("en-GB").slice(0, 5); }
function money(v) { return (v > 0 ? "+" : "") + v.toFixed(2); }
function col(title, list, color) {
var items = list.map(function (r) {
return '<div class="atpItem"><span>' + hm(r.t / 1000) + '</span><span>' + _esc(getPairDisplayName(r.sym)) + '</span><span style="color:' + color + '">' + money(r.profit) + '</span></div>';
}).join("");
return '<div class="atpCol"><div class="atpTitle" style="color:' + color + '">' + title + ' ' + list.length + '</div>' + items + '</div>';
}
function streakHtml(arr) {
var s = [], cap = 8, i, k, c;
arr.forEach(function (r) { if (r.status === "WON") s.push("g"); else if (r.status === "LOST") s.push("r"); });
var n = s.length, runs = [], cnt = { g: [], r: [] }, smp = { g: [], r: [] }, flp = { g: [], r: [] }, tot = { g: 0, r: 0 }, sum = { g: 0, r: 0 };
for (k = 0; k <= cap; k++) { cnt.g[k] = 0; cnt.r[k] = 0; smp.g[k] = 0; smp.r[k] = 0; flp.g[k] = 0; flp.r[k] = 0; }
for (i = 0; i < n; i++) {
if (runs.length && runs[runs.length - 1].c === s[i]) runs[runs.length - 1].n++; else runs.push({ c: s[i], n: 1 });
}
runs.forEach(function (q) { cnt[q.c][Math.min(q.n, cap)]++; tot[q.c]++; sum[q.c] += q.n; });
var rl = 0;
for (i = 0; i < n - 1; i++) {
rl = (i > 0 && s[i] === s[i - 1]) ? rl + 1 : 1;
c = s[i];
smp[c][Math.min(rl, cap)]++;
if (s[i + 1] !== c) flp[c][Math.min(rl, cap)]++;
}
function pc(cc, kk) {
var m = smp[cc][kk];
if (!m) return '<span>-</span>';
var p = Math.round(100 * flp[cc][kk] / m);
return '<span' + (p >= 60 && m >= 5 ? ' class="atpBest"' : '') + '>' + p + '% <small>' + flp[cc][kk] + '/' + m + '</small></span>';
}
function avg(cc) { return tot[cc] ? (sum[cc] / tot[cc]).toFixed(1) : "0"; }
var rows = "";
for (k = 1; k <= cap; k++) {
rows += '<div class="atpRow"><b>' + (k === cap ? cap + '+' : k) + '</b><span style="color:var(--sig-up)">' + cnt.g[k] + '</span>' + pc("g", k) + '<span style="color:var(--sig-dn)">' + cnt.r[k] + '</span>' + pc("r", k) + '</div>';
}
var singles = runs.length ? Math.round(100 * (cnt.g[1] + cnt.r[1]) / runs.length) : 0;
var hb = {}, hk = [];
arr.forEach(function (r) {
if (r.status !== "WON" && r.status !== "LOST") return;
var key = Math.floor(r.t / 3600000), cc = r.status === "WON" ? "g" : "r", o = hb[key];
if (!o) { o = hb[key] = { g: 0, r: 0, mg: 0, mr: 0, last: "", run: 0 }; hk.push(key); }
o[cc]++;
if (o.last === cc) o.run++; else { o.last = cc; o.run = 1; }
if (o.run > o["m" + cc]) o["m" + cc] = o.run;
});
var hrows = hk.map(function (key) {
var o = hb[key], t = o.g + o.r;
return '<div class="atpRow h6"><b>' + hm(key * 3600) + '</b><span style="color:var(--sig-up)">' + o.g + '</span><span style="color:var(--sig-dn)">' + o.r + '</span><span style="color:var(--sig-up)">' + o.mg + '</span><span style="color:var(--sig-dn)">' + o.mr + '</span><span>' + Math.round(100 * o.g / t) + '%</span></div>';
}).join("");
return '<div class="atpStreak">' +
'<div class="atpSub">STREAKS ' + runs.length + ' | AVG LEN G ' + avg("g") + ' R ' + avg("r") + ' | SINGLES ' + singles + '%</div>' +
'<div class="atpSub">AFTER N IN A ROW, HOW OFTEN THE NEXT TRADE FLIPS (gold = 60%+ with 5+ samples) | ringed dots = 3+ in a row</div>' +
'<div class="atpRow hd"><b>RUN</b><span>G RUNS</span><span>G\u2192R</span><span>R RUNS</span><span>R\u2192G</span></div>' + rows +
'<div class="atpSub">HOURLY</div>' +
'<div class="atpRow h6 hd"><b>HOUR</b><span>G</span><span>R</span><span>MAX G</span><span>MAX R</span><span>WIN</span></div>' + hrows +
'</div>';
}
function dotsHtml(list) {
var arr = list.slice().sort(function (a, b) { return a.t - b.t; });
var nW = 0, nL = 0, run = 0, runType = "", maxW = 0, maxL = 0, dots = "";
var hot = [], h0 = 0, h1 = 0, hz = 0;
for (h0 = 0; h0 < arr.length; h0 = h1) {
h1 = h0 + 1;
while (h1 < arr.length && arr[h1].status === arr[h0].status) h1++;
for (hz = h0; hz < h1; hz++) hot[hz] = (h1 - h0 >= 3 && arr[h0].status !== "OPEN");
}
arr.forEach(function (r, ix) {
var cls = r.status === "WON" ? "g" : (r.status === "LOST" ? "r" : "o");
if (cls !== "o") {
if (cls === runType) run++; else { runType = cls; run = 1; }
if (cls === "g") { nW++; if (run > maxW) maxW = run; } else { nL++; if (run > maxL) maxL = run; }
}
dots += '<i class="atDot ' + cls + (hot[ix] ? ' hot' : '') + '" title="' + hm(r.t / 1000) + ' ' + _esc(getPairDisplayName(r.sym)) + (cls === "o" ? ' OPEN' : ' ' + money(r.profit)) + '"></i>';
});
var spanTxt = arr.length ? hm(arr[0].t / 1000) + ' -> LIVE ' + hm(Date.now() / 1000) : '-';
var runTxt = run ? (runType === "g" ? 'GREEN ' : 'RED ') + run : '-';
var runColor = runType === "g" ? "var(--sig-up)" : "var(--sig-dn)";
return '<div class="atpStats"><span style="color:var(--sig-up)">GREEN ' + nW + '</span><span style="color:var(--sig-dn)">RED ' + nL + '</span><span style="color:var(--sig-up)">MAX GREEN ' + maxW + '</span><span style="color:var(--sig-dn)">MAX RED ' + maxL + '</span><span style="color:' + runColor + '">NOW ' + runTxt + '</span></div>' +
'<div class="atpDots">' + dots + '</div>' + streakHtml(arr) +
'<div class="atpTotal">' + spanTxt + '</div>';
}
function pairDotsHtml(list) {
var by = {}, order = [], out = "";
function modeOf(h) {
var k, bl = 0, bc = 0;
for (k in h) { if (h[k] > bc || (h[k] === bc && +k < bl)) { bc = h[k]; bl = +k; } }
return bc ? bl + " (" + bc + "x)" : "-";
}
function histOf(h) {
var ks = Object.keys(h).map(Number).sort(function (a, b) { return a - b; });
return ks.length ? ks.map(function (k) { return k + "\u00D7" + h[k]; }).join("  ") : "-";
}
(list || []).forEach(function (r) {
if (r.status !== "WON" && r.status !== "LOST") return;
var k = String(r.sym || "-");
if (!by[k]) by[k] = [];
by[k].push(r);
});
(window._drvPairs || []).forEach(function (p) { if (by[p]) order.push(p); });
Object.keys(by).forEach(function (p) { if (order.indexOf(p) < 0) order.push(p); });
if (!order.length) return '<div class="atpPB"><div class="atpSub">NO COMPLETED TRADES</div></div>';
order.forEach(function (p) {
var arr = by[p].slice().sort(function (a, b) { return a.t - b.t; });
var runs = [], nW = 0, nL = 0, mx = { g: 0, r: 0 }, hist = { g: {}, r: {} }, dots = "", ix = 0, last;
arr.forEach(function (r) {
var c = r.status === "WON" ? "g" : "r";
if (c === "g") nW++; else nL++;
if (runs.length && runs[runs.length - 1].c === c) runs[runs.length - 1].n++; else runs.push({ c: c, n: 1 });
});
runs.forEach(function (q) {
var z, r;
if (q.n > mx[q.c]) mx[q.c] = q.n;
hist[q.c][q.n] = (hist[q.c][q.n] || 0) + 1;
for (z = 0; z < q.n; z++, ix++) {
r = arr[ix];
dots += '<i class="atDot ' + q.c + (q.n >= 3 ? ' hot' : '') + '" title="' + hm(r.t / 1000) + ' ' + money(r.profit) + ' | ' + (q.c === "g" ? 'GREEN' : 'RED') + ' ' + (z + 1) + '/' + q.n + '"></i>';
}
});
last = runs[runs.length - 1];
out += '<div class="atpPBk"><div class="atpPBh"><b>' + _esc(getPairDisplayName(p)) + '</b><span>' + arr.length + ' TRADES | ' + runs.length + ' STREAKS</span><span><span style="color:var(--sig-up)">G ' + nW + '</span> <span style="color:var(--sig-dn)">R ' + nL + '</span> ' + Math.round(100 * nW / arr.length) + '% WIN</span></div>' +
'<div class="atpPBd">' + dots + '</div>' +
'<div class="atpPBs"><span style="color:var(--sig-up)">MAX G ' + mx.g + '</span><span style="color:var(--sig-dn)">MAX R ' + mx.r + '</span><span style="color:' + (last.c === "g" ? "var(--sig-up)" : "var(--sig-dn)") + '">NOW ' + (last.c === "g" ? "G " : "R ") + last.n + '</span><span style="color:var(--sig-up)">COMMON G ' + modeOf(hist.g) + '</span><span style="color:var(--sig-dn)">COMMON R ' + modeOf(hist.r) + '</span></div>' +
'<div class="atpPBs"><span style="color:var(--sig-up)">G RUNS ' + histOf(hist.g) + '</span></div>' +
'<div class="atpPBs"><span style="color:var(--sig-dn)">R RUNS ' + histOf(hist.r) + '</span></div></div>';
});
return '<div class="atpPB"><div class="atpSub">PER PAIR | 1 DOT = 1 COMPLETED TRADE, OLDEST FIRST | RINGED = 3+ IN A ROW | RUNS = LENGTH\u00D7COUNT</div>' + out + '</div>';
}
function renderDay() {
var box = document.getElementById("atDay");
if (!box || box.style.display !== "flex") return;
var day0 = Math.floor(Date.now() / 86400000) * 86400;
var won = [], lost = [], open = 0, total = 0, seq = [];
st.trades.forEach(function (r) {
if (r.t < day0 * 1000) return;
if (r.status === "OPEN") open++;
if (r.status === "WON" || r.status === "LOST" || r.status === "OPEN") seq.push(r);
if (r.status !== "WON" && r.status !== "LOST") return;
total += r.profit;
(r.status === "WON" ? won : lost).push(r);
});
var totalColor = total < 0 ? "var(--sig-dn)" : (total > 0 ? "var(--sig-up)" : "#FFFFFF");
var html = '<div class="atpHead"><span>DAY ' + hm(day0) + ' - ' + hm(day0 + 86400) + (open ? ' | OPEN ' + open : '') + '</span>' +
'<span><button type="button" class="atpNav wide" data-dots="1" title="Toggle red/green dots in sequence">' + (st.dots ? 'LIST' : 'DOTS') + '</button> <button type="button" class="atpNav" data-close="1" title="Close">\u2715</button></span></div>' +
(st.dots ? pairDotsHtml(seq) : '<div class="atpCols">' + col("WIN", won, "var(--sig-up)") + col("LOSS", lost, "var(--sig-dn)") + '</div>') +
'<div class="atpTotal" style="color:' + totalColor + '">TOTAL ' + money(total) + ' $</div>';
if (box._h === html) return;
var tops = Array.prototype.map.call(box.querySelectorAll(".atpCol, .atpDots, .atpStreak, .atpPB"), function (c) { return c.scrollTop; });
box._h = html;
box.innerHTML = html;
Array.prototype.forEach.call(box.querySelectorAll(".atpCol, .atpDots, .atpStreak, .atpPB"), function (c, i) { c.scrollTop = tops[i] || 0; });
}
window._atDayPnl = function () {
var from = Math.floor(Date.now() / 86400000) * 86400000, sum = 0;
st.trades.forEach(function (r) {
if (r.t >= from && (r.status === "WON" || r.status === "LOST")) sum += r.profit;
});
return Math.round(sum * 100) / 100;
};
window._atDayToggle = function () {
var box = document.getElementById("atDay");
if (!box) {
var host = document.getElementById("main-container");
if (!host) return;
box = document.createElement("div");
box.id = "atDay";
box.addEventListener("click", function (ev) {
var tg = ev.target && ev.target.closest ? ev.target.closest("button") : null;
if (!tg) return;
if (tg.getAttribute("data-close")) { box.style.display = "none"; return; }
if (tg.getAttribute("data-dots")) { st.dots = !st.dots; renderDay(); }
});
host.appendChild(box);
}
box.style.display = box.style.display === "flex" ? "none" : "flex";
renderDay();
};
function renderLive() {
var box = document.getElementById("atLive");
if (!box) {
var host = document.getElementById("canvas-viewport");
if (!host) return;
box = document.createElement("div");
box.id = "atLive";
host.appendChild(box);
}
var now = Math.floor(Date.now() / 1000);
var html = st.trades.filter(function (r) { return r.status === "OPEN" && r.exp && now < r.exp + 30; }).map(function (r) {
var left = r.exp - now, has = typeof r.live === "number" && isFinite(r.live);
var color = !has ? "var(--warn)" : (r.live > 0 ? "var(--sig-up)" : "var(--sig-dn)");
var side = r.type === "CALL" ? "\u25B2 BUY" : (r.type === "PUT" ? "\u25BC SELL" : _esc(r.type));
return '<div class="atlRow" style="border-color:' + color + '"><span>' + side + '</span><span>' + _esc(getPairDisplayName(r.sym)) + '</span><span>' + r.amt.toFixed(2) + ' $</span><span>' + (left > 0 ? left + 's' : 'SETTLE') + '</span><span style="color:' + color + '">' + (has ? money(r.live) : '...') + '</span></div>';
}).join("");
if (box._h !== html) { box._h = html; box.innerHTML = html; }
}
function renderPanel() {
renderLive();
renderDay();
var box = document.getElementById("atPanel");
if (!box) return;
var now = Math.floor(Date.now() / 1000), day = Math.floor(now / 86400), cur = +sessKey(now).split("|")[1];
var sess = (st.pick && st.pickDay === day && st.pick < cur) ? st.pick : cur, key = day + "|" + sess;
var bounds = _ssBounds(sess), day0 = day * 86400;
box._sess = sess;
box._cur = cur;
box._day = day;
var won = [], lost = [], open = 0, total = 0, seq = [];
st.trades.forEach(function (r) {
if (sessKey(Math.floor(r.t / 1000)) !== key) return;
if (r.status === "OPEN") open++;
if (r.status === "WON" || r.status === "LOST") seq.push(r);
if (r.status !== "WON" && r.status !== "LOST") return;
total += r.profit;
(r.status === "WON" ? won : lost).push(r);
});
var totalColor = total < 0 ? "var(--sig-dn)" : (total > 0 ? "var(--sig-up)" : "#FFFFFF");
var html = '<div class="atpHead"><button type="button" class="atpNav" data-nav="-1" title="Previous Session"' + (sess <= 1 ? ' disabled' : '') + '>\u25C0\uFE0E</button>' +
'<span>S' + sess + ' ' + hm(day0 + bounds.a) + ' - ' + hm(day0 + bounds.b - 1) + (open ? ' | OPEN ' + open : '') + '</span>' +
'<span><button type="button" class="atpNav wide" data-sdots="1" title="Toggle per-pair red/green dots for this session">' + (st.sdots ? 'LIST' : 'DOTS') + '</button> <button type="button" class="atpNav" data-nav="1" title="Next Session"' + (sess >= cur ? ' disabled' : '') + '>\u25B6\uFE0E</button></span></div>' +
(st.sdots ? pairDotsHtml(seq) : '<div class="atpCols">' + col("WIN", won, "var(--sig-up)") + col("LOSS", lost, "var(--sig-dn)") + '</div>') +
'<div class="atpTotal" style="color:' + totalColor + '">TOTAL ' + money(total) + ' $</div>';
if (box._h !== html) {
var pt = Array.prototype.map.call(box.querySelectorAll(".atpCol, .atpPB"), function (c) { return c.scrollTop; });
box._h = html;
box.innerHTML = html;
Array.prototype.forEach.call(box.querySelectorAll(".atpCol, .atpPB"), function (c, i) { c.scrollTop = pt[i] || 0; });
}
}
setInterval(renderPanel, 1000);
var navBox = document.getElementById("atPanel");
if (navBox) navBox.addEventListener("click", function (ev) {
var sd = ev.target && ev.target.closest ? ev.target.closest("button[data-sdots]") : null;
if (sd) { st.sdots = !st.sdots; renderPanel(); return; }
var b = ev.target && ev.target.closest ? ev.target.closest("button[data-nav]") : null;
if (!b || b.disabled) return;
var next = Math.max(1, Math.min(navBox._cur, navBox._sess + Number(b.getAttribute("data-nav"))));
st.pick = next < navBox._cur ? next : 0;
st.pickDay = navBox._day;
renderPanel();
});
function merge(x) {
if (!x || !x.contract_id) return;
var r = st.trades.filter(function (q) { return q.id !== null && String(q.id) === String(x.contract_id); })[0];
if (!r) {
var code = String(x.shortcode || ""), span = /_(\d{10})F?_(\d{10})F?_/.exec(code), sm = /1HZ\d+V|R_\d+/.exec(code);
r = {
id: x.contract_id,
t: x.purchase_time * 1000,
sym: x.underlying_symbol || (sm ? sm[0] : "-"),
type: x.contract_type || code.split("_")[0],
amt: +x.buy_price || 0,
dur: span ? span[2] - span[1] : Math.max(0, (x.sell_time || x.purchase_time) - x.purchase_time)
};
st.trades.push(r);
}
r.profit = Math.round(((+x.sell_price || 0) - (+x.buy_price || 0)) * 100) / 100;
r.status = r.profit > 0 ? "WON" : "LOST";
}
function history(offset) {
var skip = offset || 0, from = Math.floor(Date.now() / 86400000) * 86400;
if (!st.ws || !st.ready) return;
send({ profit_table: 1, description: 1, sort: "DESC", limit: 500, offset: skip, date_from: String(from) }, function (m) {
if (m.error || !m.profit_table) {
try { console.warn("HISTORY", m.error && m.error.message); } catch (e) {}
return;
}
var list = m.profit_table.transactions || [];
st.trades = st.trades.filter(function (q) { return q.status === "OPEN" || q.t >= from * 1000; });
list.forEach(merge);
st.trades.sort(function (a, b) { return b.t - a.t; });
refresh();
if (list.length === 500) history(skip + 500);
});
}
setInterval(function () { history(); }, 60000);
function track(c) {
var hit = st.trades.filter(function (q) { return q.id !== null && String(q.id) === String(c.contract_id); })[0];
var over = !!(c.is_sold || c.is_expired || c.status === "won" || c.status === "lost");
if (!hit && !over && c.underlying_symbol) {
var born = +c.purchase_time || +c.date_start || Math.floor(Date.now() / 1000);
hit = { id: c.contract_id, t: born * 1000, sym: c.underlying_symbol, type: c.contract_type, amt: +c.buy_price || 0, dur: Math.max(0, (+c.date_expiry || born) - born), status: "OPEN", profit: null };
st.trades.unshift(hit);
}
if (hit && hit.status === "OPEN") {
if (+c.date_expiry) hit.exp = +c.date_expiry;
if (c.profit !== undefined && c.profit !== null) hit.live = +c.profit;
}
if (c.is_sold || c.status === "won" || c.status === "lost") {
clearTimeout(st.ht);
st.ht = setTimeout(function () { history(); }, 2000);
}
st.trades.forEach(function (r) {
if (r.id === null || String(r.id) !== String(c.contract_id) || r.profit !== null) return;
if (!(c.is_sold || c.status === "won" || c.status === "lost")) return;
r.profit = +c.profit || 0;
r.status = r.profit > 0 ? "WON" : "LOST";
});
renderPanel();
}
window._atAmt = function () { return STAKE; };
window._atSetAmt = function (v) {
var n = Math.round(Number(v) * 100) / 100;
if (!isFinite(n) || n < MIN_AMT) return false;
STAKE = n;
try { localStorage.setItem(AMT_KEY, String(n)); } catch (e) {}
return true;
};
function flash(t) {
st.lbl = t; refresh();
setTimeout(function () { if (st.lbl === t) { st.lbl = ""; refresh(); } }, 3000);
}
function rollDay() {
var d = new Date().toISOString().slice(0, 10);
if (st.day !== d) { st.day = d; st.pnl = 0; st.on = true; }
}
function send(o, cb) {
if (!st.ws || st.ws.readyState !== 1) return false;
o.req_id = st.rid++;
if (cb) st.cb[o.req_id] = cb;
st.ws.send(JSON.stringify(o));
return true;
}
function flushQ(ok) {
var q = st.q;
st.q = [];
q.forEach(function (f) { f(ok); });
}
function onPoc(c) {
if (!c || !c.contract_id) return;
track(c);
if (!(c.is_sold || c.is_expired || c.status === "won" || c.status === "lost")) { st.c[c.contract_id] = 1; return; }
if (!st.c[c.contract_id]) return;
delete st.c[c.contract_id];
st.pnl += +c.profit || 0;
if (st.on && st.pnl <= -MAX_LOSS) { st.on = false; flash("LIMIT"); return; }
refresh();
}
function connect() {
if (st.ws || st.conn || !st.token) return;
st.conn = true;
var hd = { "Deriv-App-ID": APP_ID, "Authorization": "Bearer " + st.token };
fetch(BASE + "/trading/v1/options/accounts", { headers: hd }).then(function (r) { return r.json(); }).then(function (j) {
var a = (j.data || []).filter(function (q) { return q.account_type === "demo"; })[0];
if (!a) throw new Error("no demo account");
return fetch(BASE + "/trading/v1/options/accounts/" + a.account_id + "/otp", { method: "POST", headers: hd });
}).then(function (r) { return r.json(); }).then(function (j) {
st.conn = false;
openWs(j.data.url);
}).catch(function () {
st.conn = false;
flushQ(false);
flash("AUTH");
if (st.on) setTimeout(connect, 5000);
});
}
function openWs(url) {
var w = new WebSocket(url);
st.ws = w;
st.ready = false;
w.onopen = function () {
st.ready = true;
send({ balance: 1, subscribe: 1 });
send({ proposal_open_contract: 1, subscribe: 1 });
st.trades.forEach(function (r) { if (r.status === "OPEN" && r.id !== null) send({ proposal_open_contract: 1, contract_id: r.id }); });
history();
flushQ(true);
refresh();
};
w.onmessage = function (ev) {
var m, f;
try { m = JSON.parse(ev.data); } catch (e) { return; }
if (m.msg_type === "proposal_open_contract") onPoc(m.proposal_open_contract);
if (m.balance && m.balance.balance !== undefined) {
st.bal = +m.balance.balance;
if (m.balance.currency) st.cur = m.balance.currency;
refresh();
}
f = m.req_id ? st.cb[m.req_id] : null;
if (f) { delete st.cb[m.req_id]; f(m); }
};
w.onclose = function () {
if (st.ws === w) { st.ws = null; st.ready = false; st.bal = null; }
flushQ(false);
if (st.on && st.token) setTimeout(connect, 3000);
};
}
function ready(cb) {
if (st.ws && st.ready) { cb(true); return; }
st.q.push(cb);
connect();
setTimeout(function () {
var i = st.q.indexOf(cb);
if (i >= 0) { st.q.splice(i, 1); cb(false); }
}, 8000);
}
window._atTrade = function (x) {
if (st.busy || !x) return;
rollDay();
if (!st.on) return;
if (st.pnl <= -MAX_LOSS) { st.on = false; flash("LIMIT"); return; }
if (Object.keys(st.c).length) return;
var sym = String(x.pair), type = _isBuyDir(x) ? "CALL" : "PUT";
if (!/^1HZ(10|15|25|30|50|75|90|100)V$/.test(sym)) return;
st.busy = true;
setTimeout(function () { st.busy = false; }, 10000);
ready(function (ok) {
var lf = _sigBoxLeft(x), dur = lf === null ? 0 : Math.floor(lf);
if (!ok || !st.on || dur < MIN_DUR) { st.busy = false; return; }
var amt = STAKE, rec = { id: null, t: Date.now(), sym: sym, type: type, amt: amt, dur: dur, status: "OPEN", profit: null };
var sent = send({
buy: "1", price: amt * 2,
parameters: { amount: amt, basis: "stake", contract_type: type, currency: st.cur, duration: dur, duration_unit: "s", underlying_symbol: sym }
}, function (m) {
st.busy = false;
if (m.error || !m.buy) {
try { console.warn("AUTO BUY", m.error && m.error.message); } catch (e) {}
rec.status = "ERR";
st.trades.unshift(rec);
flash("ERR");
return;
}
rec.id = m.buy.contract_id;
rec.exp = Math.floor(Date.now() / 1000) + dur;
st.trades = st.trades.filter(function (q) { return String(q.id) !== String(rec.id); });
st.trades.unshift(rec);
st.c[m.buy.contract_id] = 1;
setTimeout(function () { delete st.c[m.buy.contract_id]; }, (dur + 30) * 1000);
send({ proposal_open_contract: 1, contract_id: m.buy.contract_id, subscribe: 1 });
refresh();
});
if (!sent) st.busy = false;
});
};
window._atBal = function () {
if (st.lbl) return st.lbl;
if (st.bal === null || !isFinite(st.bal)) return st.token ? "..." : "BAL";
return (st.cur === "USD" ? "$" : "") + st.bal.toFixed(2);
};
window._atBalClick = function () {
if (!st.token) {
var t = window.prompt("Deriv API token");
if (!t || !t.trim()) return;
st.token = t.trim();
connect();
refresh();
return;
}
if (st.ws && st.ready) send({ balance: 1 });
else connect();
};
setInterval(function () { if (st.ws && st.ready) send({ ping: 1 }); }, 30000);
window._atTrade = function () {};
window._atBalClick = function () {};
window._atSetAmt = function (v) {
var n = Math.round(Number(v) * 100) / 100;
if (!isFinite(n) || n < MIN_AMT) return false;
srvControl({ action: "set_amount", amount: n }).then(function (res) {
if (res && res.ok) STAKE = n; else if (window._ucFlashErr) window._ucFlashErr("amt");
poll();
});
STAKE = n;
return true;
};
function poll() {
fetch("/trade", { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (j) {
st.trades = j.trades; st.bal = j.bal; st.cur = j.cur; st.lbl = j.label; STAKE = j.stake;
refresh();
}).catch(function () {});
}
setInterval(poll, 1000);
})();
window.onload = async function () {
bootLog("Connecting to server: " + TICK_SERVER);
var ok = await pollState();
bootLog(ok ? ("Connected — Feed: " + srvState.feedState + " | Pairs: " + ALL_PAIRS.length) : "Server waking up (retrying...)");
syncActiveChartPairs();
setInterval(pollState, 1000);
setInterval(syncActiveChartPairs, 1000);
setTimeout(function () {
var o = document.getElementById("bootOverlay");
if (o) o.style.display = "none";
}, ok ? 350 : 1800);
};
