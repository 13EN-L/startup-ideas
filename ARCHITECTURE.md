# FocusGarden architecture

How the pieces connect. FocusGarden is a desktop app (Electron), not a web
service: there is **no Python/Flask, no PostgreSQL and no AWS**. Data lives in
JSON files on the user's computer, activity comes from a local ActivityWatch
server, and the only cloud piece is a Cloudflare Worker that holds the AI API
keys and calls Claude and Gemini.

```mermaid
flowchart TB
  subgraph APP["FocusGarden (Electron 45)"]
    R["Renderer: React 19 + TypeScript, bundled by Vite<br/>Main / Task / Garden / Categories pages, Help, Tutorial<br/>src/renderer"]
    CORE["Shared domain logic (pure TypeScript)<br/>growth, tasks, categories, persistence<br/>src/core"]
    P["Preload bridge<br/>contextBridge + IPC (window.focusGarden)"]
    M["Main process: Node.js<br/>task pipeline, ActivityWatch client, classifier,<br/>FocusGarden service client, settings<br/>src/main"]
    R --- CORE
    R <-->|IPC| P
    P <-->|IPC| M
  end

  subgraph LOCAL["Also on the user's PC"]
    FILES[("JSON files in userData<br/>focusgarden-state.json (tasks, plants, categories)<br/>settings.json")]
    AW["ActivityWatch (bundled)<br/>local REST server, localhost:5600<br/>window + AFK watchers"]
    EXT["aw-watcher-web<br/>browser extension (optional)"]
    EXT -->|tab events| AW
  end

  M -->|read / write| FILES
  M -->|HTTP: buckets + events for the task's time window| AW

  subgraph CF["Cloudflare (free plan)"]
    W["Worker: focusgarden-api<br/>secrets: ANTHROPIC_API_KEY, GEMINI_API_KEY<br/>rate limit 20/min per caller per AI<br/>GET /health, POST /v1/messages,<br/>POST /gemini/verify-task, POST /gemini/check-classification<br/>cloudflare-worker/"]
  end

  CLAUDE["Anthropic API<br/>Claude Haiku (claude-haiku-5-5)<br/>labels each activity on/off-task"]
  GEMINI["Google Gemini API<br/>Gemini 3.5 Flash-Lite<br/>checks typed tasks + double-checks labels"]

  M -->|HTTPS, no key: classification request| W
  M -->|HTTPS: task check, label review, health| W
  W -->|locked relay + secret key| CLAUDE
  W -->|prompts built in the Worker + secret key| GEMINI
```

## Plain-text version

```
 USER'S COMPUTER
 ┌───────────────────────────────────────────────────────────────────────┐
 │  FocusGarden (Electron)                                               │
 │  ┌──────────────────────┐  IPC  ┌─────────┐  IPC  ┌────────────────┐  │
 │  │ Renderer             │◄─────►│ Preload │◄─────►│ Main process   │  │
 │  │ React 19 + TS (Vite) │       │ bridge  │       │ Node.js        │  │
 │  │ pages, Help,Tutorial │       └─────────┘       │ pipeline,      │  │
 │  │   + src/core logic   │                         │ AW client,     │  │
 │  └──────────────────────┘                         │ AI service     │  │
 │                                                   └───┬────────┬───┘  │
 └───────────────────────────────────────────────────────┼────────┼──────┘
        ┌────────────────────────────┐                   │        │
        │ JSON files (userData):     │◄── read/write ────┘        │
        │ state + settings           │                            │
        └────────────────────────────┘                            │
        ┌────────────────────────────┐                            │
        │ ActivityWatch :5600        │◄── HTTP (task window) ─────┤
        │ window/AFK watchers        │◄── browser extension       │
        └────────────────────────────┘    (optional)              │
                                                                  │ HTTPS
 CLOUD                                                            ▼ (no API key in the app)
 ┌───────────────────────────────────────────────────────────────────────┐
 │ Cloudflare Worker "focusgarden-api"  (API keys stored as secrets)     │
 │  /v1/messages ──► Anthropic: Claude Haiku   (on/off-task labels)      │
 │  /gemini/*    ──► Google: Gemini 3.5 Flash-Lite (task check, review)  │
 └───────────────────────────────────────────────────────────────────────┘
```

## What happens when a task stops

1. Renderer → main process (IPC `task:finish`) with the task's start time.
2. Main process asks ActivityWatch for the apps, sites and idle time in that window.
3. Main process sends the activity list to the Worker, which relays it to **Claude Haiku**.
4. Main process sends Haiku's labels to the Worker's **Gemini** review; Gemini's labels are final (Haiku's stand if Gemini fails).
5. Metrics (on-task / off-task / idle seconds) go back to the renderer, which grows the category's plant and saves state to the JSON file.

## Build, test and deploy tooling

| Area | Tools |
| --- | --- |
| Language and build | TypeScript, Vite (renderer), `tsc` (main), electron-builder (Windows/macOS/Linux installers) |
| Tests | Vitest, React Testing Library, fast-check (property tests), Playwright (Electron end-to-end), Stryker (mutation testing) |
| Cloud | Cloudflare Workers + Wrangler CLI (`cloudflare-worker/`) |
| Art | Pixel-art generators in `scripts/` (animals, scenery) |
