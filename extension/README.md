<p align="center"><img src="assets/logo.png" alt="Dimi AI" width="96"></p>

# Dimi AI, Chrome extension

Dimi AI suggests the greenest AI model that keeps the quality your task needs, right inside ChatGPT, Claude and Gemini.

A small Dimi button sits on the prompt box. When you stop typing, Dimi sends your prompt and the model you are using to the Dimi engine. Its eco grade appears on the button. Click it to see the suggestion card:

- the detected task (code, writing, reasoning, maths, long context), which you can correct;
- the **expected answer length** (Short, Medium, Long) guessed by the engine, which you can also correct. It matters a lot: a model can be greener for short answers only;
- your model vs the greenest model that keeps the quality you asked for;
- the % of quality kept for this task;
- the energy, CO₂ and water saved per prompt (in % and, when known, in Wh, g and mL);
- **Switch model** (same site) or **Open in Gemini / ChatGPT / Claude** (other provider), or **Keep mine**. See [Switching model](#switching-model);
- an optional **Answer briefly** line added to your prompt. This is the only prompt change Dimi makes. It costs no tokens: Dimi never uses an LLM to rewrite prompts.

The toolbar popup shows this week's savings and the settings. The dashboard shows totals, charts, real-world equivalents and a "1 million users" projection.

## Setup

1. Start the Dimi engine API (see the backend README), for example `uvicorn api:app --reload`, on http://127.0.0.1:8000. Check http://127.0.0.1:8000/health.
2. In Chrome, open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the `extension/` folder of the repository (the folder that contains `manifest.json`).
4. Open chatgpt.com, claude.ai or gemini.google.com and type a prompt.

After a code change, click the reload icon on the Dimi AI card in `chrome://extensions`, then refresh the chat tab.

**API down?** The card says "Couldn't analyse this prompt" with a **Try again** button. Dimi never shows invented numbers in that case. To demo without the API, turn on **Demo mode** in the popup: Dimi then uses built-in sample data and labels it "Demo data" everywhere.

**Model newer than the dataset?** If the site shows, for example, "Opus 4.5" or "GPT-5.2 Thinking", Dimi uses the closest model of the same family ("Claude 4.1 Opus", "GPT-5 (high)") and says so on the card. If it can't tell at all, the card asks you to pick your model. You can always fix it in **My model** in the popup.

**Check you run the latest version:** in `chrome://extensions`, click **Details** on Dimi AI. The version should be **0.2.0** and the source should be the `extension/` folder of this repository. If not, **Remove** it and load the right folder again.

### Settings (popup)
- **Quality to keep**: 90 %, 95 % or 98 % (the `tolerance` sent to the engine).
- **My model**: Auto-detect (read from the site) or a fixed model from the dataset.
- **Demo mode**: always use sample data.
- **API URL**: defaults to `http://127.0.0.1:8000`. Keep the engine on your own computer: prompts are sent to this address to pick a model (they are not stored).

## How it maps to the challenge

| Challenge goal | In Dimi |
|---|---|
| Energy | Energy saving per prompt (% and Wh) on the card; daily energy chart and totals on the dashboard |
| CO₂ | CO₂ saving per prompt (% and g); total CO₂ avoided, km-by-car equivalent |
| Water | Water saving per prompt (% and mL); total water saved, glasses-of-water equivalent |
| Quality kept | "Quality kept for this task" bar; the user picks the quality to keep (90/95/98 %); suggestions never go below it |
| Behaviour change | One-click switch, "Answer briefly" tip, weekly summary, acceptance rate, 1 M users projection |

A positive % is a saving. A negative % means an increase and is shown in red as "+12 %" (for example a smaller model in a thirstier data centre).

## Eco grade

The engine API gives the grade: it compares the model's energy use with **all the models in the dataset** for that task and answer length (A = among the 20 % most frugal, E = among the 20 % most energy-hungry). This is the grade you normally see.

The table below is only a fallback, used if the engine gives no grade (for example in Demo mode): the grade of your current model depends on how much energy the best suggestion saves:

| Best energy saving | Grade |
|---|---|
| ≥ 60 % | E |
| ≥ 40 % | D |
| ≥ 20 % | C |
| ≥ 5 % | B |
| < 5 %, or already optimal | A |

## Equivalents and projection

| Equivalent | Value | Source / basis |
|---|---|---|
| Phone charge | 15 Wh | Typical smartphone battery (≈ 4,000 mAh at 3.85 V ≈ 15 Wh) |
| LED bulb | 10 W for 1 h = 10 Wh | Common 10 W LED bulb (≈ 60 W incandescent equivalent) |
| Car | 120 g CO₂ per km | Average new passenger car in the EU (EEA monitoring data, WLTP) |
| Glass of water | 250 mL | Standard glass |

These equivalents are **external data**: they do not come from the MindShift dataset. They are common reference values, chosen by us, to make the numbers easier to picture.

When the engine gives only percentages, absolute savings use a per-prompt baseline of 0.9 Wh, 0.4 g CO₂ and 3.2 mL of water, and are flagged as estimated.

**Load sample data** on the dashboard fills it with a **fictional** history (generated from the demo data) to show what the charts look like. Say so if you use it in a demo, and use **Clear data** afterwards.

The "If 1 million users did this" card assumes 1,000,000 users × 15 prompts a day × 365 days, applied to your average saving per switch.

## Switching model

A Chrome extension **cannot change the model inside your ChatGPT, Claude or Gemini account directly**: there is no public API for it, and an extension can't act in another site's account. So Dimi does the next best thing:

| Case | What Dimi does |
|---|---|
| Suggestion from the **same provider** (you're on ChatGPT, Dimi suggests another GPT model) | **Switch model** opens the site's model menu and tries to click the matching model. If it can't find it (menu changed, model in a sub-menu such as "Legacy models"), it leaves the menu open and tells you which one to pick. |
| Suggestion from **another provider that Dimi supports** (you're on ChatGPT, Dimi suggests Gemini) | The button becomes **Open in Gemini**. Dimi copies your prompt, opens gemini.google.com in a new tab, pastes the prompt in the box there and opens the model menu. **It never presses Send**: you check the model and send it yourself. |
| Suggestion from a provider Dimi doesn't run on (Mistral, Meta, DeepSeek, Grok, Kimi) | Dimi opens that provider's chat site and copies your prompt. Paste it (Ctrl+V) and pick the model. |

Limits of the switch:
- You must be signed in on the other site, and the suggested model must be available on your plan. Free plans often don't offer every model.
- The other site starts a **new conversation**: the history of your current chat is not carried over.
- Dataset names ("GPT-5 (medium)", "Gemini 2.5 Pro (AI Studio)") are not always the names shown in the site menus. Always check the selected model before sending.
- Auto-selecting the model depends on each site's page structure (`content/adapters/`), which changes often. If it stops working, Dimi falls back to opening the menu.
- The prompt hand-over expires after 3 minutes and is only kept in the browser's memory (`chrome.storage.session`), never sent anywhere.

## Troubleshooting

| What you see | Why, and what to do |
|---|---|
| "Couldn't analyse this prompt" | The engine isn't running. Start it (`uvicorn api:app --reload` at the repository root) or turn on **Demo mode**. |
| "You're already on a green choice" while you expected a suggestion | Check **Expected answer** on the card: with a Medium answer, models that are greener only for Short answers aren't suggested. |
| "No quality score for this task yet" | The dataset has no score for that model, task and length. Change the task or length, or pick another model in **My model**. |
| The card shows an old behaviour | Chrome is running an old copy: reload Dimi in `chrome://extensions`, check the version (0.2.0) and the folder, then refresh the chat tab. |
| Dimi doesn't detect the model | The site changed its page. Pick your model in **My model** for now; the selectors are in `content/adapters/`. |

## Limits

- All figures are **estimates** from the MindShift environmental dataset, not live measurements of your prompts.
- Site labels ("ChatGPT 5 Thinking", "Sonnet 4.5") are matched to dataset names ("GPT-5 (high)"). A wrong match can be fixed with **My model** in the popup.
- Results depend on the expected answer length; check it on the card.
- ChatGPT, Claude and Gemini change their pages often. The CSS selectors in `content/adapters/` may need updating.
- Model switching is best effort, see [Switching model](#switching-model).
- If the site shows a model newer than the dataset (for example "Claude Opus 4.5" or "GPT-5.2 Thinking"), Dimi uses the closest model of the same family and tier ("Claude 4.1 Opus", "GPT-5 (high)") and says so on the card. If it can't even tell the family, it asks you to choose your model.
- Demo data is clearly labelled but is not real.

## Structure

```
manifest.json          Manifest V3
background.js          service worker: the only place that calls the API
shared/eco.js          shared helpers: response normalising, grades, savings, formatting, mock data
content/main.js        button, suggestion card, toast (Shadow DOM), prompt watcher
content/adapters/      base.js (factory) + chatgpt.js, claude.js, gemini.js
content/card.css       injected UI styles
popup/                 toolbar popup
dashboard/             savings dashboard (Chart.js, with CSS fallback)
styles/tokens.css      design tokens from the Figma file
styles/fonts.css       Poppins @font-face (Regular, Medium, SemiBold, Bold from assets/fonts/)
assets/                logo.png (main logo), icons/ (16-128 px sizes of it), fonts/
lib/chart.umd.min.js   Chart.js 4.4.6 (bundled copy of the official chart.umd.min.js)
tests/eco.html         quick checks for shared/eco.js (open in Chrome, see the console)
```

## Use of an AI assistant

This extension was written with the help of an AI coding assistant (Claude, by Anthropic). The team reviewed, tested and is responsible for the code.

## Licence

MIT, see [LICENSE](LICENSE). Third-party: Chart.js (MIT), Poppins font (SIL Open Font License 1.1).
