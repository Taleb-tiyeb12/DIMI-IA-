// Claude adapter (claude.ai).
(function () {
  "use strict";
  var NS = window.DimiAdapters;
  if (!NS || !NS.make) return;

  // "Sonnet 4.5" -> "Claude Sonnet 4.5". Labels without a model family fall back to the default.
  function cleanModel(label) {
    var s = String(label || "").replace(/\s+/g, " ").trim();
    var m = s.match(/((?:claude\s+)?(?:opus|sonnet|haiku)[\s\d.]*)/i);
    if (!m) return "";
    s = m[1].trim();
    var thinking = /extended|thinking/i.test(label) ? " (Thinking)" : "";
    return (/^claude\b/i.test(s) ? s : "Claude " + s) + thinking;
  }

  NS.claude = NS.make({
    name: "claude",
    hosts: ["claude.ai"],
    box: ["div.ProseMirror[contenteditable='true']", "fieldset [contenteditable='true']"],
    anchor: ["fieldset"],
    modelButton: ["button[data-testid='model-selector-dropdown']", "[data-testid*='model-selector'] button",
      "button[aria-label*='model' i][aria-haspopup]"],
    cleanModel: cleanModel,
    defaultModel: "Claude Sonnet 4.5"
  });
})();
