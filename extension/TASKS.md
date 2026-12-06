# Dimi AI build tasks, with Claude Code prompts

Open Claude Code in `P:\dimi-extension`. It reads `CLAUDE.md` automatically, so the prompts below don't repeat the context.
Do them in order. After each task, reload the extension in `chrome://extensions` and test before moving on.
Estimated total: about 4 hours. If time runs short, tasks 1 to 6 are the demo and 7 to 10 are bonuses.

---

## Task 1: Shared helpers (`shared/eco.js`), about 25 min
```
Write shared/eco.js following CLAUDE.md. It must attach one object `self.DimiEco` and work in both the service worker and pages. Include:
1. DEFAULTS for settings: apiBase "http://127.0.0.1:8000", tolerance 0.95, demoMode false, modelOverride "".
2. normalizeResponse(raw, request) that turns any /recommend response into one stable view object: status, task, taskLabel (English), askConfirmTask, length, betterPrompt, reference {model, abs {energyWh, co2g, waterMl}, grade}, suggestions[] {model, savings {energy, co2, water} in percent, abs, qualityRatio, confidence, why, grade}, lengthSaving, message, mock. Be defensive: accept alternative key names, convert fractions (0.62) to percent, compute qualityRatio from scores when missing, and compute grades with the rule in CLAUDE.md when missing.
3. absoluteSaving(view, suggestion) returning Wh, g and mL saved for one prompt (use per-prompt baselines 0.9 Wh, 0.4 g, 3.2 mL when the API gives only percentages, and flag them as estimated).
4. equivalents(totals) and projection(perPrompt) using the constants in CLAUDE.md.
5. Formatters: fmtPct (a positive saving shows as "−62%", a negative one as "+12%"), fmtEnergy, fmtCo2, fmtWater.
6. mapSiteModel(siteLabel, datasetModels): fuzzy match of a site label like "ChatGPT 5 Thinking" or "Sonnet 4.5" to the closest dataset name.
7. mockRecommend(request): a realistic fake /recommend response (task guessed from keywords, 3 suggestions from the same provider family, one with a negative saving, __mock: true). Also an "already_optimal" case for the smallest models.
Add a small test page tests/eco.html that loads eco.js and console.logs a few normalizeResponse and fmtPct results.
```

## Task 2: Background service worker (`background.js`), about 20 min
```
Write background.js following CLAUDE.md. Use importScripts("shared/eco.js").
- Read settings from chrome.storage.local (merge with DimiEco.DEFAULTS). Set the defaults in onInstalled.
- api(path, options) with fetch to settings.apiBase and a 6 s timeout through AbortController.
- Message handlers (chrome.runtime.onMessage, async with `return true`):
  - "recommend" {prompt, siteModel, task?, length?}: current_model is settings.modelOverride, else mapSiteModel(siteModel, models). POST /recommend with tolerance. When demoMode is on or the API fails, use mockRecommend and set offline: true. Return {ok, view: normalizeResponse(...), request, offline, error, models, tasks, siteModel}. Increment stats.analysed in storage.
  - "models": GET /models cached for 5 minutes, falling back to default lists. Return {models, tasks, lengths, live}.
  - "health": GET /health and return {ok, mode: "live" | "offline" | "demo"}.
  - "record" {entry}: push {...entry, ts} into storage "history" and keep the last 1000.
  - "openDashboard": open dashboard/dashboard.html in a new tab.
Test it from the service worker console: chrome.runtime.sendMessage is not available there, so call the functions directly.
```

