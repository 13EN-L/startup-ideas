// First-run setup (also reachable from Settings): checks ActivityWatch and
// the FocusGarden service that analyzes tasks. Users need no API key: the
// service holds it.
import { useId, useState } from 'react';
import type { ExternalLink, SetupStatus } from '../../shared/bridge';
import { useEscape } from './useEscape';

export interface SetupDialogProps {
  /** null while the first check is still running. */
  status: SetupStatus | null;
  onRecheck: () => Promise<void>;
  onOpenLink: (link: ExternalLink) => void;
  /** Turns starting ActivityWatch at sign-in on or off. Omit to hide the option. */
  onSetActivityWatchAutostart?: (enabled: boolean) => Promise<void>;
  /** Opens the page for editing categories and their plants. Omit to hide the option. */
  onOpenCategories?: () => void;
  /**
   * Erases tasks and the garden; 'everything' also resets
   * categories and plant mappings to the defaults. Omit to hide the option.
   */
  onResetData?: (scope: ResetScope) => Promise<void>;
  onClose: () => void;
}

/** 'progress': tasks and plants only. 'everything': categories as well. */
export type ResetScope = 'progress' | 'everything';

/**
 * Only ActivityWatch is required. The service is needed just when a task
 * stops, and being offline at launch is no reason to open setup.
 */
export function isSetupComplete(status: SetupStatus | null): boolean {
  return !!status && status.activityWatchRunning;
}

