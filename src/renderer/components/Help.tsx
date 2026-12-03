// The Help button on every page. It dims the page slightly, rings each
// element marked with data-help="..." and puts a speech bubble beside it
// saying what it does. Any click, Escape or "Close help" puts the page back.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/** What each element's bubble says; pages mark elements with data-help={HELP.x}. */
export const HELP = {
  tasks: 'Open the Task page to start and stop tasks.',
  recentTasks: 'Your latest tasks. Click a cloud to see what you did.',
  gardenStrip: 'A peek at your garden. Click it to visit.',
  tutorial: 'Replay the guided tour.',
  settings: 'Your setup, categories and plants, and resets.',
  category: 'Choose a category first: it decides which plant the task grows.',
  taskName: 'Type what you will work on.',
  startTask: 'Start the task. Up to three can run at once.',
  pen: 'Your running tasks. Click an animal to see its time or stop it.',
  homeFromTasks: 'Back to the main page, once no tasks are running.',
  home: 'Back to the main page.',
  trophies: 'Your trophies and total prestige from all your plants.',
  plot: 'A plant. Click it for its growth and the tasks that grew it.',
  emptyGarden: 'Finish a task and its plant appears here.',
} as const;

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

export type Side = 'below' | 'above' | 'right' | 'left';

export interface PlacedBubble extends Box {
  side: Side;
  /** Where the tail meets the bubble edge: x for below/above, y for left/right. */
  tail: number;
}

const GAP = 14;
const MARGIN = 8;

const overlaps = (a: Box, b: Box) =>
  a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, Math.max(min, max)));

/**
 * Places a bubble beside each target, in order. Each goes on the first side
 * that fits on screen without covering another bubble, target or obstacle
 * (such as the Help button); failing that, the first side that fits on
 * screen; failing that, below.
 */
export function layoutBubbles(
  items: { target: Box; width: number; height: number }[],
  viewport: { width: number; height: number },
  obstacles: Box[] = [],
): PlacedBubble[] {
  // Greedy placement depends on order: try page order and its reverse, and
  // keep whichever leaves fewer bubbles covering something.
  const forward = placeInOrder(items, viewport, obstacles, items.map((_, i) => i));
  if (forward.misses === 0) return forward.placed;
  const reverse = placeInOrder(items, viewport, obstacles, items.map((_, i) => items.length - 1 - i));
  return reverse.misses < forward.misses ? reverse.placed : forward.placed;
}

type Viewport = { width: number; height: number };

/**
 * Every place a bubble could go beside a target, best first: below or above
 * (whichever has more room) then the sides, each centred on the target and
 * then lined up with either end of it, so bubbles for buttons stacked close
 * together can sit side by side.
 */
function candidateBoxes(target: Box, width: number, height: number, viewport: Viewport): PlacedBubble[] {
  const cx = target.left + target.width / 2;
  const cy = target.top + target.height / 2;
  const vertical: Side[] = cy > viewport.height * 0.6 ? ['above', 'below'] : ['below', 'above'];
  const horizontal: Side[] = cx > viewport.width / 2 ? ['left', 'right'] : ['right', 'left'];
  return [...vertical, ...horizontal].flatMap((side): PlacedBubble[] => {
    if (side === 'below' || side === 'above') {
      const top = side === 'below' ? target.top + target.height + GAP : target.top - GAP - height;
      return [cx - width / 2, target.left, target.left + target.width - width].map((x) => {
        const left = clamp(x, MARGIN, viewport.width - width - MARGIN);
        return { left, top, width, height, side, tail: clamp(cx - left, 14, width - 14) };
      });
    }
    const left = side === 'right' ? target.left + target.width + GAP : target.left - GAP - width;
    return [cy - height / 2, target.top, target.top + target.height - height].map((y) => {
      const top = clamp(y, MARGIN, viewport.height - height - MARGIN);
      return { left, top, width, height, side, tail: clamp(cy - top, 14, height - 14) };
    });
  });
}

const onScreen = (b: Box, viewport: Viewport) =>
  b.left >= MARGIN && b.top >= MARGIN && b.left + b.width <= viewport.width - MARGIN && b.top + b.height <= viewport.height - MARGIN;

/**
 * The first spot beside `target` for a bubble of this size that is fully on
 * screen and covers none of `avoid`, or null if there is none.
 */
export function placeBubble(target: Box, width: number, height: number, viewport: Viewport, avoid: Box[] = []): PlacedBubble | null {
  return (
    candidateBoxes(target, width, height, viewport).find(
      (b) => onScreen(b, viewport) && !avoid.some((o) => overlaps(b, o)),
    ) ?? null
  );
}

