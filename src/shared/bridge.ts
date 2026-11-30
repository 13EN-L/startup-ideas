import type { ActiveTask, AppState, CompletedTask, PlantId } from './types';

/**
 * The FocusGarden service (the Cloudflare Worker holding the Claude key):
 * reachable with its key, reachable but without a key, or not reachable.
 */
export type ClassifierStatus = 'ready' | 'not-configured' | 'unreachable';

/** Gemini's view of a typed task; not approved means "ask the user to confirm". */
export type TaskVerdict = { approved: true } | { approved: false; reason: string };

export interface SetupStatus {
  activityWatchRunning: boolean;
  /** True when this build ships its own ActivityWatch and starts it automatically. */
  activityWatchBundled: boolean;
  /** Whether tasks can be analyzed right now (needs an internet connection). */
  classifier: ClassifierStatus;
  /**
   * How websites are seen: exact sites and searches from the aw-watcher-web
   * browser extension, or page titles from browser windows without it.
   */
  websiteTracking: 'extension' | 'page-titles';
  /** Whether the bundled ActivityWatch starts at sign-in; unavailable without a bundled copy. */
  activityWatchAutostart: 'on' | 'off' | 'unavailable';
}

/** The only pages the app may open in the user's browser. */
export const EXTERNAL_LINKS = {
  activityWatchDownload: 'https://activitywatch.net/downloads/',
  webWatcherChrome: 'https://chromewebstore.google.com/detail/activitywatch-web-watcher/nglaklhklhcoonedhgnpgddginnjdadi',
  webWatcherFirefox: 'https://addons.mozilla.org/en-US/firefox/addon/aw-watcher-web/',
} as const;

export type ExternalLink = keyof typeof EXTERNAL_LINKS;

/** API the preload script exposes to the renderer as window.focusGarden. */
export interface FocusGardenBridge {
  loadState(): Promise<AppState>;
  saveState(state: AppState): Promise<void>;
  /** Runs the ActivityWatch + Claude pipeline for a stopped task. */
  finishTask(task: ActiveTask, endedAt: number): Promise<CompletedTask>;
  /** Asks the service whether a typed task can be done on a computer. Never rejects. */
  verifyTask(input: { task: string; category: string }): Promise<TaskVerdict>;
  getSetupStatus(): Promise<SetupStatus>;
  openExternal(link: ExternalLink): Promise<void>;
  /** The plant's description from assets/plants/<plant>/about.txt, or null if there is none. */
  getPlantAbout(plant: PlantId): Promise<string | null>;
  /** Turns starting ActivityWatch at sign-in on or off. */
  setActivityWatchAutostart(enabled: boolean): Promise<void>;
}

export const IPC = {
  loadState: 'state:load',
  saveState: 'state:save',
  finishTask: 'task:finish',
  verifyTask: 'task:verify',
  getSetupStatus: 'setup:status',
  openExternal: 'app:open-external',
  getPlantAbout: 'plants:about',
  setActivityWatchAutostart: 'setup:activitywatch-autostart',
} as const;
