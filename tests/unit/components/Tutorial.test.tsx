// First-launch tutorial: steps, controls, and spotlighting real elements
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Tutorial, TUTORIAL_STEPS, type TutorialStep } from '../../../src/renderer/components/Tutorial';

const steps: TutorialStep[] = [
  { id: 'a', title: 'First', body: 'One.' },
  { id: 'b', title: 'Second', body: 'Two.', targets: ['thing', 'other'] },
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

  it('rings what each step talks about, on the Main page', () => {
    expect(Object.fromEntries(TUTORIAL_STEPS.map((s) => [s.id, s.targets ?? []]))).toEqual({
      welcome: [],
      tasks: ['tasks'],
      pen: ['tasks'],
      judging: [],
      growth: ['garden'],
      mapping: ['settings'],
      garden: ['garden'],
      clouds: ['clouds'],
      corner: ['help', 'tutorial', 'settings'],
    });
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

describe('Tutorial highlights', () => {
  function onPage(tag: string, rect: [number, number, number, number]) {
    const element = document.createElement('button');
    element.dataset.tutorial = tag;
    element.getBoundingClientRect = () => new DOMRect(...rect);
    document.body.append(element);
  }

  afterEach(() => vi.unstubAllGlobals());

  it('centers the card with no rings when the step has nothing on screen', async () => {
    const user = userEvent.setup();
    render(<Tutorial steps={steps} onClose={() => {}} />);
    expect(dialog()).toHaveClass('tutorial__card--center');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(dialog()).toHaveClass('tutorial__card--center');
    expect(document.querySelectorAll('.tutorial__ring')).toHaveLength(0);
  });

  it('rings every element the step talks about and points the card at the first', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('innerWidth', 1280);
    vi.stubGlobal('innerHeight', 800);
    onPage('thing', [100, 100, 200, 50]);
    onPage('other', [900, 600, 100, 40]);
    // jsdom has no layout: give the card a size so it can be placed.
    const size = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return this.classList.contains('tutorial__card') ? new DOMRect(0, 0, 300, 200) : new DOMRect(0, 0, 0, 0);
    });

    render(<Tutorial steps={steps} onClose={() => {}} />);
    await user.click(screen.getByRole('button', { name: 'Next' }));
    const rings = [...document.querySelectorAll<HTMLElement>('.tutorial__ring')];
    expect(rings.map((r) => [r.style.left, r.style.top, r.style.width, r.style.height])).toEqual([
      ['94px', '94px', '212px', '62px'],
      ['894px', '594px', '112px', '52px'],
    ]);
    expect(dialog()).toHaveClass('tutorial__card--below');
    expect(dialog().style.top).toBe('164px');
    expect(dialog().style.visibility).toBe('');
    size.mockRestore();
  });

  it('drops the illustration when the full card fits nowhere clear of the rings', () => {
    vi.stubGlobal('innerWidth', 900);
    vi.stubGlobal('innerHeight', 600);
    onPage('thing', [375, 250, 150, 50]);
    const size = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (!this.classList.contains('tutorial__card')) return new DOMRect(0, 0, 0, 0);
      // Tall with its illustration, short without.
      return new DOMRect(0, 0, 440, this.querySelector('.art') ? 500 : 200);
    });
    const withArt: TutorialStep[] = [{ id: 'x', title: 'Art', body: 'Body.', targets: ['thing'], art: <div className="art" /> }];
    render(<Tutorial steps={withArt} onClose={() => {}} />);
    expect(document.querySelector('.art')).toBeNull();
    expect(dialog()).toHaveClass('tutorial__card--below');
    size.mockRestore();
  });

  it('keeps the illustration when the card fits', () => {
    vi.stubGlobal('innerWidth', 1280);
    vi.stubGlobal('innerHeight', 800);
    onPage('thing', [565, 250, 150, 50]);
    const size = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return this.classList.contains('tutorial__card') ? new DOMRect(0, 0, 440, 400) : new DOMRect(0, 0, 0, 0);
    });
    const withArt: TutorialStep[] = [{ id: 'x', title: 'Art', body: 'Body.', targets: ['thing'], art: <div className="art" /> }];
    render(<Tutorial steps={withArt} onClose={() => {}} />);
    expect(document.querySelector('.art')).toBeInTheDocument();
    expect(dialog()).not.toHaveClass('tutorial__card--center');
    size.mockRestore();
  });

  it('dims the page the same light way as Help', () => {
    render(<Tutorial steps={steps} onClose={() => {}} />);
    expect(document.querySelector('.tutorial__backdrop')).toBeInTheDocument();
    expect(document.querySelector('.tutorial__spotlight')).toBeNull();
  });
});
