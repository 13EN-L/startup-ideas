# FocusGarden Product Specification

## 1. Core Workflow & ActivityWatch Integration
- **Continuous Tracking**: ActivityWatch tracks user activity (apps, websites, searches) continuously in the background. Only ActivityWatch has to be running; FocusGarden reads its history for the task window when a task stops, so FocusGarden can be closed (or the computer restarted) mid-task.
- **Bundled ActivityWatch & Start at Sign-in**: The Windows and macOS builds bundle ActivityWatch (macOS: one build per CPU architecture). FocusGarden starts it when opened and, by default, registers it to start at sign-in (Windows: per-user Run entry; macOS: user LaunchAgent), refreshed on every launch. A Settings toggle, `"Start ActivityWatch when I sign in"`, turns this off/on. The Windows uninstaller removes the entry.
- **Task Indexing**: The app indexes the timestamp between when a user starts a task and ends it.
- **Idle Removal (local)**: Idle time comes from ActivityWatch's AFK watcher (no keyboard/mouse input for 3 minutes, its default `timeout`). It is computed locally, removed from the app/website time it overlaps, and **never sent to Claude**. Time with the FocusGarden window itself in front, or on an empty browser new tab (e.g. `chrome://newtab`, `about:newtab`, or a window titled "New Tab"), is also counted as idle and is never sent to Claude.
- **Websites & Searches**: Browser time is split into websites and searches and the browser itself is not listed (no double counting). Sources, in order of preference: the `aw-watcher-web` browser extension (one entry per page as `"hostname — page title"`, e.g. `github.com — 13EN-L/startup-ideas`; searches with their query, e.g. `Google search: react hooks`), otherwise the browser window's page title (Google/DuckDuckGo/Brave results titles become searches). Settings shows whether the extension is connected and links to it; it is optional.
- **AI Classification**: Upon task completion, the remaining apps, websites and searches are bundled into a prompt sent to the **Claude API** to classify each item as *on-task* or *off-task*. Claude is used only for this on/off-task decision.
- **FocusGarden Service (no user API keys)**: Users never enter an API key. The app sends its Claude requests to the FocusGarden service, a Cloudflare Worker (`cloudflare-worker/`, `https://focusgarden-api.focusgardenserver.workers.dev`) that holds the Claude and Gemini API keys as Worker secrets, so no key is in the repo or in an installation. The Worker relays only FocusGarden's classification request (classifier model, exact system prompt and output format, capped size and length; anything else gets 403) and limits each caller address to 20 requests a minute. Setup shows "Task analysis" as connected, offline or not set up (from the Worker's `/health`); being offline doesn't open setup at launch, since the service is only needed when a task stops. Keys saved by older versions are deleted from `settings.json` on startup.
- **Gemini (3.5 Flash-Lite, free tier)**: The Worker writes both Gemini prompts itself, so the Gemini key can only be used for (1) `POST /gemini/verify-task` (the task check above) and (2) `POST /gemini/check-classification`: right after Claude labels a task's activities, Gemini reviews every label with the same rules and its labels are final; metrics are computed from them, so results look exactly as before. If the review fails or doesn't cover every activity exactly once, Claude's labels stand. The free tier lets Google use the data to improve its products and lets people at Google read it; Settings and the README say so.
- **Metrics Calculation**: The app computes total productive time, unproductive time, and idle time; together they add up to the session length.

---

## 2. Page-by-Page UI & Behavior Specifications

