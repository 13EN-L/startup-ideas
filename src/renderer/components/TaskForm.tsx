// Issue #19: "category" dropdown, "enter task" box and "start task" button.
// A category comes first: until one is chosen the task box is greyed out,
// then it shows a faint example task. Starting a task asks Gemini (through
// the FocusGarden service) whether it is a real task that can be done on a
// computer; if not, the user confirms or cancels.
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { exampleTask, plantLabel } from '../../core/categories';
import type { StartTaskInput } from '../../core/tasks';
import type { TaskVerdict } from '../../shared/bridge';
import type { Category, CategoryId } from '../../shared/types';
import { HELP } from './Help';
import { useEscape } from './useEscape';

export interface TaskFormProps {
  /** The user's categories, in dropdown order. */
  categories: Category[];
  /** True when the pen is full. */
  disabled: boolean;
  onStart: (input: StartTaskInput) => void;
  /** Gemini's verdict on a typed task. Omit to start tasks without checking. */
  onVerify?: (input: { task: string; category: string }) => Promise<TaskVerdict>;
}

type Phase = { kind: 'editing' } | { kind: 'checking' } | { kind: 'confirming'; input: StartTaskInput; reason: string };

export function TaskForm({ categories, disabled, onStart, onVerify }: TaskFormProps) {
  const [name, setName] = useState('');
  const [picked, setPicked] = useState<CategoryId | ''>('');
  const [phase, setPhase] = useState<Phase>({ kind: 'editing' });
  const inputRef = useRef<HTMLInputElement>(null);
  // A verdict that arrives after leaving the page is ignored.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // A category removed since it was picked counts as not picked.
  const category = categories.find((c) => c.id === picked);
  const checking = phase.kind === 'checking';
  const canSubmit = !disabled && !checking && name.trim().length > 0 && category !== undefined;

  const start = (input: StartTaskInput) => {
    onStart(input);
    setName('');
    setPhase({ kind: 'editing' });
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!canSubmit) return;
    const input = { name: name.trim(), category: category.id };
    if (!onVerify) return start(input);

    setPhase({ kind: 'checking' });
    let verdict: TaskVerdict;
    try {
      verdict = await onVerify({ task: input.name, category: category.label });
    } catch {
      verdict = { approved: true }; // The check never stands in the way of a task.
    }
    if (!mounted.current) return;
    if (verdict.approved) start(input);
    else setPhase({ kind: 'confirming', input, reason: verdict.reason });
  };

  const cancel = () => {
    setPhase({ kind: 'editing' });
    // Back to the task box with the text kept, ready to edit.
    setTimeout(() => inputRef.current?.focus());
  };

  return (
    <form className="task-form" onSubmit={submit}>
      <select
        className="task-form__select"
        aria-label="category"
        data-help={HELP.category}
        value={category ? category.id : ''}
        disabled={checking}
        onChange={(e) => setPicked(e.target.value)}
      >
        <option value="" disabled>
          category
        </option>
        {categories.map((c) => (
          <option key={c.id} value={c.id}>
            {c.label}
          </option>
        ))}
      </select>
      <input
        ref={inputRef}
        className="task-form__input"
        placeholder={category ? exampleTask(category) : 'choose a category first'}
        aria-label="Task name"
        data-help={HELP.taskName}
        maxLength={80}
        disabled={!category}
        readOnly={checking}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      {category && (
        <p className="task-form__hint" role="status">
          {category.plant ? `Grows your ${plantLabel(category.plant)}` : "This category doesn't grow a plant"}
        </p>
      )}
      <button type="submit" className="btn" disabled={!canSubmit} aria-busy={checking} data-help={HELP.startTask}>
        {checking ? 'Checking…' : 'start task'}
      </button>

      {phase.kind === 'confirming' && (
        <ConfirmTaskDialog reason={phase.reason} onCancel={cancel} onConfirm={() => start(phase.input)} />
      )}
    </form>
  );
}

function ConfirmTaskDialog({ reason, onCancel, onConfirm }: { reason: string; onCancel: () => void; onConfirm: () => void }) {
  const titleId = useId();
  const reasonId = useId();
  useEscape(onCancel);
  // Rendered into <body>: the task window's transform would otherwise trap the
  // overlay inside the window instead of covering the page.
  return createPortal(
    <div className="overlay">
      <div className="popup popup--confirm-task" role="alertdialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={reasonId}>
        <h2 id={titleId} className="popup__title">
          Are you sure you want to complete this task?
        </h2>
        <p id={reasonId} className="popup__reason">
          {reason}
        </p>
        <div className="popup__actions">
          {/* Focus starts on the safe choice, so a stray Enter doesn't start the task. */}
          <button type="button" className="btn btn--secondary" onClick={onCancel} autoFocus>
            Cancel
          </button>
          <button type="button" className="btn" onClick={onConfirm}>
            Start task
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
