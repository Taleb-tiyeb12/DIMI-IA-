// Node tests for the extension's pure helpers (no npm needed): node extension/tests/run.js
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const assert = require("assert");

const EXT = path.join(__dirname, "..");
const ctx = { self: {} };
vm.createContext(ctx);
for (const f of ["shared/eco.js", "shared/sites.js"]) {
  vm.runInContext(fs.readFileSync(path.join(EXT, f), "utf8"), ctx, { filename: f });
}
const E = ctx.self.DimiEco;
const S0 = ctx.self.DimiSites;
// Objects made inside the vm context have another prototype: copy them so deepStrictEqual compares values.
const S = Object.assign({}, S0, { pickMenuItem: (...a) => ({ ...S0.pickMenuItem(...a) }) });

// Real dataset names, from data/models_table.csv (column "model").
const csv = fs.readFileSync(path.join(EXT, "..", "data", "models_table.csv"), "utf8").trim().split(/\r?\n/);
const modelCol = csv[0].split(",").indexOf("model");
const DATASET = new Set(csv.slice(1).map((l) => l.split(",")[modelCol]));

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; } catch (e) { failed++; console.error("FAIL " + name + "\n  " + e.message); }
}

// ---------- T2: explicit per-site tables ----------
test("ChatGPT labels map to the expected rows", () => {
  const cases = {
    "Instant": "GPT-5 (minimal)", "Thinking mini": "GPT-5 mini (high)", "Thinking": "GPT-5 (high)",
    "Auto": "GPT-5 (medium)", "ChatGPT 5 Thinking": "GPT-5 (high)", "ChatGPT 5.1 Instant": "GPT-5 (minimal)",
    "GPT-5 Thinking mini": "GPT-5 mini (high)", "ChatGPT": "GPT-5 (medium)", "ChatGPT Plus": "GPT-5 (medium)"
  };
  for (const [label, model] of Object.entries(cases)) {
    const e = S.lookup("chatgpt", label);
    assert.ok(e, "no entry for " + label);
    assert.strictEqual(e.model, model, label);
  }
  assert.strictEqual(S.lookup("chatgpt", "Pro").model, null, "Pro has no dataset row");
  assert.strictEqual(S.lookup("chatgpt", "GPT-4o"), null, "legacy labels are not in the table");
});

test("Gemini labels map to the expected rows; Thinking and Pro are separate", () => {
  assert.strictEqual(S.lookup("gemini", "Fast").model, "Gemini 2.5 Flash (Vertex)");
  assert.strictEqual(S.lookup("gemini", "Fast arrow_drop_down").model, "Gemini 2.5 Flash (Vertex)");
  assert.strictEqual(S.lookup("gemini", "Pro").model, "Gemini 2.5 Pro (AI Studio)");
  assert.strictEqual(S.lookup("gemini", "Thinking").model, null);
  assert.strictEqual(S.lookup("gemini", "3 Pro"), null, "newer versions go to the closest-name fallback");
});

test("Claude labels map to the expected rows", () => {
  assert.strictEqual(S.lookup("claude", "Sonnet 4.5").model, "Claude 4.5 Sonnet");
  assert.strictEqual(S.lookup("claude", "Claude Haiku 4.5").model, "Claude 4.5 Haiku");
  assert.strictEqual(S.lookup("claude", "Opus 4.1").model, "Claude 4.1 Opus");
  assert.strictEqual(S.lookup("claude", "Opus 4.5"), null, "not in the data: closest-name fallback");
});

test("every table row is a real dataset name", () => {
  for (const [site, list] of Object.entries(S.MENUS)) {
    for (const e of list) if (e.model) assert.ok(DATASET.has(e.model), site + ": " + e.model);
  }
  for (const [p, list] of Object.entries(S.OTHER_SITES)) {
    for (const m of list) assert.ok(DATASET.has(m), p + ": " + m);
  }
});

test("menu pick: the one matching item is chosen", () => {
  const menu = ["Auto", "Instant", "Thinking mini", "Thinking", "Pro"];
  assert.deepStrictEqual(S.pickMenuItem("chatgpt", "GPT-5 (minimal)", menu), { index: 1, reason: "ok" });
  assert.deepStrictEqual(S.pickMenuItem("chatgpt", "GPT-5 mini (high)", menu), { index: 2, reason: "ok" });
  assert.deepStrictEqual(S.pickMenuItem("chatgpt", "GPT-5 (high)", menu), { index: 3, reason: "ok" });
  assert.deepStrictEqual(S.pickMenuItem("chatgpt", "GPT-5 (medium)", menu), { index: 0, reason: "ok" });
  const gem = ["Fast", "Thinking", "Pro"];
  assert.deepStrictEqual(S.pickMenuItem("gemini", "Gemini 2.5 Pro (AI Studio)", gem), { index: 2, reason: "ok" });
  assert.deepStrictEqual(S.pickMenuItem("claude", "Claude 4.5 Haiku", ["Opus 4.5", "Sonnet 4.5", "Haiku 4.5"]),
    { index: 2, reason: "ok" });
});

test("menu pick: ties, missing entries and absent items never click", () => {
  const menu = ["Auto", "Instant", "Thinking mini", "Thinking", "Pro"];
  assert.strictEqual(S.pickMenuItem("chatgpt", "GPT-5 (low)", menu).reason, "missing");
  assert.strictEqual(S.pickMenuItem("chatgpt", "GPT-5 (minimal)", ["Auto", "Thinking"]).reason, "absent");
  const tie = S.pickMenuItem("gemini", "Gemini 2.5 Flash (Vertex)", ["Fast", "Flash", "Pro"]);
  assert.deepStrictEqual(tie, { index: -1, reason: "tie" });
  assert.strictEqual(S.pickMenuItem("chatgpt", "GPT-5 (high)", ["Thinking", "Thinking"]).reason, "tie");
  assert.strictEqual(S.pickMenuItem("claude", "Claude 4 Sonnet", ["Opus 4.5", "Sonnet 4.5", "Haiku 4.5"]).reason, "absent");
});

// ---------- T3: choosable models and savings ----------
test("hosting variants and Meta models are never choosable", () => {
  for (const m of DATASET) {
    if (/\b(Azure|AWS|Latency Optimized)\b|Pro Vertex/.test(m)) {
      assert.ok(!S.choosable(E.providerOf(m).key, m), m);
    }
  }
  assert.ok(!S.choosable("meta", "Llama 4 Maverick"));
  assert.ok(!S.choosable("mistral", "Mistral Large 2 (AWS)"));
  assert.ok(!S.choosable("openai", "GPT-5 (low)"), "no menu item for GPT-5 (low)");
});

test("models in the site tables are choosable", () => {
  assert.ok(S.choosable("openai", "GPT-5 (minimal)"));
  assert.ok(S.choosable("anthropic", "Claude 4.5 Haiku"));
  assert.ok(S.choosable("google", "Gemini 2.5 Pro (AI Studio)"));
  assert.ok(S.choosable("moonshot", "Kimi K2 Thinking"));
});

test("a failed switch (switch_attempt) adds nothing to the totals", () => {
  const t = E.summarize([
    { kind: "switch", energyWh: 1, co2g: 0.5, waterMl: 2, ts: 1 },
    { kind: "switch_attempt", energyWh: 0, co2g: 0, waterMl: 0, energyPct: null, ts: 2 }
  ]);
  assert.strictEqual(t.energyWh, 1);
  assert.strictEqual(t.switches, 1);
});

console.log(passed + " passed, " + failed + " failed");
process.exit(failed ? 1 : 0);
