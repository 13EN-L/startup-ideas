// Issue #20 (with #19): app-level state persistence and restore through the bridge
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../../src/renderer/App';
import type { FocusGardenBridge, SetupStatus, TaskVerdict } from '../../src/shared/bridge';
import type { AppState, CompletedTask } from '../../src/shared/types';
import { defaultCategories } from '../../src/core/categories';
import { inCategory, makeActiveTask, makeCompletedTask, makeState, T0 } from '../fixtures';

const NOW = T0 + 20 * 60_000;
const READY: SetupStatus = { activityWatchRunning: true, activityWatchBundled: false, classifier: 'ready', websiteTracking: 'page-titles', activityWatchAutostart: 'unavailable' };

function fakeBridge(initial: AppState, finished?: CompletedTask, setup: SetupStatus = READY) {
  return {
    loadState: vi.fn(async () => initial),
    saveState: vi.fn(async (_state: AppState) => {}),
    finishTask: vi.fn(async () => finished ?? makeCompletedTask()),
    verifyTask: vi.fn(async (_input: { task: string; category: string }): Promise<TaskVerdict> => ({ approved: true })),
    getSetupStatus: vi.fn(async (): Promise<SetupStatus> => setup),
    openExternal: vi.fn(async () => {}),
    getPlantAbout: vi.fn(async (): Promise<string | null> => 'Pines are evergreen conifers.'),
    setActivityWatchAutostart: vi.fn(async (_enabled: boolean) => {}),
  } satisfies FocusGardenBridge;
}

function renderApp(bridge: FocusGardenBridge) {
  let n = 0;
  return render(
    <App bridge={bridge} clock={() => NOW} random={() => 0.35} createId={() => `new-${++n}`} />,
  );
}

const lastSaved = (bridge: ReturnType<typeof fakeBridge>) =>
  bridge.saveState.mock.calls.at(-1)?.[0] as AppState | undefined;

describe('#20 launch restore', () => {
  it('restores the Task page with Home greyed out when tasks were active', async () => {
    const bridge = fakeBridge(
      makeState({ route: 'main', activeTasks: [makeActiveTask({ name: 'Essay', animal: 'cow' })] }),
    );
    renderApp(bridge);
    expect(await screen.findByRole('button', { name: 'Essay (cow)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Home' })).toBeDisabled();
  });

  it('reopens the saved page when nothing was active', async () => {
    renderApp(fakeBridge(makeState({ route: 'garden', plants: { pine: { plant: 'pine', totalMinutes: 5 } } })));
    expect(await screen.findByTestId('plot-pine')).toBeInTheDocument();
  });

  it('opens on the Main page on first launch', async () => {
    renderApp(fakeBridge(makeState()));
    expect(await screen.findByRole('button', { name: 'Tasks' })).toBeInTheDocument();
  });

  it('keeps showing recent task clouds after a restart', async () => {
    const completed = [makeCompletedTask({ name: 'Old essay', endedAt: T0 })];
    renderApp(fakeBridge(makeState({ completedTasks: completed })));
    expect(await screen.findByRole('button', { name: 'Old essay' })).toBeInTheDocument();
  });
});

