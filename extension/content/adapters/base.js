// Site adapter factory. Each site file calls DimiAdapters.make(config) and stores the result.
// config: {
//   name, hosts: ["chatgpt.com"],
//   box: [selectors], anchor: [selectors], modelButton: [selectors],   // tried in order, visible only
//   cleanModel(label) -> string, defaultModel: "GPT-5"
// }
// Menu labels -> dataset models come from the explicit tables in shared/sites.js (keyed by `name`).
(function () {
  "use strict";
  var NS = (window.DimiAdapters = window.DimiAdapters || {});
  if (NS.make) return;

  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    var r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return false;
    var cs = getComputedStyle(el);
    return cs.visibility !== "hidden" && cs.display !== "none";
  }

  // First visible element matching the selectors, tried in order.
  function first(selectors, root) {
    root = root || document;
    for (var i = 0; i < (selectors || []).length; i++) {
      var list;
      try { list = root.querySelectorAll(selectors[i]); } catch (e) { continue; } // bad selector: skip
      for (var j = 0; j < list.length; j++) if (isVisible(list[j])) return list[j];
    }
    return null;
  }

  function isTextField(el) {
    return !!el && (el.tagName === "TEXTAREA" || el.tagName === "INPUT");
  }

  // React and others track the value through the native setter, so plain `el.value = x` is ignored.
  function setNativeValue(el, value) {
    var proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    var setter = Object.getOwnPropertyDescriptor(proto, "value").set;
    setter.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }

  // Focus a contenteditable and select its content (collapse=false) or put the caret at the end (collapse=true).
  function selectEditable(el, collapseToEnd) {
    el.focus();
    var range = document.createRange();
    range.selectNodeContents(el);
    if (collapseToEnd) range.collapse(false);
    var sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  }

  function insertIntoEditable(el, text, replace) {
    selectEditable(el, !replace);
    var ok = false;
    try { ok = document.execCommand("insertText", false, text); } catch (e) { ok = false; }
    if (!ok) {
      // Last resort: edit the DOM and tell the editor something changed.
      if (replace) el.textContent = text;
      else (el.lastElementChild || el).appendChild(document.createTextNode(text));
      el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
    }
    return true;
  }

  // Same click sequence a real mouse sends (Radix menus react to pointerdown, others to click).
  function pressLikeMouse(el) {
    var opts = { bubbles: true, cancelable: true, button: 0, pointerType: "mouse", isPrimary: true };
    el.dispatchEvent(new PointerEvent("pointerdown", opts));
    el.dispatchEvent(new MouseEvent("mousedown", opts));
    el.dispatchEvent(new PointerEvent("pointerup", opts));
    el.dispatchEvent(new MouseEvent("mouseup", opts));
    el.click();
  }

  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  var MENU_ITEMS = "[role='menuitem'], [role='menuitemradio'], [role='option'], [role='menuitemcheckbox']";

  function clean(s) {
    return String(s || "").replace(/ /g, " ").replace(/\s+/g, " ").trim();
  }

  function make(config) {
    config = config || {};
    var adapter = {
      name: config.name || "site",
      hosts: config.hosts || [],

      findBox: function () { return first(config.box); },

      // The whole composer, used to position the Dimi button.
      findAnchor: function (box) {
        box = box || adapter.findBox();
        if (!box) return null;
        var sels = config.anchor || [];
        for (var i = 0; i < sels.length; i++) {
          var a = null;
          try { a = box.closest(sels[i]); } catch (e) { a = null; }
          if (a && isVisible(a)) return a;
        }
        return first(sels) || box;
      },

      readText: function (box) {
        box = box || adapter.findBox();
        if (!box) return "";
        var t = isTextField(box) ? box.value : box.innerText;
        return String(t || "").replace(/ /g, " ").trim();
      },

      appendText: function (text, box) {
        box = box || adapter.findBox();
        if (!box) return false;
        if (isTextField(box)) {
          box.focus();
          setNativeValue(box, box.value + text);
          return true;
        }
        return insertIntoEditable(box, text, false);
      },

      replaceText: function (text, box) {
        box = box || adapter.findBox();
        if (!box) return false;
        if (isTextField(box)) {
          box.focus();
          setNativeValue(box, text);
          return true;
        }
        return insertIntoEditable(box, text, true);
      },

      // The site's model button: known selectors first, then any menu button near the prompt box
      // whose text looks like a model name (sites rename their test ids often).
      modelButton: function () {
        var b = first(config.modelButton);
        if (b || !config.cleanModel) return b;
        var scope = adapter.findAnchor() || document;
        var zones = [scope, scope.parentElement && scope.parentElement.parentElement, document];
        for (var z = 0; z < zones.length; z++) {
          if (!zones[z]) continue;
          var list = zones[z].querySelectorAll("button[aria-haspopup], button[aria-expanded]");
          for (var i = 0; i < list.length; i++) {
            if (!isVisible(list[i])) continue;
            var t = clean(list[i].innerText) || clean(list[i].getAttribute("aria-label"));
            if (t && t.length < 60 && config.cleanModel(t) && (!config.looksLikeModel || config.looksLikeModel(t))) return list[i];
          }
        }
        return null;
      },

      // Raw text of the model button ("ChatGPT 5 Thinking"), or "".
      modelLabel: function () {
        var btn = adapter.modelButton();
        return btn ? clean(btn.innerText) || clean(btn.getAttribute("aria-label")) : "";
      },

      // Dataset-agnostic, cleaned site label such as "GPT-5 Thinking". Falls back to defaultModel.
      detectModel: function () {
        var label = adapter.modelLabel();
        var out = label && config.cleanModel ? clean(config.cleanModel(label)) : label;
        return out || config.defaultModel || "";
      },
      // Opens the site's model menu. Radix menus open on pointerdown; others on click.
      openModelMenu: function () {
        var btn = adapter.modelButton();
        if (!btn) return false;
        btn.focus();
        var opts = { bubbles: true, cancelable: true, button: 0, pointerType: "mouse", isPrimary: true };
        btn.dispatchEvent(new PointerEvent("pointerdown", opts));
        btn.dispatchEvent(new MouseEvent("mousedown", opts));
        btn.dispatchEvent(new PointerEvent("pointerup", opts));
        btn.dispatchEvent(new MouseEvent("mouseup", opts));
        setTimeout(function () {
          if (btn.getAttribute("aria-expanded") !== "true") btn.click();
        }, 60);
        return true;
      },

      // Opens the model menu and clicks the ONE item that the site's table maps to `model` (a dataset name).
      // Resolves { clicked, reason, label }: reason is "ok", "missing" (model not in the table), "absent"
      // (item not in the menu), "tie" (several items match) or "no_button". When nothing is clicked the menu
      // is left open and `label` names the item to choose ("" if the table has none).
      // Models in sub-menus ("Legacy models", "More models") are not reached.
      selectModel: function (model) {
        var S = window.DimiSites;
        var label = S ? S.menuLabelFor(adapter.name, model) : "";
        function out(clicked, reason) { return { clicked: clicked, reason: reason, label: label }; }
        if (!model || !S) return Promise.resolve(out(false, "missing"));
        if (!adapter.openModelMenu()) return Promise.resolve(out(false, "no_button"));
        if (!S.entriesFor(adapter.name, model).length) return Promise.resolve(out(false, "missing"));
        var tries = 0;
        function look() {
          var items = Array.prototype.filter.call(document.querySelectorAll(MENU_ITEMS), isVisible);
          var labels = items.map(function (it) { return clean(String(it.innerText || "").split("\n")[0]); });
          var pick = S.pickMenuItem(adapter.name, model, labels);
          if (pick.reason === "ok") { pressLikeMouse(items[pick.index]); return out(true, "ok"); }
          if (pick.reason === "tie" || ++tries >= 8) return out(false, pick.reason);
          return wait(250).then(look); // the menu can take a moment to render
        }
        return wait(200).then(look);
      }
    };
    return adapter;
  }

  // The adapter whose hosts match the hostname (exact or subdomain), or null.
  function forHost(hostname) {
    hostname = String(hostname || location.hostname);
    var keys = Object.keys(NS);
    for (var i = 0; i < keys.length; i++) {
      var a = NS[keys[i]];
      if (!a || !Array.isArray(a.hosts)) continue;
      for (var j = 0; j < a.hosts.length; j++) {
        var h = a.hosts[j];
        if (hostname === h || hostname.slice(-(h.length + 1)) === "." + h) return a;
      }
    }
    return null;
  }

  NS.make = make;
  NS.forHost = forHost;
  NS.util = { first: first, isVisible: isVisible, clean: clean };
})();
