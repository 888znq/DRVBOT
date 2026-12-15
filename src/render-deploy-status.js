"use strict";
// Zero-dependency Render deploy status endpoint (Node 18+ native fetch, 3s cache)
let cache = { ts: 0, payload: null };

const STAGE_MAP = {
  created:                { pct: 10,  label: "CREATED",        state: "active" },
  queued:                 { pct: 20,  label: "QUEUED",         state: "active" },
  build_in_progress:      { pct: 55,  label: "BUILDING",       state: "active" },
  pre_deploy_in_progress: { pct: 75,  label: "PRE-DEPLOY",     state: "active" },
  update_in_progress:     { pct: 90,  label: "SWITCHING LIVE", state: "active" },
  live:                   { pct: 100, label: "LIVE",           state: "live"   },
  build_failed:           { pct: 100, label: "BUILD FAILED",   state: "error"  },
  pre_deploy_failed:      { pct: 100, label: "PRE-DEPLOY ERR", state: "error"  },
  update_failed:          { pct: 100, label: "DEPLOY FAILED",  state: "error"  },
  canceled:               { pct: 100, label: "CANCELED",       state: "error"  },
  deactivated:            { pct: 100, label: "DEACTIVATED",    state: "idle"   }
};

async function handleDeployStatus(req, res) {
  const apiKey = process.env.RENDER_API_KEY;
  const serviceId = process.env.RENDER_SERVICE_ID;
  if (!apiKey || !serviceId) {
    res.writeHead(500, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    return res.end(JSON.stringify({ error: "Missing RENDER_API_KEY or RENDER_SERVICE_ID" }));
  }

  const now = Date.now();
  if (cache.payload && (now - cache.ts) < 3000) {
    res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    return res.end(JSON.stringify({ ...cache.payload, serverTime: now }));
  }

  try {
    const r = await fetch(`https://api.render.com/v1/services/${serviceId}/deploys?limit=1`, {
      headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" }
    });
    if (!r.ok) throw new Error(`Render API HTTP ${r.status}`);
    const list = await r.json();
    const d = list && list[0] && list[0].deploy ? list[0].deploy : null;
    const status = (d && d.status) ? d.status : "unknown";
    const meta = STAGE_MAP[status] || { pct: 0, label: status.toUpperCase(), state: "idle" };

    const payload = {
      id: d ? d.id : null,
      status,
      pct: meta.pct,
      label: meta.label,
      state: meta.state,
      commit: (d && d.commit && d.commit.id) ? d.commit.id.slice(0, 7) : "-",
      message: (d && d.commit && d.commit.message) ? d.commit.message : "",
      createdAt: d ? d.createdAt : null,
      finishedAt: d ? d.finishedAt : null,
      serverTime: now
    };

    cache = { ts: now, payload };
    res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(JSON.stringify(payload));
  } catch (err) {
    res.writeHead(502, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(JSON.stringify({ error: err && err.message ? err.message : String(err) }));
  }
}

module.exports = { handleDeployStatus };