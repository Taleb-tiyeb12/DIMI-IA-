// Background service worker: the only place that calls the FastAPI engine.
// Content scripts, popup and dashboard talk to it with chrome.runtime.sendMessage({ type, ... }).
importScripts("shared/eco.js", "shared/sites.js");

const E = self.DimiEco;
const S = self.DimiSites;
const API_TIMEOUT_MS = 6000;
const MODELS_TTL_MS = 5 * 60 * 1000;
const MODELS_FAIL_TTL_MS = 30 * 1000; // after a failure, don't retry /models on every prompt
const HISTORY_MAX = 1000;

// ---------- Settings & storage ----------
async function getSettings() {
  const stored = await chrome.storage.local.get(Object.keys(E.DEFAULTS));
  return { ...E.DEFAULTS, ...stored };
}

// Serialise read-modify-write updates so quick successive messages don't overwrite each other.
let writeQueue = Promise.resolve();
function updateStorage(key, fallback, fn) {
  const job = writeQueue.then(async () => {
    const cur = (await chrome.storage.local.get(key))[key];
    const next = fn(cur === undefined ? fallback : cur);
    await chrome.storage.local.set({ [key]: next });
    return next;
  });
  writeQueue = job.catch(() => {});
  return job;
}

chrome.runtime.onInstalled.addListener(async () => {
  // Only fill missing keys so an update doesn't reset the user's settings or history.
  const keys = [...Object.keys(E.DEFAULTS), "stats", "history"];
  const stored = await chrome.storage.local.get(keys);
  const missing = {};
  for (const [k, v] of Object.entries(E.DEFAULTS)) if (stored[k] === undefined) missing[k] = v;
  if (stored.stats === undefined) missing.stats = { analysed: 0 };
  if (stored.history === undefined) missing.history = [];
  if (Object.keys(missing).length) await chrome.storage.local.set(missing);
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && (changes.apiBase || changes.demoMode)) modelsCache = null;
});

