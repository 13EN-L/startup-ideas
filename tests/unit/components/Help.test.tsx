// The Help button: dims the page and labels each marked element with a bubble
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HELP, HelpButton, layoutBubbles, type Box } from '../../../src/renderer/components/Help';

const viewport = { width: 1000, height: 800 };
const box = (left: number, top: number, width: number, height: number): Box => ({ left, top, width, height });

describe('layoutBubbles', () => {
  it('puts a bubble below a target near the top, centred on it, with the tail on the target', () => {
    const [bubble] = layoutBubbles([{ target: box(400, 100, 200, 50), width: 200, height: 60 }], viewport);
    expect(bubble).toMatchObject({ side: 'below', left: 400, top: 164, tail: 100 });
  });

  it('puts a bubble above a target near the bottom', () => {
    const [bubble] = layoutBubbles([{ target: box(400, 700, 200, 50), width: 200, height: 60 }], viewport);
    expect(bubble).toMatchObject({ side: 'above', top: 700 - 14 - 60 });
  });

  it('keeps bubbles on screen, moving the tail to stay on the target', () => {
    const [bubble] = layoutBubbles([{ target: box(960, 100, 30, 30), width: 200, height: 60 }], viewport);
    expect(bubble.left + bubble.width).toBeLessThanOrEqual(1000 - 8);
    expect(bubble.left + bubble.tail).toBeGreaterThan(960);
  });

  it("moves a bubble to another side rather than cover another bubble or target", () => {
    // Two buttons stacked closely: below the first one would cover the
    // second button, so that bubble goes above it instead.
    const items = [
      { target: box(800, 300, 100, 40), width: 180, height: 50 },
      { target: box(800, 350, 100, 40), width: 180, height: 50 },
    ];
    const [first, second] = layoutBubbles(items, viewport);
    const overlaps = (a: Box, b: Box) =>
      a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;
    expect(overlaps(first, items[1].target)).toBe(false);
    expect(overlaps(second, items[0].target)).toBe(false);
    expect(overlaps(first, second)).toBe(false);
  });
});

describe('layoutBubbles obstacles', () => {
  it("doesn't cover an obstacle such as the Help button", () => {
    // Tutorial button near the bottom right, with the Help button just above it.
    const tutorial = box(880, 560, 100, 40);
    const help = box(880, 500, 100, 40);
    const [bubble] = layoutBubbles([{ target: tutorial, width: 200, height: 60 }], viewport, [help]);
    const overlaps = (a: Box, b: Box) =>
      a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;
    expect(overlaps(bubble, help)).toBe(false);
    expect(bubble.side).not.toBe('above');
  });
});

describe('layoutBubbles in a crowded corner', () => {
  it('keeps bubbles for stacked buttons clear of each other, the buttons and the Help button', () => {
    // The Main page's bottom-right stack: Help, Tutorial, Settings, with the
    // garden strip right below.
    const vp = { width: 1440, height: 900 };
    const help = box(1300, 450, 120, 46);
    const tutorial = box(1300, 506, 120, 46);
    const settings = box(1300, 562, 120, 46);
    const strip = box(0, 640, 1440, 260);
    const items = [tutorial, settings, strip].map((target) => ({ target, width: 230, height: 66 }));
    const placed = layoutBubbles(items, vp, [help]);
    const overlaps = (a: Box, b: Box) =>
      a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;
    for (const [i, bubble] of placed.entries()) {
      expect(overlaps(bubble, help)).toBe(false);
      for (const [j, other] of placed.entries()) if (i !== j) expect(overlaps(bubble, other)).toBe(false);
      for (const [j, item] of items.entries()) if (i !== j) expect(overlaps(bubble, item.target)).toBe(false);
    }
  });
});

describe('HelpButton', () => {
  const added: HTMLElement[] = [];

  /** Puts an element marked with help text on the page at a given place. */
  function marked(text: string, rect: Box | null) {
    const element = document.createElement('button');
    element.dataset.help = text;
    element.getBoundingClientRect = () =>
      rect ? new DOMRect(rect.left, rect.top, rect.width, rect.height) : new DOMRect(0, 0, 0, 0);
    document.body.append(element);
    added.push(element);
    return element;
  }

  beforeEach(() => {
    vi.stubGlobal('innerWidth', 1000);
    vi.stubGlobal('innerHeight', 800);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    // Only what this test added: React removes its own overlay when it unmounts.
    for (const element of added.splice(0)) element.remove();
  });

  it('shows a bubble with its text beside every marked element on screen, and only those', async () => {
    marked('Opens the tasks.', box(400, 100, 120, 40));
    marked('Shows the garden.', box(0, 600, 1000, 200));
    marked('Hidden away.', null);
    marked('Off screen.', box(400, 2000, 100, 40));
    render(<HelpButton />);
    await userEvent.click(screen.getByRole('button', { name: 'Help' }));

    const overlay = screen.getByRole('dialog', { name: 'Help' });
    expect(overlay).toHaveTextContent('Opens the tasks.');
    expect(overlay).toHaveTextContent('Shows the garden.');
    expect(overlay).not.toHaveTextContent('Hidden away.');
    expect(overlay).not.toHaveTextContent('Off screen.');
    expect(document.querySelectorAll('.help__ring')).toHaveLength(2);
    expect(document.querySelectorAll('.help-bubble[style*="visibility"]')).toHaveLength(0);
  });

  it.each([
    ['Close help', async (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: 'Close help' }))],
    ['Escape', async (user: ReturnType<typeof userEvent.setup>) => user.keyboard('{Escape}')],
    ['a click anywhere', async (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByTestId('help-overlay'))],
  ])('closes with %s', async (_label, close) => {
    const user = userEvent.setup();
    marked('Opens the tasks.', box(400, 100, 120, 40));
    render(<HelpButton />);
    await user.click(screen.getByRole('button', { name: 'Help' }));
    expect(screen.getByRole('button', { name: 'Close help' })).toHaveFocus();
    await close(user);
    expect(screen.queryByTestId('help-overlay')).not.toBeInTheDocument();
  });

  it('has short, distinct text for each kind of element', () => {
    const texts = Object.values(HELP);
    expect(new Set(texts).size).toBe(texts.length);
    for (const text of texts) expect(text.length).toBeLessThanOrEqual(90);
  });
});
