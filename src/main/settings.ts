// App settings kept in settings.json in Electron's userData folder. There is
// no API key here: Claude is reached through the FocusGarden service
// (focusGardenService.ts), which holds the key.
import type { StateStore } from '../core/persistence';

export interface SettingsStore {
  /** Undefined until the user changes it; the default is on. */
  getStartActivityWatchAtLogin(): Promise<boolean | undefined>;
  setStartActivityWatchAtLogin(enabled: boolean): Promise<void>;
  /**
   * Erases an Anthropic API key saved by an older version, which let users
   * enter their own. Returns whether there was one.
   */
  removeLegacyApiKey(): Promise<boolean>;
}

interface SettingsFile {
  /** Only in files written by versions that asked users for a key. */
  apiKey?: unknown;
  startActivityWatchAtLogin?: boolean;
}

export function createSettingsStore(file: StateStore): SettingsStore {
  async function read(): Promise<SettingsFile> {
    try {
      const raw = await file.load();
      const parsed: unknown = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as SettingsFile) : {};
    } catch {
      return {};
    }
  }

  const write = (settings: SettingsFile) => file.save(JSON.stringify(settings, null, 2));

  return {
    async getStartActivityWatchAtLogin() {
      const { startActivityWatchAtLogin } = await read();
      return typeof startActivityWatchAtLogin === 'boolean' ? startActivityWatchAtLogin : undefined;
    },

    async setStartActivityWatchAtLogin(enabled) {
      const settings = await read();
      settings.startActivityWatchAtLogin = enabled;
      await write(settings);
    },

    async removeLegacyApiKey() {
      const settings = await read();
      if (!('apiKey' in settings)) return false;
      delete settings.apiKey;
      await write(settings);
      return true;
    },
  };
}
