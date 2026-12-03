# FocusGarden Worker

A [Cloudflare Worker](https://developers.cloudflare.com/workers/) that keeps FocusGarden's API keys off GitHub and out of installed apps. The keys are **Worker secrets**: encrypted values stored in the Cloudflare account and readable only by this Worker's code.

```
FocusGarden app ──(no key)──► this Worker ──(secret key)──► Claude API
```

## Routes

| Route | What it does |
| --- | --- |
| `GET /health` | `{"ok":true,"claude":true,"gemini":true}`: which keys are stored (never the keys themselves). |
| `POST /v1/messages` | Relays a Claude request, **only** if it is FocusGarden's activity classification: the classifier model, its exact system prompt and output format, up to 4096 output tokens, up to 5 plain-text turns starting with a task, under 256 KB ([src/claudeRequest.ts](src/claudeRequest.ts)). Everything else gets `403`. |

| `POST /gemini/verify-task` | `{task, category}` → `{approved, reason}`: Gemini 3.5 Flash-Lite judges whether a typed task is a real task that can be done on a computer; `reason` is one short sentence when it isn't. |
| `POST /gemini/check-classification` | `{task: {name, categoryLabel}, activities}` (with Claude's labels) → `{classifications}`: Gemini's final label for every activity, or an error if its answer doesn't cover every activity exactly once. |

The Gemini prompts are written here ([src/gemini.ts](src/gemini.ts)), not sent by the app, so the Gemini key can't be used for anything else; editing them only needs `npm run deploy`, no app update. The app treats any Gemini failure as "no objection": the task starts, or Claude's labels stand.

Anyone can find the Worker's address in an installed app, so these checks, plus a limit of 20 requests a minute per caller address for Claude and another 20 for Gemini, stop it from being used as free AI access. Also set a **monthly spend limit** on the Anthropic key in the Claude Console as a final safety net.

Request bodies (users' app names, page titles and searches) are relayed, never stored. Logs record only request metadata and errors.

If the classifier's prompt or output format changes, redeploy the Worker together with the app release; `tests/unit/worker/` fails if the two disagree.

## One-time setup

Run these from this folder (`cloudflare-worker/`):

```sh
npm install
npx wrangler login                          # opens the browser; allow access
npm run deploy                              # prints https://focusgarden-api.<subdomain>.workers.dev
npx wrangler secret put ANTHROPIC_API_KEY   # paste the key at the prompt (input is hidden)
npx wrangler secret put GEMINI_API_KEY
```

Then open `https://focusgarden-api.<subdomain>.workers.dev/health` in a browser and check that both keys show `true`.

## Day to day

- **Change the code:** edit `src/`, run the repo's `npm test`, then `npm run deploy` here.
- **Replace a key:** run `npx wrangler secret put ANTHROPIC_API_KEY` again. It takes effect immediately, with no app update.
- **Watch live requests:** `npm run logs`.
- **Free plan limits:** 100,000 requests a day and 10 ms CPU per request. Waiting for Claude doesn't count as CPU.
