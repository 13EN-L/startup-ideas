// settings.json: the ActivityWatch sign-in preference, and cleanup of the
// API keys older versions asked users for
import { describe, expect, it, vi } from 'vitest';
import type { StateStore } from '../../src/core/persistence';
import { createSettingsStore } from '../../src/main/settings';

function memoryFile(initial: string | null = null) {
  const file = {
    data: initial,
    load: vi.fn(async (): Promise<string | null> => file.data),
    save: vi.fn(async (s: string) => {
      file.data = s;
    }),
  };
  return file satisfies StateStore;
}

describe('createSettingsStore: start ActivityWatch at sign-in', () => {
  it('is unset until changed, then remembered', async () => {
    const file = memoryFile();
    const store = createSettingsStore(file);
    await expect(store.getStartActivityWatchAtLogin()).resolves.toBeUndefined();
    await store.setStartActivityWatchAtLogin(false);
    await expect(createSettingsStore(file).getStartActivityWatchAtLogin()).resolves.toBe(false);
  });

  it('ignores a value that is not true or false', async () => {
    const store = createSettingsStore(memoryFile('{"startActivityWatchAtLogin":"yes"}'));
    await expect(store.getStartActivityWatchAtLogin()).resolves.toBeUndefined();
  });

  it.each([['not json'], ['[1,2]'], ['null']])('treats a corrupt file (%s) as empty', async (raw) => {
    await expect(createSettingsStore(memoryFile(raw)).getStartActivityWatchAtLogin()).resolves.toBeUndefined();
  });
});

describe('createSettingsStore: keys saved by older versions', () => {
  it('erases a saved API key and keeps the other settings', async () => {
    const file = memoryFile(
      JSON.stringify({ apiKey: { encoding: 'os-encrypted', value: 'c2VjcmV0' }, startActivityWatchAtLogin: false }),
    );
    await expect(createSettingsStore(file).removeLegacyApiKey()).resolves.toBe(true);
    expect(JSON.parse(file.data!)).toEqual({ startActivityWatchAtLogin: false });
  });

  it('does nothing (and writes nothing) when there is no key', async () => {
    const file = memoryFile(JSON.stringify({ startActivityWatchAtLogin: true }));
    await expect(createSettingsStore(file).removeLegacyApiKey()).resolves.toBe(false);
    await expect(createSettingsStore(memoryFile()).removeLegacyApiKey()).resolves.toBe(false);
    expect(file.save).not.toHaveBeenCalled();
  });
});
