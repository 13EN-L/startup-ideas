import { app, BrowserWindow, ipcMain, shell } from 'electron';
import { existsSync } from 'node:fs';
import os from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';
import path from 'node:path';
import { loadState, saveState } from '../core/persistence';
import { EXTERNAL_LINKS, IPC, type ExternalLink, type SetupStatus } from '../shared/bridge';
import type { ActiveTask, AppState } from '../shared/types';
import { ActivityWatchClient } from './activitywatch/client';
import { isWebBucket } from './activitywatch/collect';
import {
  applyAutostart,
  macLoginItem,
  windowsLoginItem,
  type AutostartState,
  type LoginItem,
} from './activitywatch/autostart';
import {
  bundledActivityWatchExecutable,
  ensureActivityWatchRunning,
  vendorPlatformDir,
  type LaunchOutcome,
} from './activitywatch/launcher';
import { createAnthropicClassifierModel } from './classifier/anthropicModel';
import { fakeProcessCompletedTask, fakeVerifyTask } from './fakeServices';
import {
  checkService,
  createServiceClient,
  describeServiceError,
  reviewClassifications,
  verifyTask,
} from './focusGardenService';
import { processCompletedTask } from './pipeline';
import { readPlantAbout } from './plantAbout';
import { createSettingsStore } from './settings';
import { createFileStore } from './storage/fileStore';

// Lets e2e tests isolate each run's saved state.
if (process.env.FOCUSGARDEN_USER_DATA) {
  app.setPath('userData', process.env.FOCUSGARDEN_USER_DATA);
}

const useFakeServices = process.env.FOCUSGARDEN_FAKE_SERVICES === '1';

