// Issue #19 / #20: Task page composition
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { defaultCategories } from '../../../src/core/categories';
import { HELP } from '../../../src/renderer/components/Help';
import { TaskPage, type TaskPageProps } from '../../../src/renderer/pages/TaskPage';
import { makeActiveTask, makeCompletedTask, T0 } from '../../fixtures';

function setup(overrides: Partial<TaskPageProps> = {}) {
  const props: TaskPageProps = {
    activeTasks: [],
    categories: defaultCategories(),
    recentTasks: [makeCompletedTask({ id: 'c1', name: 'Essay' })],
    now: T0,
    onStartTask: vi.fn(),
    onStopTask: vi.fn(),
    onNavigateHome: vi.fn(),
    ...overrides,
  };
  render(<TaskPage {...props} />);
  return props;
}

const three = [
  makeActiveTask({ slot: 0, name: 'A' }),
  makeActiveTask({ slot: 1, name: 'B', animal: 'pig' }),
  makeActiveTask({ slot: 2, name: 'C', animal: 'goat' }),
];

describe('#19 TaskPage', () => {
  it('shows the task form, the pen and the Home sign', () => {
    setup();
    expect(screen.getByRole('textbox', { name: 'Task name' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Animal pen' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Home' })).toBeEnabled();
  });

  it('passes new tasks up to the app', async () => {
    const user = userEvent.setup();
    const props = setup();
    await user.selectOptions(screen.getByRole('combobox', { name: 'category' }), 'Professional writing');
    await user.type(screen.getByRole('textbox', { name: 'Task name' }), 'Budget');
    await user.click(screen.getByRole('button', { name: 'start task' }));
    expect(props.onStartTask).toHaveBeenCalledWith({ name: 'Budget', category: 'professional-writing' });
  });

  it('greys out "start task" with 3 animals in the pen', () => {
    setup({ activeTasks: three });
    expect(screen.getByRole('button', { name: 'start task' })).toBeDisabled();
    expect(within(screen.getByRole('region', { name: 'Animal pen' })).getAllByRole('button')).toHaveLength(3);
  });

  it('greys out Home while any task is active', () => {
    setup({ activeTasks: three.slice(0, 1) });
    expect(screen.getByRole('button', { name: 'Home' })).toBeDisabled();
  });
});

describe('#20 TaskPage result popups', () => {
  it('opens the result popup when a cloud is clicked', async () => {
    setup();
    await userEvent.click(screen.getByRole('button', { name: 'Essay' }));
    expect(screen.getByRole('dialog', { name: 'Essay' })).toBeInTheDocument();
  });

  it('opens straight into a result popup when arriving from a Main page cloud', () => {
    setup({ initialResultTaskId: 'c1' });
    expect(screen.getByRole('dialog', { name: 'Essay' })).toBeInTheDocument();
  });

  it('closes the result popup', async () => {
    setup({ initialResultTaskId: 'c1' });
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('TaskPage help', () => {
  it('has a Help button and help text on the form, pen, Home sign and newest cloud', () => {
    setup();
    expect(screen.getByRole('button', { name: 'Help' })).toHaveClass('help-button');
    expect(screen.getByRole('button', { name: 'Help' }).className).toBe('btn btn--secondary help-button');
    expect(screen.getByRole('combobox', { name: 'category' })).toHaveAttribute('data-help', HELP.category);
    expect(screen.getByRole('textbox', { name: 'Task name' })).toHaveAttribute('data-help', HELP.taskName);
    expect(screen.getByRole('button', { name: 'start task' })).toHaveAttribute('data-help', HELP.startTask);
    expect(screen.getByRole('region', { name: 'Animal pen' })).toHaveAttribute('data-help', HELP.pen);
    expect(screen.getByRole('button', { name: 'Home' })).toHaveAttribute('data-help', HELP.homeFromTasks);
    expect(document.querySelectorAll(`[data-help="${HELP.recentTasks}"]`)).toHaveLength(1);
  });
});
