// ChatGPT adapter (chatgpt.com, chat.openai.com).
(function () {
  "use strict";
  var NS = window.DimiAdapters;
  if (!NS || !NS.make) return;

  // "ChatGPT 5 Thinking" -> "GPT-5 Thinking", "ChatGPT 4o" -> "GPT-4o", "ChatGPT" -> "" (use default).
  function cleanModel(label) {
    var s = String(label || "");
    var m = s.match(/current model is\s+(.+)/i); // aria-label style
    if (m) s = m[1];
    s = s.replace(/\s+/g, " ").trim()
      .replace(/^chatgpt\s*/i, "")
      .replace(/\b(plus|free|go|team|enterprise|edu)\b/gi, "")
      .replace(/\s+/g, " ").trim();
    if (!s) return "";
    if (/^\d/.test(s)) return "GPT-" + s;                       // "5 Thinking", "4.1 mini"
    if (/^gpt\s*-?\s*\d/i.test(s)) return s.replace(/^gpt\s*-?\s*/i, "GPT-");
    if (/^o\d/i.test(s)) return s;                               // "o3", "o4-mini", ...
    return "GPT-5 " + s;                                          // bare mode: "Thinking", "Instant", "Auto"
  }

  NS.chatgpt = NS.make({
    name: "chatgpt",
    hosts: ["chatgpt.com", "chat.openai.com"],
    box: ["#prompt-textarea", "div.ProseMirror[contenteditable='true']"],
    anchor: ["form"],
    modelButton: ["button[data-testid='model-switcher-dropdown-button']", "[data-testid*='model-switcher'] button",
      "button[aria-label*='current model' i]", "button[aria-label^='Model selector' i]"],
    looksLikeModel: function (t) { return /chatgpt|gpt|\bo\d|instant|thinking|\bpro\b|\bauto\b/i.test(t); },
    cleanModel: cleanModel, // display label; the dataset row comes from the table in shared/sites.js
    defaultModel: "GPT-5"
  });
})();
