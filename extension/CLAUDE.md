# Dimi AI, Chrome extension (MindShift 3.0 hackathon)

Dimi AI is a Chrome extension for ChatGPT, Claude and Gemini. A 32x32 Dimi logo button sits on the prompt box. It sends the prompt and the current model to our FastAPI engine. Then it shows a suggestion card: the detected task, the current model vs the greenest model that keeps the needed quality, % quality kept, and energy/CO2/water savings. There is NO LLM prompt rewriting (it costs tokens). The only prompt change is a no-token "Answer briefly" line appended to the prompt.

## Stack rules
- Chrome Manifest V3, plain HTML/CSS/JavaScript. No React, no bundler, no npm, no ES modules in content scripts.
- Only the background service worker (`background.js`) calls the API. Content scripts, popup and dashboard talk to it with `chrome.runtime.sendMessage`.
- Injected UI (button, card, toast) lives in a Shadow DOM so the sites' CSS can't break it.
- Colours and type come only from the CSS variables in `styles/tokens.css` (from the Figma file). Font: Poppins, from `assets/fonts/poppins.ttf` declared in `styles/fonts.css`. In content scripts, @font-face must be added to the page `<head>`, not inside the shadow root.
- Persist data with `chrome.storage.local` (settings, history of switches, stats).
- `shared/eco.js` must work in a service worker AND a page: attach to `self`, not `window`.
- Keep files small and readable. The extension is loaded with "Load unpacked", so no build step.

## Engine API (teammate's FastAPI, http://127.0.0.1:8000)
- `POST /recommend` body `{"prompt": "...", "current_model": "GPT-5 (high)", "tolerance": 0.95, "task"?: "...", "length"?: "..."}`. Only `prompt` is required.
- Response: `status` (`ok`, `already_optimal`, `unknown_model`, `no_score`, `no_data`), `task`, `ask_user_to_confirm_task`, `length`, `better_prompt`, `reference`, `suggestions` (0 to 3, each with `savings` and `why`), `message`.
- In `savings`, a positive % is a saving and a NEGATIVE % means an INCREASE: show it in red as "+12%".
- `GET /models` returns the lists of models, tasks and lengths. `GET /health` returns the status.
- Model names are dataset names like "GPT-5 (high)", not what the sites show. Map site labels to dataset names.
- Task names may be French (code, redaction, raisonnement, math, resume, general). Show English labels.
- Fields that may not exist yet: eco `grade`, `quality_ratio`, absolute energy/CO2/water, real-world equivalents, saving from a shorter answer. Read them if present, otherwise compute or hide them. Never crash on a missing field.
- If the API is down, fall back to mock data and label it "Demo data" so the demo always works.

## Design (Figma file szSxRVv1RoTA6lU8jmcBYi)
Suggestion card 6:113, popup 10:2, loading 10:60, dashboard 11:2, logo 6:97.
Card layout: a header (logo, "Dimi AI", task chip, eco grade circle A to E), then "Your model → Dimi suggests" with grade chips, a "Quality kept for this task" bar, 3 savings tiles (Energy, CO₂, Water: "-62%" and "0.90 → 0.34 Wh"), then "Switch model" (filled green) and "Keep mine" (outlined) buttons, and a small footer note.
Brand green #1c830c, light #cfffa3, tint #f1fbe6, ink #14261a, gold #d4a23a. White cards with 18px radius.

## Eco grade rule (when the API gives none)
The grade of the current model depends on how much energy the best suggestion saves. ≥60% gives E, ≥40% D, ≥20% C, ≥5% B, otherwise A. `already_optimal` gives A.

## Real-world equivalents
One phone charge is 15 Wh, a 10 W LED for one hour is 10 Wh, a car emits 120 g CO2 per km, and a glass of water is 250 mL.
The "1 million users" projection assumes 1,000,000 users × 15 prompts a day × 365 days.
