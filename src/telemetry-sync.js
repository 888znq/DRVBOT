"use strict";
// Non-blocking real-time telemetry pusher + 15s Tier-1 command poller for DEV_HUB.
const { nowSec, ssDefSel, startedAtIso } = require("./constants");

function toIst(ms) {
  const d = new Date((ms || Date.now()) + 19800000);
  return d.toISOString().replace("T", " ").slice(0, 19) + " IST";
}

function calcDrawdown(list) {
  let peak = 0, cur = 0, maxDd = 0;
  for (const x of list) {
    cur += Number(x.profit) || 0;
    if (cur > peak) peak = cur;
    const dd = peak - cur;
    if (dd > maxDd) maxDd = dd;
  }
  return { cumPnl: Math.round(cur * 100) / 100, maxDd: Math.round(maxDd * 100) / 100 };
}

function createTelemetrySync({ store, liveFeed, settings, trader, log }) {
  const WEBHOOK = String(process.env.TELEMETRY_WEBHOOK_URL || "").trim();
  const sentIds = new Set();
  let lastRolloverDay = store.activeDayEpoch;
  let cachedDaySummary = null;
  let polling = false;
  let pushTimer = null;

  function buildSnapshot(eventName) {
    const v = trader.view();
    const cfg = settings.getValues();
    const syncNow = nowSec();
    const sessNum = ssDefSel(syncNow, cfg.ssMin);
    const sessions = v.sessions || { wins: 0, losses: 0, total: 0, list: [] };
    const curSess = (sessions.list || []).find(s => s.active) || { wins: 0, losses: 0, pnl: 0, count: 0 };

    const settledReal = (v.trades || [])
      .filter(t => t.status === "WON" || t.status === "LOST")
      .sort((a, b) => a.t - b.t);

    const span = (Number(cfg.ssMin) || 1440) * 60;
    const d0 = store.activeDayEpoch;
    const curSessTrades = settledReal.filter(t => {
      const sec = Math.floor(t.t / 1000);
      return Math.max(1, Math.floor((sec - d0) / span) + 1) === sessNum;
    });

    const dayDd = calcDrawdown(settledReal);
    const sessDd = calcDrawdown(curSessTrades);
    const sessTotal = (curSess.wins || 0) + (curSess.losses || 0);
    const sessWr = sessTotal > 0 ? Math.round((curSess.wins / sessTotal) * 10000) / 100 : 0;

    const state = {
      boot_id: store.SERVER_BOOT_ID,
      last_sync_ist: toIst(Date.now()),
      last_event: eventName || "HEARTBEAT",
      ws_connected: String(!!liveFeed.wsConnected),
      uptime_sec: Math.floor(process.uptime()),
      settings_version: settings.getVersion(),
      balance: v.bal != null ? v.bal : "",
      currency: v.cur || "USD",
      step_now: v.mg ? v.mg.step : 0,
      virtual_pending_count: (v.mg && Array.isArray(v.mg.virtual)) ? v.mg.virtual.length : 0,
      active_session_num: sessNum,
      session_wins: curSess.wins || 0,
      session_losses: curSess.losses || 0,
      session_win_rate_pct: sessWr,
      session_pnl: curSess.pnl || 0,
      session_max_drawdown: sessDd.maxDd,
      day_wins: sessions.wins || 0,
      day_losses: sessions.losses || 0,
      day_pnl: sessions.total || 0,
      day_max_drawdown: dayDd.maxDd,
      minC: cfg.minC,
      maxC: cfg.maxC,
      scanInt: cfg.scanInt,
      ssMin: cfg.ssMin,
      r0Only: String(!!cfg.r0Only),
      autoTrade: String(!!cfg.autoTrade),
      stake: cfg.stake,
      mgMult: cfg.mgMult,
      mgWait: cfg.mgWait,
      mgSteps: cfg.mgSteps,
      mgPayout: cfg.mgPayout,
      pairs_count: Array.isArray(cfg.pairs) ? cfg.pairs.length : 0,
      pairs_json: JSON.stringify(cfg.pairs || [])
    };

    const trades = [];
    let runDay = 0, peakDay = 0, grossProfit = 0, grossLoss = 0;
    for (const tr of settledReal) {
      const p = Number(tr.profit) || 0;
      if (p > 0) grossProfit += p;
      if (p < 0) grossLoss += p;
      runDay += p;
      if (runDay > peakDay) peakDay = runDay;
      const cid = String(tr.id);
      if (sentIds.has(cid)) continue;
      trades.push({
        contract_id: cid,
        timestamp_utc: new Date(tr.t).toISOString(),
        timestamp_ist: toIst(tr.t),
        day_epoch: d0,
        session_num: Math.max(1, Math.floor((Math.floor(tr.t / 1000) - d0) / span) + 1),
        pair: tr.sym,
        direction: tr.type,
        signal_type: "",
        signal_col: "",
        cycle_c: cfg.minC,
        row_r: "",
        stake: tr.amt,
        mg_step: tr.sn || 0,
        record_kind: "REAL",
        outcome: tr.status,
        profit: tr.profit,
        cum_session_pnl: sessDd.cumPnl,
        session_drawdown: sessDd.maxDd,
        cum_day_pnl: Math.round(runDay * 100) / 100,
        day_drawdown: Math.round((peakDay - runDay) * 100) / 100,
        balance_after: v.bal != null ? v.bal : "",
        settings_ver: settings.getVersion()
      });
    }

    for (const sk of (v.skips || [])) {
      const vid = "VIRT_" + sk.t + "_" + sk.sym;
      if (sentIds.has(vid)) continue;
      trades.push({
        contract_id: vid,
        timestamp_utc: new Date(sk.t).toISOString(),
        timestamp_ist: toIst(sk.t),
        day_epoch: d0,
        session_num: Math.max(1, Math.floor((Math.floor(sk.t / 1000) - d0) / span) + 1),
        pair: sk.sym,
        direction: "SKIP",
        signal_type: "",
        signal_col: "",
        cycle_c: cfg.minC,
        row_r: "",
        stake: 0,
        mg_step: sk.n || 0,
        record_kind: "VIRTUAL",
        outcome: sk.st,
        profit: 0,
        cum_session_pnl: sessDd.cumPnl,
        session_drawdown: sessDd.maxDd,
        cum_day_pnl: dayDd.cumPnl,
        day_drawdown: dayDd.maxDd,
        balance_after: v.bal != null ? v.bal : "",
        settings_ver: settings.getVersion()
      });
    }

    const tot = (sessions.wins || 0) + (sessions.losses || 0);
    cachedDaySummary = {
      date_ist: toIst(d0 * 1000).slice(0, 10),
      day_epoch: d0,
      total_trades: tot,
      wins: sessions.wins || 0,
      losses: sessions.losses || 0,
      virtual_skips: (v.skips || []).length,
      win_rate_pct: tot > 0 ? Math.round((sessions.wins / tot) * 10000) / 100 : 0,
      gross_profit: Math.round(grossProfit * 100) / 100,
      gross_loss: Math.round(grossLoss * 100) / 100,
      net_pnl: sessions.total || 0,
      max_drawdown: dayDd.maxDd,
      end_balance: v.bal != null ? v.bal : "",
      sessions_count: Math.max(1, (sessions.list || []).length),
      settings_snapshot_json: cfg
    };

    return { action: "telemetry", state, trades, boot: startedAtIso };
  }

  async function postWebhook(payload) {
    if (!WEBHOOK) return { ok: false, skipped: true, reason: "TELEMETRY_WEBHOOK_URL not set" };
    try {
      const r = await fetch(WEBHOOK, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        redirect: "follow",
        signal: AbortSignal.timeout(12000)
      });
      if (r.ok && Array.isArray(payload.trades)) {
        for (const t of payload.trades) sentIds.add(String(t.contract_id));
      }
      return { ok: r.ok, status: r.status, pushed_trades: Array.isArray(payload.trades) ? payload.trades.length : 0 };
    } catch (e) {
      log("TELEMETRY_ERR", e && e.message ? e.message : String(e));
      return { ok: false, error: String(e) };
    }
  }

  function pushNow(eventName, dailyObj) {
    const snap = buildSnapshot(eventName);
    if (dailyObj) snap.daily = dailyObj;
    return postWebhook(snap);
  }

  function schedulePush(eventName) {
    if (pushTimer) return;
    pushTimer = setTimeout(() => {
      pushTimer = null;
      pushNow(eventName).catch(() => {});
    }, 600);
    if (pushTimer.unref) pushTimer.unref();
  }

  async function pollCommands() {
    if (!WEBHOOK || polling) return;
    polling = true;
    try {
      const r = await fetch(WEBHOOK + "?action=poll&repo=DRVBOT", {
        redirect: "follow",
        signal: AbortSignal.timeout(8000)
      });
      if (!r.ok) return;
      const j = await r.json();
      if (!j || !Array.isArray(j.commands) || !j.commands.length) return;

      for (const cmd of j.commands) {
        try {
          let res;
          if (cmd.type === "SET_SETTINGS") res = await settings.apply(cmd.payload || {}, { source: "reverse_queue" });
          else if (cmd.type === "RESET_SETTINGS") res = await settings.reset({ source: "reverse_queue" });
          else if (cmd.type === "SYNC_NOW") res = { ok: true, changed: { sync: "ok" } };
          else continue;

          const snap = buildSnapshot("CMD_VERIFY");
          await postWebhook({
            action: "cmd_ack",
            cmd_id: cmd.cmd_id,
            status: res.ok ? "VERIFIED" : "DECLINED_VALIDATION",
            error_code: res.ok ? "" : "SETTINGS_REJECTED",
            verified_diff: res.ok ? (res.changed || cmd.payload) : "",
            error: res.ok ? "" : (res.error || "settings.apply rejected"),
            state: snap.state
          });
        } catch (err) {
          await postWebhook({
            action: "cmd_ack",
            cmd_id: cmd.cmd_id,
            status: "ERROR",
            error_code: "TIER1_EXCEPTION",
            error: String(err && err.message ? err.message : err)
          });
        }
      }
    } catch {}
    finally { polling = false; }
  }

  function checkDailyRollover() {
    const curDay = store.activeDayEpoch;
    if (curDay !== lastRolloverDay) {
      const archived = cachedDaySummary && cachedDaySummary.day_epoch === lastRolloverDay ? cachedDaySummary : null;
      lastRolloverDay = curDay;
      sentIds.clear();
      pushNow("DAILY_ROLLOVER", archived).catch(() => {});
    }
  }

  function start() {
    global._DRV_ON_TRADE = () => { schedulePush("TRADE_SETTLE"); };
    global._DRV_ON_VIRTUAL = () => { schedulePush("VIRTUAL_SETTLE"); };
    settings.onChange(() => { schedulePush("SETTINGS_CHANGE"); });
    setTimeout(() => { pushNow("BOOT").catch(() => {}); }, 8000).unref();
    setInterval(() => { checkDailyRollover(); pushNow("HEARTBEAT").catch(() => {}); }, 5 * 60 * 1000).unref();
    setInterval(() => { pollCommands(); }, 15 * 1000).unref();
    log("TELEMETRY", WEBHOOK ? "enabled (DEV_HUB push + 15s Tier-1 poll)" : "standby (set TELEMETRY_WEBHOOK_URL on Render)");
  }

  return { start, pushNow, buildSnapshot };
}

module.exports = { createTelemetrySync };