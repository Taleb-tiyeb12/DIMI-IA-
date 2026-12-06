// Which dataset models each consumer chat site lets the user choose, and how its menu labels map to them.
// One explicit table per site: it is used to read the current model AND to click a model in the menu,
// so Dimi never guesses between two menu items. Works in the service worker and in pages (attaches to `self`).
(function (root) {
  "use strict";
  if (root.DimiSites) return;

  function clean(s) {
    return String(s || "").replace(/ /g, " ").replace(/\s+/g, " ").trim().toLowerCase();
  }

  // Menu / button label -> a short key for the table. "" means the label has no mode we know.
  var NORMALIZE = {
    // "ChatGPT 5 Thinking" / "GPT-5.1 Thinking mini" / "Instant" -> "thinking" / "thinking mini" / "instant".
    // A bare "ChatGPT" or "ChatGPT 5" (no mode shown) is Auto. Other versions ("GPT-4o", "o3") keep their name.
    chatgpt: function (label) {
      var s = clean(label);
      var m = s.match(/current model is\s+(.+)/);
      if (m) s = m[1];
      s = s.replace(/^chatgpt\b\s*/, "").replace(/\b(plus|free|go|team|enterprise|edu)\b/g, " ").replace(/\s+/g, " ").trim();
      s = s.replace(/^(gpt\s*-?\s*)?5(\.\d+)?\b\s*/, "");
      return s || "auto";
    },
    // "Fast" / "Thinking" / "Pro" (modes), or "2.5 Flash" / "Gemini 2.5 Pro" (older versioned labels).
    gemini: function (label) {
      var s = clean(label)
        .replace(/(arrow_drop_down|keyboard_arrow_down|expand_more|\bcheck\b)/g, " ")
        .replace(/^gemini\b\s*/, "").replace(/\s+/g, " ").trim();
      return s;
    },
    // "Sonnet 4.5" / "Claude Opus 4.1" -> "sonnet 4.5" / "opus 4.1". Extended thinking is ignored (no data for it).
    claude: function (label) {
      var m = clean(label).match(/\b(opus|sonnet|haiku)\b\s*(\d+(?:\.\d+)?)?/);
      return m ? (m[1] + (m[2] ? " " + m[2] : "")) : "";
    }
  };

  // key: normalized label. model: dataset row, or null when the dataset has no row for it (never clicked,
  // never approximated). approx: the site's model is newer than the dataset row (the card says so).
  // label: the menu item to name when Dimi can't click it.
  var MENUS = {
    chatgpt: [
      { key: "instant", label: "Instant", model: "GPT-5 (minimal)" },
      { key: "thinking mini", label: "Thinking mini", model: "GPT-5 mini (high)" },
      { key: "thinking", label: "Thinking", model: "GPT-5 (high)" },
      { key: "auto", label: "Auto", model: "GPT-5 (medium)" },
      { key: "pro", label: "Pro", model: null }
    ],
    gemini: [
      { key: "fast", label: "Fast", model: "Gemini 2.5 Flash (Vertex)", approx: true },
      { key: "flash", label: "Flash", model: "Gemini 2.5 Flash (Vertex)" },
      { key: "2.5 flash", label: "2.5 Flash", model: "Gemini 2.5 Flash (Vertex)" },
      { key: "thinking", label: "Thinking", model: null }, // a reasoning mode: no matching row, kept apart from Pro
      { key: "pro", label: "Pro", model: "Gemini 2.5 Pro (AI Studio)", approx: true },
      { key: "2.5 pro", label: "2.5 Pro", model: "Gemini 2.5 Pro (AI Studio)" }
    ],
    claude: [
      { key: "sonnet 4.5", label: "Sonnet 4.5", model: "Claude 4.5 Sonnet" },
      { key: "haiku 4.5", label: "Haiku 4.5", model: "Claude 4.5 Haiku" },
      { key: "opus 4.1", label: "Opus 4.1", model: "Claude 4.1 Opus" },
      { key: "opus 4", label: "Opus 4", model: "Claude 4 Opus" },
      { key: "sonnet 4", label: "Sonnet 4", model: "Claude 4 Sonnet" }
    ]
  };

  // Providers without a Dimi adapter: the dataset models their own chat site lets you pick.
  // Hosting variants (Azure, AWS, Vertex-only rows, "Latency Optimized") are deliberately absent.
  // Meta AI has no model picker, so nothing is choosable there.
  var OTHER_SITES = {
    mistral: ["Mistral Medium 3"],
    deepseek: ["DeepSeek V3.2"],
    xai: ["Grok 4"],
    moonshot: ["Kimi K2 Thinking"],
    meta: []
  };

  var SITE_OF_PROVIDER = { openai: "chatgpt", anthropic: "claude", google: "gemini" };

  function normalize(site, label) {
    var f = NORMALIZE[site];
    return f ? f(label) : clean(label);
  }

  // Table entry for a site label, or null when the label isn't in the table.
  function lookup(site, label) {
    var key = normalize(site, label), list = MENUS[site] || [];
    if (!key) return null;
    for (var i = 0; i < list.length; i++) if (list[i].key === key) return list[i];
    return null;
  }

  // Entries of a site whose dataset row is `model`.
  function entriesFor(site, model) {
    return (MENUS[site] || []).filter(function (e) { return e.model && e.model === model; });
  }

  // Menu item to tell the user to pick for `model` on `site` ("Instant"), or "".
  function menuLabelFor(site, model) {
    var e = entriesFor(site, model)[0];
    return e ? e.label : "";
  }

  // Index of the ONE menu item to click for `model`, given the visible menu labels.
  // { index, reason }: reason is "ok", "missing" (no table entry for the model), "absent" (not in the menu)
  // or "tie" (several items match). index is -1 unless reason is "ok".
  function pickMenuItem(site, model, labels) {
    var keys = entriesFor(site, model).map(function (e) { return e.key; });
    if (!keys.length) return { index: -1, reason: "missing" };
    var hits = [];
    (labels || []).forEach(function (l, i) { if (keys.indexOf(normalize(site, l)) !== -1) hits.push(i); });
    if (hits.length === 1) return { index: hits[0], reason: "ok" };
    return { index: -1, reason: hits.length ? "tie" : "absent" };
  }

  // Can the user choose `model` on the chat site of `providerKey` ("openai", "mistral", ...)?
  function choosable(providerKey, model) {
    var site = SITE_OF_PROVIDER[providerKey];
    if (site) return entriesFor(site, model).length > 0;
    return (OTHER_SITES[providerKey] || []).indexOf(model) !== -1;
  }

  root.DimiSites = {
    MENUS: MENUS,
    OTHER_SITES: OTHER_SITES,
    normalize: normalize,
    lookup: lookup,
    entriesFor: entriesFor,
    menuLabelFor: menuLabelFor,
    pickMenuItem: pickMenuItem,
    choosable: choosable
  };
})(typeof self !== "undefined" ? self : this);
