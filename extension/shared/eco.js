// Shared helpers for Dimi AI: response normalising, grades, savings, equivalents, formatting, mock data.
// Works in the service worker (importScripts) and in pages / content scripts: it attaches to `self`.
(function (root) {
  "use strict";
  if (root.DimiEco && root.DimiEco.normalizeResponse) return;

  // ---------- Constants ----------
  var DEFAULTS = { apiBase: "http://127.0.0.1:8000", tolerance: 0.95, demoMode: false, modelOverride: "" };
  var BASELINE = { energyWh: 0.9, co2g: 0.4, waterMl: 3.2 }; // per prompt, used when only % are known
  var EQUIV = { phoneChargeWh: 15, ledHourWh: 10, carGPerKm: 120, glassMl: 250 };
  var PROJECTION = { users: 1000000, promptsPerDay: 15, days: 365 };

  // Task names accepted by the engine API (anything else is refused with a 422 error).
  var TASKS = ["code", "maths", "raisonnement", "redaction", "contexte_long"];
  var LENGTHS = ["Short", "Medium", "Long"]; // API spelling (the mock lowercases)
  var TASK_LABELS = {
    code: "Code", coding: "Code", programming: "Code",
    redaction: "Writing", "rédaction": "Writing", writing: "Writing",
    raisonnement: "Reasoning", reasoning: "Reasoning",
    math: "Math", maths: "Math", mathematics: "Math",
    resume: "Summary", "résumé": "Summary", summary: "Summary", summarization: "Summary", summarisation: "Summary",
    general: "General", "général": "General", other: "General",
    contexte_long: "Long context", "contexte long": "Long context", long_context: "Long context"
  };

  // Default dataset-style model list (used when GET /models is unavailable, and by the mock).
  // e: energy Wh per medium prompt, q: overall quality score.
  var MOCK_CATALOG = [
    { model: "GPT-5 (high)", e: 2.4, q: 92 },
    { model: "GPT-5 (medium)", e: 1.3, q: 90.5 },
    { model: "GPT-5 (minimal)", e: 0.45, q: 86 },
    { model: "GPT-5 mini (high)", e: 0.6, q: 88.5 },
    { model: "GPT-5 nano (high)", e: 0.22, q: 80 },
    { model: "o3", e: 2.1, q: 90 },
    { model: "GPT-4.1", e: 0.9, q: 85 },
    { model: "GPT-4.1 mini", e: 0.35, q: 82 },
    { model: "GPT-4o", e: 0.9, q: 83 },
    { model: "Claude Opus 4.1 (Thinking)", e: 3.2, q: 91 },
    { model: "Claude Sonnet 4.5 (Thinking)", e: 1.8, q: 92 },
    { model: "Claude Sonnet 4.5", e: 1.1, q: 90 },
    { model: "Claude Haiku 4.5", e: 0.4, q: 87.5 },
    { model: "Claude 3.5 Haiku", e: 0.3, q: 78 },
    { model: "Gemini 2.5 Pro", e: 1.9, q: 91 },
    { model: "Gemini 2.5 Flash (Reasoning)", e: 0.95, q: 88 },
    { model: "Gemini 2.5 Flash", e: 0.5, q: 87 },
    { model: "Gemini 2.5 Flash-Lite", e: 0.18, q: 80 }
  ];
  var DEFAULT_MODELS = MOCK_CATALOG.map(function (m) { return m.model; });

  // ---------- Small utilities ----------
  function isObj(v) { return v !== null && typeof v === "object" && !Array.isArray(v); }

  function num(v) {
    if (v === null || v === undefined || v === "" || typeof v === "boolean") return null;
    if (typeof v === "string") {
      v = parseFloat(v.replace(/−/g, "-").replace(",", ".").replace(/[^\d.+\-eE]/g, ""));
    }
    return typeof v === "number" && isFinite(v) ? v : null;
  }

  // First defined, non-null value among keys of obj.
  function pick(obj, keys) {
    if (!isObj(obj)) return undefined;
    for (var i = 0; i < keys.length; i++) {
      var v = obj[keys[i]];
      if (v !== undefined && v !== null && v !== "") return v;
    }
    return undefined;
  }

  // Percent from "62", 62, "62%", or a fraction 0.62. Positive = saving, negative = increase.
  function toPct(v) {
    var n = num(v);
    if (n === null) return null;
    // The API already sends percentages (0.4 means 0.4 %), so never multiply by 100.
    return Math.round(n * 10) / 10;
  }

  function round(n, dp) { var f = Math.pow(10, dp || 0); return Math.round(n * f) / f; }

  function normKey(s) { return String(s || "").trim().toLowerCase().replace(/[\s-]+/g, "_"); }

  function taskLabel(task) {
    var k = String(task || "").trim().toLowerCase();
    if (TASK_LABELS[k]) return TASK_LABELS[k];
    if (!k) return "General";
    return k.charAt(0).toUpperCase() + k.slice(1);
  }

  // ---------- Grades ----------
  // Grade of the current model from the energy % the best suggestion saves.
  function gradeFromSaving(pct) {
    if (pct === null || pct === undefined || !isFinite(pct)) return null;
    if (pct >= 60) return "E";
    if (pct >= 40) return "D";
    if (pct >= 20) return "C";
    if (pct >= 5) return "B";
    return "A";
  }

  function cleanGrade(g) {
    if (typeof g !== "string") return null;
    var m = g.trim().toUpperCase().match(/^[A-E]/);
    return m ? m[0] : null;
  }

  // ---------- Absolute values ----------
  // Reads per-prompt energy (Wh), CO2 (g) and water (mL) from an object, in any common key style.
  // `generic` allows bare keys "energy"/"co2"/"water" (only safe inside a dedicated abs sub-object).
  function readAbs(obj, generic) {
    if (!isObj(obj)) return null;
    var e = num(pick(obj, ["energyWh", "energy_wh", "energy_Wh", "wh", "Wh"]));
    if (e === null) { var kwh = num(pick(obj, ["energy_kwh", "energyKwh", "kwh"])); if (kwh !== null) e = kwh * 1000; }
    var c = num(pick(obj, ["co2g", "co2_g", "gco2", "co2_grams", "gCO2", "carbon_g"]));
    if (c === null) { var kg = num(pick(obj, ["co2_kg", "co2Kg"])); if (kg !== null) c = kg * 1000; }
    var w = num(pick(obj, ["waterMl", "water_ml", "water_mL", "ml"]));
    if (w === null) { var l = num(pick(obj, ["water_l", "water_liters", "water_litres", "waterL"])); if (l !== null) w = l * 1000; }
    if (generic) {
      if (e === null) e = num(obj.energy);
      if (c === null) c = num(pick(obj, ["co2", "carbon"]));
      if (w === null) w = num(obj.water);
    }
    if (e === null && c === null && w === null) return null;
    return { energyWh: e, co2g: c, waterMl: w };
  }

  function absOf(obj) {
    if (!isObj(obj)) return null;
    var sub = pick(obj, ["abs", "absolute", "impact", "per_prompt", "perPrompt", "footprint"]);
    return (isObj(sub) && readAbs(sub, true)) || readAbs(obj, false);
  }

  function scoreOf(obj) {
    return num(pick(obj, ["score", "quality_score", "qualityScore", "task_score", "taskScore", "quality"]));
  }

  // ---------- normalizeResponse ----------
  function normalizeSuggestion(s, ref) {
    if (typeof s === "string") s = { model: s };
    if (!isObj(s)) return null;
    var model = pick(s, ["model", "name", "model_name", "modelName", "id"]);
    if (!model) return null;

    var sv = pick(s, ["savings", "saving", "reductions", "delta"]);
    if (!isObj(sv)) sv = {};
    var savings = {
      energy: toPct(pick(sv, ["energy", "energy_pct", "energyPct", "energy_saving", "energy_percent", "kwh"])
        ?? pick(s, ["energy_saving", "energySaving", "energy_pct", "energy_saving_pct"])),
      co2: toPct(pick(sv, ["co2", "co2_pct", "co2Pct", "carbon_pct", "carbon", "co2_saving", "co2_percent", "gco2", "emissions"])
        ?? pick(s, ["co2_saving", "co2Saving", "co2_pct", "carbon_saving"])),
      water: toPct(pick(sv, ["water", "water_pct", "waterPct", "water_saving", "water_percent"])
        ?? pick(s, ["water_saving", "waterSaving", "water_pct"]))
    };

    var abs = absOf(s);
    // Fill missing suggestion absolutes from the reference absolutes and the % saving.
    if (ref.abs) {
      abs = abs || { energyWh: null, co2g: null, waterMl: null };
      [["energyWh", "energy"], ["co2g", "co2"], ["waterMl", "water"]].forEach(function (p) {
        if (abs[p[0]] === null && ref.abs[p[0]] !== null && savings[p[1]] !== null) {
          abs[p[0]] = ref.abs[p[0]] * (1 - savings[p[1]] / 100);
        }
      });
      if (abs.energyWh === null && abs.co2g === null && abs.waterMl === null) abs = null;
    }
    // ...and the reverse: % from absolutes when the API gives only absolutes.
    if (abs && ref.abs) {
      [["energyWh", "energy"], ["co2g", "co2"], ["waterMl", "water"]].forEach(function (p) {
        if (savings[p[1]] === null && abs[p[0]] !== null && ref.abs[p[0]]) {
          savings[p[1]] = round((1 - abs[p[0]] / ref.abs[p[0]]) * 100, 1);
        }
      });
    }

    var qr = num(pick(s, ["quality_ratio", "qualityRatio", "quality_kept", "qualityKept", "quality_retained"]));
    if (qr !== null && qr > 1.5) qr = qr / 100; // given as a percentage
    if (qr === null) {
      var sc = scoreOf(s);
      if (sc !== null && ref.score) qr = sc / ref.score;
    }
    if (qr !== null) qr = round(qr, 3);

    var conf = pick(s, ["confidence", "conf", "certainty"]) ?? pick(sv, ["confidence"]); // the API puts it in savings
    if (typeof conf === "string" && num(conf) === null) conf = conf.trim().toLowerCase();
    else { conf = num(conf); if (conf !== null && conf > 1) conf = conf / 100; }

    return {
      model: String(model),
      savings: savings,
      abs: abs,
      qualityRatio: qr,
      confidence: conf === undefined ? null : conf,
      why: String(pick(s, ["why", "reason", "explanation", "rationale"]) || ""),
      grade: cleanGrade(pick(s, ["grade", "eco_grade", "ecoGrade"])),
      company: String(pick(s, ["company", "provider", "vendor"]) || ""),
      sameCompany: typeof s.same_company === "boolean" ? s.same_company : null
    };
  }

  // Turns any /recommend response into one stable view object. Never throws.
  function normalizeResponse(raw, request) {
    request = isObj(request) ? request : {};
    if (isObj(raw) && !raw.status && isObj(raw.result || raw.data)) {
      var inner = raw.result || raw.data;
      if (raw.__mock) inner.__mock = true;
      raw = inner;
    }
    var r = isObj(raw) ? raw : {};

    // Reference (current model)
    var refRaw = pick(r, ["reference", "current", "current_model_info", "baseline"]);
    var ref = {
      model: null, abs: null, grade: null,
      score: null
    };
    if (typeof refRaw === "string") ref.model = refRaw;
    else if (isObj(refRaw)) {
      ref.model = pick(refRaw, ["model", "name", "model_name", "modelName"]) || null;
      ref.abs = absOf(refRaw);
      ref.grade = cleanGrade(pick(refRaw, ["grade", "eco_grade", "ecoGrade"]));
      ref.score = scoreOf(refRaw);
    }
    if (!ref.model) ref.model = pick(r, ["current_model", "currentModel", "model"]) ||
      request.current_model || request.currentModel || null;
    if (!ref.grade) ref.grade = cleanGrade(pick(r, ["grade", "eco_grade", "ecoGrade"]));

    var list = pick(r, ["suggestions", "recommendations", "alternatives", "options"]);
    var suggestions = (Array.isArray(list) ? list : [])
      .map(function (s) { return normalizeSuggestion(s, ref); })
      .filter(Boolean);

    // Status
    var status = normKey(r.status);
    if (status === "optimal" || status === "already_green") status = "already_optimal";
    if (!status) status = !isObj(raw) ? "error" : (suggestions.length ? "ok" : (r.detail ? "error" : "no_data"));

    // Grades: current model from best energy saving; each suggestion relative to the best one.
    var energies = suggestions.map(function (s) { return s.savings.energy; }).filter(function (v) { return v !== null; });
    var best = energies.length ? Math.max.apply(null, energies) : null;
    if (!ref.grade) {
      if (status === "already_optimal") ref.grade = "A";
      else if (best !== null) ref.grade = gradeFromSaving(Math.max(0, best));
      else if (status === "ok") ref.grade = "A";
    }
    suggestions.forEach(function (s) {
      if (s.grade || best === null || s.savings.energy === null || s.savings.energy >= 100) return;
      var rel = (1 - (1 - best / 100) / (1 - s.savings.energy / 100)) * 100;
      s.grade = gradeFromSaving(Math.max(0, rel));
    });

    var task = pick(r, ["task", "detected_task", "detectedTask", "task_type"]) || request.task || "general";
    if (isObj(task)) task = task.name || task.id || "general";
    var message = pick(r, ["message", "msg", "detail", "error"]);
    if (message && typeof message !== "string") { try { message = JSON.stringify(message); } catch (e) { message = ""; } }

    return {
      status: status,
      task: String(task),
      taskLabel: taskLabel(task),
      askConfirmTask: !!pick(r, ["ask_user_to_confirm_task", "askUserToConfirmTask", "confirm_task", "task_uncertain"]),
      length: pick(r, ["length", "answer_length", "expected_length", "output_length"]) || request.length || null,
      betterPrompt: String(pick(r, ["better_prompt", "betterPrompt", "improved_prompt"]) || ""),
      reference: { model: ref.model, abs: ref.abs, grade: ref.grade },
      suggestions: suggestions,
      lengthSaving: toPct(pick(r, ["length_saving", "lengthSaving", "brief_saving", "short_answer_saving", "shorter_answer_saving"])),
      message: message || "",
      mock: !!r.__mock
    };
  }

  // ---------- Savings, equivalents, projection ----------
  // Absolute saving for ONE prompt if the user switches to `suggestion`.
  function absoluteSaving(view, suggestion) {
    var out = { energyWh: 0, co2g: 0, waterMl: 0, estimated: false };
    if (!suggestion) return out;
    var refAbs = (view && view.reference && view.reference.abs) || null;
    var sAbs = suggestion.abs || null;
    [["energyWh", "energy"], ["co2g", "co2"], ["waterMl", "water"]].forEach(function (p) {
      var k = p[0], pct = suggestion.savings ? suggestion.savings[p[1]] : null;
      if (refAbs && refAbs[k] !== null && sAbs && sAbs[k] !== null) {
        out[k] = refAbs[k] - sAbs[k];
      } else if (pct !== null && pct !== undefined) {
        var base = refAbs && refAbs[k] !== null ? refAbs[k] : BASELINE[k];
        if (!(refAbs && refAbs[k] !== null)) out.estimated = true;
        out[k] = base * pct / 100;
      }
      out[k] = round(out[k], 4);
    });
    return out;
  }

  function equivalents(totals) {
    totals = totals || {};
    var e = num(totals.energyWh) || 0, c = num(totals.co2g) || 0, w = num(totals.waterMl) || 0;
    return {
      phoneCharges: e / EQUIV.phoneChargeWh,
      ledHours: e / EQUIV.ledHourWh,
      carKm: c / EQUIV.carGPerKm,
      glasses: w / EQUIV.glassMl
    };
  }

  // Yearly impact if 1M users saved `perPrompt` on every prompt.
  function projection(perPrompt) {
    perPrompt = perPrompt || {};
    var prompts = PROJECTION.users * PROJECTION.promptsPerDay * PROJECTION.days;
    var e = (num(perPrompt.energyWh) || 0) * prompts;
    var c = (num(perPrompt.co2g) || 0) * prompts;
    var w = (num(perPrompt.waterMl) || 0) * prompts;
    return {
      prompts: prompts,
      energyWh: e, co2g: c, waterMl: w,
      energyMWh: e / 1e6, co2Tonnes: c / 1e6, waterM3: w / 1e6,
      assumption: "Assumes 1,000,000 users × 15 prompts a day × 365 days."
    };
  }

  // Totals from the stored history. Savings come from "switch" and "brief" entries.
  function summarize(history, sinceTs) {
    var t = { energyWh: 0, co2g: 0, waterMl: 0, switches: 0, keeps: 0, briefs: 0, events: 0 };
    (Array.isArray(history) ? history : []).forEach(function (h) {
      if (!h || (sinceTs && !(h.ts >= sinceTs))) return;
      t.events++;
      if (h.kind === "switch") t.switches++;
      else if (h.kind === "keep") t.keeps++;
      else if (h.kind === "brief") t.briefs++;
      if (h.kind === "switch" || h.kind === "brief") {
        t.energyWh += Math.max(0, num(h.energyWh) || 0);
        t.co2g += Math.max(0, num(h.co2g) || 0);
        t.waterMl += Math.max(0, num(h.waterMl) || 0);
      }
    });
    t.acceptRate = t.switches + t.keeps ? t.switches / (t.switches + t.keeps) : null;
    return t;
  }

  // ---------- Formatters ----------
  function fmtNum(n) {
    var a = Math.abs(n);
    var dp = a === 0 ? 0 : a < 10 ? 2 : a < 100 ? 1 : 0;
    return n.toFixed(dp);
  }

  function scaled(v, units) { // units: [[threshold, divisor, label], ...] largest first
    var n = num(v);
    if (n === null) return "—";
    var a = Math.abs(n);
    if (a === 0) {
      for (var j = 0; j < units.length; j++) if (units[j][1] === 1) return "0 " + units[j][2];
    }
    for (var i = 0; i < units.length; i++) {
      if (a >= units[i][0] || i === units.length - 1) return fmtNum(n / units[i][1]) + " " + units[i][2];
    }
  }

  // A positive saving shows as "−62%", a negative one (an increase) as "+12%".
  function fmtPct(p) {
    var n = num(p);
    if (n === null) return "—";
    var r = Math.abs(n) < 1 && n !== 0 ? round(Math.abs(n), 1) : Math.round(Math.abs(n));
    if (r === 0) return "0%";
    return (n > 0 ? "−" : "+") + r + "%";
  }

  function fmtEnergy(wh) { return scaled(wh, [[1e6, 1e6, "MWh"], [1e3, 1e3, "kWh"], [0.01, 1, "Wh"], [0, 1e-3, "mWh"]]); }
  function fmtCo2(g) { return scaled(g, [[1e6, 1e6, "t"], [1e3, 1e3, "kg"], [0.01, 1, "g"], [0, 1e-3, "mg"]]); }
  function fmtWater(ml) { return scaled(ml, [[1e6, 1e6, "m³"], [1e3, 1e3, "L"], [0, 1, "mL"]]); }

  // ---------- Site label → dataset model ----------
  var FAMILIES = { gpt: 1, claude: 1, gemini: 1, llama: 1, mistral: 1, grok: 1, deepseek: 1, qwen: 1 };
  var EFFORT = { high: 1, medium: 1, low: 1, minimal: 1, thinking: 1, reasoning: 1 };
  var HOSTING = { vertex: 1, ai: 1, studio: 1, aug: 1, may: 1, nov: 1 }; // dataset suffixes, not part of the model name
  var TIERS = { opus: 1, sonnet: 1, haiku: 1 }; // "Claude Opus 4.5" must never match a Haiku or Sonnet
  var ALIASES = { sonnet: ["claude"], opus: ["claude"], haiku: ["claude"], flash: ["gemini"], bard: ["gemini"] };

  function tokens(s) {
    var t = String(s || "").toLowerCase()
      .replace(/chatgpt/g, "gpt")
      .replace(/([a-z]{2,})(\d)/g, "$1 $2")
      .match(/[a-z]*\d+(?:\.\d+)?[a-z]*|[a-z]+/g) || [];
    var set = {};
    t.forEach(function (w) {
      set[w] = 1;
      (ALIASES[w] || []).forEach(function (a) { set[a] = 1; });
      if (/^o\d/.test(w)) set.gpt = 1; // o3, o4 are OpenAI
    });
    return set;
  }

  function isThinking(set) { return !!(set.thinking || set.reasoning || set.high); }

  function matchScore(label, cand) {
    for (var f in FAMILIES) if (label[f] && !cand[f]) return -Infinity;
    for (var tr in TIERS) if (label[tr] && !cand[tr]) return -Infinity;
    var s = 0;
    Object.keys(label).forEach(function (t) {
      if (EFFORT[t]) return;
      var digit = /\d/.test(t);
      if (cand[t]) s += digit ? 3 : FAMILIES[t] ? 2 : 1;
      else if (digit) s -= 2;
    });
    Object.keys(cand).forEach(function (t) { if (!label[t] && !EFFORT[t] && !HOSTING[t]) s -= 0.6; });
    if (isThinking(label)) { if (isThinking(cand)) s += 1.5; }
    else {
      if (cand.medium) s += 0.4;
      if (isThinking(cand)) s -= 0.3;
      if (cand.minimal || cand.low) s -= 0.5;
    }
    return s;
  }

  // Fuzzy match of a site label ("ChatGPT 5 Thinking", "Sonnet 4.5") to the closest dataset name, or null.
  function mapSiteModel(siteLabel, datasetModels) {
    if (!siteLabel) return null;
    var models = Array.isArray(datasetModels) && datasetModels.length ? datasetModels : DEFAULT_MODELS;
    var lower = String(siteLabel).trim().toLowerCase();
    for (var i = 0; i < models.length; i++) if (String(models[i]).toLowerCase() === lower) return models[i];
    var label = tokens(siteLabel), best = null, bestScore = 2; // below 2 = no confident match
    models.forEach(function (m) {
      var sc = matchScore(label, tokens(m));
      if (sc > bestScore) { bestScore = sc; best = m; }
    });
    return best;
  }

  // Fallback when the site shows a model newer than the dataset ("GPT-5.2 Thinking", "Claude Opus 4.5",
  // "Gemini 3 Pro"): same family and tier, version ignored, newest version preferred. Null if no family.
  // Same, as a list from closest to furthest (used to retry when the closest has no score for the task).
  function closestModels(siteLabel, datasetModels) {
    if (!siteLabel) return [];
    var models = Array.isArray(datasetModels) && datasetModels.length ? datasetModels : DEFAULT_MODELS;
    var label = tokens(siteLabel), noDigits = {};
    var hasFamily = Object.keys(FAMILIES).some(function (f) { return label[f]; });
    if (!hasFamily) return [];
    Object.keys(label).forEach(function (t) { if (!/\d/.test(t)) noDigits[t] = 1; });
    function version(m) {
      var v = 0;
      Object.keys(tokens(m)).forEach(function (t) { var n = parseFloat(t); if (isFinite(n) && n > v) v = n; });
      return v;
    }
    return models
      .map(function (m) { return { m: m, sc: matchScore(noDigits, tokens(m)), v: version(m) }; })
      .filter(function (x) { return x.sc > 1; })
      .sort(function (a, b) { return Math.abs(b.sc - a.sc) > 1e-9 ? b.sc - a.sc : b.v - a.v; })
      .map(function (x) { return x.m; });
  }

  function closestModel(siteLabel, datasetModels) {
    return closestModels(siteLabel, datasetModels)[0] || null;
  }

  // Score of a site menu label ("Opus 4.5") against a dataset model ("Claude 4.1 Opus"). Above 2 = confident.
  function labelScore(siteLabel, model) {
    return matchScore(tokens(siteLabel), tokens(model));
  }

  // ---------- Providers (where a model can be used) ----------
  // site: the adapter name when Dimi runs on that site (so it can fill the prompt there).
  var PROVIDERS = {
    openai: { label: "ChatGPT", url: "https://chatgpt.com/", site: "chatgpt" },
    anthropic: { label: "Claude", url: "https://claude.ai/new", site: "claude" },
    google: { label: "Gemini", url: "https://gemini.google.com/app", site: "gemini" },
    mistral: { label: "Le Chat (Mistral)", url: "https://chat.mistral.ai/chat", site: "" },
    meta: { label: "Meta AI", url: "https://www.meta.ai/", site: "" },
    deepseek: { label: "DeepSeek", url: "https://chat.deepseek.com/", site: "" },
    xai: { label: "Grok", url: "https://grok.com/", site: "" },
    moonshot: { label: "Kimi", url: "https://www.kimi.com/", site: "" }
  };
  var COMPANY_KEYS = { openai: "openai", anthropic: "anthropic", google: "google", "mistral ai": "mistral",
    mistral: "mistral", meta: "meta", deepseek: "deepseek", xai: "xai", moonshot: "moonshot" };
  var SITE_PROVIDER = { chatgpt: "openai", claude: "anthropic", gemini: "google" };

  // Provider key ("openai", "google", ...) from the API's company, or guessed from the model name. "" if unknown.
  function providerKey(model, company) {
    var c = String(company || "").trim().toLowerCase();
    if (COMPANY_KEYS[c]) return COMPANY_KEYS[c];
    var t = tokens(model);
    if (t.gpt) return "openai";
    if (t.claude) return "anthropic";
    if (t.gemini || t.gemma) return "google";
    if (t.mistral || t.mixtral || t.magistral || t.codestral) return "mistral";
    if (t.llama) return "meta";
    if (t.deepseek) return "deepseek";
    if (t.grok) return "xai";
    if (t.kimi) return "moonshot";
    return "";
  }

  // { key, label, url, site } for a model, or null when unknown.
  function providerOf(model, company) {
    var k = providerKey(model, company);
    return k && PROVIDERS[k] ? Object.assign({ key: k }, PROVIDERS[k]) : null;
  }

  function siteProvider(siteName) { return SITE_PROVIDER[siteName] || ""; }

  // ---------- Mock /recommend ----------
  var TASK_KEYWORDS = {
    code: ["code", "function", "bug", "error", "python", "javascript", "typescript", "sql", "regex", "api", "class",
      "compile", "debug", "script", "html", "css", "java", "fonction", "programme", "stack trace", "refactor"],
    maths: ["equation", "solve", "integral", "derivative", "calculate", "math", "probability", "algebra",
      "résoudre", "resoudre", "calcul", "équation", "dérivée", "intégrale", "theorem", "matrix"],
    contexte_long: ["summarize", "summarise", "summary", "tl;dr", "tldr", "résume", "résumé", "resume", "résumer",
      "key points", "points clés", "synthèse", "condense", "this document", "ce document", "transcript", "attached"],
    redaction: ["write", "email", "e-mail", "letter", "essay", "post", "article", "rédige", "redige", "écris",
      "ecris", "lettre", "story", "poem", "cover letter", "linkedin", "tweet"],
    raisonnement: ["why", "explain", "reason", "logic", "compare", "analyse", "analyze", "pourquoi", "expliquer",
      "explique", "puzzle", "pros and cons", "should i", "trade-off"]
  };

  function guessTask(prompt) {
    var p = " " + String(prompt || "").toLowerCase() + " ";
    var best = "redaction", bestN = 0, tie = false; // no keyword: default task, flagged as unsure
    Object.keys(TASK_KEYWORDS).forEach(function (task) {
      var n = 0;
      TASK_KEYWORDS[task].forEach(function (k) { if (p.indexOf(k) >= 0) n++; });
      if (n > bestN) { best = task; bestN = n; tie = false; } else if (n && n === bestN) tie = true;
    });
    return { task: best, confident: bestN > 0 && !tie };
  }

  function guessLength(prompt) {
    var p = String(prompt || "").toLowerCase();
    if (/\b(short|brief|briefly|one line|one sentence|tl;?dr|court|brièvement|bref)\b/.test(p)) return "short";
    if (/(detailed|in detail|in depth|in-depth|step by step|comprehensive|complete guide|\blong\b|détaillé|detaille|en détail|exhaustive)/.test(p)) return "long";
    return p.length > 400 ? "long" : "medium";
  }

  function familyOf(name) {
    var t = tokens(name);
    return t.gpt ? "openai" : t.claude ? "anthropic" : t.gemini ? "google" : "other";
  }

  var TASK_STRICTNESS = { code: 0.4, maths: 0.4, raisonnement: 0.4, redaction: 0.2, contexte_long: 0 };
  var WATER_PER_WH = { openai: 3.6, anthropic: 3.2, google: 2.8, other: 3.5 };
  var CO2_PER_WH = 0.44;
  var LENGTH_FACTOR = { short: 0.6, medium: 1, long: 1.8 };

  function mockRecommend(request) {
    request = request || {};
    var prompt = String(request.prompt || "");
    var guess = guessTask(prompt);
    var task = request.task || guess.task;
    var length = String(request.length || guessLength(prompt)).toLowerCase();
    var tolerance = num(request.tolerance) || DEFAULTS.tolerance;
    var lf = LENGTH_FACTOR[length] || 1;
    var base = {
      task: task,
      ask_user_to_confirm_task: !request.task && !guess.confident,
      length: length,
      better_prompt: length === "long" ? prompt.trim() + " Please answer briefly." : "",
      length_saving: length === "long" ? 45 : length === "medium" ? 25 : null,
      __mock: true
    };

    var cur = null;
    var wanted = String(request.current_model || "").toLowerCase();
    MOCK_CATALOG.forEach(function (m) { if (m.model.toLowerCase() === wanted) cur = m; });
    if (!cur) {
      return Object.assign(base, {
        status: "unknown_model", reference: null, suggestions: [],
        message: wanted ? "Model \"" + request.current_model + "\" is not in the dataset." : "No current model given."
      });
    }

    var fam = familyOf(cur.model);
    var k = TASK_STRICTNESS[task] !== undefined ? TASK_STRICTNESS[task] : 0;
    function taskQ(m) { return m.q - (100 - m.q) * k; }
    function footprint(m) {
      var e = m.e * lf;
      return { energy_wh: round(e, 3), co2_g: round(e * CO2_PER_WH, 3), water_ml: round(e * WATER_PER_WH[familyOf(m.model)], 3) };
    }
    var refFp = footprint(cur);
    var reference = Object.assign({ model: cur.model, score: round(taskQ(cur), 1) }, refFp);

    var candidates = MOCK_CATALOG.filter(function (m) {
      return m !== cur && familyOf(m.model) === fam && m.e < cur.e && taskQ(m) >= tolerance * taskQ(cur);
    }).sort(function (a, b) { return a.e - b.e; }).slice(0, 3);

    if (!candidates.length) {
      return Object.assign(base, {
        status: "already_optimal", reference: reference, suggestions: [],
        message: cur.model + " is already the greenest model that keeps the quality you need."
      });
    }

    var label = taskLabel(task);
    var suggestions = candidates.map(function (m, i) {
      var fp = footprint(m);
      // The last of several suggestions runs in a thirstier data centre: its water use goes UP.
      var thirsty = candidates.length > 1 && i === candidates.length - 1;
      if (thirsty) fp.water_ml = round(refFp.water_ml * 1.12, 3);
      var ratio = taskQ(m) / taskQ(cur);
      var eSave = round((1 - fp.energy_wh / refFp.energy_wh) * 100, 1);
      return Object.assign({
        model: m.model,
        savings: {
          energy: eSave,
          co2: round((1 - fp.co2_g / refFp.co2_g) * 100, 1),
          water: round((1 - fp.water_ml / refFp.water_ml) * 100, 1)
        },
        quality_ratio: round(Math.min(ratio, 1), 3),
        score: round(taskQ(m), 1),
        confidence: ratio >= 0.98 ? 0.9 : ratio >= 0.95 ? 0.75 : 0.6,
        why: m.model + " keeps " + Math.round(Math.min(ratio, 1) * 100) + "% of " + cur.model + "'s quality on " +
          label.toLowerCase() + " tasks and uses " + Math.round(eSave) + "% less energy" +
          (thirsty ? ", but its data centre uses more water." : ".")
      }, fp);
    });

    return Object.assign(base, { status: "ok", reference: reference, suggestions: suggestions, message: "" });
  }

  // ---------- Export ----------
  root.DimiEco = {
    DEFAULTS: DEFAULTS,
    BASELINE: BASELINE,
    EQUIV: EQUIV,
    PROJECTION: PROJECTION,
    TASKS: TASKS,
    LENGTHS: LENGTHS,
    TASK_LABELS: TASK_LABELS,
    DEFAULT_MODELS: DEFAULT_MODELS,
    taskLabel: taskLabel,
    gradeFromSaving: gradeFromSaving,
    normalizeResponse: normalizeResponse,
    absoluteSaving: absoluteSaving,
    equivalents: equivalents,
    projection: projection,
    summarize: summarize,
    fmtPct: fmtPct,
    fmtEnergy: fmtEnergy,
    fmtCo2: fmtCo2,
    fmtWater: fmtWater,
    mapSiteModel: mapSiteModel,
    labelScore: labelScore,
    closestModel: closestModel,
    closestModels: closestModels,
    PROVIDERS: PROVIDERS,
    providerOf: providerOf,
    siteProvider: siteProvider,
    guessTask: guessTask,
    guessLength: guessLength,
    mockRecommend: mockRecommend
  };
})(typeof self !== "undefined" ? self : this);
