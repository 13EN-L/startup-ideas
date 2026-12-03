// Issue #19: category dropdown, task box, start button, and Gemini's task check
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { defaultCategories } from '../../../src/core/categories';
import { TaskForm, type TaskFormProps } from '../../../src/renderer/components/TaskForm';
import type { TaskVerdict } from '../../../src/shared/bridge';
import type { Category } from '../../../src/shared/types';

function setup(overrides: Partial<TaskFormProps> = {}) {
  const props: TaskFormProps = {
    categories: defaultCategories(),
    disabled: false,
    onStart: vi.fn(),
    ...overrides,
  };
  const view = render(<TaskForm {...props} />);
  return {
    props,
    rerender: (next: Category[]) => view.rerender(<TaskForm {...props} categories={next} />),
    input: screen.getByRole('textbox', { name: 'Task name' }) as HTMLInputElement,
    select: screen.getByRole('combobox', { name: 'category' }),
    button: screen.getByRole('button', { name: 'start task' }),
  };
}

/** A verifier whose answer the test decides, and can hold back. */
function heldVerifier() {
  let answer!: (verdict: TaskVerdict) => void;
  const onVerify = vi.fn(() => new Promise<TaskVerdict>((resolve) => (answer = resolve)));
  return { onVerify, answer: (verdict: TaskVerdict) => answer(verdict) };
}

