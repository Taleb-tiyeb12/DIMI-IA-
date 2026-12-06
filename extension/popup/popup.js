// Toolbar popup: weekly savings, settings and a link to the dashboard.
(function () {
  "use strict";
  var E = self.DimiEco;
  var WEEK_MS = 7 * 24 * 3600 * 1000;
  var $ = function (id) { return document.getElementById(id); };

  function send(msg) {
    return new Promise(function (resolve) {
      try {
        chrome.runtime.sendMessage(msg, function (res) {
          if (chrome.runtime.lastError) resolve(null); else resolve(res);
        });
      } catch (e) { resolve(null); }
    });
  }

  function plural(n, one, many) { return n + " " + (n === 1 ? one : many || one + "s"); }

  function round1(n) { return n >= 10 ? Math.round(n) : Math.round(n * 10) / 10; }

  // One readable real-world equivalent for the week's savings.
  function equivalentLine(t) {
    if (!t.energyWh && !t.co2g && !t.waterMl) return "Switch to a greener model to start saving 🌿";
    var eq = E.equivalents(t);
    if (eq.phoneCharges >= 1) return "≈ " + plural(round1(eq.phoneCharges), "phone charge");
    if (eq.glasses >= 1) return "≈ " + plural(round1(eq.glasses), "glass", "glasses") + " of water";
    var minutes = eq.ledHours * 60;
    if (minutes >= 1) return "≈ " + Math.round(minutes) + " min of a 10 W LED bulb";
    return "≈ " + Math.max(1, Math.round(eq.carKm * 1000)) + " m less driving";
  }

  // ---------- Status ----------
  async function refreshStatus() {
    var pill = $("status"), text = $("status-text");
    pill.className = "pill pill-checking";
    text.textContent = "Checking…";
    var h = await send({ type: "health" });
    var mode = h && h.mode;
    if (mode === "live") { pill.className = "pill pill-live"; text.textContent = "API online"; }
    else if (mode === "demo") { pill.className = "pill pill-demo"; text.textContent = "Demo mode"; }
    else { pill.className = "pill pill-offline"; text.textContent = "API offline · demo data"; }
  }

  // ---------- Stats ----------
  function renderStats(data) {
    var t = E.summarize(data.history, Date.now() - WEEK_MS);
    $("week-co2").textContent = E.fmtCo2(t.co2g) + " CO₂ saved";
    $("week-equiv").textContent = equivalentLine(t);
    $("week-energy").textContent = E.fmtEnergy(t.energyWh);
    $("week-water").textContent = E.fmtWater(t.waterMl);
    var analysed = (data.stats && data.stats.analysed) || 0;
    $("count-analysed").textContent = plural(analysed, "prompt") + " analysed";
    $("count-switches").textContent = plural(t.switches, "switch", "switches") + " this week" +
      (t.acceptRate !== null ? " · " + Math.round(t.acceptRate * 100) + "% accepted" : "");
  }

  // ---------- Settings ----------
  function renderSettings(s) {
    var tol = Number(s.tolerance) || E.DEFAULTS.tolerance;
    document.querySelectorAll("[data-tol]").forEach(function (b) {
      b.setAttribute("aria-checked", String(Math.abs(Number(b.dataset.tol) - tol) < 0.001));
    });
    $("demo").setAttribute("aria-checked", String(!!s.demoMode));
    if (document.activeElement !== $("api")) $("api").value = s.apiBase || E.DEFAULTS.apiBase;
    var sel = $("model");
    if (s.modelOverride && !Array.prototype.some.call(sel.options, function (o) { return o.value === s.modelOverride; })) {
      sel.add(new Option(s.modelOverride, s.modelOverride));
    }
    sel.value = s.modelOverride || "";
  }

  async function loadModels(current) {
    var res = await send({ type: "models" });
    var models = (res && res.models) || E.DEFAULT_MODELS;
    var sel = $("model");
    sel.length = 1; // keep "Auto-detect"
    models.forEach(function (m) { sel.add(new Option(m, m)); });
    if (current && models.indexOf(current) === -1) sel.add(new Option(current, current));
    sel.value = current || "";
  }

  function save(patch) { return chrome.storage.local.set(patch); }

  document.querySelectorAll("[data-tol]").forEach(function (b) {
    b.addEventListener("click", function () { save({ tolerance: Number(b.dataset.tol) }); });
  });

  $("model").addEventListener("change", function (e) { save({ modelOverride: e.target.value }); });

  $("demo").addEventListener("click", async function () {
    var on = $("demo").getAttribute("aria-checked") !== "true";
    await save({ demoMode: on });
    refreshStatus();
  });

  $("api").addEventListener("change", async function (e) {
    var v = e.target.value.trim().replace(/\/+$/, "") || E.DEFAULTS.apiBase;
    var valid = /^https?:\/\/[^\s/]+/i.test(v);
    e.target.classList.toggle("is-invalid", !valid);
    if (!valid) return;
    e.target.value = v;
    await save({ apiBase: v });
    refreshStatus();
    loadModels($("model").value);
  });

  $("dashboard").addEventListener("click", async function () {
    await send({ type: "openDashboard" });
    window.close();
  });

  // ---------- Init ----------
  async function init() {
    var keys = Object.keys(E.DEFAULTS).concat(["history", "stats"]);
    var data = await chrome.storage.local.get(keys);
    var settings = Object.assign({}, E.DEFAULTS, data);
    renderSettings(settings);
    renderStats(data);
    refreshStatus();
    loadModels(settings.modelOverride);
  }

  chrome.storage.onChanged.addListener(async function (changes, area) {
    if (area !== "local") return;
    var data = await chrome.storage.local.get(Object.keys(E.DEFAULTS).concat(["history", "stats"]));
    if (changes.history || changes.stats) renderStats(data);
    renderSettings(Object.assign({}, E.DEFAULTS, data));
  });

  init();
})();