describe('first-run setup', () => {
  it('opens the setup window on launch when something is missing', async () => {
    renderApp(fakeBridge(makeState(), undefined, { activityWatchRunning: false, activityWatchBundled: false, classifier: 'ready', websiteTracking: 'page-titles', activityWatchAutostart: 'unavailable' }));
    expect(await screen.findByRole('dialog', { name: 'Set up FocusGarden' })).toBeInTheDocument();
  });

  it('stays out of the way when everything is ready', async () => {
    renderApp(fakeBridge(makeState()));
    await screen.findByRole('button', { name: 'Tasks' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it("doesn't open setup at launch just because the FocusGarden service is unreachable", async () => {
    renderApp(fakeBridge(makeState(), undefined, { ...READY, classifier: 'unreachable' }));
    await screen.findByRole('button', { name: 'Tasks' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('re-checks the FocusGarden service from Settings once back online', async () => {
    const user = userEvent.setup();
    const bridge = fakeBridge(makeState(), undefined, { ...READY, classifier: 'unreachable' });
    renderApp(bridge);
    await user.click(await screen.findByRole('button', { name: 'Settings' }));
    expect(await screen.findByText(/Can't reach the FocusGarden service/)).toBeInTheDocument();

    bridge.getSetupStatus.mockResolvedValue(READY);
    await user.click(screen.getByRole('button', { name: 'Check again' }));
    expect(await screen.findByText(/Connected to the FocusGarden service/)).toBeInTheDocument();
  });

  it('reopens from Settings on the Main page', async () => {
    renderApp(fakeBridge(makeState()));
    await userEvent.click(await screen.findByRole('button', { name: 'Settings' }));
    expect(screen.getByRole('dialog', { name: 'Set up FocusGarden' })).toBeInTheDocument();
  });
});

describe('reset all data', () => {
  it('erases tasks and the garden from Settings and saves that', async () => {
    const user = userEvent.setup();
    const bridge = fakeBridge(
      makeState({
        completedTasks: [makeCompletedTask({ name: 'Old essay', ...inCategory('programming') })],
        plants: { pine: { plant: 'pine', totalMinutes: 40 } },
      }),
    );
    renderApp(bridge);
    expect(await screen.findByRole('button', { name: 'Old essay' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Settings' }));
    await user.click(screen.getByRole('button', { name: 'Reset categories, tasks, and plants' }));
    await user.click(screen.getByRole('button', { name: 'Yes, erase everything' }));

    expect(await screen.findByText('All data was reset.')).toBeInTheDocument();
    expect(lastSaved(bridge)).toEqual(makeState());
    expect(screen.queryByRole('button', { name: 'Old essay' })).not.toBeInTheDocument();
  });

  it('can reset only tasks and plants, keeping the categories and their plants', async () => {
    const user = userEvent.setup();
    const categories = [{ id: 'c1', label: 'Gardening', plant: 'carrot' as const }];
    const bridge = fakeBridge(
      makeState({
        categories,
        completedTasks: [makeCompletedTask({ name: 'Old essay', category: 'c1', categoryLabel: 'Gardening', plant: 'carrot' })],
        plants: { carrot: { plant: 'carrot', totalMinutes: 40 } },
      }),
    );
    renderApp(bridge);
    await user.click(await screen.findByRole('button', { name: 'Settings' }));
    await user.click(screen.getByRole('button', { name: 'Reset only tasks and plants' }));
    await user.click(screen.getByRole('button', { name: 'Yes, erase everything' }));

    expect(await screen.findByText('Your tasks and plants were reset.')).toBeInTheDocument();
    expect(lastSaved(bridge)).toEqual(makeState({ categories }));
  });

  it('drops a task whose analysis finishes after the reset', async () => {
    const user = userEvent.setup();
    let finish!: (task: CompletedTask) => void;
    const bridge = fakeBridge(makeState({ route: 'task', activeTasks: [makeActiveTask({ id: 'a1', name: 'Essay', animal: 'cow' })] }));
    bridge.finishTask.mockImplementation(() => new Promise<CompletedTask>((resolve) => (finish = resolve)));
    renderApp(bridge);

    await user.click(await screen.findByRole('button', { name: 'Essay (cow)' }));
    await user.click(screen.getByRole('button', { name: 'Stop' }));
    fireEvent.animationEnd(screen.getByRole('button', { name: 'Essay (cow)' }));
    await user.click(await screen.findByRole('button', { name: 'Home' }));
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    await user.click(screen.getByRole('button', { name: 'Reset categories, tasks, and plants' }));
    await user.click(screen.getByRole('button', { name: 'Yes, erase everything' }));
    await screen.findByText('All data was reset.');

    finish(makeCompletedTask({ name: 'Essay' }));
    await waitFor(() => expect(lastSaved(bridge)).toEqual(makeState()));
    expect(screen.queryByRole('button', { name: 'Essay' })).not.toBeInTheDocument();
  });
});

describe('#20 saving state', () => {
  it('saves the page when navigating', async () => {
    const bridge = fakeBridge(makeState());
    renderApp(bridge);
    await userEvent.click(await screen.findByRole('button', { name: 'Tasks' }));
    await waitFor(() => expect(lastSaved(bridge)?.route).toBe('task'));
  });

  it('saves a newly started task so it survives a restart', async () => {
    const user = userEvent.setup();
    const bridge = fakeBridge(makeState({ route: 'task' }));
    renderApp(bridge);

    await user.selectOptions(await screen.findByRole('combobox', { name: 'category' }), 'Media');
    await user.type(screen.getByRole('textbox', { name: 'Task name' }), 'Read chapter 4');
    await user.click(screen.getByRole('button', { name: 'start task' }));

    expect(await screen.findByRole('button', { name: 'Read chapter 4 (sheep)' })).toBeInTheDocument();
    await waitFor(() =>
      expect(lastSaved(bridge)?.activeTasks).toEqual([
        {
          id: 'new-1',
          name: 'Read chapter 4',
          category: 'media',
          categoryLabel: 'Media',
          plant: 'tomato',
          animal: 'sheep',
          slot: 0,
          startedAt: NOW,
        },
      ]),
    );
  });
});

describe('#20 Main page cloud -> Task page result popup', () => {
  it('navigates to the Task page and opens that task popup', async () => {
    const completed = makeCompletedTask({ id: 'c1', name: 'Gym session', ...inCategory('geography') });
    renderApp(fakeBridge(makeState({ completedTasks: [completed] })));
    await userEvent.click(await screen.findByRole('button', { name: 'Gym session' }));
    expect(screen.getByRole('textbox', { name: 'Task name' })).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Gym session' })).toBeInTheDocument();
  });
});

describe('#19/#17 stopping a task end to end', () => {
  it('runs the pipeline, adds a cloud, grows the plant and re-enables Home', async () => {
    const user = userEvent.setup();
    const active = makeActiveTask({ id: 'a1', name: 'Essay', animal: 'cow', ...inCategory('media') });
    const finished = makeCompletedTask({
      id: 'a1',
      name: 'Essay',
      ...inCategory('media'),
      endedAt: NOW,
      metrics: { productiveSeconds: 12 * 60, unproductiveSeconds: 0, idleSeconds: 0 },
    });
    const bridge = fakeBridge(makeState({ route: 'task', activeTasks: [active] }), finished);
    renderApp(bridge);

    await user.click(await screen.findByRole('button', { name: 'Essay (cow)' }));
    await user.click(screen.getByRole('button', { name: 'Stop' }));
    fireEvent.animationEnd(screen.getByRole('button', { name: 'Essay (cow)' }));

    expect(bridge.finishTask).toHaveBeenCalledWith(active, NOW);
    expect(await screen.findByRole('button', { name: 'Essay' })).toBeInTheDocument(); // new cloud
    expect(screen.getByRole('button', { name: 'Home' })).toBeEnabled();
    await waitFor(() => {
      const saved = lastSaved(bridge);
      expect(saved?.activeTasks).toEqual([]);
      expect(saved?.completedTasks).toEqual([finished]);
      expect(saved?.plants.tomato).toEqual({ plant: 'tomato', totalMinutes: 12, viewedMinutes: 0 });
    });
  });

  it('shows an alert if the task could not be analyzed', async () => {
    const user = userEvent.setup();
    const active = makeActiveTask({ name: 'Essay', animal: 'cow' });
    const bridge = fakeBridge(makeState({ route: 'task', activeTasks: [active] }));
    bridge.finishTask.mockRejectedValueOnce(new Error('ActivityWatch is not running'));
    renderApp(bridge);

    await user.click(await screen.findByRole('button', { name: 'Essay (cow)' }));
    await user.click(screen.getByRole('button', { name: 'Stop' }));
    fireEvent.animationEnd(screen.getByRole('button', { name: 'Essay (cow)' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/ActivityWatch is not running/);
  });
});

describe('Garden growth replay is saved as seen', () => {
  it('records the growth as viewed when the garden shows it, so a restart does not replay it', async () => {
    const bridge = fakeBridge(
      makeState({ route: 'garden', plants: { pine: { plant: 'pine', totalMinutes: 40, viewedMinutes: 4 } } }),
    );
    renderApp(bridge);
    expect(await screen.findByTestId('plot-pine')).toBeInTheDocument();
    await waitFor(() => {
      expect(lastSaved(bridge)?.plants.pine).toEqual({ plant: 'pine', totalMinutes: 40, viewedMinutes: 40 });
    });
  });

  it('saves nothing extra when the garden has no new growth', async () => {
    const bridge = fakeBridge(makeState({ route: 'garden', plants: { pine: { plant: 'pine', totalMinutes: 40 } } }));
    renderApp(bridge);
    expect(await screen.findByTestId('plot-pine')).toBeInTheDocument();
    expect(bridge.saveState).not.toHaveBeenCalled();
  });
});

describe('categories and plant mappings', () => {
  async function openCategories(user: ReturnType<typeof userEvent.setup>) {
    await user.click(await screen.findByRole('button', { name: 'Settings' }));
    await user.click(screen.getByRole('button', { name: 'Modify categories and plant mappings' }));
  }

  it('opens the categories page from Settings and goes back to Settings', async () => {
    const user = userEvent.setup();
    const bridge = fakeBridge(makeState());
    renderApp(bridge);
    await openCategories(user);

    expect(screen.getByRole('heading', { name: 'Categories & plants' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(lastSaved(bridge)?.route).toBe('categories'));

    await user.click(screen.getByRole('button', { name: /Back to settings/ }));
    expect(screen.getByRole('dialog', { name: 'Set up FocusGarden' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tasks' })).toBeInTheDocument();
  });

  it('reopens the categories page after a restart', async () => {
    renderApp(fakeBridge(makeState({ route: 'categories' })));
    expect(await screen.findByRole('heading', { name: 'Categories & plants' })).toBeInTheDocument();
  });

  it('saves edits, and the task dropdown uses them', async () => {
    const user = userEvent.setup();
    const bridge = fakeBridge(makeState());
    renderApp(bridge);
    await openCategories(user);

    await user.type(screen.getByLabelText('Add a category'), 'Gardening');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Plant for the new category' }), 'Carrot');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() =>
      expect(lastSaved(bridge)?.categories.at(-1)).toEqual({ id: 'new-1', label: 'Gardening', plant: 'carrot' }),
    );

    await user.click(screen.getByRole('button', { name: /Back to settings/ }));
    await user.click(screen.getByRole('button', { name: 'Close' }));
    await user.click(screen.getByRole('button', { name: 'Tasks' }));
    await user.selectOptions(screen.getByRole('combobox', { name: 'category' }), 'Gardening');
    expect(screen.getByRole('status')).toHaveTextContent('Grows your Carrot');
  });

  it('grows the newly mapped plant only from tasks finished after the change', async () => {
    const user = userEvent.setup();
    const active = makeActiveTask({ id: 'a1', name: 'Essay', animal: 'cow', ...inCategory('media') });
    const finished = makeCompletedTask({
      id: 'a1',
      name: 'Essay',
      ...inCategory('media'),
      endedAt: NOW,
      metrics: { productiveSeconds: 12 * 60, unproductiveSeconds: 0, idleSeconds: 0 },
    });
    const categories = defaultCategories().map((c) => (c.id === 'media' ? { ...c, plant: 'carrot' as const } : c));
    const bridge = fakeBridge(
      makeState({ route: 'task', categories, activeTasks: [active], plants: { tomato: { plant: 'tomato', totalMinutes: 30 } } }),
      finished,
    );
    renderApp(bridge);

    await user.click(await screen.findByRole('button', { name: 'Essay (cow)' }));
    await user.click(screen.getByRole('button', { name: 'Stop' }));
    fireEvent.animationEnd(screen.getByRole('button', { name: 'Essay (cow)' }));

    await waitFor(() => {
      const saved = lastSaved(bridge);
      expect(saved?.plants.carrot).toEqual({ plant: 'carrot', totalMinutes: 12, viewedMinutes: 0 });
      expect(saved?.plants.tomato).toEqual({ plant: 'tomato', totalMinutes: 30 });
      expect(saved?.completedTasks[0].plant).toBe('carrot');
    });
  });
});

describe('Gemini checks a task before it starts', () => {
  async function typeTask(user: ReturnType<typeof userEvent.setup>, name: string) {
    await user.selectOptions(await screen.findByRole('combobox', { name: 'category' }), 'Leisure');
    await user.type(screen.getByRole('textbox', { name: 'Task name' }), name);
    await user.click(screen.getByRole('button', { name: 'start task' }));
  }

  it('starts an approved task straight away', async () => {
    const user = userEvent.setup();
    const bridge = fakeBridge(makeState({ route: 'task' }));
    renderApp(bridge);
    await typeTask(user, 'Plan my trip');
    expect(await screen.findByRole('button', { name: 'Plan my trip (sheep)' })).toBeInTheDocument();
    expect(bridge.verifyTask).toHaveBeenCalledWith({ task: 'Plan my trip', category: 'Leisure' });
  });

  it('asks first when the task is flagged, and starts it only if confirmed', async () => {
    const user = userEvent.setup();
    const bridge = fakeBridge(makeState({ route: 'task' }));
    bridge.verifyTask.mockResolvedValue({ approved: false, reason: 'Running happens away from your computer.' });
    renderApp(bridge);

    await typeTask(user, 'Go for a run');
    expect(await screen.findByText('Running happens away from your computer.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('button', { name: /Go for a run \(/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'start task' }));
    await user.click(await screen.findByRole('button', { name: 'Start task' }));
    expect(await screen.findByRole('button', { name: 'Go for a run (sheep)' })).toBeInTheDocument();
    await waitFor(() => expect(lastSaved(bridge)?.activeTasks.map((t) => t.name)).toEqual(['Go for a run']));
  });
});

describe('first-launch tutorial', () => {
  it('plays on first launch and is remembered once finished or skipped', async () => {
    const user = userEvent.setup();
    const bridge = fakeBridge(makeState({ tutorialSeen: undefined }));
    renderApp(bridge);
    expect(await screen.findByRole('dialog', { name: 'Welcome to FocusGarden' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Skip tutorial' }));
    expect(screen.queryByTestId('tutorial')).not.toBeInTheDocument();
    await waitFor(() => expect(lastSaved(bridge)?.tutorialSeen).toBe(true));
  });

  it('does not play again once seen', async () => {
    renderApp(fakeBridge(makeState({ tutorialSeen: true })));
    await screen.findByRole('button', { name: 'Tasks' });
    expect(screen.queryByTestId('tutorial')).not.toBeInTheDocument();
  });

  it('waits until the setup window is closed', async () => {
    const user = userEvent.setup();
    renderApp(fakeBridge(makeState({ tutorialSeen: undefined }), undefined, { ...READY, activityWatchRunning: false }));
    await screen.findByRole('dialog', { name: 'Set up FocusGarden' });
    expect(screen.queryByTestId('tutorial')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Skip for now' }));
    expect(await screen.findByRole('dialog', { name: 'Welcome to FocusGarden' })).toBeInTheDocument();
  });

  it('waits for the Main page when the app reopens on another page', async () => {
    renderApp(fakeBridge(makeState({ tutorialSeen: undefined, route: 'garden' })));
    await screen.findByRole('button', { name: 'Home' });
    expect(screen.queryByTestId('tutorial')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Home' }));
    expect(await screen.findByRole('dialog', { name: 'Welcome to FocusGarden' })).toBeInTheDocument();
  });

  it('replays from the Tutorial button above Settings', async () => {
    const user = userEvent.setup();
    renderApp(fakeBridge(makeState()));
    await user.click(await screen.findByRole('button', { name: 'Tutorial' }));
    expect(screen.getByRole('dialog', { name: 'Welcome to FocusGarden' })).toBeInTheDocument();
    for (let i = 0; i < 8; i++) await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(screen.getByRole('button', { name: 'Start growing' }));
    expect(screen.queryByTestId('tutorial')).not.toBeInTheDocument();
  });

  it('keeps the tutorial seen through a reset', async () => {
    const user = userEvent.setup();
    const bridge = fakeBridge(makeState());
    renderApp(bridge);
    await user.click(await screen.findByRole('button', { name: 'Settings' }));
    await user.click(screen.getByRole('button', { name: 'Reset categories, tasks, and plants' }));
    await user.click(screen.getByRole('button', { name: 'Yes, erase everything' }));
    await waitFor(() => expect(lastSaved(bridge)?.tutorialSeen).toBe(true));
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByTestId('tutorial')).not.toBeInTheDocument();
  });
});