describe('#19 TaskForm', () => {
  it('puts the category first, then the task box, then "start task"', () => {
    const { input, select, button } = setup();
    expect(select.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(input.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('lists the 8 default categories after a "category" placeholder', () => {
    const { select } = setup();
    const options = Array.from((select as HTMLSelectElement).options);
    expect(options[0]).toHaveTextContent('category');
    expect(options[0]).toBeDisabled();
    expect(options.slice(1).map((o) => o.textContent)).toEqual([
      'Creative writing',
      'Professional writing',
      'Leisure',
      'Programming',
      'Career development',
      'Communication',
      'Media',
      'Geography',
    ]);
  });

  it("lists the user's own categories", () => {
    const { select } = setup({
      categories: [
        { id: 'a', label: 'Gardening', plant: 'carrot' },
        { id: 'b', label: 'Chores', plant: null },
      ],
    });
    const options = Array.from((select as HTMLSelectElement).options).slice(1);
    expect(options.map((o) => [o.value, o.textContent])).toEqual([
      ['a', 'Gardening'],
      ['b', 'Chores'],
    ]);
  });

  it('greys out the task box until a category is chosen', async () => {
    const user = userEvent.setup();
    const { input, select } = setup();
    expect(input).toBeDisabled();
    expect(input).toHaveAttribute('placeholder', 'choose a category first');
    await user.selectOptions(select, 'Programming');
    expect(input).toBeEnabled();
  });

  it('shows a faint example task for the chosen category', async () => {
    const user = userEvent.setup();
    const { input, select } = setup();
    await user.selectOptions(select, 'Programming');
    expect(input).toHaveAttribute('placeholder', 'e.g. Fix the login bug in my app');
    await user.selectOptions(select, 'Geography');
    expect(input).toHaveAttribute('placeholder', 'e.g. Study the capitals of South America');
  });

  it("asks a question naming the user's own (or renamed) categories", async () => {
    const user = userEvent.setup();
    const { input, select } = setup({
      categories: [
        { id: 'a', label: 'Gardening', plant: 'carrot' },
        { id: 'media', label: 'Videos', plant: 'tomato' },
      ],
    });
    await user.selectOptions(select, 'Gardening');
    expect(input).toHaveAttribute('placeholder', 'What will you work on for Gardening?');
    await user.selectOptions(select, 'Videos');
    expect(input).toHaveAttribute('placeholder', 'What will you work on for Videos?');
  });

  it('starts a task with the chosen category and typed name, then clears the name', async () => {
    const user = userEvent.setup();
    const { props, input, select, button } = setup();
    await user.selectOptions(select, 'Media');
    await user.type(input, 'Study chemistry');
    await user.click(button);

    expect(props.onStart).toHaveBeenCalledWith({ name: 'Study chemistry', category: 'media' });
    expect(input).toHaveValue('');
  });

  it('says which plant the chosen category grows, or that it grows none', async () => {
    const user = userEvent.setup();
    const { select } = setup({
      categories: [
        { id: 'a', label: 'Gardening', plant: 'carrot' },
        { id: 'b', label: 'Chores', plant: null },
      ],
    });
    expect(screen.queryByRole('status')).toBeNull();
    await user.selectOptions(select, 'Gardening');
    expect(screen.getByRole('status')).toHaveTextContent('Grows your Carrot');
    await user.selectOptions(select, 'Chores');
    expect(screen.getByRole('status')).toHaveTextContent("This category doesn't grow a plant");
  });

  it('keeps the button disabled until a category and a name are both given', async () => {
    const user = userEvent.setup();
    const { input, select, button } = setup();
    expect(button).toBeDisabled();
    await user.selectOptions(select, 'Programming');
    await user.type(input, '   ');
    expect(button).toBeDisabled();
    await user.type(input, 'Email');
    expect(button).toBeEnabled();
  });

  it('forgets a chosen category once it no longer exists, greying the box out again', async () => {
    const user = userEvent.setup();
    const { input, select, button, rerender } = setup();
    await user.selectOptions(select, 'Programming');
    await user.type(input, 'Email');
    rerender(defaultCategories().filter((c) => c.id !== 'programming'));
    expect(select).toHaveValue('');
    expect(input).toBeDisabled();
    expect(button).toBeDisabled();
  });

  it('greys out "start task" when the pen is full', async () => {
    const user = userEvent.setup();
    const { props, input, select, button } = setup({ disabled: true });
    await user.selectOptions(select, 'Programming');
    await user.type(input, 'Fourth task');
    expect(button).toBeDisabled();
    await user.click(button);
    expect(props.onStart).not.toHaveBeenCalled();
  });

  it('submits with Enter in the name box', async () => {
    const user = userEvent.setup();
    const { props, input, select } = setup();
    await user.selectOptions(select, 'Communication');
    await user.type(input, 'Laundry{Enter}');
    expect(props.onStart).toHaveBeenCalledWith({ name: 'Laundry', category: 'communication' });
  });
});

describe('TaskForm: Gemini checks the task before it starts', () => {
  it('sends the typed task and category name, and starts straight away when approved', async () => {
    const user = userEvent.setup();
    const onVerify = vi.fn(async (): Promise<TaskVerdict> => ({ approved: true }));
    const { props, input, select, button } = setup({ onVerify });
    await user.selectOptions(select, 'Programming');
    await user.type(input, '  Fix the login bug ');
    await user.click(button);

    expect(onVerify).toHaveBeenCalledWith({ task: 'Fix the login bug', category: 'Programming' });
    expect(props.onStart).toHaveBeenCalledWith({ name: 'Fix the login bug', category: 'programming' });
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('shows "Checking…" and locks the form while it waits', async () => {
    const user = userEvent.setup();
    const { onVerify, answer } = heldVerifier();
    const { props, input, select, button } = setup({ onVerify });
    await user.selectOptions(select, 'Programming');
    await user.type(input, 'Fix the bug');
    await user.click(button);

    expect(button).toHaveTextContent('Checking…');
    expect(button).toBeDisabled();
    expect(select).toBeDisabled();
    expect(input).toHaveAttribute('readonly');
    answer({ approved: true });
    await waitFor(() => expect(props.onStart).toHaveBeenCalled());
    expect(screen.getByRole('button', { name: 'start task' })).toBeInTheDocument();
  });

  it('asks "Are you sure…?" with the reason when the task is flagged', async () => {
    const user = userEvent.setup();
    const reason = 'Going for a run happens away from your computer.';
    const onVerify = vi.fn(async (): Promise<TaskVerdict> => ({ approved: false, reason }));
    const { props, input, select, button } = setup({ onVerify });
    await user.selectOptions(select, 'Leisure');
    await user.type(input, 'Go for a run');
    await user.click(button);

    const dialog = await screen.findByRole('alertdialog', { name: 'Are you sure you want to complete this task?' });
    expect(dialog).toHaveAccessibleDescription(reason);
    expect(props.onStart).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
  });

  it('starts the flagged task anyway with "Start task"', async () => {
    const user = userEvent.setup();
    const onVerify = vi.fn(async (): Promise<TaskVerdict> => ({ approved: false, reason: 'Not a computer task.' }));
    const { props, input, select, button } = setup({ onVerify });
    await user.selectOptions(select, 'Leisure');
    await user.type(input, 'Go for a run');
    await user.click(button);
    await user.click(await screen.findByRole('button', { name: 'Start task' }));

    expect(props.onStart).toHaveBeenCalledWith({ name: 'Go for a run', category: 'leisure' });
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(input).toHaveValue('');
  });

  it.each([['the Cancel button', 'click'], ['Escape', 'escape']])('cancels with %s, keeping the text to edit', async (_label, how) => {
    const user = userEvent.setup();
    const onVerify = vi.fn(async (): Promise<TaskVerdict> => ({ approved: false, reason: 'Not a computer task.' }));
    const { props, input, select, button } = setup({ onVerify });
    await user.selectOptions(select, 'Leisure');
    await user.type(input, 'Go for a run');
    await user.click(button);
    await screen.findByRole('alertdialog');
    if (how === 'click') await user.click(screen.getByRole('button', { name: 'Cancel' }));
    else await user.keyboard('{Escape}');

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(props.onStart).not.toHaveBeenCalled();
    expect(input).toHaveValue('Go for a run');
    await waitFor(() => expect(input).toHaveFocus());
  });

  it('starts the task anyway if the check itself fails', async () => {
    const user = userEvent.setup();
    const onVerify = vi.fn(async (): Promise<TaskVerdict> => Promise.reject(new Error('offline')));
    const { props, input, select, button } = setup({ onVerify });
    await user.selectOptions(select, 'Programming');
    await user.type(input, 'Fix the bug');
    await user.click(button);
    await waitFor(() => expect(props.onStart).toHaveBeenCalled());
  });

  it('ignores a verdict that arrives after leaving the page', async () => {
    const user = userEvent.setup();
    const { onVerify, answer } = heldVerifier();
    const onStart = vi.fn();
    const view = render(<TaskForm categories={defaultCategories()} disabled={false} onStart={onStart} onVerify={onVerify} />);
    await user.selectOptions(screen.getByRole('combobox', { name: 'category' }), 'Programming');
    await user.type(screen.getByRole('textbox', { name: 'Task name' }), 'Fix the bug');
    await user.click(screen.getByRole('button', { name: 'start task' }));
    view.unmount();
    answer({ approved: true });
    await new Promise((r) => setTimeout(r, 10));
    expect(onStart).not.toHaveBeenCalled();
  });
});
