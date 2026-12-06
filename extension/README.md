# Dimi AI, Chrome extension

Dimi AI suggests the greenest AI model that keeps the quality your task needs, right inside ChatGPT, Claude and Gemini.

A small Dimi button sits on the prompt box. When you stop typing, Dimi sends your prompt and the model you are using to the Dimi engine. Its eco grade appears on the button. Click it to see the suggestion card:

- the detected task (code, writing, reasoning, math, summary, general), which you can correct;
- your model vs the greenest model that keeps the quality you asked for;
- the % of quality kept for this task;
- the energy, CO₂ and water saved per prompt (in % and, when known, in Wh, g and mL);
- **Switch model** (opens the site's model menu) or **Keep mine**;
- an optional **Answer briefly** line added to your prompt. This is the only prompt change Dimi makes. It costs no tokens: Dimi never uses an LLM to rewrite prompts.

The toolbar popup shows this week's savings and the settings. The dashboard shows totals, charts, real-world equivalents and a "1 million users" projection.

## Setup

1. Start the Dimi engine API (see the backend README), for example `uvicorn api:app --reload`, on http://127.0.0.1:8000. Check http://127.0.0.1:8000/health.
2. In Chrome, open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select this folder (`dimi-extension`).
4. Open chatgpt.com, claude.ai or gemini.google.com and type a prompt.

After a code change, click the reload icon on the Dimi AI card in `chrome://extensions`, then refresh the chat tab.

**No API? It still works.** If the API is down (or **Demo mode** is on in the popup), Dimi uses built-in sample data and labels it "Demo data" everywhere.

### Settings (popup)
- **Quality to keep**: 90 %, 95 % or 98 % (the `tolerance` sent to the engine).
- **My model**: Auto-detect (read from the site) or a fixed model from the dataset.
- **Demo mode**: always use sample data.
- **API URL**: defaults to `http://127.0.0.1:8000`. If you use another host, add it to `host_permissions` in `manifest.json` too.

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

If the engine gives no grade, the grade of your current model depends on how much energy the best suggestion saves:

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

When the engine gives only percentages, absolute savings use a per-prompt baseline of 0.9 Wh, 0.4 g CO₂ and 3.2 mL of water, and are flagged as estimated.

The "If 1 million users did this" card assumes 1,000,000 users × 15 prompts a day × 365 days, applied to your average saving per switch.

## Limits

- All figures are **estimates** from the MindShift environmental dataset, not live measurements of your prompts.
- Site labels ("ChatGPT 5 Thinking", "Sonnet 4.5") are fuzzy-matched to dataset names ("GPT-5 (high)"). A wrong match can be fixed with **My model** in the popup.
- ChatGPT, Claude and Gemini change their pages often. The CSS selectors in `content/adapters/` may need updating.
- "Switch model" opens the site's model menu, but you pick the model yourself: sites don't allow extensions to change it reliably.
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
styles/fonts.css       Poppins @font-face
assets/                logo.svg, icons/, fonts/
lib/chart.umd.min.js   Chart.js 4.4.6
tests/eco.html         quick checks for shared/eco.js (open in Chrome, see the console)
```

## Licence

MIT, see [LICENSE](LICENSE). Third-party: Chart.js (MIT), Poppins font (SIL Open Font License 1.1).