function placeInOrder(
  items: { target: Box; width: number; height: number }[],
  viewport: Viewport,
  obstacles: Box[],
  order: number[],
): { placed: PlacedBubble[]; misses: number } {
  const placed: PlacedBubble[] = [];
  const result: PlacedBubble[] = new Array(items.length);
  let misses = 0;

  for (const index of order) {
    const { target, width, height } = items[index];
    const avoid = [...placed, ...items.filter((_, i) => i !== index).map((i) => i.target), ...obstacles];
    const fit = placeBubble(target, width, height, viewport, avoid);
    if (!fit) misses++;
    const candidates = candidateBoxes(target, width, height, viewport);
    const bubble = fit ?? candidates.find((b) => onScreen(b, viewport)) ?? candidates[0];
    placed.push(bubble);
    result[index] = bubble;
  }
  return { placed: result, misses };
}

interface Target {
  text: string;
  box: Box;
}

export const boxOf = (element: Element): Box => {
  const rect = element.getBoundingClientRect();
  return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
};

/** Elements bubbles must not cover even though they have no bubble (the Help button). */
function findObstacles(): Box[] {
  return [...document.querySelectorAll('[data-help-obstacle]')].map(boxOf).filter((b) => b.width > 0 && b.height > 0);
}

/** Every marked element that is on screen right now, in page order. */
function findTargets(): Target[] {
  const targets: Target[] = [];
  for (const element of document.querySelectorAll<HTMLElement>('[data-help]')) {
    const rect = element.getBoundingClientRect();
    const visible =
      rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.right > 0 && rect.top < window.innerHeight && rect.left < window.innerWidth;
    if (visible && element.dataset.help) {
      targets.push({ text: element.dataset.help, box: { left: rect.left, top: rect.top, width: rect.width, height: rect.height } });
    }
  }
  return targets;
}

export function HelpOverlay({ onClose }: { onClose: () => void }) {
  const [targets, setTargets] = useState<Target[]>([]);
  // A layout belongs to the targets it was worked out for; new targets need a new one.
  const [layout, setLayout] = useState<{ targets: Target[]; bubbles: PlacedBubble[] } | null>(null);
  const placed = layout?.targets === targets ? layout.bubbles : null;
  const bubbles = useRef<(HTMLElement | null)[]>([]);
  const closeRef = useRef<HTMLButtonElement>(null);

  const collect = useCallback(() => setTargets(findTargets()), []);

  useLayoutEffect(collect, [collect]);

  // Second pass: bubbles for new targets render hidden first, so their real
  // sizes can be measured before they are placed.
  useLayoutEffect(() => {
    if (layout?.targets === targets) return;
    const items = targets.map((t, i) => {
      const size = bubbles.current[i]?.getBoundingClientRect();
      return { target: t.box, width: size?.width ?? 0, height: size?.height ?? 0 };
    });
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    // The page's Help button and this overlay's own Close button stay uncovered.
    const obstacles = findObstacles();
    if (closeRef.current) obstacles.push(boxOf(closeRef.current));
    setLayout({ targets, bubbles: layoutBubbles(items, viewport, obstacles) });
  }, [targets, layout]);

  useEffect(() => {
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', collect);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', collect);
    };
  }, [onClose, collect]);

  return createPortal(
    <div className="help" data-testid="help-overlay" role="dialog" aria-modal="true" aria-label="Help" onClick={onClose}>
      {targets.map((t, i) => (
        <div
          key={`ring-${i}`}
          className="help__ring"
          aria-hidden="true"
          style={{ left: t.box.left - 4, top: t.box.top - 4, width: t.box.width + 8, height: t.box.height + 8 }}
        />
      ))}
      <ul className="help__bubbles">
        {targets.map((t, i) => {
          const p = placed?.[i];
          return (
            <li
              key={`bubble-${i}`}
              ref={(el) => {
                bubbles.current[i] = el;
              }}
              className={`help-bubble${p ? ` help-bubble--${p.side}` : ''}`}
              style={
                p
                  ? { left: p.left, top: p.top, ['--tail' as string]: `${p.tail}px` }
                  : { left: 0, top: 0, visibility: 'hidden' }
              }
            >
              {t.text}
            </li>
          );
        })}
      </ul>
      <button ref={closeRef} type="button" className="btn help__close" onClick={onClose}>
        Close help
      </button>
    </div>,
    document.body,
  );
}

/**
 * The Help button, in the same top-right spot and at the same size on every
 * page; it shows the help bubbles for whatever page it is on.
 */
export function HelpButton() {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <button
        type="button"
        className="btn btn--secondary help-button"
        onClick={() => setOpen(true)}
        data-help-obstacle=""
        data-tutorial="help"
      >
        Help
      </button>
      {open && <HelpOverlay onClose={close} />}
    </>
  );
}