## Task 3: ChatGPT adapter (`content/adapters/chatgpt.js`), about 20 min
```
Write the site adapter pattern and the ChatGPT adapter.
Create content/adapters/base.js (add it to manifest.json content_scripts before the other adapters). It must define window.DimiAdapters.make(config), which returns an adapter with:
  findBox(), findAnchor(box) (the whole composer, for positioning), readText(box), appendText(text, box), replaceText(text, box), detectModel(), openModelMenu().
  Each config gives lists of CSS selectors that are tried in order (only visible elements count).
  appendText and replaceText must work on contenteditable rich editors (ProseMirror, Quill): focus, put the caret at the end with a Range, then document.execCommand("insertText"). For a textarea, use the native value setter plus an input event.
Then write the ChatGPT adapter (chatgpt.com and chat.openai.com):
  box: "#prompt-textarea", then "div.ProseMirror[contenteditable='true']"
  anchor: "form"
  model button: "button[data-testid='model-switcher-dropdown-button']"
  Clean the label so "ChatGPT 5 Thinking" becomes "GPT-5 Thinking". Default: "GPT-5".
Add a temporary console.log in content/main.js that prints readText() and detectModel() every 2 s, so I can check it on chatgpt.com.
```

## Task 4: Dimi button and prompt watcher (`content/main.js`), about 30 min
```
Write content/main.js following CLAUDE.md (remove the temporary log from task 3).
- Pick the adapter whose host matches location.hostname. Stop if none.
- Add styles/fonts.css to document.head with chrome.runtime.getURL.
- Create a fixed host div with an open Shadow DOM that loads styles/tokens.css and content/card.css with <link>. Inside: the 32x32 Dimi button (assets/logo.svg) with a small grade badge and a spinning ring for loading, a card <section> (hidden) and a toast div.
- Pin the button above the top-right corner of the composer (adapter.findAnchor). Update the position every 400 ms and on resize and scroll. Hide it when no box is found (the sites are SPAs).
- MutationObserver on document.body: when the prompt text changes and is at least 12 characters long, wait 1.2 s after typing stops, then send "recommend" to the background in silent mode and update the badge with the grade letter and its colour.
- Clicking the button toggles the card. If the stored result is for the same text and model, reuse it, otherwise fetch again. Escape or a click outside closes the card.
- Ignore stale responses with a request id.
- For now, render the card as plain text from the view object, as a placeholder. Task 5 does the real UI.
Write content/card.css with the button, badge, ring animation and toast styles, using only the tokens.css variables.
```

## Task 5: Suggestion card UI (`content/main.js` + `content/card.css`), about 45 min
```
Build the real suggestion card in content/main.js and content/card.css. Match Figma node 6:113 as described in CLAUDE.md. Width is 360 to 380 px, and it opens above the button, or below it if there is no room.
States to render from the view object:
1. Loading: spinner and "Dimi is listening to your prompt…".
2. ok: header (logo, "Dimi AI", task chip, eco grade circle), "Your model → Dimi suggests" with grade chips, the quality kept bar (hidden if qualityRatio is null), 3 savings tiles with fmtPct and "from → to" units when the absolute values exist. A negative saving makes the tile red with "+12%". Then confidence and the `why` text in a small font, and the "Switch model" / "Keep mine" buttons.
3. 2 or 3 suggestions: show the best one and a "See N more" link that lists the others (model, grade, energy %). Clicking one makes it the main suggestion.
4. ask_user_to_confirm_task: the task chip becomes a <select> styled as a chip with "?" and ▾. Changing it re-sends "recommend" with that task. Allow changing the task in every state.
5. already_optimal: happy state "You're already on a green choice 🌿".
6. unknown_model: "Which model are you using?" and a <select> filled from the models list. Picking one saves modelOverride in storage and re-analyses.
7. no_score / no_data / error: a short message, plus "Try again" for errors.
Footer note: "Estimates from the MindShift environmental dataset", or "Demo data: the Dimi API is offline" when offline or mock.
Escape all text before putting it in innerHTML.
```

## Task 6: Card actions and history, about 25 min
```
Wire the card actions in content/main.js:
- "Switch model": send "record" {kind: "switch", site, task, from, to, energyPct, co2Pct, waterPct, ...absoluteSaving(view, s)}, close the card, call adapter.openModelMenu() and show a toast: Pick "<model>" in the model menu 🌿.
- "Keep mine": record {kind: "keep", ...} and close.
- "Answer briefly" tip row, shown when better_prompt exists or length is long. The text is "A shorter answer uses about −X% energy" (use lengthSaving, or "less energy (not measured yet)"). The "Add" button appends " Please answer briefly." (or " Réponds brièvement." if the prompt looks French) with adapter.appendText. If better_prompt is only the prompt plus a short instruction, use replaceText(better_prompt). Record {kind: "brief"} and change the button to "Added ✓".
Test the whole flow on chatgpt.com with the API running, then with the API stopped (demo data).
```

