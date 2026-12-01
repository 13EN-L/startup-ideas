// First-launch tutorial: steps, controls, and spotlighting real elements
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { placeAround, Tutorial, TUTORIAL_STEPS, type TutorialStep } from '../../../src/renderer/components/Tutorial';

const steps: TutorialStep[] = [
  { id: 'a', title: 'First', body: 'One.' },
  { id: 'b', title: 'Second', body: 'Two.', target: 'thing' },
  { id: 'c', title: 'Third', body: 'Three.' },
];

const dialog = () => screen.getByRole('dialog');

afterEach(() => {
  document.body.innerHTML = '';
});

describe('Tutorial steps', () => {
  it('covers tasks, how time is judged, plants, prestige, plant mapping, the garden, clouds and replaying', () => {
    expect(TUTORIAL_STEPS.map((s) => s.id)).toEqual([
      'welcome',
      'tasks',
      'pen',
      'judging',
      'growth',
      'mapping',
      'garden',
      'clouds',
      'corner',
    ]);
    const text = TUTORIAL_STEPS.map((s) => `${s.title} ${typeof s.body === 'string' ? s.body : ''}`).join(' ');
    expect(text).toMatch(/prestige/);
    expect(text).toMatch(/Replay this tutorial/);
  });

  it('spotlights the real Main page elements', () => {
    expect(TUTORIAL_STEPS.filter((s) => s.target).map((s) => s.target)).toEqual(['tasks', 'garden', 'clouds', 'corner']);
  });
});

describe('Tutorial controls', () => {
  it('starts at step 1 with Next focused and no Back', () => {
    render(<Tutorial steps={steps} onClose={() => {}} />);
    expect(dialog()).toHaveAccessibleName('First');
    expect(dialog()).toHaveAccessibleDescription('One.');
    expect(screen.getByText('Step 1 of 3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next' })).toHaveFocus();
    expect(screen.queryByRole('button', { name: 'Back' })).not.toBeInTheDocument();
  });

  it('moves forward and back with the buttons and arrow keys', async () => {
    const user = userEvent.setup();
    render(<Tutorial steps={steps} onClose={() => {}} />);
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(dialog()).toHaveAccessibleName('Second');
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(dialog()).toHaveAccessibleName('First');
    await user.keyboard('{ArrowRight}{ArrowRight}');
    expect(dialog()).toHaveAccessibleName('Third');
    await user.keyboard('{ArrowLeft}');
    expect(dialog()).toHaveAccessibleName('Second');
  });

  it('finishes with "Start growing" on the last step', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Tutorial steps={steps} onClose={onClose} />);
    await user.keyboard('{ArrowRight}{ArrowRight}');
    expect(screen.queryByRole('button', { name: 'Skip tutorial' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Start growing' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('can be skipped with the Skip button or Escape', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Tutorial steps={steps} onClose={onClose} />);
    await user.click(screen.getByRole('button', { name: 'Skip tutorial' }));
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

describe('Tutorial spotlight', () => {
  it('centers the card when the step has no target, or the target is not on the page', async () => {
    const user = userEvent.setup();
    render(<Tutorial steps={steps} onClose={() => {}} />);
    expect(dialog()).toHaveClass('tutorial__card--center');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(dialog()).toHaveClass('tutorial__card--center');
    expect(document.querySelector('.tutorial__spotlight')).toBeNull();
  });

  it('spotlights a target on the page and points the card at it', async () => {
    const user = userEvent.setup();
    const target = document.createElement('button');
    target.dataset.tutorial = 'thing';
    target.getBoundingClientRect = () => new DOMRect(100, 100, 200, 50);
    document.body.append(target);
    vi.stubGlobal('innerWidth', 1280);
    vi.stubGlobal('innerHeight', 800);

    render(<Tutorial steps={steps} onClose={() => {}} />);
    await user.click(screen.getByRole('button', { name: 'Next' }));
    const spotlight = document.querySelector<HTMLElement>('.tutorial__spotlight')!;
    expect(spotlight.style).toMatchObject({ top: '92px', left: '92px', width: '216px', height: '66px' });
    expect(dialog()).toHaveClass('tutorial__card--below');
    vi.unstubAllGlobals();
  });
});

describe('placeAround', () => {
  const viewport = { width: 1000, height: 800 };

  it('puts the card below a target in the top half, and above one in the bottom half', () => {
    const top = placeAround(new DOMRect(400, 100, 200, 60), viewport);
    expect(top.card).toMatchObject({ side: 'below', top: 92 + 76 + 16 });
    const bottom = placeAround(new DOMRect(400, 650, 200, 60), viewport);
    expect(bottom.card).toMatchObject({ side: 'above', bottom: 800 - 642 + 16 });
  });

  it('keeps the card on screen and its arrow on the target', () => {
    // A target in the bottom-right corner, like the Settings buttons.
    const { card } = placeAround(new DOMRect(900, 700, 80, 40), viewport);
    expect(card.left).toBe(1000 - 440 - 16);
    expect(card.left + card.arrowX).toBeCloseTo(940, 0);
    // And one at the far left.
    expect(placeAround(new DOMRect(0, 100, 40, 40), viewport).card.left).toBe(16);
  });
});
