// Savings dashboard: reads chrome.storage.local "history" and draws KPIs, charts, projection and a table.
(function () {
  "use strict";
  var E = self.DimiEco;
  var DAY_MS = 24 * 3600 * 1000;
  var $ = function (id) { return document.getElementById(id); };
  var hasChart = typeof window.Chart === "function";
  var charts = {};

  var css = getComputedStyle(document.documentElement);
  function token(name) { return css.getPropertyValue(name).trim(); }

  // Fixed colour per task (colour follows the task, never its rank).
  // API task names first; "general" collects anything else (and old history).
  var TASK_ORDER = ["code", "redaction", "raisonnement", "maths", "contexte_long", "general"];
  var TASK_ALIAS = { coding: "code", writing: "redaction", reasoning: "raisonnement", math: "maths",
    summary: "contexte_long", resume: "contexte_long", long_context: "contexte_long" };
  function taskKey(t) {
    var k = String(t || "general").toLowerCase();
    k = TASK_ALIAS[k] || k;
    return TASK_ORDER.indexOf(k) === -1 ? "general" : k;
  }
  function taskColor(k) { return token("--dimi-chart-" + (TASK_ORDER.indexOf(k) + 1)); }

  function esc(s) {
    return String(s === null || s === undefined ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function fmtCount(n) {
    if (!isFinite(n)) return "–";
    var dp = n === 0 ? 0 : n < 10 ? 1 : 0;
    return n.toLocaleString("en-US", { maximumFractionDigits: dp, minimumFractionDigits: 0 });
  }

  function dayStart(ts) { var d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime(); }

  var SITE_LABELS = { chatgpt: "ChatGPT", claude: "Claude", gemini: "Gemini" };

  // ---------- Render ----------
  function render(data) {
    var history = Array.isArray(data.history) ? data.history : [];
    var stats = data.stats || {};
    var all = E.summarize(history);
    var week = E.summarize(history, dayStart(Date.now()) - 6 * DAY_MS);

    renderRange();
    renderKpis(all, week, stats);
    renderEquivalents(all);
    renderBar(history);
    renderDonut(history);
    renderProjection(history);
    renderTable(history);
    var hasSample = history.some(function (h) { return h && h.sample; });
    $("foot").textContent = (hasSample ? "Includes sample data. " : "") +
      "Savings are estimates from the MindShift environmental dataset. Equivalents: phone charge 15 Wh, " +
      "10 W LED for 1 h = 10 Wh, car 120 g CO₂/km, glass of water 250 mL.";
  }

  function renderRange() {
    var end = new Date(), start = new Date(Date.now() - 6 * DAY_MS);
    var opt = { month: "short", day: "numeric" };
    $("range").textContent = start.toLocaleDateString("en-US", opt) + " – " +
      end.toLocaleDateString("en-US", Object.assign({ year: "numeric" }, opt));
  }

  function renderKpis(all, week, stats) {
    $("kpi-energy").textContent = E.fmtEnergy(all.energyWh);
    $("kpi-energy-sub").textContent = "Last 7 days: " + E.fmtEnergy(week.energyWh);
    $("kpi-co2").textContent = E.fmtCo2(all.co2g);
    $("kpi-co2-sub").textContent = "Last 7 days: " + E.fmtCo2(week.co2g);
    $("kpi-water").textContent = E.fmtWater(all.waterMl);
    $("kpi-water-sub").textContent = "Last 7 days: " + E.fmtWater(week.waterMl);
    $("kpi-switches").textContent = fmtCount(all.switches);
    $("kpi-switches-sub").textContent = fmtCount(stats.analysed || 0) + " prompts analysed · " +
      fmtCount(all.briefs) + " brief answers";
    $("kpi-accept").textContent = all.acceptRate === null ? "–" : Math.round(all.acceptRate * 100) + "%";
    $("kpi-accept-sub").textContent = all.acceptRate === null
      ? "No suggestions answered yet"
      : all.switches + " switched · " + all.keeps + " kept";
  }

  function renderEquivalents(all) {
    var eq = E.equivalents(all);
    $("eq-phone").textContent = fmtCount(eq.phoneCharges);
    $("eq-car").textContent = fmtCount(eq.carKm);
    $("eq-water").textContent = fmtCount(eq.glasses);
    $("eq-led").textContent = fmtCount(eq.ledHours);
  }

  function last7Days(history) {
    var today = dayStart(Date.now());
    var days = [];
    for (var i = 6; i >= 0; i--) {
      var start = today - i * DAY_MS;
      days.push({ start: start, label: new Date(start).toLocaleDateString("en-US", { weekday: "short" }), wh: 0 });
    }
    history.forEach(function (h) {
      if (!h || (h.kind !== "switch" && h.kind !== "brief")) return;
      var idx = Math.floor((dayStart(h.ts) - days[0].start) / DAY_MS);
      if (idx >= 0 && idx < 7) days[idx].wh += Math.max(0, Number(h.energyWh) || 0);
    });
    return days;
  }

  function emptyBox(boxId, canvasId, message) {
    if (charts[canvasId]) { charts[canvasId].destroy(); delete charts[canvasId]; }
    $(boxId).innerHTML = '<div class="empty">' + esc(message) + '</div><canvas id="' + canvasId + '" hidden></canvas>';
  }

  function resetCanvas(boxId, canvasId, label) {
    if (charts[canvasId]) { charts[canvasId].destroy(); delete charts[canvasId]; }
    $(boxId).innerHTML = '<canvas id="' + canvasId + '" role="img" aria-label="' + esc(label) + '"></canvas>';
    return $(canvasId);
  }

  function renderBar(history) {
    var days = last7Days(history);
    var total = days.reduce(function (s, d) { return s + d.wh; }, 0);
    if (!total) { emptyBox("bar-box", "bar", "No savings in the last 7 days yet. Use Dimi or load sample data."); return; }

    if (!hasChart) {
      var max = Math.max.apply(null, days.map(function (d) { return d.wh; }));
      $("bar-box").innerHTML = '<div class="css-bars">' + days.map(function (d) {
        return '<div class="css-bar" title="' + esc(d.label + ": " + E.fmtEnergy(d.wh)) + '">' +
          "<span>" + esc(d.wh ? E.fmtEnergy(d.wh) : "") + "</span>" +
          '<span class="fill" style="height:' + Math.round((d.wh / max) * 80) + '%"></span>' +
          "<span>" + esc(d.label) + "</span></div>";
      }).join("") + "</div>";
      return;
    }

    var canvas = resetCanvas("bar-box", "bar", "Energy saved per day, last 7 days");
    charts.bar = new Chart(canvas, {
      type: "bar",
      data: {
        labels: days.map(function (d) { return d.label; }),
        datasets: [{
          label: "Energy saved (Wh)",
          data: days.map(function (d) { return Math.round(d.wh * 1000) / 1000; }),
          backgroundColor: token("--dimi-brand-green"),
          hoverBackgroundColor: token("--dimi-brand-green-dark"),
          borderRadius: { topLeft: 4, topRight: 4 },
          borderSkipped: "bottom",
          maxBarThickness: 36
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: { label: function (c) { return " " + E.fmtEnergy(c.parsed.y) + " saved"; } } }
        },
        scales: {
          x: { grid: { display: false }, ticks: { color: token("--dimi-text-muted"), font: { family: token("--dimi-font") } } },
          y: {
            beginAtZero: true,
            border: { display: false },
            grid: { color: token("--dimi-border") },
            ticks: { color: token("--dimi-text-muted"), font: { family: token("--dimi-font") }, callback: function (v) { return v + " Wh"; } }
          }
        }
      }
    });
  }

  function renderDonut(history) {
    var counts = {};
    history.forEach(function (h) { if (h && h.kind === "switch") { var k = taskKey(h.task); counts[k] = (counts[k] || 0) + 1; } });
    var keys = TASK_ORDER.filter(function (k) { return counts[k]; });
    var legend = $("donut-legend");
    legend.innerHTML = keys.map(function (k) {
      return '<li><span class="swatch" style="background:' + taskColor(k) + '"></span>' + esc(E.taskLabel(k)) +
        '<span class="count">' + counts[k] + "</span></li>";
    }).join("");
    if (!keys.length) { emptyBox("donut-box", "donut", "No model switches yet."); return; }

    if (!hasChart) {
      var max = Math.max.apply(null, keys.map(function (k) { return counts[k]; }));
      $("donut-box").innerHTML = '<div class="css-hbars">' + keys.map(function (k) {
        return '<div class="css-hbar"><span>' + esc(E.taskLabel(k)) + '</span><span class="track"><span style="width:' +
          Math.round((counts[k] / max) * 100) + "%;background:" + taskColor(k) + '"></span></span><span>' + counts[k] + "</span></div>";
      }).join("") + "</div>";
      return;
    }

    var canvas = resetCanvas("donut-box", "donut", "Model switches by task");
    charts.donut = new Chart(canvas, {
      type: "doughnut",
      data: {
        labels: keys.map(function (k) { return E.taskLabel(k); }),
        datasets: [{
          data: keys.map(function (k) { return counts[k]; }),
          backgroundColor: keys.map(taskColor),
          borderColor: token("--dimi-surface-white"),
          borderWidth: 2,
          hoverOffset: 4
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: "62%",
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: { label: function (c) { return " " + c.label + ": " + c.parsed + " switch" + (c.parsed === 1 ? "" : "es"); } } }
        }
      }
    });
  }

  function renderProjection(history) {
    var switches = history.filter(function (h) { return h && h.kind === "switch"; });
    if (!switches.length) {
      $("proj-energy").textContent = "–";
      $("proj-co2").textContent = "–";
      $("proj-water").textContent = "–";
      $("proj-note").textContent = "Make a model switch to see the projection. " + E.projection({}).assumption;
      return;
    }
    var avg = { energyWh: 0, co2g: 0, waterMl: 0 };
    switches.forEach(function (h) {
      avg.energyWh += Math.max(0, Number(h.energyWh) || 0);
      avg.co2g += Math.max(0, Number(h.co2g) || 0);
      avg.waterMl += Math.max(0, Number(h.waterMl) || 0);
    });
    Object.keys(avg).forEach(function (k) { avg[k] /= switches.length; });
    var p = E.projection(avg);
    $("proj-energy").textContent = fmtCount(p.energyMWh);
    $("proj-co2").textContent = fmtCount(p.co2Tonnes);
    $("proj-water").textContent = fmtCount(p.waterM3);
    $("proj-note").textContent = p.assumption + " Average saving per switch: " + E.fmtEnergy(avg.energyWh) + ", " +
      E.fmtCo2(avg.co2g) + " CO₂, " + E.fmtWater(avg.waterMl) + " of water.";
  }

  function renderTable(history) {
    var rows = history.filter(Boolean).slice(-20).reverse();
    if (!rows.length) {
      $("events").innerHTML = '<tr class="empty-row"><td colspan="5">No events yet. Use Dimi on ChatGPT, Claude or Gemini, or load sample data.</td></tr>';
      return;
    }
    $("events").innerHTML = rows.map(function (h) {
      var d = new Date(h.ts);
      var time = d.toLocaleDateString("en-US", { weekday: "short" }) + " " +
        d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false });
      var action = h.kind === "switch" ? "Switch" : h.kind === "switch_attempt" ? "Tried" : h.kind === "keep" ? "Kept" :
        h.kind === "brief" ? "Brief" : esc(h.kind);
      var swap = h.kind === "switch" || h.kind === "switch_attempt" ? esc(h.from) + " → " + esc(h.to)
        : h.kind === "keep" ? "Kept " + esc(h.from) + (h.to ? " (not " + esc(h.to) + ")" : "")
        : h.kind === "brief" ? "“Answer briefly” on " + esc(h.from)
        : esc(h.from);
      var pct = h.kind === "keep" ? null : h.energyPct;
      var pctClass = pct === null || pct === undefined ? "" : pct < 0 ? "increase" : "saving";
      return "<tr><td>" + esc(time) + "</td><td>" + esc(SITE_LABELS[h.site] || h.site || "") + "</td>" +
        '<td><span class="tag tag-' + esc(h.kind) + '">' + action + "</span></td>" +
        "<td>" + swap + "</td>" +
        '<td class="num ' + pctClass + '">' + (pct === null || pct === undefined ? "–" : esc(E.fmtPct(pct))) + "</td></tr>";
    }).join("");
  }

  // ---------- Sample data ----------
  var SAMPLE_SITES = [
    { site: "chatgpt", models: ["GPT-5 (high)", "GPT-5 (high)", "GPT-5 (medium)", "o3", "GPT-4.1"] },
    { site: "claude", models: ["Claude Opus 4.1 (Thinking)", "Claude Sonnet 4.5 (Thinking)", "Claude Sonnet 4.5"] },
    { site: "gemini", models: ["Gemini 2.5 Pro", "Gemini 2.5 Pro", "Gemini 2.5 Flash (Reasoning)"] }
  ];
  var SAMPLE_PROMPTS = [
    "Write a python function that merges two sorted lists",
    "Debug this javascript error: undefined is not a function",
    "Summarize this article about EU climate policy in key points",
    "Explain why the sky is blue to a 10 year old",
    "Solve the equation 3x + 5 = 20 and show the steps",
    "Write an email to my landlord about the broken heating",
    "Compare the pros and cons of solar and wind energy",
    "Rédige une lettre de motivation pour un stage en marketing",
    "Give me ideas for a birthday party for my sister",
    "Write a SQL query that returns the top 5 customers by revenue",
    "Calculate the probability of rolling two sixes with two dice",
    "Résume ce texte en trois phrases"
  ];
  function pickOne(list) { return list[Math.floor(Math.random() * list.length)]; }

  function makeSample(count) {
    var out = [], guard = 0, now = Date.now();
    while (out.length < count && guard++ < count * 10) {
      var s = pickOne(SAMPLE_SITES), model = pickOne(s.models), prompt = pickOne(SAMPLE_PROMPTS);
      var length = pickOne(["short", "medium", "medium", "long"]);
      var view = E.normalizeResponse(E.mockRecommend({ prompt: prompt, current_model: model, tolerance: 0.95, length: length }));
      // Spread over the last 7 calendar days, slightly more recent activity.
      var first = dayStart(now) - 6 * DAY_MS;
      var ts = first + Math.floor(Math.pow(Math.random(), 0.75) * (now - first));
      var base = { site: s.site, task: view.task, from: model, sample: true, ts: ts };
      var roll = Math.random();
      var sug = view.suggestions[0];
      if (sug && roll < 0.62) {
        var sv = E.absoluteSaving(view, sug);
        out.push(Object.assign(base, {
          kind: "switch", to: sug.model,
          energyPct: sug.savings.energy, co2Pct: sug.savings.co2, waterPct: sug.savings.water,
          energyWh: sv.energyWh, co2g: sv.co2g, waterMl: sv.waterMl, estimated: sv.estimated
        }));
      } else if (sug && roll < 0.84) {
        out.push(Object.assign(base, { kind: "keep", to: sug.model, energyPct: sug.savings.energy, co2Pct: sug.savings.co2, waterPct: sug.savings.water }));
      } else {
        var pct = view.lengthSaving || 30;
        var ref = view.reference.abs || E.BASELINE;
        out.push(Object.assign(base, {
          kind: "brief", to: model, energyPct: pct, co2Pct: pct, waterPct: pct,
          energyWh: (ref.energyWh || E.BASELINE.energyWh) * pct / 100,
          co2g: (ref.co2g || E.BASELINE.co2g) * pct / 100,
          waterMl: (ref.waterMl || E.BASELINE.waterMl) * pct / 100,
          estimated: !view.reference.abs
        }));
      }
    }
    return out;
  }

  $("sample").addEventListener("click", async function () {
    var data = await chrome.storage.local.get(["history", "stats"]);
    var real = (Array.isArray(data.history) ? data.history : []).filter(function (h) { return h && !h.sample; });
    var sample = makeSample(40);
    var history = real.concat(sample).sort(function (a, b) { return a.ts - b.ts; }).slice(-1000);
    var stats = Object.assign({ analysed: 0 }, data.stats);
    stats.analysed = Math.max(stats.analysed || 0, 0) + 64; // sample prompts that were analysed
    await chrome.storage.local.set({ history: history, stats: stats });
  });

  $("clear").addEventListener("click", async function () {
    if (!confirm("Delete all Dimi history and stats? Settings are kept.")) return;
    await chrome.storage.local.set({ history: [], stats: { analysed: 0 } });
  });

  // ---------- Init ----------
  // Equivalent icons: show the emoji instead when a PNG in assets/icons/ is missing.
  function setupEquivIcons() {
    document.querySelectorAll(".equiv-img").forEach(function (img) {
      function fail() { img.parentNode.classList.add("no-img"); }
      if (img.complete && img.naturalWidth === 0) fail();
      else img.addEventListener("error", fail);
    });
  }
  setupEquivIcons();

  async function load() {
    try {
      render(await chrome.storage.local.get(["history", "stats"]));
    } catch (e) {
      console.error("Dimi dashboard:", e);
    }
  }

  chrome.storage.onChanged.addListener(function (changes, area) {
    if (area === "local" && (changes.history || changes.stats)) load();
  });

  if (window.Chart) {
    Chart.defaults.font.family = token("--dimi-font") || "sans-serif";
    Chart.defaults.color = token("--dimi-text-muted");
  }
  load();
})();