### A. Main Page
- **Layout**: 
  - Top 3/4ths: Blue sky background (`#c9ecf9`) with a rectangular window in the center. Title `"FocusGarden"` in top center of the window. A `"Tasks"` button inside takes the user to the Task Page.
  - Outside the window: 5 clouds displaying the names of the 5 most recently completed tasks. Clicking a cloud opens the Task Page and automatically triggers that task's result popup.
  - Bottom 1/4th: Simplified garden representation.
  - **Help**: a `"Help"` button in the same place and at the same size on the Main, Task and Garden pages: fixed 16 px from the top-right corner of the window, 96 × 44 px (the top-right recent-task cloud sits lower to leave room). It dims the page slightly, rings each element marked with help text and places a speech bubble with a tail beside it (Main: Tasks, newest cloud, garden strip, Tutorial, Settings; Task: category, task box, start task, pen, Home, newest cloud; Garden: trophies panel, first plot or the empty-garden note, Home). Bubbles go on whichever side fits on screen without covering another bubble or marked element. Any click, Escape or `"Close help"` closes it.
  - **Tutorial**: on first launch (once setup has been checked and the setup window is closed, on the Main page), a 9-step tour plays. Like Help, it dims the page lightly and rings every button or area the step talks about; the step's card is a speech bubble pointing at the first of them, placed where it fits without covering a ringed area or the Help button (centered when nothing is on screen or nothing fits). Steps and rings: welcome (none), starting a task (Tasks), the animal pen (Tasks, which leads to it), how time is judged (none), growth and trophies (garden strip), categories and plant mapping (Settings), the garden (garden strip), recent tasks (every cloud), Help/Settings/replaying (Help, Tutorial and Settings). Cards about things off the Main page carry an illustration from the app's art. Controls: Next / Back / Skip tutorial / Escape / arrow keys; the last step's button is `"Start growing"`. Finishing or skipping saves `tutorialSeen` (kept through both resets). The `"Tutorial"` button above Settings replays it.
  - A `"Settings"` button opens the setup window (ActivityWatch status with the start-at-sign-in toggle, task-analysis status, optional website-tracking extension status), closed with `"Close"` (or `"Skip for now"` while a required step is missing). A `"Modify categories and plant mappings"` button opens the Categories & plants page (section D). It also offers two resets, each after a confirmation (`"Yes, erase everything"` / `"Cancel"`): `"Reset only tasks and plants"` erases all tasks, plants, prestige and trophies but keeps the categories and their plant mappings; `"Reset categories, tasks, and plants"` also returns the categories and mappings to the defaults. The saved API key is always kept.

