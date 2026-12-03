import { contextBridge, ipcRenderer } from 'electron';
import type { FocusGardenBridge, IPC as SharedIPC } from '../shared/bridge';

// Sandboxed preload scripts can only require 'electron', so the channel names
// are repeated here; the type annotation fails the build if they drift.
const IPC: typeof SharedIPC = {
  loadState: 'state:load',
  saveState: 'state:save',
  finishTask: 'task:finish',
  verifyTask: 'task:verify',
  getSetupStatus: 'setup:status',
  openExternal: 'app:open-external',
  getPlantAbout: 'plants:about',
  setActivityWatchAutostart: 'setup:activitywatch-autostart',
};

const bridge: FocusGardenBridge = {
  loadState: () => ipcRenderer.invoke(IPC.loadState),
  saveState: (state) => ipcRenderer.invoke(IPC.saveState, state),
  finishTask: (task, endedAt) => ipcRenderer.invoke(IPC.finishTask, task, endedAt),
  verifyTask: (input) => ipcRenderer.invoke(IPC.verifyTask, input),
  getSetupStatus: () => ipcRenderer.invoke(IPC.getSetupStatus),
  openExternal: (link) => ipcRenderer.invoke(IPC.openExternal, link),
  getPlantAbout: (plant) => ipcRenderer.invoke(IPC.getPlantAbout, plant),
  setActivityWatchAutostart: (enabled) => ipcRenderer.invoke(IPC.setActivityWatchAutostart, enabled),
};

contextBridge.exposeInMainWorld('focusGarden', bridge);
