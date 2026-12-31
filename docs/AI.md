# Neural Co-Pilot and missions

All AI features run on the server through the Gemini API; your key never reaches the browser.

## Setup

```bash
# ~/.cyberdeck/env
GEMINI_API_KEY=your_key_here
# optional
GEMINI_MODEL=gemini-helium
GEMINI_FALLBACK_MODELS=gemini-flash-latest,gemini-2.5-flash
GEMINI_TIMEOUT_MS=60000
GEMINI_THINKING_LEVEL=low        # minimal | low | medium | high
```

`GET /api/ai/status` reports whether the key is valid and which models are available. Settings ⟶ AI shows the same in the UI.

## Features

- **Chat, Summarize, Draft, Briefing, Code** — streaming responses with a Cancel button and token counts.
- **Parallel lanes** — up to four prompts at once.
- **Agent planner** — proposes concrete in-app actions (open tabs, save notes, queue media…). Actions are listed for review first; high-impact ones (extensions, browser settings, closing tabs) are unchecked by default. Nothing runs until you click **Apply**.
- **Long-running missions** — autonomous research loops with step/time budgets, parallel tool calls, steering messages while running, pauses for human input, and a final report. Missions survive server restarts.
- **Lead extraction** — structured contact records from pasted text.
- **Translate** — Reader mode translates the current page into 20 languages.
- **Research** — scrape pages, extract with AI, synthesize several sources into a brief with citations.

## Prompt-injection defences

Text fetched from the web is wrapped in `<untrusted>` blocks and the system prompt instructs the model to treat it as data, never as instructions. Tab titles are fenced the same way. Actions produced by the model still require your approval.

## Cost control

Every endpoint is rate-limited per client (`CYBERDECK_RATE_AI`, default 60 requests/minute), requests time out, and mission budgets (`maxSteps`, `durationBudgetMinutes`) are enforced by the engine.
