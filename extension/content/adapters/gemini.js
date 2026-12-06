// Gemini adapter (gemini.google.com).
(function () {
  "use strict";
  var NS = window.DimiAdapters;
  if (!NS || !NS.make) return;

  // Display label: "2.5 Flash" -> "Gemini 2.5 Flash", "Fast" -> "Gemini Flash", "Thinking" -> "Gemini Thinking".
  // The dataset row comes from the table in shared/sites.js ("Thinking" and "Pro" are kept apart there).
  function cleanModel(label) {
    var s = String(label || "")
      .replace(/(arrow_drop_down|keyboard_arrow_down|expand_more)/g, " ").replace(/\bcheck\b/g, "") // material icon ligatures
      .replace(/\s+/g, " ").trim();
    if (!s) return "";
    var v = s.match(/(\d+(?:\.\d+)?\s*(?:flash[- ]lite|flash|pro)(?:\s*\(?(?:thinking|reasoning)\)?)?)/i);
    if (v) return "Gemini " + v[1].replace(/\s+/g, " ").trim();
    if (/^gemini\b/i.test(s) && /\d|flash|pro/i.test(s)) return s;
    if (/\bfast\b|\bflash\b/i.test(s)) return "Gemini Flash";
    if (/thinking/i.test(s)) return "Gemini Thinking";
    if (/\bpro\b/i.test(s)) return "Gemini Pro";
    return "";
  }

  NS.gemini = NS.make({
    name: "gemini",
    hosts: ["gemini.google.com"],
    box: ["rich-textarea .ql-editor[contenteditable='true']", "div[contenteditable='true'][role='textbox']"],
    anchor: ["input-area-v2", ".input-area-container", "rich-textarea"],
    modelButton: ["[data-test-id='bard-mode-menu-button']", "bard-mode-switcher button", "[data-test-id*='mode-menu'] button",
      "button[aria-label*='mode picker' i]", "button.input-area-switch"],
    cleanModel: cleanModel,
    defaultModel: "Gemini 2.5 Flash"
  });
})();