function registerIpc() {
  const userData = app.getPath('userData');
  const store = createFileStore(path.join(userData, 'focusgarden-state.json'));
  const settings = createSettingsStore(createFileStore(path.join(userData, 'settings.json')));
  // Keys users entered in older versions aren't needed any more; don't keep them around.
  void settings.removeLegacyApiKey().catch(() => {});
  const activityWatch = new ActivityWatchClient();

  // Packaged builds keep ActivityWatch in resources/; `npm run dev` uses the
  // copy fetched into vendor/ by scripts/fetch-activitywatch.mjs.
  const resourcesDir = app.isPackaged
    ? process.resourcesPath
    : path.join(app.getAppPath(), 'vendor', vendorPlatformDir(process.platform, process.arch));
  const bundledExecutable = bundledActivityWatchExecutable(resourcesDir, process.platform);
  const bundled = bundledExecutable !== null && existsSync(bundledExecutable);

  // Starting at sign-in is only set up for installed builds, so `npm run dev`
  // and the e2e suite never touch the developer's own startup items.
  let loginItem: LoginItem | null = null;
  if (bundled && app.isPackaged && !useFakeServices) {
    if (process.platform === 'win32') loginItem = windowsLoginItem(app, bundledExecutable);
    if (process.platform === 'darwin') {
      loginItem = macLoginItem(path.join(os.homedir(), 'Library', 'LaunchAgents'), bundledExecutable);
    }
  }
  const syncAutostart = (preference: boolean | undefined) =>
    applyAutostart(preference, loginItem).catch((error: Error): AutostartState => {
      console.error(`Could not update ActivityWatch's sign-in setting: ${error.message}`);
      return 'off';
    });
  let autostart = settings.getStartActivityWatchAtLogin().then(syncAutostart);

  // One start attempt at a time; later callers share it.
  let starting: Promise<LaunchOutcome> | null = null;
  const ensureActivityWatch = () =>
    (starting ??= ensureActivityWatchRunning({
      isRunning: () => activityWatch.isAvailable(),
      executable: bundledExecutable,
      exists: existsSync,
      // Opened the way a double-click would: independent of FocusGarden, so it
      // keeps tracking (from the tray) after FocusGarden closes, and it inherits
      // none of FocusGarden's handles. Failures surface via the health check.
      launch: (executable) => void shell.openPath(executable),
      sleep: (ms) => sleep(ms),
    }).finally(() => {
      starting = null;
    }));

  if (!useFakeServices) void ensureActivityWatch();

  ipcMain.handle(IPC.loadState, () => loadState(store));
  ipcMain.handle(IPC.saveState, (_event, state: AppState) => saveState(store, state));

  ipcMain.handle(IPC.getSetupStatus, async (): Promise<SetupStatus> => {
    if (useFakeServices) {
      return {
        activityWatchRunning: true,
        activityWatchBundled: false,
        classifier: 'ready',
        websiteTracking: 'page-titles',
        activityWatchAutostart: 'unavailable',
      };
    }
    const service = checkService();
    const outcome = await ensureActivityWatch();
    const running = outcome === 'already-running' || outcome === 'started';
    // The extension creates its bucket the first time it reports a tab.
    const extension = running && (await activityWatch.getBuckets().catch(() => [])).some((b) => isWebBucket(b.type));
    return {
      activityWatchRunning: running,
      activityWatchBundled: bundled,
      classifier: await service,
      websiteTracking: extension ? 'extension' : 'page-titles',
      activityWatchAutostart: await autostart,
    };
  });
  ipcMain.handle(IPC.setActivityWatchAutostart, async (_event, enabled: boolean) => {
    await settings.setStartActivityWatchAtLogin(enabled === true);
    autostart = syncAutostart(enabled === true);
    await autostart;
  });
  ipcMain.handle(IPC.openExternal, async (_event, link: ExternalLink) => {
    // Only named links, so the renderer can never open an arbitrary URL.
    if (Object.hasOwn(EXTERNAL_LINKS, link)) await shell.openExternal(EXTERNAL_LINKS[link]);
  });

  // Vite serves public/ in development and copies it into dist/ for builds.
  const assetsRoot = process.env.VITE_DEV_SERVER_URL
    ? path.join(app.getAppPath(), 'public', 'assets')
    : path.join(__dirname, '../../dist/assets');
  ipcMain.handle(IPC.getPlantAbout, (_event, plant: string) => readPlantAbout(assetsRoot, String(plant)));

  ipcMain.handle(IPC.verifyTask, async (_event, input: { task?: unknown; category?: unknown }) => {
    const request = { task: String(input?.task ?? ''), category: String(input?.category ?? '') };
    return useFakeServices ? fakeVerifyTask(request) : verifyTask(request);
  });

  ipcMain.handle(IPC.finishTask, async (_event, task: ActiveTask, endedAt: number) => {
    if (useFakeServices) return fakeProcessCompletedTask(task, endedAt);

    // Restart ActivityWatch if it was quit from the tray since FocusGarden opened.
    await ensureActivityWatch();
    // Claude is reached through the FocusGarden service, which holds the API key.
    const classifier = createAnthropicClassifierModel(createServiceClient());
    try {
      // Gemini then double-checks Claude's labels; its labels are final.
      return await processCompletedTask(
        { activityWatch, classifier, reviewer: (t, classified) => reviewClassifications(t, classified) },
        task,
        endedAt,
      );
    } catch (error) {
      throw new Error(describeServiceError(error));
    }
  });
}

function createWindow() {
  // The sprout logo. Installers take theirs from build/icon.png; the window uses
  // this copy (public/ in development, copied into dist/ by Vite for builds).
  const icon = process.env.VITE_DEV_SERVER_URL
    ? path.join(app.getAppPath(), 'public', 'icon.png')
    : path.join(__dirname, '../../dist/icon.png');
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    title: 'FocusGarden',
    icon,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    void win.loadURL(devServerUrl);
  } else {
    void win.loadFile(path.join(__dirname, '../../dist/index.html'));
  }
}

// A second launch focuses the existing window instead of opening another copy
// that would fight over the same save file.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const [win] = BrowserWindow.getAllWindows();
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  void app.whenReady().then(() => {
    registerIpc();
    createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