export function SetupDialog({
  status,
  onRecheck,
  onOpenLink,
  onSetActivityWatchAutostart,
  onOpenCategories,
  onResetData,
  onClose,
}: SetupDialogProps) {
  const titleId = useId();
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState<{ kind: 'error' | 'info'; text: string } | null>(null);
  useEscape(onClose);

  const [savingAutostart, setSavingAutostart] = useState(false);
  const changeAutostart = async (enabled: boolean) => {
    if (!onSetActivityWatchAutostart) return;
    setSavingAutostart(true);
    setMessage(null);
    try {
      await onSetActivityWatchAutostart(enabled);
    } catch (e) {
      setMessage({ kind: 'error', text: `Could not change the sign-in setting: ${(e as Error).message}` });
    } finally {
      setSavingAutostart(false);
    }
  };

  const recheck = async () => {
    setChecking(true);
    try {
      await onRecheck();
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="overlay">
      <div className="popup popup--setup" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <h2 id={titleId} className="popup__title">
          Set up FocusGarden
        </h2>

        {status === null ? (
          <p>Checking your setup…</p>
        ) : (
          <>
            <section className="setup-step">
              <h3 className="setup-step__title">
                <span className={`setup-step__mark setup-step__mark--${status.activityWatchRunning ? 'ok' : 'todo'}`} aria-hidden="true">
                  {status.activityWatchRunning ? '✓' : '1'}
                </span>
                ActivityWatch
              </h3>
              {status.activityWatchRunning ? (
                <p>ActivityWatch is running. FocusGarden can see which apps and sites you use during a task.</p>
              ) : status.activityWatchBundled ? (
                <>
                  <p>
                    ActivityWatch comes with FocusGarden but couldn't be started. FocusGarden needs it to see which apps
                    and sites you use during a task.
                  </p>
                  <div className="setup-step__actions">
                    <button type="button" className="btn" onClick={recheck} disabled={checking}>
                      {checking ? 'Starting…' : 'Try again'}
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p>
                    ActivityWatch isn't running. FocusGarden uses this free app to see which apps and sites you use
                    during a task. Install it, start it, then check again.
                  </p>
                  <div className="setup-step__actions">
                    <button type="button" className="btn" onClick={() => onOpenLink('activityWatchDownload')}>
                      Download ActivityWatch
                    </button>
                    <button type="button" className="btn btn--secondary" onClick={recheck} disabled={checking}>
                      {checking ? 'Checking…' : 'Check again'}
                    </button>
                  </div>
                </>
              )}
              {status.activityWatchAutostart !== 'unavailable' && onSetActivityWatchAutostart && (
                <label className="setup-toggle">
                  <input
                    type="checkbox"
                    checked={status.activityWatchAutostart === 'on'}
                    disabled={savingAutostart}
                    onChange={(e) => void changeAutostart(e.target.checked)}
                  />
                  <span>
                    Start ActivityWatch when I sign in
                    <small>
                      Keeps tracking after a restart, even before you open FocusGarden. Only ActivityWatch needs to be
                      running to record a task.
                    </small>
                  </span>
                </label>
              )}
              {message && (
                <p className={`setup-message setup-message--${message.kind}`} role={message.kind === 'error' ? 'alert' : 'status'}>
                  {message.text}
                </p>
              )}
            </section>

            <section className="setup-step">
              <h3 className="setup-step__title">
                <span className={`setup-step__mark setup-step__mark--${status.classifier === 'ready' ? 'ok' : 'todo'}`} aria-hidden="true">
                  {status.classifier === 'ready' ? '✓' : '2'}
                </span>
                Task analysis
              </h3>
              {status.classifier === 'ready' ? (
                <p>Connected to the FocusGarden service. There's no API key to set up.</p>
              ) : (
                <>
                  <p>
                    {status.classifier === 'unreachable'
                      ? "Can't reach the FocusGarden service. Check your internet connection: you need to be online when you stop a task so it can be analyzed."
                      : "The FocusGarden service isn't set up yet, so tasks can't be analyzed. Try again later."}
                  </p>
                  <div className="setup-step__actions">
                    <button type="button" className="btn btn--secondary" onClick={recheck} disabled={checking}>
                      {checking ? 'Checking…' : 'Check again'}
                    </button>
                  </div>
                </>
              )}
              <p className="setup-step__note">
                When a task stops, the names of the apps, websites and searches you used during it are sent through the
                FocusGarden service to Claude, which labels each one on- or off-task, and then to Google's Gemini, which
                double-checks those labels. Gemini also checks each task name you type before the task starts. Google may
                use what is sent to Gemini to improve its products, and people at Google may read it. Time away from the
                computer is never sent, and the FocusGarden service stores nothing.
              </p>
            </section>

            <section className="setup-step">
              <h3 className="setup-step__title">
                <span className={`setup-step__mark setup-step__mark--${status.websiteTracking === 'extension' ? 'ok' : 'optional'}`} aria-hidden="true">
                  {status.websiteTracking === 'extension' ? '✓' : '3'}
                </span>
                Website tracking (optional)
              </h3>
              {status.websiteTracking === 'extension' ? (
                <p>The ActivityWatch browser extension is connected. FocusGarden sees the exact websites and searches you use.</p>
              ) : (
                <>
                  <p>
                    FocusGarden reads page titles from your browser window, so it already sees websites and Google searches.
                    For exact websites and searches on every search engine, add the ActivityWatch browser extension, browse
                    for a moment, then click Check for the extension.
                  </p>
                  <div className="setup-step__actions">
                    <button type="button" className="btn btn--secondary" onClick={() => onOpenLink('webWatcherChrome')}>
                      Chrome / Edge extension
                    </button>
                    <button type="button" className="btn btn--secondary" onClick={() => onOpenLink('webWatcherFirefox')}>
                      Firefox add-on
                    </button>
                    <button type="button" className="link-button setup-step__recheck" onClick={recheck} disabled={checking}>
                      {checking ? 'Checking…' : 'Check for the extension'}
                    </button>
                  </div>
                </>
              )}
            </section>

            {onOpenCategories && (
              <section className="setup-step">
                <h3 className="setup-step__title">Categories &amp; plants</h3>
                <p>Rename, add or remove task categories, and choose which plant each category grows.</p>
                <div className="setup-step__actions">
                  <button type="button" className="btn btn--secondary" onClick={onOpenCategories}>
                    Modify categories and plant mappings
                  </button>
                </div>
              </section>
            )}

            {onResetData && <ResetDataStep onReset={onResetData} />}
          </>
        )}

        <button type="button" className="btn" onClick={onClose}>
          {isSetupComplete(status) ? 'Close' : 'Skip for now'}
        </button>
      </div>
    </div>
  );
}

const RESET_OPTIONS: Record<ResetScope, { button: string; question: string; done: string }> = {
  progress: {
    button: 'Reset only tasks and plants',
    question: 'Erase all your tasks and your garden? Your categories and plant mappings stay as they are.',
    done: 'Your tasks and plants were reset.',
  },
  everything: {
    button: 'Reset categories, tasks, and plants',
    question: 'Erase all your tasks and your garden, and put the categories and plant mappings back to the defaults?',
    done: 'All data was reset.',
  },
};

/** The two reset options, each behind a confirmation because it can't be undone. */
function ResetDataStep({ onReset }: { onReset: (scope: ResetScope) => Promise<void> }) {
  const [phase, setPhase] = useState<'idle' | 'confirming' | 'resetting' | 'done'>('idle');
  const [scope, setScope] = useState<ResetScope>('progress');
  const [error, setError] = useState<string | null>(null);

  const confirm = (next: ResetScope) => {
    setScope(next);
    setError(null);
    setPhase('confirming');
  };

  const reset = async () => {
    setPhase('resetting');
    setError(null);
    try {
      await onReset(scope);
      setPhase('done');
    } catch (e) {
      setError(`Could not reset your data: ${(e as Error).message}`);
      setPhase('confirming');
    }
  };

  return (
    <section className="setup-step">
      <h3 className="setup-step__title">Your data</h3>
      {phase === 'idle' || phase === 'done' ? (
        <>
          <p>
            Resetting erases every task, plant, prestige and trophy. You can keep your categories and plant mappings
            or reset them too.
          </p>
          <div className="setup-step__actions">
            <button type="button" className="btn btn--secondary" onClick={() => confirm('progress')}>
              {RESET_OPTIONS.progress.button}
            </button>
            <button type="button" className="btn btn--secondary" onClick={() => confirm('everything')}>
              {RESET_OPTIONS.everything.button}
            </button>
          </div>
          {phase === 'done' && (
            <p className="setup-message setup-message--info" role="status">
              {RESET_OPTIONS[scope].done}
            </p>
          )}
        </>
      ) : (
        <>
          <p>
            <strong>This can't be undone.</strong> {RESET_OPTIONS[scope].question}
          </p>
          <div className="setup-step__actions">
            <button type="button" className="btn btn--danger" onClick={reset} disabled={phase === 'resetting'}>
              {phase === 'resetting' ? 'Erasing…' : 'Yes, erase everything'}
            </button>
            <button type="button" className="btn btn--secondary" onClick={() => setPhase('idle')} disabled={phase === 'resetting'}>
              Cancel
            </button>
          </div>
        </>
      )}
      {error && (
        <p className="setup-message setup-message--error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