## Task 7: Claude and Gemini adapters, about 25 min
```
Add the Claude and Gemini adapters with window.DimiAdapters.make (see chatgpt.js).
Claude (claude.ai): box "div.ProseMirror[contenteditable='true']", then "fieldset [contenteditable='true']". Anchor "fieldset". Model button "button[data-testid='model-selector-dropdown']". Prefix "Claude " if the label lacks it. Default "Claude Sonnet 4.5".
Gemini (gemini.google.com): box "rich-textarea .ql-editor[contenteditable='true']", then "div[contenteditable='true'][role='textbox']". Anchor "input-area-v2", ".input-area-container" or "rich-textarea". Model button "[data-test-id='bard-mode-menu-button']", then "bard-mode-switcher button". Labels like "2.5 Flash" become "Gemini 2.5 Flash". "Fast" maps to Gemini Flash and "Thinking"/"Pro" to Gemini Pro. Default "Gemini 2.5 Flash".
If a selector doesn't work, open DevTools on the site, inspect the prompt box and model button, and tell me what to change.
```

## Task 8: Popup (`popup/`), about 30 min
```
Build the toolbar popup (Figma node 10:2), 340 px wide, using the tokens.css variables.
- Header: logo, "Dimi AI", and a status pill from "health": "API online" (green), "Demo mode" (gold) or "API offline · demo data" (red).
- "This week" card: energy, CO2 and water saved from the history entries of the last 7 days (kind switch or brief), with the fmt* helpers. Add one equivalent line such as "≈ 3 phone charges" and the number of prompts analysed and switches.
- Settings: "Quality to keep" segmented control 90% / 95% / 98% (saves tolerance). "My model" select, with "Auto-detect" plus the models from "models" (saves modelOverride). A demo mode toggle (saves demoMode). The API URL in a small text input (saves apiBase).
- Button "Open dashboard" that sends "openDashboard".
Load shared/eco.js in popup.html before popup.js.
```

## Task 9: Dashboard (`dashboard/`), about 40 min
```
Build dashboard/dashboard.html, dashboard.js and dashboard.css (Figma node 11:2) with Chart.js from lib/chart.umd.min.js.
Data is the chrome.storage.local "history".
- KPI row: total energy, CO2 and water saved, the number of model switches, and the % of suggestions accepted (switch / (switch + keep)).
- Equivalents row: phone charges, km by car, glasses of water.
- A bar chart of energy saved per day over the last 7 days (brand green bars).
- A doughnut of switches by task (English task labels).
- A "If 1 million users did this" card using DimiEco.projection on the average saving per switch (MWh, tonnes of CO2, m³ of water a year), with the assumption written underneath.
- A table of the last 20 events (time, site, from → to, energy %).
- Buttons: "Load sample data" (writes about 40 realistic history entries over 7 days, for the pitch) and "Clear data" (with a confirm).
If lib/chart.umd.min.js is missing, draw simple CSS bars instead so the page never breaks.
```

## Task 10: Polish, test and submit, about 30 min
```
Review the whole extension for the hackathon demo:
1. Check manifest.json: every file is listed, web_accessible_resources cover styles/, content/card.css and assets/, and there are no unused permissions.
2. Make sure nothing throws when the API is down, when the box is not found, or after the extension reloads ("Extension context invalidated": catch it and stop quietly).
3. Check the card on ChatGPT, Claude and Gemini in light and dark mode, and check that the shadow DOM keeps the site styles out.
4. Update README.md: what Dimi does, setup (API and Load unpacked), how each feature maps to the challenge (energy, CO2, water, quality kept), the grade rule, the equivalents with sources, limits (dataset estimates, site selectors may change), and the licence.
5. Add a LICENSE file (MIT).
List anything that still needs a manual check.
```
