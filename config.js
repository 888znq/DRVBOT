"use strict";
// All settings live here. Keep the GitHub repo PRIVATE.
const C = {
  DERIV_APP_ID: "33VdMoKptaW40mOpanwBg",
  API_TOKEN: "pat_6cddeac54082c26d64ed3c60bc47176bcbe299d1ae811641c712989075107726",
  AUTO_TRADE: "true",
  STAKE: "1",
  MAX_LOSS: "10",
  ADMIN_KEY: "b216c6bf",      // asked once when you change settings
  DEV_SECRET: "1cf98998aacb349b",     // asked once on /dev

  // Optional: paste to keep settings after restarts, e.g. https://YOUR-DB.firebasedatabase.app
  FIREBASE: "",

  // Optional: paste to keep /dev patches after redeploys
  GH_TOKEN: "",
  GH_REPO: "",          // username/repo
  GH_BRANCH: "main"
};
if (C.FIREBASE) {
  const base = C.FIREBASE.replace(/\/+$/, "");
  C.SETTINGS_FB_URL = base + "/settings.json";
  C.TRADE_FB_URL = base + "/trade.json";
}
if (!C.SETTINGS_FB_URL) C.SETTINGS_FB_URL = "https://system-data-bf026-default-rtdb.asia-southeast1.firebasedatabase.app/drvbot/settings.json";
for (const k in C) if (process.env[k] === undefined && C[k]) process.env[k] = C[k];