// ---------- API ----------
async function api(path, options = {}) {
  const { apiBase } = await getSettings();
  const url = String(apiBase || E.DEFAULTS.apiBase).replace(/\/+$/, "") + path;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), API_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      ...options,
      headers: { "Content-Type": "application/json", ...(options.headers || {}) },
      signal: ctrl.signal
    });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = { message: text }; }
    if (!res.ok) {
      const detail = data && (data.detail || data.message);
      throw new Error(`API ${res.status}${detail ? ": " + (typeof detail === "string" ? detail : JSON.stringify(detail)) : ""}`);
    }
    return data;
  } catch (err) {
    if (err.name === "AbortError") throw new Error(`API timeout after ${API_TIMEOUT_MS / 1000} s`);
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

// ---------- Models ----------
let modelsCache = null; // { value, expires }

function fallbackModels() {
  return { models: E.DEFAULT_MODELS.slice(), tasks: E.TASKS.slice(), lengths: E.LENGTHS.slice(), live: false };
}

// Accepts ["GPT-5 (high)", ...] or [{ name | model | id }, ...].
function nameList(list) {
  if (!Array.isArray(list)) return [];
  return list
    .map((m) => (typeof m === "string" ? m : m && (m.name || m.model || m.id)))
    .filter((m) => typeof m === "string" && m.trim());
}

async function getModels() {
  if (modelsCache && modelsCache.expires > Date.now()) return modelsCache.value;
  const { demoMode } = await getSettings();
  let value = fallbackModels();
  let ttl = MODELS_FAIL_TTL_MS;
  if (!demoMode) {
    try {
      const raw = await api("/models");
      const models = nameList(Array.isArray(raw) ? raw : raw && (raw.models || raw.model_names));
      if (models.length) {
        const tasks = nameList(raw.tasks);
        const lengths = nameList(raw.lengths);
        value = {
          models,
          tasks: tasks.length ? tasks : E.TASKS.slice(),
          lengths: lengths.length ? lengths : E.LENGTHS.slice(),
          live: true
        };
        ttl = MODELS_TTL_MS;
      }
    } catch (err) {
      console.warn("Dimi: /models failed, using defaults.", err.message);
    }
  }
  modelsCache = { value, expires: Date.now() + ttl };
  return value;
}

// ---------- Handlers ----------
async function recommend(msg) {
  const settings = await getSettings();
  const catalog = await getModels();
  const siteModel = msg.siteModel || "";
  // The site's own table first (explicit label -> dataset row). An entry with no row (ChatGPT "Pro",
  // Gemini "Thinking") is never approximated: the card asks the user for their model instead.
  const entry = msg.site && msg.siteLabel ? S.lookup(msg.site, msg.siteLabel) : null;
  const entryOk = entry && entry.model && catalog.models.indexOf(entry.model) !== -1;
  const fuzzy = !entry || (entry.model && !entryOk);
  const exact = settings.modelOverride || (entryOk ? entry.model : "") ||
    (fuzzy ? E.mapSiteModel(siteModel, catalog.models) : "") || "";
  // Site model newer than the dataset: use the closest one of the same family and tier, and say so on the card.
  const approxList = exact || !fuzzy ? [] : E.closestModels(siteModel, catalog.models).slice(0, 4);
  let approx = approxList[0] || "";
  const currentModel = exact || approx;
  const approxNote = !!approx || (!settings.modelOverride && entryOk && !!entry.approx);

  const body = { prompt: String(msg.prompt || ""), tolerance: Number(settings.tolerance) || E.DEFAULTS.tolerance };
  if (currentModel) body.current_model = currentModel;
  if (msg.task) body.task = msg.task;
  if (msg.length) body.length = msg.length;

  let raw;
  let offline = false;
  if (settings.demoMode) {
    raw = E.mockRecommend(body);
    offline = true;
  } else {
    try {
      raw = await api("/recommend", { method: "POST", body: JSON.stringify(body) });
      // The closest model may have no score for this task or answer length (e.g. "Claude 4.1 Opus" has
      // no "Short" scores): try the next closest of the same family before giving up.
      for (let i = 1; approx && i < approxList.length && (raw.status === "no_score" || raw.status === "unknown_model"); i++) {
        approx = approxList[i];
        body.current_model = approx;
        raw = await api("/recommend", { method: "POST", body: JSON.stringify(body) });
      }
      // Without current_model the API compares against its best model, which is NOT the user's model.
      // Ask the user to pick their model instead of showing a wrong "Your model".
      if (!currentModel) raw = { ...raw, status: "unknown_model", reference: null, suggestions: [] };
    } catch (err) {
      // Never show invented numbers when the API fails: the card shows the error and "Try again".
      // (Demo mode in the popup is still there for a demo without the API.)
      console.warn("Dimi: /recommend failed.", err.message);
      return { ok: false, error: err.message };
    }
  }

  updateStorage("stats", { analysed: 0 }, (s) => ({ ...s, analysed: (s.analysed || 0) + 1 })).catch(() => {});

  return {
    ok: true,
    view: E.normalizeResponse(raw, body),
    request: body,
    offline,
    models: catalog.models,
    tasks: catalog.tasks,
    lengths: catalog.lengths,
    siteModel,
    approx: approxNote
  };
}

async function health() {
  const { demoMode } = await getSettings();
  if (demoMode) return { ok: true, mode: "demo" };
  try {
    await api("/health");
    return { ok: true, mode: "live" };
  } catch (err) {
    return { ok: false, mode: "offline", error: err.message };
  }
}

async function record(msg) {
  const entry = msg.entry && typeof msg.entry === "object" ? msg.entry : {};
  const history = await updateStorage("history", [], (h) =>
    (Array.isArray(h) ? h : []).concat({ ...entry, ts: Date.now() }).slice(-HISTORY_MAX)
  );
  return { ok: true, count: history.length };
}

// ---------- Switch to another provider ----------
// The extension can't change the model inside another site's account. So for a model from another
// provider it opens that site in a new tab and hands the prompt over; the content script on that site
// fills the prompt box (it never sends it), opens the model menu and records the switch.
const HANDOFF_TTL_MS = 3 * 60 * 1000;
let handoff = null; // { site, model, prompt, from, ts } (kept in memory and in storage.session)

async function openProvider(msg) {
  const p = E.providerOf(msg.model, msg.company);
  if (!p) return { ok: false, error: "Unknown provider for " + msg.model };
  if (p.site) {
    // `entry` is the history line to record once the new tab has filled the prompt (not before).
    const entry = msg.entry && typeof msg.entry === "object" ? msg.entry : null;
    handoff = { site: p.site, model: String(msg.model || ""), prompt: String(msg.prompt || ""), from: String(msg.from || ""), entry, ts: Date.now() };
    try { await chrome.storage.session.set({ handoff }); } catch {}
  }
  await chrome.tabs.create({ url: p.url });
  return { ok: true, provider: p.label, supported: !!p.site };
}

async function takeHandoff(msg) {
  let h = handoff;
  if (!h) { try { h = (await chrome.storage.session.get("handoff")).handoff || null; } catch {} }
  if (!h || h.site !== msg.site || Date.now() - h.ts > HANDOFF_TTL_MS) return { ok: true, handoff: null };
  handoff = null;
  try { await chrome.storage.session.remove("handoff"); } catch {}
  return { ok: true, handoff: h };
}

async function openDashboard() {
  await chrome.tabs.create({ url: chrome.runtime.getURL("dashboard/dashboard.html") });
  return { ok: true };
}

const handlers = {
  recommend,
  models: getModels,
  health,
  record,
  openDashboard,
  openProvider,
  takeHandoff
};

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const handler = msg && handlers[msg.type];
  if (!handler) return false;
  Promise.resolve()
    .then(() => handler(msg, sender))
    .then(sendResponse, (err) => {
      console.error("Dimi:", msg.type, err);
      sendResponse({ ok: false, error: String((err && err.message) || err) });
    });
  return true; // keep the channel open for the async response
});
