// Content script: Dimi button, suggestion card and toast (Shadow DOM), plus the prompt watcher.
(function () {
  "use strict";
  if (window.__dimiLoaded) return;
  window.__dimiLoaded = true;

  var E = self.DimiEco;
  var adapter = window.DimiAdapters && window.DimiAdapters.forHost(location.hostname);
  if (!E || !adapter || !adapter.findBox) return;

  var MIN_CHARS = 12;
  var DEBOUNCE_MS = 1200;
  var POSITION_MS = 400;
  var BTN = 32;
  var GAP = 8;
  var BRIEF_EN = " Please answer briefly.";
  var BRIEF_FR = " Réponds brièvement.";
  var BRIEF_RE = /please answer briefly|réponds brièvement/i;

  // ---------- Extension context (stops quietly after the extension reloads) ----------
  var dead = false;
  var timers = { position: 0, debounce: 0, check: 0, toast: 0 };

  function alive() {
    try { return !dead && !!(chrome.runtime && chrome.runtime.id); } catch (e) { return false; }
  }

  function shutdown() {
    if (dead) return;
    dead = true;
    clearInterval(timers.position);
    clearTimeout(timers.debounce);
    clearTimeout(timers.check);
    clearTimeout(timers.toast);
    if (observer) observer.disconnect();
    window.removeEventListener("resize", position);
    window.removeEventListener("scroll", position, true);
    document.removeEventListener("input", scheduleCheck, true);
    document.removeEventListener("keydown", onKeyDown, true);
    document.removeEventListener("pointerdown", onOutside, true);
    if (host) host.remove();
  }

  function send(msg) {
    return new Promise(function (resolve) {
      if (!alive()) { shutdown(); resolve(null); return; }
      try {
        chrome.runtime.sendMessage(msg, function (res) {
          var err = chrome.runtime.lastError;
          if (err) {
            if (/context invalidated/i.test(err.message || "")) shutdown();
            resolve({ ok: false, error: err.message });
          } else resolve(res);
        });
      } catch (e) {
        shutdown(); // "Extension context invalidated"
        resolve(null);
      }
    });
  }

  function extUrl(path) { return chrome.runtime.getURL(path); }

  // ---------- Fonts (must be in the page <head>, not the shadow root) ----------
  if (!document.getElementById("dimi-ai-fonts")) {
    var fontLink = document.createElement("link");
    fontLink.id = "dimi-ai-fonts";
    fontLink.rel = "stylesheet";
    fontLink.href = extUrl("styles/fonts.css");
    (document.head || document.documentElement).appendChild(fontLink);
  }

  // ---------- Shadow DOM UI ----------
  var LOGO = extUrl("assets/logo.png");
  var host = document.createElement("div");
  host.id = "dimi-ai-host";
  host.style.cssText = "all:initial;position:fixed;top:0;left:0;width:0;height:0;z-index:2147483646;";
  var root = host.attachShadow({ mode: "open" });
  root.innerHTML =
    '<link rel="stylesheet" href="' + extUrl("styles/tokens.css") + '">' +
    '<link rel="stylesheet" href="' + extUrl("content/card.css") + '">' +
    '<button class="dimi-btn" type="button" aria-label="Dimi AI: greener model suggestion" aria-expanded="false" hidden>' +
    '  <img class="dimi-logo" src="' + LOGO + '" alt="">' +
    '  <span class="dimi-ring" aria-hidden="true"></span>' +
    '  <span class="dimi-badge" hidden></span>' +
    "</button>" +
    '<section class="dimi-card" role="dialog" aria-label="Dimi AI suggestion" hidden></section>' +
    '<div class="dimi-toast" role="status" aria-live="polite" hidden></div>';
  document.documentElement.appendChild(host);

  var btn = root.querySelector(".dimi-btn");
  var badge = root.querySelector(".dimi-badge");
  var card = root.querySelector(".dimi-card");
  var toast = root.querySelector(".dimi-toast");

  // ---------- State ----------
  var state = {
    lastText: "",     // last prompt text seen by the watcher
    reqId: 0,         // increments per request; older responses are ignored
    loading: false,
    pending: null,    // { text, model, task } of the request in flight
    result: null,     // { text, model, task, res } of the last answered request
    task: null,       // task chosen by the user in the card
    mainModel: null,  // suggestion the user promoted from "See N more"
    showMore: false,
    open: false
  };

  // ---------- Positioning ----------
  function position() {
    if (dead) return;
    if (!alive()) { shutdown(); return; }
    if (!host.isConnected) document.documentElement.appendChild(host);

    var box = adapter.findBox();
    var anchor = box && adapter.findAnchor(box);
    var r = anchor && anchor.getBoundingClientRect();
    var vw = window.innerWidth, vh = window.innerHeight;
    if (!r || r.width === 0 || r.bottom < 0 || r.top > vh) {
      btn.hidden = true;
      if (state.open) closeCard();
      return;
    }
    var top = r.top - BTN - 6;            // above the composer's top-right corner
    if (top < 4) top = r.top + 6;         // no room above: tuck it inside the corner
    var left = Math.min(r.right - BTN - 4, vw - BTN - 4);
    btn.style.top = Math.round(top) + "px";
    btn.style.left = Math.round(Math.max(4, left)) + "px";
    btn.hidden = false;
    if (state.open) positionCard();
  }

  // Above the button, or below it if there is no room. Right edge aligned with the button.
  function positionCard() {
    var b = btn.getBoundingClientRect();
    var vw = window.innerWidth, vh = window.innerHeight;
    var w = card.offsetWidth, h = card.offsetHeight;
    var left = Math.min(Math.max(GAP, b.right - w), vw - w - GAP);
    var top = b.top - h - GAP;
    if (top < GAP) top = Math.min(b.bottom + GAP, Math.max(GAP, vh - h - GAP));
    card.style.left = Math.round(left) + "px";
    card.style.top = Math.round(top) + "px";
  }

  // ---------- Badge, loading, toast ----------
  function setBadge(grade) {
    badge.className = "dimi-badge";
    if (!grade) { badge.hidden = true; badge.textContent = ""; return; }
    badge.textContent = grade;
    badge.classList.add("grade-" + grade.toLowerCase());
    badge.hidden = false;
  }

  function setLoading(on) {
    state.loading = on;
    btn.classList.toggle("is-loading", on);
  }

  function showToast(text, ms) {
    toast.textContent = text;
    toast.hidden = false;
    clearTimeout(timers.toast);
    timers.toast = setTimeout(function () { toast.hidden = true; }, ms || 4500);
  }

  // ---------- Prompt watcher ----------
  function scheduleCheck() {
    if (dead || timers.check) return;
    timers.check = setTimeout(function () { timers.check = 0; checkPrompt(); }, 200);
  }

  function checkPrompt() {
    if (dead) return;
    var text = adapter.readText();
    if (text === state.lastText) return;
    state.lastText = text;
    clearTimeout(timers.debounce);
    if (text.length < MIN_CHARS) {
      state.reqId++;           // drop any response still in flight
      setLoading(false);
      setBadge(null);
      state.task = null;       // a new prompt starts with auto-detected task
      state.length = null;     // ...and auto-detected answer length
      if (!text && state.open) closeCard(); // prompt sent or cleared
      return;
    }
    timers.debounce = setTimeout(function () { analyse(true); }, DEBOUNCE_MS);
  }

  function currentKey() {
    return { text: adapter.readText(), model: adapter.detectModel(), task: state.task, length: state.length };
  }

  function sameKey(a, b) {
    return !!a && !!b && a.text === b.text && a.model === b.model && (a.task || null) === (b.task || null) &&
      (a.length || null) === (b.length || null);
  }

  async function analyse(silent) {
    var key = currentKey();
    if (key.text.length < MIN_CHARS) {
      if (!silent) renderCard();
      return;
    }
    var id = ++state.reqId;
    state.pending = key;
    setLoading(true);
    if (state.open) renderCard();

    var msg = { type: "recommend", prompt: key.text, siteModel: key.model, site: adapter.name, siteLabel: adapter.modelLabel() };
    if (key.task) msg.task = key.task;
    if (key.length) msg.length = key.length;
    var res = await send(msg);
    if (dead || id !== state.reqId) return; // stale

    setLoading(false);
    state.pending = null;
    state.result = { text: key.text, model: key.model, task: key.task, length: key.length, res: res };
    state.mainModel = null;
    state.showMore = false;
    var view = res && res.ok ? res.view : null;
    if (view && view.suggestions) {
      // Models the user can actually choose come first (order kept within each group).
      view.suggestions = view.suggestions.filter(function (s) { return reach(s).choosable; })
        .concat(view.suggestions.filter(function (s) { return !reach(s).choosable; }));
    }
    setBadge(view && view.reference ? view.reference.grade : null);
    if (state.open) renderCard();
  }

  // ---------- Card open / close ----------
  function openCard() {
    state.open = true;
    card.hidden = false;
    btn.setAttribute("aria-expanded", "true");
    var key = currentKey();
    if (state.loading && sameKey(state.pending, key)) renderCard();      // answer on its way
    else if (sameKey(state.result, key)) renderCard();                    // reuse
    else analyse(false);
    positionCard();
  }

  function closeCard() {
    state.open = false;
    card.hidden = true;
    btn.setAttribute("aria-expanded", "false");
  }

  function toggleCard() {
    if (state.open) closeCard(); else openCard();
  }

  // ---------- Render helpers ----------
  function esc(s) {
    return String(s === null || s === undefined ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function gradeClass(g) { return g ? "grade-" + String(g).toLowerCase() : "grade-none"; }

  function currentRes() {
    var r = state.result && state.result.res;
    return r && r.ok && r.view ? r : null;
  }

  function mainSuggestion(view) {
    var list = view.suggestions;
    for (var i = 0; i < list.length; i++) if (list[i].model === state.mainModel) return list[i];
    return list[0] || null;
  }

  function taskSelect(view, res) {
    var tasks = (res && res.tasks && res.tasks.length ? res.tasks : E.TASKS).slice();
    if (view.task && tasks.indexOf(view.task) === -1) tasks.unshift(view.task);
    var unsure = view.askConfirmTask;
    var opts = tasks.map(function (t) {
      return '<option value="' + esc(t) + '"' + (t === view.task ? " selected" : "") + ">" + esc(E.taskLabel(t)) + "</option>";
    }).join("");
    return '<label class="chip chip-task' + (unsure ? " is-unsure" : "") + '" title="' +
      (unsure ? "Dimi isn't sure about the task. Pick the right one." : "Change the task") + '">' +
      (unsure ? '<span class="chip-q" aria-hidden="true">?</span>' : "") +
      '<select data-action="task" aria-label="Task">' + opts + "</select>" +
      '<span class="chip-caret" aria-hidden="true">▾</span></label>';
  }

  // The answer length changes the numbers a lot (a model can be greener for short answers only),
  // so show the length the engine guessed and let the user correct it.
  function lengthRow(view, res) {
    var lengths = (res && res.lengths && res.lengths.length ? res.lengths : E.LENGTHS).slice();
    var cur = String(view.length || "");
    var match = lengths.filter(function (l) { return l.toLowerCase() === cur.toLowerCase(); })[0];
    if (cur && !match) { lengths.unshift(cur); match = cur; }
    var opts = lengths.map(function (l) {
      return '<option value="' + esc(l) + '"' + (l === match ? " selected" : "") + ">" +
        esc(l.charAt(0).toUpperCase() + l.slice(1).toLowerCase()) + "</option>";
    }).join("");
    return '<div class="length-row"><span class="muted small">Expected answer</span>' +
      '<label class="chip chip-task" title="Change the expected answer length">' +
      '<select data-action="length" aria-label="Expected answer length">' + opts + "</select>" +
      '<span class="chip-caret" aria-hidden="true">▾</span></label></div>';
  }

  function header(view, res) {
    var grade = view && view.reference && view.reference.grade;
    return '<header class="card-head">' +
      '<div class="brand"><img class="brand-logo" src="' + LOGO + '" alt=""><span class="brand-name">Dimi AI</span>' +
      (view ? taskSelect(view, res) : "") + "</div>" +
      (grade
        ? '<div class="eco"><span class="eco-label">Eco grade</span><span class="eco-circle ' + gradeClass(grade) + '">' + esc(grade) + "</span></div>"
        : "") +
      "</header>" + (view && view.status !== "error" ? lengthRow(view, res) : "");
  }

  function footer(res) {
    var demo = !res || res.offline || (res.view && res.view.mock);
    return '<p class="card-foot' + (demo ? " is-demo" : "") + '">' +
      (demo ? "Demo data (Demo mode is on in the Dimi popup)" : "Estimates from the MindShift environmental dataset") + "</p>";
  }

  // "0.90 Wh" + "0.34 Wh" -> "0.90 → 0.34 Wh"
  function fromTo(fmt, a, b) {
    if (a === null || a === undefined || b === null || b === undefined) return "";
    var fa = fmt(a), fb = fmt(b);
    var ua = fa.split(" ").pop(), ub = fb.split(" ").pop();
    if (ua === ub) fa = fa.slice(0, -(ua.length + 1));
    return fa + " → " + fb;
  }

  function tile(label, pct, from, to, fmt) {
    var up = pct !== null && pct < 0;
    var detail = fromTo(fmt, from, to);
    return '<div class="tile' + (up ? " is-up" : "") + '">' +
      '<span class="tile-label">' + label + "</span>" +
      '<span class="tile-pct">' + esc(E.fmtPct(pct)) + "</span>" +
      (detail ? '<span class="tile-abs">' + esc(detail) + "</span>" : "") +
      "</div>";
  }

  function confidenceText(c) {
    if (c === null || c === undefined || c === "") return "";
    if (typeof c === "number") {
      var l = c >= 0.8 ? "High" : c >= 0.6 ? "Medium" : "Low";
      return l + " confidence (" + Math.round(c * 100) + "%)";
    }
    var names = { solide: "High", incertain: "Low" }; // the API answers in French
    return (names[c] || String(c).charAt(0).toUpperCase() + String(c).slice(1)) + " confidence";
  }

  function looksFrench(text) {
    var words = String(text || "").toLowerCase().match(/[a-zàâçéèêëîïôûùüÿœ']+/g) || [];
    var fr = { le: 1, la: 1, les: 1, des: 1, une: 1, est: 1, pour: 1, avec: 1, dans: 1, que: 1, qui: 1, je: 1,
      tu: 1, vous: 1, nous: 1, pas: 1, mon: 1, ma: 1, mes: 1, "c'est": 1, "j'ai": 1, peux: 1, fais: 1,
      écris: 1, explique: 1, sur: 1, comment: 1, pourquoi: 1, du: 1, et: 1, en: 1, un: 1 };
    var n = 0;
    words.forEach(function (w) { if (fr[w]) n++; });
    return n >= 2 && n / Math.max(words.length, 1) >= 0.1;
  }

  function briefTip(view) {
    var added = BRIEF_RE.test(adapter.readText());
    var isLong = /long/i.test(String(view.length || ""));
    if (!added && !view.betterPrompt && !isLong) return "";
    var text = view.lengthSaving !== null && view.lengthSaving > 0
      ? "A shorter answer uses about " + esc(E.fmtPct(view.lengthSaving)) + " energy"
      : "A shorter answer uses less energy (not measured yet)";
    return '<div class="tip"><span class="tip-text"><strong>Answer briefly.</strong> ' + text + "</span>" +
      '<button type="button" class="btn-small" data-action="brief"' + (added ? " disabled" : "") + ">" +
      (added ? "Added ✓" : "Add") + "</button></div>";
  }

  // ---------- Render states ----------
  function renderCard() {
    var key = currentKey();
    var html;
    if (key.text.length < MIN_CHARS) html = renderEmpty();
    else if (state.loading) html = renderLoading();
    else {
      var res = currentRes();
      if (!res) html = renderFailure(state.result && state.result.res);
      else {
        var v = res.view;
        if (v.status === "ok" && v.suggestions.length) html = renderOk(v, res);
        else if (v.status === "already_optimal") html = renderOptimal(v, res);
        else if (v.status === "unknown_model") html = renderUnknownModel(v, res);
        else html = renderMessage(v, res);
      }
    }
    card.innerHTML = html;
    positionCard();
  }

  function renderEmpty() {
    return header(null) +
      '<div class="section center"><p class="muted">Type a prompt (at least ' + MIN_CHARS +
      " characters) and Dimi will suggest a greener model.</p></div>";
  }

  function renderLoading() {
    return header(null) +
      '<div class="loading" aria-busy="true">' +
      '<div class="strings" aria-hidden="true"><span></span><span></span><span></span></div>' +
      '<p class="loading-text">Dimi is listening to your prompt…</p></div>';
  }

  function renderFailure(res) {
    var err = (res && res.error) || "No answer from the extension.";
    return header(null) +
      '<div class="section center"><p class="msg-title">Couldn\'t analyse this prompt</p>' +
      '<p class="muted small">' + esc(err) + "</p>" +
      '<button type="button" class="btn btn-outline btn-inline" data-action="retry">Try again</button></div>';
  }

  function renderOk(v, res) {
    var s = mainSuggestion(v);
    var ref = v.reference;
    var refAbs = ref.abs || {}, sAbs = s.abs || {};
    var others = v.suggestions.filter(function (x) { return x !== s; });
    var qr = s.qualityRatio;
    var qPct = qr === null ? null : Math.round(qr * 100);
    var conf = confidenceText(s.confidence);

    var html = header(v, res) + detectedNote(res);

    html += '<div class="section compare">' +
      '<div class="models">' +
      '<div class="model mine"><span class="model-label">Your model</span>' +
      '<span class="model-name">' + esc(ref.model || res.siteModel || "Your model") + "</span>" +
      (ref.grade ? '<span class="chip-grade ' + gradeClass(ref.grade) + '">Grade ' + esc(ref.grade) + "</span>" : "") + "</div>" +
      '<span class="arrow" aria-hidden="true">→</span>' +
      '<div class="model theirs"><span class="model-label">Dimi suggests</span>' +
      '<span class="model-name">' + esc(s.model) + "</span>" +
      (s.grade ? '<span class="chip-grade ' + gradeClass(s.grade) + '">Grade ' + esc(s.grade) + "</span>" : "") + "</div>" +
      "</div>";
    if (qPct !== null) {
      html += '<div class="quality"><div class="quality-row"><span>Quality kept for this task</span>' +
        '<span class="quality-pct">' + qPct + "%</span></div>" +
        '<div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.min(qPct, 100) + '">' +
        '<span style="width:' + Math.min(Math.max(qPct, 0), 100) + '%"></span></div></div>';
    }
    html += "</div>";

    html += '<div class="section savings"><p class="section-title">Estimated savings per prompt</p><div class="tiles">' +
      tile("Energy", s.savings.energy, refAbs.energyWh, sAbs.energyWh, E.fmtEnergy) +
      tile("CO₂", s.savings.co2, refAbs.co2g, sAbs.co2g, E.fmtCo2) +
      tile("Water", s.savings.water, refAbs.waterMl, sAbs.waterMl, E.fmtWater) +
      "</div></div>";

    var why = whyText(s, v);
    if (conf || why) {
      html += '<div class="why">' + (conf ? '<span class="why-conf">' + esc(conf) + "</span>" : "") +
        (why ? "<span>" + esc(why) + "</span>" : "") + "</div>";
    }

    if (others.length) {
      html += '<button type="button" class="link" data-action="more" aria-expanded="' + state.showMore + '">' +
        (state.showMore ? "Hide other options" : "See " + others.length + " more") + "</button>";
      if (state.showMore) {
        html += '<ul class="more">' + others.map(function (o) {
          var up = o.savings.energy !== null && o.savings.energy < 0;
          return '<li><button type="button" class="more-row" data-action="pick" data-model="' + esc(o.model) + '">' +
            '<span class="more-name">' + esc(o.model) +
            (reach(o).choosable ? "" : '<span class="more-na">Not selectable on ' + esc(reach(o).where) + "</span>") + "</span>" +
            (o.grade ? '<span class="chip-grade ' + gradeClass(o.grade) + '">' + esc(o.grade) + "</span>" : "") +
            '<span class="more-pct' + (up ? " is-up" : "") + '">' + esc(E.fmtPct(o.savings.energy)) + " energy</span>" +
            "</button></li>";
        }).join("") + "</ul>";
      }
    }

    html += briefTip(v);
    var r = reach(s), other = r.other;
    html += '<div class="actions">' +
      (r.choosable
        ? '<button type="button" class="btn btn-fill" data-action="switch">' +
          (other ? "Open in " + esc(other.label) : "Switch model") + "</button>"
        : "") +
      '<button type="button" class="btn btn-outline" data-action="keep">Keep mine</button></div>';
    if (!r.choosable) {
      html += '<p class="muted small switch-note">' + esc(s.model) + " is not selectable on " + esc(r.where) +
        ": it's in the data, but the site's model menu doesn't offer it. It shows how much a lighter model could save.</p>";
    } else if (other) {
      html += '<p class="muted small switch-note">' + esc(s.model) + " is not on " + esc(siteLabel()) + ". Dimi opens " +
        esc(other.label) + " in a new tab with your prompt" +
        (other.site ? " already in the box. Check the model there, then press Send." : " copied. Paste it there (Ctrl+V) and choose " + esc(s.model) + ".") +
        "</p>";
    }
    return html + footer(res);
  }

  // "Detected GPT-5.2 Thinking: closest model in the data" when the site's model isn't in the dataset.
  function detectedNote(res) {
    if (!res || !res.approx || !res.siteModel) return "";
    return '<p class="muted small detected-note">Detected “' + esc(res.siteModel) + "”, not in the data yet: Dimi uses the closest model. " +
      "Pick another one in <strong>My model</strong> (Dimi popup) if it's wrong.</p>";
  }

  // The engine explains in French ("maths : score 85 contre 73, énergie -82 %"): rewrite it in English.
  function whyText(s, v) {
    var m = String(s.why || "").match(/score\s+([\d.]+)\s+contre\s+([\d.]+)/i);
    if (m) {
      return "Scores " + m[1] + " vs " + m[2] + " for your model on " + String(v.taskLabel || "this task").toLowerCase() +
        (s.savings.energy !== null ? ", with " + Math.round(s.savings.energy) + "% less energy." : ".");
    }
    return looksFrench(s.why) ? "" : s.why;
  }

  function renderOptimal(v, res) {
    var model = v.reference.model || res.siteModel || "Your model";
    // "Already optimal" only means no greener model keeps the quality asked for. With a poor grade
    // the model still uses a lot of energy compared with the whole dataset: don't call it green.
    if (/^[CDE]$/.test(v.reference.grade || "")) {
      return header(v, res) + detectedNote(res) +
        '<div class="section center"><p class="msg-title">No greener model keeps this quality</p>' +
        '<p class="muted small">' + esc(model) + " uses more energy than most models (grade " + esc(v.reference.grade) +
        "), but no greener model reaches the quality you asked for on this task. Lower <strong>Quality to keep</strong>" +
        " in the Dimi popup (for example 90 %) to see greener options.</p></div>" +
        briefTip(v) +
        '<div class="actions"><button type="button" class="btn btn-outline" data-action="keep">Keep mine</button></div>' +
        footer(res);
    }
    return header(v, res) + detectedNote(res) +
      '<div class="section happy"><span class="happy-icon" aria-hidden="true">🌿</span>' +
      '<p class="msg-title">You\'re already on a green choice 🌿</p>' +
      '<p class="muted small">' + esc(model + " is the greenest model that keeps the quality this task needs" +
        (v.length ? " for a " + String(v.length).toLowerCase() + " answer" : "") + ". Expecting a shorter answer? Change it above.") + "</p></div>" +
      briefTip(v) +
      '<div class="actions"><button type="button" class="btn btn-outline" data-action="close">Great, keep it</button></div>' +
      footer(res);
  }

  function renderUnknownModel(v, res) {
    var models = (res.models || []).slice();
    var opts = '<option value="" selected disabled>Choose your model…</option>' + models.map(function (m) {
      return '<option value="' + esc(m) + '">' + esc(m) + "</option>";
    }).join("");
    return header(v, res) +
      '<div class="section"><p class="msg-title">Which model are you using?</p>' +
      '<p class="muted small">Dimi couldn\'t match ' + (res.siteModel ? "“" + esc(res.siteModel) + "”" : "this site's model") +
      " to its dataset. Your choice is saved; switch back to Auto-detect in the Dimi popup.</p>" +
      '<select class="select" data-action="model" aria-label="Your model">' + opts + "</select></div>" +
      footer(res);
  }

  function renderMessage(v, res) {
    var titles = {
      no_score: "No quality score for this task yet",
      no_data: "No data for this task yet",
      ok: "No greener option found",
      error: "Couldn't analyse this prompt"
    };
    var model = (v.reference && v.reference.model) || (res && res.siteModel) || "this model";
    var task = String(v.taskLabel || "this task").toLowerCase();
    // The API writes its messages in French: show our own English text instead.
    var texts = {
      no_score: "The dataset has no " + task + " score for " + model + " at this answer length, so Dimi can't compare it. " +
        "Change the task above, or pick another model in My model (Dimi popup).",
      no_data: "The dataset has no models with a " + task + " score for this answer length. Try another task above.",
      ok: "No model in the dataset is greener while keeping the quality you asked for."
    };
    var detail = texts[v.status] || (v.mock ? v.message : "");
    var isError = v.status === "error" || !titles[v.status];
    return header(v, res) + detectedNote(res) +
      '<div class="section center"><p class="msg-title">' + esc(titles[v.status] || titles.error) + "</p>" +
      (detail ? '<p class="muted small">' + esc(detail) + "</p>" : "") +
      (isError ? '<button type="button" class="btn btn-outline btn-inline" data-action="retry">Try again</button>' : "") +
      "</div>" + footer(res);
  }

  // ---------- Card actions ----------
  function baseEntry(kind, view, s) {
    return {
      kind: kind,
      site: adapter.name,
      task: view.task,
      from: view.reference.model || (state.result && state.result.model) || "",
      to: s ? s.model : "",
      energyPct: s ? s.savings.energy : null,
      co2Pct: s ? s.savings.co2 : null,
      waterPct: s ? s.savings.water : null
    };
  }

  // A switch that couldn't be confirmed: kept in the history, but it saves nothing.
  function attemptOf(entry) {
    return Object.assign({}, entry, { kind: "switch_attempt", energyPct: null, co2Pct: null, waterPct: null,
      energyWh: 0, co2g: 0, waterMl: 0 });
  }

  // Toast after a menu pick, saying exactly what happened.
  function pickMessage(pick, model) {
    var item = pick.label ? "“" + pick.label + "”" : "“" + model + "”";
    if (pick.clicked) return "Selected " + item + (pick.label ? " (" + model + ")" : "") + ". Check it before sending 🌿";
    if (pick.reason === "no_button") return "Couldn't find the model menu. Choose " + item + " yourself 🌿";
    return "Opened the model menu. Choose " + item + " 🌿";
  }

  function onSwitch() {
    var res = currentRes();
    if (!res) return;
    var v = res.view, s = mainSuggestion(v);
    if (!s) return;
    var r = reach(s);
    if (!r.choosable) return;
    var entry = baseEntry("switch", v, s);
    var saving = E.absoluteSaving(v, s);
    entry.energyWh = saving.energyWh;
    entry.co2g = saving.co2g;
    entry.waterMl = saving.waterMl;
    entry.estimated = saving.estimated;
    var other = r.other;
    entry.toProvider = other ? other.key : E.siteProvider(adapter.name);
    closeCard();

    if (other) {
      // Another provider: the extension can't change the model in that account, so it opens the site
      // with the prompt. The clipboard copy is a backup in case the prompt box can't be filled there.
      // A site with Dimi on it records the switch once its prompt box is filled; any other site can't
      // confirm anything, so only the attempt is recorded.
      var prompt = adapter.readText();
      copyText(prompt);
      var msg = { type: "openProvider", model: s.model, company: s.company, prompt: prompt, from: siteLabel() };
      if (other.site) msg.entry = entry;
      send(msg).then(function (resp) {
        if (!resp || !resp.ok) {
          send({ type: "record", entry: attemptOf(entry) });
          showToast("Couldn't open " + other.label + ". Your prompt is copied: open it yourself and paste it (Ctrl+V).", 7000);
        } else if (!other.site) send({ type: "record", entry: attemptOf(entry) });
      });
      return;
    }

    // Same provider: click the model in the site's own menu. Savings count only if the click happened.
    adapter.selectModel(s.model).then(function (pick) {
      if (dead) return;
      send({ type: "record", entry: pick.clicked ? entry : attemptOf(entry) });
      showToast(pickMessage(pick, s.model), 6000);
    });
  }

  // ---------- Cross-provider switch ----------
  var SITE_LABELS = { chatgpt: "ChatGPT", claude: "Claude", gemini: "Gemini" };
  function siteLabel() { return SITE_LABELS[adapter.name] || adapter.name; }

  // Where a suggestion can be used:
  // { choosable, other (its provider when it is NOT this site, else null), where (site name for the note) }.
  // Choosable = the provider's own chat site lets the user pick that exact model (shared/sites.js).
  function reach(s) {
    var p = s && E.providerOf(s.model, s.company);
    var S = self.DimiSites;
    if (!p) return { choosable: false, other: null, where: "a chat site" };
    var here = p.key === E.siteProvider(adapter.name);
    return {
      choosable: !!S && S.choosable(p.key, s.model),
      other: here ? null : p,
      where: here ? siteLabel() : p.label
    };
  }

  function copyText(text) {
    try { if (navigator.clipboard) navigator.clipboard.writeText(text).catch(function () {}); } catch (e) { /* ignore */ }
  }

  // On page load: if the user just clicked "Open in <this site>" on another site, fill the prompt here.
  async function receiveHandoff() {
    var r = await send({ type: "takeHandoff", site: adapter.name });
    var h = r && r.ok && r.handoff;
    if (!h) return;
    // The prompt box can take a few seconds to appear on a fresh page.
    for (var i = 0; i < 40 && !dead && !adapter.findBox(); i++) await new Promise(function (ok) { setTimeout(ok, 250); });
    if (dead) return;
    var filled = false;
    if (adapter.findBox() && !adapter.readText()) filled = adapter.replaceText(h.prompt); // never overwrite what's there
    var pick = await adapter.selectModel(h.model);
    if (dead) return;
    // The switch counts only once the prompt is really here.
    if (h.entry) send({ type: "record", entry: filled ? h.entry : attemptOf(h.entry) });
    var item = "“" + (pick.label || h.model) + "”";
    showToast((filled ? "Your prompt from " + h.from + " is ready. " : "Your prompt is copied: paste it with Ctrl+V. ") +
      (pick.clicked ? "Selected " + item + ". Check it, then press Send." : "Choose " + item + " in the model menu, then press Send."), 9000);
  }

  function onKeep() {
    var res = currentRes();
    if (res) send({ type: "record", entry: baseEntry("keep", res.view, mainSuggestion(res.view)) });
    closeCard();
  }

  function onBrief() {
    var res = currentRes();
    if (!res) return;
    var v = res.view;
    var prompt = adapter.readText();
    if (BRIEF_RE.test(prompt)) return;
    var bp = (v.betterPrompt || "").trim();
    var p = prompt.trim();
    var ok;
    // better_prompt that is just the prompt plus a short instruction: use it as is.
    if (bp && bp.indexOf(p) === 0 && bp.length > p.length && bp.length - p.length <= 80) ok = adapter.replaceText(bp);
    else ok = adapter.appendText(looksFrench(prompt) ? BRIEF_FR : BRIEF_EN);
    if (!ok) { showToast("Couldn't edit the prompt box. Add “answer briefly” yourself."); return; }

    // Saving of a shorter answer, on the reference footprint (or the per-prompt baseline).
    var pct = v.lengthSaving !== null && v.lengthSaving > 0 ? v.lengthSaving : null;
    var refAbs = v.reference.abs || {};
    var entry = baseEntry("brief", v, null);
    entry.to = entry.from;
    entry.energyPct = pct;
    entry.co2Pct = pct;
    entry.waterPct = pct;
    entry.energyWh = pct ? (refAbs.energyWh != null ? refAbs.energyWh : E.BASELINE.energyWh) * pct / 100 : 0;
    entry.co2g = pct ? (refAbs.co2g != null ? refAbs.co2g : E.BASELINE.co2g) * pct / 100 : 0;
    entry.waterMl = pct ? (refAbs.waterMl != null ? refAbs.waterMl : E.BASELINE.waterMl) * pct / 100 : 0;
    entry.estimated = !(refAbs.energyWh != null);
    send({ type: "record", entry: entry });

    var b = card.querySelector('[data-action="brief"]');
    if (b) { b.textContent = "Added ✓"; b.disabled = true; }
  }

  function onPickModel(model) {
    if (!model) return;
    try {
      chrome.storage.local.set({ modelOverride: model }, function () {
        if (chrome.runtime.lastError) return;
        analyse(false);
      });
    } catch (e) {
      shutdown();
    }
  }

  card.addEventListener("click", function (e) {
    var t = e.target.closest("[data-action]");
    if (!t || t.tagName === "SELECT") return;
    var action = t.getAttribute("data-action");
    if (action === "switch") onSwitch();
    else if (action === "keep") onKeep();
    else if (action === "brief") onBrief();
    else if (action === "retry") analyse(false);
    else if (action === "close") closeCard();
    else if (action === "more") { state.showMore = !state.showMore; renderCard(); }
    else if (action === "pick") { state.mainModel = t.getAttribute("data-model"); state.showMore = false; renderCard(); }
  });

  card.addEventListener("change", function (e) {
    var t = e.target;
    var action = t.getAttribute && t.getAttribute("data-action");
    if (action === "task") { state.task = t.value || null; analyse(false); }
    else if (action === "length") { state.length = t.value || null; analyse(false); }
    else if (action === "model") onPickModel(t.value);
  });

  // Keep the site's shortcuts from stealing keys typed in the card (Escape still closes it).
  card.addEventListener("keydown", function (e) { if (e.key !== "Escape") e.stopPropagation(); });

  // ---------- Global events ----------
  btn.addEventListener("click", function (e) {
    e.preventDefault();
    e.stopPropagation();
    toggleCard();
  });

  function onKeyDown(e) {
    if (e.key === "Escape" && state.open) {
      closeCard();
      btn.focus();
    }
  }

  function onOutside(e) {
    if (!state.open) return;
    var path = e.composedPath ? e.composedPath() : [];
    if (path.indexOf(host) === -1) closeCard();
  }

  var observer = new MutationObserver(scheduleCheck);
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  document.addEventListener("input", scheduleCheck, true); // textareas change value without DOM mutations
  document.addEventListener("keydown", onKeyDown, true);
  document.addEventListener("pointerdown", onOutside, true);
  window.addEventListener("resize", position);
  window.addEventListener("scroll", position, true);
  timers.position = setInterval(position, POSITION_MS);
  position();
  checkPrompt();
  receiveHandoff();

  // Debug handle (content-script world only; the page can't see it).
  window.__dimi = { adapter: adapter, state: state, showToast: showToast, analyse: analyse, closeCard: closeCard };
})();
