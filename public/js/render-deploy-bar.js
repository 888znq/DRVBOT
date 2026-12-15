(() => {
  if (document.getElementById("render-deploy-bar")) return;

  const bar = document.createElement("div");
  bar.id = "render-deploy-bar";
  bar.style.cssText = [
    "position:fixed", "bottom:0", "left:0", "right:0", "height:22px",
    "background:#000432", "color:#ffffff", "border-top:1px solid #ffffff",
    "font:11px/22px monospace", "display:flex", "align-items:center",
    "justify-content:space-between", "padding:0 8px", "z-index:999999",
    "box-sizing:border-box", "user-select:none"
  ].join(";");

  bar.innerHTML = `
    <div id="rdb-fill" style="position:absolute;top:0;left:0;bottom:0;width:0%;background:#16a34a;opacity:0.35;pointer-events:none;"></div>
    <span id="rdb-text" style="position:relative;z-index:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-right:10px;">RENDER: CHECKING...</span>
    <span style="position:relative;z-index:1;display:flex;gap:6px;align-items:center;flex-shrink:0;">
      <span id="rdb-time"></span>
      <span id="rdb-pct">0%</span>
      <button id="rdb-reload" style="display:none;background:#ffffff;color:#000432;border:none;font:bold 10px monospace;padding:1px 6px;cursor:pointer;">RELOAD</button>
      <button id="rdb-refresh" title="Check now" style="background:transparent;color:#ffffff;border:1px solid #ffffff;font:10px monospace;padding:0 4px;cursor:pointer;line-height:15px;">R</button>
      <button id="rdb-toggle" title="Collapse/Expand" style="background:transparent;color:#ffffff;border:1px solid #ffffff;font:10px monospace;padding:0 4px;cursor:pointer;line-height:15px;">_</button>
    </span>
  `;

  const mount = () => {
    if (!document.getElementById("render-deploy-bar") && document.body) {
      document.body.appendChild(bar);
    }
  };
  if (document.body) mount();
  else document.addEventListener("DOMContentLoaded", mount);

  const el = (id) => document.getElementById(id);
  let initialDeployId = null;
  let sawActive = false;
  let collapsed = false;
  let lastData = null;
  let timer = null;

  function applyCollapse() {
    if (collapsed) {
      bar.style.left = "auto";
      bar.style.width = "auto";
      bar.style.borderLeft = "1px solid #ffffff";
      if (el("rdb-text")) el("rdb-text").style.display = "none";
      if (el("rdb-toggle")) el("rdb-toggle").textContent = "+";
    } else {
      bar.style.left = "0";
      bar.style.width = "auto";
      bar.style.borderLeft = "none";
      if (el("rdb-text")) el("rdb-text").style.display = "inline";
      if (el("rdb-toggle")) el("rdb-toggle").textContent = "_";
    }
  }

  function fmtDur(ms) {
    if (!Number.isFinite(ms) || ms < 0) return "";
    const s = Math.floor(ms / 1000);
    const m = Math.floor(s / 60);
    return `${String(m).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  }

  function updateClock() {
    if (!lastData || !lastData.createdAt || !el("rdb-time")) return;
    const start = Date.parse(lastData.createdAt);
    const end = lastData.finishedAt ? Date.parse(lastData.finishedAt) : Date.now();
    el("rdb-time").textContent = fmtDur(end - start);
  }
  setInterval(updateClock, 1000);

  async function poll() {
    clearTimeout(timer);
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
        if (collapsed) { collapsed = false; applyCollapse(); }
      }

      const color = d.state === "error" ? "#dc2626" : d.state === "active" ? "#2563eb" : "#16a34a";
      if (el("rdb-fill")) {
        el("rdb-fill").style.width = `${d.pct}%`;
        el("rdb-fill").style.background = color;
      }
      if (el("rdb-text")) {
        const msg = d.message ? " - " + d.message.slice(0, 50) : "";
        el("rdb-text").textContent = `RENDER [${d.label}] ${d.commit}${msg}`;
      }
      if (el("rdb-pct")) el("rdb-pct").textContent = `${d.pct}%`;
      updateClock();

      const isNewLive = d.state === "live" && (sawActive || (initialDeployId && d.id && d.id !== initialDeployId));
      if (el("rdb-reload")) {
        el("rdb-reload").style.display = isNewLive ? "inline-block" : "none";
        el("rdb-reload").onclick = () => location.reload();
      }
    } catch (e) {
      if (sawActive) {
        // Brief disconnect is normal during Render container cutover
        nextMs = 2500;
        if (el("rdb-fill")) { el("rdb-fill").style.width = "95%"; el("rdb-fill").style.background = "#2563eb"; }
        if (el("rdb-text")) el("rdb-text").textContent = "RENDER [SWITCHING CONTAINER...]";
        if (el("rdb-pct")) el("rdb-pct").textContent = "95%";
      } else {
        if (el("rdb-text")) el("rdb-text").textContent = `RENDER [ERR] ${e.message}`;
      }
    }
    timer = setTimeout(poll, nextMs);
  }

  const bindButtons = () => {
    if (el("rdb-refresh")) el("rdb-refresh").onclick = () => poll();
    if (el("rdb-toggle")) el("rdb-toggle").onclick = () => { collapsed = !collapsed; applyCollapse(); };
  };
  if (document.body) bindButtons();
  else document.addEventListener("DOMContentLoaded", bindButtons);

  poll();
})();