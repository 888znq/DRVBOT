(() => {
  if (document.getElementById("render-deploy-btn")) return;

  // Compact progress button designed to sit inline inside the bottom bar
  const btn = document.createElement("button");
  btn.id = "render-deploy-btn";
  btn.type = "button";
  btn.title = "Render deploy status (click for details)";
  btn.style.cssText = [
    "position:relative", "overflow:hidden", "display:inline-flex",
    "align-items:center", "gap:5px", "height:22px", "padding:0 8px",
    "margin-left:6px", "background:#000432", "color:#ffffff",
    "border:1px solid #ffffff", "border-radius:3px",
    "font:600 10px/20px monospace", "cursor:pointer",
    "flex-shrink:0", "white-space:nowrap", "vertical-align:middle",
    "box-sizing:border-box", "user-select:none"
  ].join(";");

  btn.innerHTML = `
    <span id="rdb-fill" style="position:absolute;top:0;left:0;bottom:0;width:0%;background:#16a34a;opacity:0.45;pointer-events:none;"></span>
    <span id="rdb-dot" style="position:relative;z-index:1;width:6px;height:6px;border-radius:50%;background:#94a3b8;display:inline-block;flex-shrink:0;"></span>
    <span id="rdb-btn-label" style="position:relative;z-index:1;">DEPLOY ...</span>
  `;

  // Upward details popover mounted on body so overflow:hidden never clips it
  const pop = document.createElement("div");
  pop.id = "render-deploy-pop";
  pop.style.cssText = [
    "display:none", "position:fixed", "z-index:999999",
    "min-width:270px", "max-width:360px", "background:#000432",
    "color:#ffffff", "border:1px solid #ffffff", "padding:8px 10px",
    "font:11px/1.4 monospace", "box-sizing:border-box"
  ].join(";");

  pop.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px;">
      <strong id="rdb-pop-stage">RENDER: CHECKING...</strong>
      <span style="display:flex;gap:8px;align-items:center;">
        <span id="rdb-pop-time">00:00</span>
        <button id="rdb-pop-close" type="button" style="background:transparent;color:#ffffff;border:1px solid #ffffff;font:10px monospace;padding:0 4px;cursor:pointer;line-height:14px;">X</button>
      </span>
    </div>
    <div style="height:6px;background:#1e293b;border:1px solid #475569;margin-bottom:6px;">
      <div id="rdb-pop-bar" style="height:100%;width:0%;background:#16a34a;"></div>
    </div>
    <div id="rdb-pop-commit" style="font-size:10px;opacity:0.9;word-break:break-word;margin-bottom:8px;">-</div>
    <div style="display:flex;gap:6px;justify-content:flex-end;">
      <button id="rdb-pop-check" type="button" style="background:transparent;color:#ffffff;border:1px solid #ffffff;font:10px monospace;padding:2px 7px;cursor:pointer;">CHECK NOW</button>
      <button id="rdb-pop-reload" type="button" style="display:none;background:#ffffff;color:#000432;border:1px solid #ffffff;font:bold 10px monospace;padding:2px 7px;cursor:pointer;">RELOAD UI</button>
    </div>
  `;

  const el = (id) => document.getElementById(id);
  let initialDeployId = null;
  let sawActive = false;
  let lastData = null;
  let timer = null;
  let popOpen = false;
  let mountedMode = "none";

  function isVisibleBar(node) {
    if (!node) return false;
    const cs = getComputedStyle(node);
    if (cs.display === "none" || cs.visibility === "hidden") return false;
    const r = node.getBoundingClientRect();
    return r.width >= 40 && r.height >= 16;
  }

  function findBottomBar() {
    const preferred = [document.getElementById("rangePill"), document.getElementById("atStrip")]
      .filter(isVisibleBar)
      .sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom);
    if (preferred.length) return preferred[0];

    // Fallback scan for any visible bottom control strip (excluding our own elements)
    const candidates = Array.from(document.querySelectorAll('[id*="bar" i], [id*="strip" i], [id*="pill" i], [id*="footer" i]'))
      .filter((n) => n.id !== "render-deploy-btn" && n.id !== "render-deploy-pop" && isVisibleBar(n))
      .filter((n) => {
        const r = n.getBoundingClientRect();
        return r.bottom >= window.innerHeight - 60 && r.height <= 64 && r.width >= 150;
      })
      .sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom);

    return candidates[0] || null;
  }

  function ensureMounted() {
    if (!document.body) return;
    if (!pop.isConnected) document.body.appendChild(pop);

    const target = findBottomBar();
    if (target) {
      if (btn.parentElement !== target) {
        btn.style.position = "relative";
        btn.style.bottom = "";
        btn.style.right = "";
        btn.style.zIndex = "";
        target.appendChild(btn);
      }
      mountedMode = "bar";
    } else if (!btn.isConnected || mountedMode !== "fallback") {
      // Non-overlapping corner button fallback (used on dev.html or before bar renders)
      btn.style.position = "fixed";
      btn.style.bottom = "6px";
      btn.style.right = "8px";
      btn.style.zIndex = "999999";
      document.body.appendChild(btn);
      mountedMode = "fallback";
    }
  }

  function positionPopover() {
    if (!popOpen) return;
    const r = btn.getBoundingClientRect();
    pop.style.display = "block";
    const pw = pop.offsetWidth || 280;
    const ph = pop.offsetHeight || 100;
    let left = r.right - pw;
    if (left < 8) left = 8;
    if (left + pw > window.innerWidth - 8) left = window.innerWidth - pw - 8;
    let top = r.top - ph - 6;
    if (top < 8) top = r.bottom + 6;
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
  }

  function setPopOpen(open) {
    popOpen = open;
    pop.style.display = open ? "block" : "none";
    if (open) positionPopover();
  }

  function fmtDur(ms) {
    if (!Number.isFinite(ms) || ms < 0) return "00:00";
    const s = Math.floor(ms / 1000);
    const m = Math.floor(s / 60);
    return `${String(m).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  }

  function updateClock() {
    if (!lastData || !lastData.createdAt || !el("rdb-pop-time")) return;
    const start = Date.parse(lastData.createdAt);
    const end = lastData.finishedAt ? Date.parse(lastData.finishedAt) : Date.now();
    el("rdb-pop-time").textContent = fmtDur(end - start);
  }

  function renderUI(d, isNewLive) {
    const color = d.state === "error" ? "#dc2626" : d.state === "active" ? "#2563eb" : "#16a34a";
    if (el("rdb-fill")) {
      el("rdb-fill").style.width = `${d.pct}%`;
      el("rdb-fill").style.background = color;
    }
    if (el("rdb-dot")) el("rdb-dot").style.background = color;

    if (el("rdb-btn-label")) {
      if (isNewLive) el("rdb-btn-label").textContent = "NEW LIVE - RELOAD";
      else if (d.state === "active") el("rdb-btn-label").textContent = `${d.label} ${d.pct}%`;
      else if (d.state === "error") el("rdb-btn-label").textContent = `${d.label}`;
      else el("rdb-btn-label").textContent = `LIVE ${d.commit}`;
    }

    btn.style.borderColor = isNewLive ? "#22c55e" : "#ffffff";

    if (el("rdb-pop-stage")) el("rdb-pop-stage").textContent = `RENDER [${d.label}] ${d.pct}%`;
    if (el("rdb-pop-bar")) {
      el("rdb-pop-bar").style.width = `${d.pct}%`;
      el("rdb-pop-bar").style.background = color;
    }
    if (el("rdb-pop-commit")) {
      el("rdb-pop-commit").textContent = `${d.commit}${d.message ? " - " + d.message : ""}`;
    }
    if (el("rdb-pop-reload")) {
      el("rdb-pop-reload").style.display = isNewLive ? "inline-block" : "none";
    }
    updateClock();
    if (popOpen) positionPopover();
  }

  async function poll() {
    clearTimeout(timer);
    ensureMounted();
    let nextMs = 12000;
    try {
      const res = await fetch("/api/deploy-status", { cache: "no-store" });
      const d = await res.json();
      if (!res.ok || d.error) throw new Error(d.error || `HTTP ${res.status}`);

      lastData = d;
      if (!initialDeployId && d.id) initialDeployId = d.id;
      if (d.state === "active") {
        sawActive = true;
        nextMs = 3500;
      }

      const isNewLive = d.state === "live" && (sawActive || (initialDeployId && d.id && d.id !== initialDeployId));
      renderUI(d, isNewLive);
    } catch (e) {
      if (sawActive) {
        nextMs = 2500;
        renderUI({ label: "SWITCHING", pct: 95, state: "active", commit: "...", message: "Container cutover in progress" }, false);
      } else {
        renderUI({ label: "ERR", pct: 100, state: "error", commit: "-", message: e.message }, false);
      }
    }
    timer = setTimeout(poll, nextMs);
  }

  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    const isNewLive = lastData && lastData.state === "live" && (sawActive || (initialDeployId && lastData.id && lastData.id !== initialDeployId));
    if (isNewLive && !popOpen) {
      setPopOpen(true);
      return;
    }
    setPopOpen(!popOpen);
  });

  pop.addEventListener("click", (e) => e.stopPropagation());
  document.addEventListener("click", () => { if (popOpen) setPopOpen(false); });
  window.addEventListener("resize", () => { if (popOpen) positionPopover(); });

  const init = () => {
    ensureMounted();
    if (el("rdb-pop-close")) el("rdb-pop-close").onclick = () => setPopOpen(false);
    if (el("rdb-pop-check")) el("rdb-pop-check").onclick = () => poll();
    if (el("rdb-pop-reload")) el("rdb-pop-reload").onclick = () => location.reload();
    poll();
  };

  if (document.body) init();
  else document.addEventListener("DOMContentLoaded", init);

  // Re-attach automatically if DRVBOT re-renders the bottom bar innerHTML
  setInterval(() => {
    ensureMounted();
    updateClock();
  }, 1000);
})();