// In-app setup: ActivityWatch check and the FocusGarden service status
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { isSetupComplete, SetupDialog, type SetupDialogProps } from '../../../src/renderer/components/SetupDialog';

function setup(overrides: Partial<SetupDialogProps> = {}) {
  const props: SetupDialogProps = {
    status: { activityWatchRunning: true, activityWatchBundled: false, classifier: 'ready' as const, websiteTracking: 'page-titles' as const, activityWatchAutostart: 'unavailable' as const },
    onRecheck: vi.fn(async () => {}),
    onOpenLink: vi.fn(),
    onClose: vi.fn(),
    ...overrides,
  };
  render(<SetupDialog {...props} />);
  return props;
}

describe('SetupDialog: ActivityWatch', () => {
  it('confirms when ActivityWatch is running', () => {
    setup({ status: { activityWatchRunning: true, activityWatchBundled: false, classifier: 'ready', websiteTracking: 'page-titles' as const, activityWatchAutostart: 'unavailable' as const } });
    expect(screen.getByText(/ActivityWatch is running/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Download ActivityWatch' })).not.toBeInTheDocument();
  });

  it('offers a download link and a re-check when it is not running', async () => {
    const props = setup({ status: { activityWatchRunning: false, activityWatchBundled: false, classifier: 'ready', websiteTracking: 'page-titles' as const, activityWatchAutostart: 'unavailable' as const } });
    expect(screen.getByText(/ActivityWatch isn't running/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Download ActivityWatch' }));
    expect(props.onOpenLink).toHaveBeenCalledWith('activityWatchDownload');
    await userEvent.click(screen.getByRole('button', { name: 'Check again' }));
    expect(props.onRecheck).toHaveBeenCalled();
  });
});

describe('SetupDialog: bundled ActivityWatch', () => {
  it('offers to start it again instead of a download when it ships with FocusGarden', async () => {
    const props = setup({ status: { activityWatchRunning: false, activityWatchBundled: true, classifier: 'ready', websiteTracking: 'page-titles' as const, activityWatchAutostart: 'unavailable' as const } });
    expect(screen.getByText(/comes with FocusGarden but couldn't be started/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Download ActivityWatch' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(props.onRecheck).toHaveBeenCalled();
  });
});

describe('SetupDialog: task analysis (the FocusGarden service)', () => {
  const status = (classifier: 'ready' | 'not-configured' | 'unreachable') => ({
    activityWatchRunning: true,
    activityWatchBundled: true,
    classifier,
    websiteTracking: 'page-titles' as const,
    activityWatchAutostart: 'unavailable' as const,
  });

  it('asks for no API key', () => {
    setup({ status: status('ready') });
    expect(screen.getByText(/Connected to the FocusGarden service/)).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(document.querySelector('input[type="password"]')).toBeNull();
  });

  it('says what is sent to Claude, and through what', () => {
    setup({ status: status('ready') });
    expect(screen.getByText(/uses Claude and Google's Gemini to judge how productive your tasks were/)).toBeInTheDocument();
    expect(screen.getByText(/Google may use what it receives to improve its products/)).toBeInTheDocument();
  });

  it('explains being offline and can check again', async () => {
    const props = setup({ status: status('unreachable') });
    expect(screen.getByText(/Can't reach the FocusGarden service/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Check again' }));
    expect(props.onRecheck).toHaveBeenCalled();
  });

  it('explains a service without its key', () => {
    setup({ status: status('not-configured') });
    expect(screen.getByText(/isn't set up yet/)).toBeInTheDocument();
  });

  it("doesn't hold up setup: only ActivityWatch is required", () => {
    expect(isSetupComplete(status('unreachable'))).toBe(true);
    expect(isSetupComplete({ ...status('ready'), activityWatchRunning: false })).toBe(false);
    expect(isSetupComplete(null)).toBe(false);
  });
});

describe('SetupDialog: website tracking', () => {
  it('says so when the browser extension is connected', () => {
    setup({ status: { activityWatchRunning: true, activityWatchBundled: true, classifier: 'ready', websiteTracking: 'extension', activityWatchAutostart: 'unavailable' } });
    expect(screen.getByText(/browser extension is connected/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Chrome / Edge extension' })).not.toBeInTheDocument();
  });

  it('explains the page-title fallback and links to the extension otherwise', async () => {
    const props = setup({ status: { activityWatchRunning: true, activityWatchBundled: true, classifier: 'ready', websiteTracking: 'page-titles', activityWatchAutostart: 'unavailable' } });
    expect(screen.getByText(/reads page titles from your browser/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Chrome / Edge extension' }));
    expect(props.onOpenLink).toHaveBeenCalledWith('webWatcherChrome');
    await userEvent.click(screen.getByRole('button', { name: 'Firefox add-on' }));
    expect(props.onOpenLink).toHaveBeenCalledWith('webWatcherFirefox');
    await userEvent.click(screen.getByRole('button', { name: 'Check for the extension' }));
    expect(props.onRecheck).toHaveBeenCalled();
  });

  it('is optional: setup is complete without the extension', async () => {
    setup({ status: { activityWatchRunning: true, activityWatchBundled: true, classifier: 'ready', websiteTracking: 'page-titles', activityWatchAutostart: 'unavailable' } });
    expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument();
  });
});

describe('SetupDialog: categories and plant mappings', () => {
  const READY = { activityWatchRunning: true, activityWatchBundled: false, classifier: 'ready' as const, websiteTracking: 'page-titles' as const, activityWatchAutostart: 'unavailable' as const };

  it('is hidden unless a handler is given', () => {
    setup({ status: READY });
    expect(screen.queryByRole('button', { name: 'Modify categories and plant mappings' })).not.toBeInTheDocument();
  });

  it('opens the categories page', async () => {
    const onOpenCategories = vi.fn();
    setup({ status: READY, onOpenCategories });
    await userEvent.click(screen.getByRole('button', { name: 'Modify categories and plant mappings' }));
    expect(onOpenCategories).toHaveBeenCalledTimes(1);
  });
});

describe('SetupDialog: reset data', () => {
  const READY = { activityWatchRunning: true, activityWatchBundled: false, classifier: 'ready' as const, websiteTracking: 'page-titles' as const, activityWatchAutostart: 'unavailable' as const };
  const ONLY_PROGRESS = 'Reset only tasks and plants';
  const EVERYTHING = 'Reset categories, tasks, and plants';

  it('is hidden unless a reset handler is given', () => {
    setup({ status: READY });
    expect(screen.queryByRole('button', { name: ONLY_PROGRESS })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: EVERYTHING })).not.toBeInTheDocument();
  });

  it.each([ONLY_PROGRESS, EVERYTHING])('asks for confirmation before "%s", and Cancel erases nothing', async (button) => {
    const onResetData = vi.fn(async () => {});
    setup({ status: READY, onResetData });
    await userEvent.click(screen.getByRole('button', { name: button }));
    expect(screen.getByText(/can't be undone/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onResetData).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: button })).toBeInTheDocument();
  });

  it('resets only tasks and plants once confirmed, and says the categories are kept', async () => {
    const onResetData = vi.fn(async () => {});
    setup({ status: READY, onResetData });
    await userEvent.click(screen.getByRole('button', { name: ONLY_PROGRESS }));
    expect(screen.getByText(/categories and plant mappings stay as they are/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Yes, erase everything' }));
    expect(onResetData).toHaveBeenCalledWith('progress');
    expect(await screen.findByText('Your tasks and plants were reset.')).toBeInTheDocument();
  });

  it('resets categories as well once confirmed, and says so', async () => {
    const onResetData = vi.fn(async () => {});
    setup({ status: READY, onResetData });
    await userEvent.click(screen.getByRole('button', { name: EVERYTHING }));
    expect(screen.getByText(/back to the defaults/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Yes, erase everything' }));
    expect(onResetData).toHaveBeenCalledWith('everything');
    expect(await screen.findByText('All data was reset.')).toBeInTheDocument();
  });

  it('shows why a reset failed', async () => {
    setup({ status: READY, onResetData: vi.fn(async () => Promise.reject(new Error('disk full'))) });
    await userEvent.click(screen.getByRole('button', { name: EVERYTHING }));
    await userEvent.click(screen.getByRole('button', { name: 'Yes, erase everything' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not reset your data: disk full');
  });
});

describe('SetupDialog: closing', () => {
  it('says "Close" when everything is ready', async () => {
    const props = setup({ status: { activityWatchRunning: true, activityWatchBundled: false, classifier: 'ready', websiteTracking: 'page-titles' as const, activityWatchAutostart: 'unavailable' as const } });
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(props.onClose).toHaveBeenCalled();
  });

  it('says "Skip for now" while something is missing', async () => {
    const props = setup({ status: { activityWatchRunning: false, activityWatchBundled: false, classifier: 'ready' as const, websiteTracking: 'page-titles' as const, activityWatchAutostart: 'unavailable' as const } });
    await userEvent.click(screen.getByRole('button', { name: 'Skip for now' }));
    expect(props.onClose).toHaveBeenCalled();
  });

  it('shows a checking state before the status arrives', () => {
    setup({ status: null });
    expect(screen.getByText(/checking/i)).toBeInTheDocument();
  });
});

describe('SetupDialog: start ActivityWatch at sign-in', () => {
  const status = (activityWatchAutostart: 'on' | 'off' | 'unavailable') => ({
    activityWatchRunning: true,
    activityWatchBundled: true,
    classifier: 'ready' as const,
    websiteTracking: 'page-titles' as const,
    activityWatchAutostart,
  });

  it('shows the current setting and changes it', async () => {
    const onSetActivityWatchAutostart = vi.fn(async (_enabled: boolean) => {});
    setup({ status: status('on'), onSetActivityWatchAutostart });
    const toggle = screen.getByRole('checkbox', { name: /Start ActivityWatch when I sign in/ });
    expect(toggle).toBeChecked();
    await userEvent.click(toggle);
    expect(onSetActivityWatchAutostart).toHaveBeenCalledWith(false);
  });

  it('turns it back on', async () => {
    const onSetActivityWatchAutostart = vi.fn(async (_enabled: boolean) => {});
    setup({ status: status('off'), onSetActivityWatchAutostart });
    await userEvent.click(screen.getByRole('checkbox', { name: /Start ActivityWatch when I sign in/ }));
    expect(onSetActivityWatchAutostart).toHaveBeenCalledWith(true);
  });

  it('is hidden when ActivityWatch is not bundled', () => {
    setup({ status: status('unavailable'), onSetActivityWatchAutostart: vi.fn(async () => {}) });
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('shows why a change failed', async () => {
    setup({ status: status('on'), onSetActivityWatchAutostart: vi.fn(async () => Promise.reject(new Error('access denied'))) });
    await userEvent.click(screen.getByRole('checkbox', { name: /Start ActivityWatch when I sign in/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('access denied');
  });
});
