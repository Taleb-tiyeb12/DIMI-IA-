// Background service worker: the only place that calls the FastAPI engine.
// Content scripts, popup and dashboard talk to it with chrome.runtime.sendMessage({ type, ... }).
importScripts("shared/eco.js");

const E = self.DimiEco;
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
  const currentModel = settings.modelOverride || E.mapSiteModel(siteModel, catalog.models) || "";

  const body = { prompt: String(msg.prompt || ""), tolerance: Number(settings.tolerance) || E.DEFAULTS.tolerance };
  if (currentModel) body.current_model = currentModel;
  if (msg.task) body.task = msg.task;
  if (msg.length) body.length = msg.length;

  let raw;
  let offline = false;
  let error = "";
  if (settings.demoMode) {
    raw = E.mockRecommend(body);
    offline = true;
  } else {
    try {
      raw = await api("/recommend", { method: "POST", body: JSON.stringify(body) });
    } catch (err) {
      console.warn("Dimi: /recommend failed, using demo data.", err.message);
      raw = E.mockRecommend(body);
      offline = true;
      error = err.message;
    }
  }

  updateStorage("stats", { analysed: 0 }, (s) => ({ ...s, analysed: (s.analysed || 0) + 1 })).catch(() => {});

  return {
    ok: true,
    view: E.normalizeResponse(raw, body),
    request: body,
    offline,
    error,
    models: catalog.models,
    tasks: catalog.tasks,
    siteModel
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

async function openDashboard() {
  await chrome.tabs.create({ url: chrome.runtime.getURL("dashboard/dashboard.html") });
  return { ok: true };
}

const handlers = {
  recommend,
  models: getModels,
  health,
  record,
  openDashboard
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
