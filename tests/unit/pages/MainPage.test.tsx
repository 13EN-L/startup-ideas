// Main page layout and navigation (#20 clouds open the result popup)
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { plantImage } from '../../../src/renderer/assets';
import { HELP } from '../../../src/renderer/components/Help';
import { MainPage, type MainPageProps } from '../../../src/renderer/pages/MainPage';
import { makeCompletedTask } from '../../fixtures';

function setup(overrides: Partial<MainPageProps> = {}) {
  const props: MainPageProps = {
    recentTasks: [makeCompletedTask({ id: 'c1', name: 'Essay' }), makeCompletedTask({ id: 'c2', name: 'Gym' })],
    plants: { pine: { plant: 'pine', totalMinutes: 13 } },
    onOpenTasks: vi.fn(),
    onOpenTaskResult: vi.fn(),
    onOpenGarden: vi.fn(),
    ...overrides,
  };
  render(<MainPage {...props} />);
  return props;
}

describe('MainPage', () => {
  it('shows the FocusGarden title in the sky window', () => {
    setup();
    expect(screen.getByRole('heading', { name: 'FocusGarden' })).toBeInTheDocument();
  });

  it('opens the Task page from the Tasks button', async () => {
    const props = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Tasks' }));
    expect(props.onOpenTasks).toHaveBeenCalled();
  });

  it('#20 clicking a recent-task cloud opens that task result', async () => {
    const props = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Gym' }));
    expect(props.onOpenTaskResult).toHaveBeenCalledWith('c2');
  });

  it('shows a simplified garden that opens the Garden page', async () => {
    const props = setup();
    const garden = screen.getByRole('button', { name: 'Open garden' });
    expect(garden.querySelector('img')).toHaveAttribute('src', plantImage('pine', 3));
    await userEvent.click(garden);
    expect(props.onOpenGarden).toHaveBeenCalled();
  });
});

describe('MainPage corner buttons', () => {
  it('puts Tutorial above Settings', async () => {
    const onOpenTutorial = vi.fn();
    setup({ onOpenSettings: vi.fn(), onOpenTutorial });
    const tutorial = screen.getByRole('button', { name: 'Tutorial' });
    const settings = screen.getByRole('button', { name: 'Settings' });
    expect(tutorial.compareDocumentPosition(settings) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(tutorial.parentElement).toBe(settings.parentElement);
    await userEvent.click(tutorial);
    expect(onOpenTutorial).toHaveBeenCalled();
  });

  it('marks the elements the tutorial spotlights', () => {
    setup({ onOpenSettings: vi.fn(), onOpenTutorial: vi.fn() });
    expect(screen.getByRole('button', { name: 'Tasks' })).toHaveAttribute('data-tutorial', 'tasks');
    expect(screen.getByRole('button', { name: 'Open garden' })).toHaveAttribute('data-tutorial', 'garden');
    expect([...document.querySelectorAll('[data-tutorial="clouds"]')].map((c) => c.textContent)).toEqual(['Essay', 'Gym']);
    expect(screen.getByRole('button', { name: 'Settings' })).toHaveAttribute('data-tutorial', 'settings');
    expect(screen.getByRole('button', { name: 'Tutorial' })).toHaveAttribute('data-tutorial', 'tutorial');
    expect(screen.getByRole('button', { name: 'Help' })).toHaveAttribute('data-tutorial', 'help');
  });
});

describe('MainPage help', () => {
  it('has the Help button (fixed in the top-right corner) and help text on each control', () => {
    setup({ onOpenSettings: vi.fn(), onOpenTutorial: vi.fn() });
    const [help, tutorial] = [screen.getByRole('button', { name: 'Help' }), screen.getByRole('button', { name: 'Tutorial' })];
    expect(help).toHaveClass('help-button');
    expect(help.closest('.corner-buttons')).toBeNull();
    expect(screen.getByRole('button', { name: 'Tasks' })).toHaveAttribute('data-help', HELP.tasks);
    expect(screen.getByRole('button', { name: 'Open garden' })).toHaveAttribute('data-help', HELP.gardenStrip);
    expect(tutorial).toHaveAttribute('data-help', HELP.tutorial);
    expect(screen.getByRole('button', { name: 'Settings' })).toHaveAttribute('data-help', HELP.settings);
    expect(document.querySelectorAll(`[data-help="${HELP.recentTasks}"]`)).toHaveLength(1);
  });
});