### B. Task Page
- **Layout & State**:
  - Top 2/3rds: Blue sky. Central rectangular window containing:
    1. Dropdown: `"category"` (Lists the user's categories; 8 by default). Once one is picked, a hint below says which plant it grows (`"Grows your Pine"`) or `"This category doesn't grow a plant"`.
    2. Text box ("Task name"): greyed out with `"choose a category first"` until a category is chosen; then it shows a faint example for that category (e.g. `"e.g. Fix the login bug in my app"` for Programming; categories the user made or renamed get `"What will you work on for <Category>?"`).
    3. Button: `"start task"` (Spawns an animal in the pen). First it shows `"Checking…"` while Gemini (through the FocusGarden service) checks that the text is a real task that can be done on a computer. Approved tasks start at once. Otherwise a dialog asks `"Are you sure you want to complete this task?"` with a one-sentence reason and `"Cancel"` (focused; returns to the text) / `"Start task"`. If the check fails (offline, Gemini quota, odd answer) the task starts as if approved.
  - Outside the window: 5 clouds showing recent completed tasks. Clicking a cloud opens a vertical rectangular popup containing:
    - Task Title at top.
    - Horizontal breakdown bar (% split between on-task, off-task, idle).
    - Subtitle `"What you did:"` followed by a scrollable region of apps, visited sites/pages and searches (showing name, its type — App / Website / Search, total non-idle time, and on/off-task status).
  - Bottom 1/3rd: Animal pen (dirt/straw field with a fenced gate).
- **Animal Pen Logic**:
  - Max **3 animals** active at once. The "start task" button grays out when 3 animals are active.
  - Each active task spawns 1 random animal from the 10-animal pool in the center of its 1/3rd region, featuring a nametag with the task name and a subtle left/right walking/flipping animation.
  - **Home Button**: Dark brown (`#4c2802`) when 0 active tasks (allowing navigation home). Grayed out (`#b7b7b7` / `#666666`) when 1 to 3 tasks are active.
  - **Completing Tasks**: Clicking an animal opens a popup showing elapsed time and a `"Stop"` button. Clicking Stop opens the fence door, and the animal walks out into the horizon and disappears, freeing up a slot; the door then swings shut. The whole sequence takes **4 seconds**: gate opens (0.8 s) as the animal sets off, the walk-out lasts 3.2 s, and the gate closes (0.8 s) after it.

### C. Garden Page
- **Layout**:
  - Top 1/3rd: Blue sky with 5 clouds with conveyor belt movement. These clouds are purely decorative: no task labels, not clickable.
  - Bottom 2/3rds: Green grass (`#7ab85f`) containing brown rectangular plant plots (90% height of the grass).
- **Plots & Layout**:
  - Up to 10 plots, one per plant. A plot only appears once a completed task has grown that plant. Each plot is labelled with the categories that grow it now (or the plant name if none do).
  - If < 5 plants, centered and symmetric. If > 5 plants, plots 1–5 are in the upper half, and plots 6–10 are in the lower half.
- **Task History (plant click)**:
  - Every completed task is stored, not only the 5 shown as clouds.
  - Clicking a plot opens a vertical popup titled `"<Plant> tasks"` (e.g. `"Pine tasks"`), noting which categories grow it now (`"Grown by Programming"`). Above the list it shows the plant's total productive (focus) time, growth stage (`"N of 6"`), growth percentage through the current 36-minute cycle (number and bar), the plant's own prestige, and a sentence or two about the plant.
  - The plant description is plain text in `public/assets/plants/<plant>/about.txt`, beside the stage images, so developers edit it the same way they swap art. A missing or empty file just hides the description.
  - Below that, a scrollable list of **all** completed tasks that grew this plant, newest first (by the plant each task grew when it completed, not by today's mappings). Each row shows the task name, its category (current name, or the saved name if the category was removed), completion date and on-task time.
  - Clicking a row opens that task's result popup (same as clicking a cloud: title, breakdown bar, `"What you did:"`) on top of the list. Closing it (Close or Esc) returns to the list.
- **Trophy & Prestige System**:
  - Global prestige counter sums up all individual plant prestiges.
  - Trophies under the FocusGarden logo in the upper left:
    - Prestige 1: Bronze Trophy
    - Prestige 10: Silver Trophy
    - Prestige 100: Gold Trophy
- **Growth Mechanics**:
  - **6 stages** per plant. Each stage takes **6 minutes** of productive time (36 minutes total per full cycle).
  - Plants grow upon *task completion* (not in real-time while viewing the garden).
  - If progress lands mid-stage, the image scales up slightly to simulate intermediate growth.
  - **Prestige Wrapping**: When a plant reaches 100% growth and receives excess minutes, the cycle wraps around to stage 1 with the remainder, and plant **prestige increments by 1**.
  - **Stage art**: each plant has one still image per stage (`public/assets/plants/<plant>/stage-1.png` … `stage-6.png`). The garden never loops through the stages on its own. A 6-frame GIF (one frame per stage, on the 1920×1439 plant canvas) is split into these images with `npm run assets:plant -- <file.gif> <plant>`.
  - **Growth Replay**: The garden remembers the growth it last showed for each plant (saved, so it survives restarts). When the garden opens with new growth, each plant starts at what was last seen and animates up to its current growth. It scales up within a stage, switches to the next stage image, and after stage 6 wraps to stage 1 with prestige +1 (the plot's prestige badge, the total prestige and the trophies update as it goes). The replay plays 60 ms per productive minute after a 0.5 s pause, capped at 5 s (e.g. 40 minutes from a fresh seed: stages 1→6, then stage 1 plus 4 minutes of growth, Prestige 1). Growth that arrives while the garden is open animates the same way. Each growth plays only once. With the system's reduced-motion setting on, the new growth shows immediately.

### D. Categories & Plants Page
- **Reached from** Settings -> `"Modify categories and plant mappings"`; `"Back to settings"` returns to the Main page with Settings open. Like the other pages it is restored after a restart.
- **Layout**: Sky with a central framed panel (scrolling inside when it doesn't fit) above a strip of grass. Left: `"Your categories"` with a count (`"8 / 20"`); right: `"Your plants"`, one card per plant showing the categories that grow it (or `"No categories"`) and its current stage and prestige (or `"Not planted yet"`). Below 1000 px wide the two columns stack.
- **Categories**: 1-20 categories. Each row shows a miniature plot with its plant, a name box (max 20 characters, with a live character count), a plant dropdown (the 10 plants or `"No plant"`) and a remove button. Names are trimmed and must be unique ignoring case; an invalid name shows why and is reverted when the box is left. A rename is saved on Enter or when leaving the box (Escape cancels); plant changes, additions and removals save immediately. Removing is disabled at 1 category and can be undone; adding is replaced by a note at 20. A new category's plant defaults to the first plant no category grows.
- **Mapping rules**: A category grows at most one plant; several categories may share one; a category may grow none (its tasks are recorded but grow nothing). The plant a task grows is fixed when it completes, using the mapping at that moment (if its category was removed while it ran, the plant it had when it started). Remapping never moves or removes existing growth.
- **Saved data**: Version 2 saves hold the categories; plants are stored by plant. Version 1 saves (fixed categories) are migrated on load: plants and past tasks are kept with their old category names, running tasks finish into their old plant, and the category list becomes the new defaults.
