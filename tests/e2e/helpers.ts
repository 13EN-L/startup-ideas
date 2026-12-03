import { _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createInitialState } from '../../src/core/persistence';

export interface LaunchedApp {
  app: ElectronApplication;
  page: Page;
}

/** Launches the built app (npm run build) with fake ActivityWatch/Claude services. */
export async function launchApp(userDataDir: string): Promise<LaunchedApp> {
  // Inherited from VS Code's own Electron process; it would make our app run as plain Node.
  const { ELECTRON_RUN_AS_NODE: _ignored, ...env } = process.env;
  const app = await electron.launch({
    args: [path.resolve(__dirname, '../..')],
    env: {
      ...env,
      FOCUSGARDEN_FAKE_SERVICES: '1',
      FOCUSGARDEN_USER_DATA: userDataDir,
    } as Record<string, string>,
  });
  const page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');
  return { app, page };
}

/** A new profile that starts past the first-launch tutorial, so it doesn't cover the app. */
export async function makeUserDataDir(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), 'focusgarden-e2e-'));
  await writeFile(path.join(dir, 'focusgarden-state.json'), JSON.stringify({ ...createInitialState(), tutorialSeen: true }));
  return dir;
}

export async function removeUserDataDir(dir: string): Promise<void> {
  // Chromium can hold profile files for a moment after the app closes (EBUSY on Windows).
  await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}

export async function startTask(page: Page, name: string, category: string): Promise<void> {
  // The task box is greyed out until a category is chosen.
  await page.getByRole('combobox', { name: 'category' }).selectOption({ label: category });
  await page.getByRole('textbox', { name: 'Task name' }).fill(name);
  await page.getByRole('button', { name: 'start task' }).click();
}
