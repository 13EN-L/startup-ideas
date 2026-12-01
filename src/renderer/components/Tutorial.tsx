// The first-launch tour of FocusGarden, replayable from the Tutorial button on
// the Main page. Steps about something on the Main page spotlight the real
// element (marked with data-tutorial="..."); the others show a card in the
// middle with a small illustration made from the app's own art.
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { GROWTH_STAGES } from '../../shared/constants';
import type { AnimalId, PlantId } from '../../shared/types';
import { animalImage, plantImage, plantPreviewImage, trophyImage } from '../assets';

export interface TutorialStep {
  id: string;
  title: string;
  body: ReactNode;
  /** data-tutorial value of the element to spotlight; centered when absent or not on screen. */
  target?: string;
  art?: ReactNode;
}

function GardenArt() {
  const plants: PlantId[] = ['sunflower', 'pine', 'tomato'];
  return (
    <div className="tutorial-art tutorial-art--row">
      {plants.map((p) => (
        <span key={p} className="plant-thumb plant-thumb--large">
          <img src={plantPreviewImage(p)} alt="" />
        </span>
      ))}
    </div>
  );
}

function PenArt() {
  const animals: [AnimalId, string][] = [
    ['cow', 'Essay draft'],
    ['sheep', 'Fix login bug'],
    ['duck', 'Emails'],
  ];
  return (
    <div className="tutorial-art tutorial-art--pen">
      {animals.map(([animal, name]) => (
        <span key={animal} className="tutorial-art__animal">
          <img src={animalImage(animal)} alt="" />
          <span className="animal__nametag">{name}</span>
        </span>
      ))}
    </div>
  );
}

function BreakdownArt() {
  return (
    <div className="tutorial-art">
      <div className="breakdown" aria-hidden="true">
        <div className="breakdown__segment breakdown__segment--on" style={{ width: '65%' }} />
        <div className="breakdown__segment breakdown__segment--off" style={{ width: '20%' }} />
        <div className="breakdown__segment breakdown__segment--idle" style={{ width: '15%' }} />
      </div>
      <p className="breakdown__legend">
        <span className="legend legend--on">On-task: grows plants</span>
        <span className="legend legend--off">Off-task</span>
        <span className="legend legend--idle">Away</span>
      </p>
    </div>
  );
}

function GrowthArt() {
  return (
    <div className="tutorial-art">
      <div className="tutorial-art__stages">
        {Array.from({ length: GROWTH_STAGES }, (_, i) => (
          <span key={i} className="tutorial-art__stage">
            <span className="plant-thumb">
              <img src={plantImage('sunflower', i + 1)} alt="" />
            </span>
            <small>{(i + 1) * 6} min</small>
          </span>
        ))}
      </div>
      <div className="tutorial-art__trophies">
        {(
          [
            ['bronze', 1],
            ['silver', 10],
            ['gold', 100],
          ] as const
        ).map(([trophy, prestige]) => (
          <span key={trophy} className="tutorial-art__trophy">
            <img className={`trophy trophy--${trophy}`} src={trophyImage(trophy)} alt="" />
            <small>Prestige {prestige}</small>
          </span>
        ))}
      </div>
    </div>
  );
}

function MappingArt() {
  const rows: [string, PlantId][] = [
    ['Programming', 'pine'],
    ['Communication', 'pine'],
    ['Leisure', 'sunflower'],
  ];
  return (
    <div className="tutorial-art tutorial-art--mapping">
      {rows.map(([category, plant]) => (
        <span key={category} className="tutorial-art__mapping-row">
          <span className="chip">{category}</span>
          <span className="tutorial-art__arrow" aria-hidden="true">
            →
          </span>
          <span className="plant-thumb">
            <img src={plantPreviewImage(plant)} alt="" />
          </span>
        </span>
      ))}
    </div>
  );
}

export const TUTORIAL_STEPS: TutorialStep[] = [
  {
    id: 'welcome',
    title: 'Welcome to FocusGarden',
    body: 'Focus on your work and grow a garden while you do. This quick tour takes about a minute.',
    art: <GardenArt />,
  },
  {
    id: 'tasks',
    title: 'Start a task here',
    body: (
      <>
        Open the Task page, pick a <strong>category</strong>, type what you're working on and press{' '}
        <strong>start task</strong>. FocusGarden checks it looks like a task you can do on a computer.
      </>
    ),
    target: 'tasks',
  },
  {
    id: 'pen',
    title: 'Each task gets an animal',
    body: (
      <>
        Every running task adds an animal to the pen, up to three at once. When you're done, click its animal and
        press <strong>Stop</strong>. You can close FocusGarden while a task runs.
      </>
    ),
    art: <PenArt />,
  },
  {
    id: 'judging',
    title: 'On-task time grows plants',
    body: 'While a task runs, ActivityWatch notes which apps and websites you use. When it stops, Claude and Gemini work out which were on-task. Only on-task time counts.',
    art: <BreakdownArt />,
  },
  {
    id: 'growth',
    title: 'Plants grow in six stages',
    body: 'Every 6 minutes of on-task time grows a plant one stage. A full-grown plant starts over with +1 prestige, and your total prestige earns trophies.',
    art: <GrowthArt />,
  },
  {
    id: 'mapping',
    title: 'Categories choose the plant',
    body: (
      <>
        Each category grows one plant, and several can share one. Rename, add or remove categories and change their
        plants in <strong>Settings → Modify categories and plant mappings</strong>. Changes only affect tasks you finish
        afterwards.
      </>
    ),
    art: <MappingArt />,
  },
  {
    id: 'garden',
    title: 'Visit your garden',
    body: 'Click here to see your plants. Click any plant for its growth and every task that grew it.',
    target: 'garden',
  },
  {
    id: 'clouds',
    title: 'Recent tasks float by',
    body: 'Your five most recent tasks appear as clouds in the sky. Click one to see what you did and how much was on-task.',
    target: 'clouds',
  },
  {
    id: 'corner',
    title: 'Help, Settings and this tour',
    body: 'Help explains every button on the page you are on. Settings checks your setup and has the category editor. Replay this tutorial any time with the Tutorial button.',
    target: 'corner',
  },
];

const GAP = 16;
const EDGE = 16;
const CARD_WIDTH = 440;

interface Placement {
  spotlight: { top: number; left: number; width: number; height: number };
  card: { left: number; top?: number; bottom?: number; side: 'below' | 'above'; arrowX: number };
}

/** Where to draw the spotlight and card for a target, or null to center the card. */
export function placeAround(rect: DOMRect, viewport: { width: number; height: number }): Placement {
  const pad = 8;
  const spotlight = { top: rect.top - pad, left: rect.left - pad, width: rect.width + 2 * pad, height: rect.height + 2 * pad };
  const width = Math.min(CARD_WIDTH, viewport.width - 2 * EDGE);
  const centerX = rect.left + rect.width / 2;
  const left = Math.max(EDGE, Math.min(centerX - width / 2, viewport.width - width - EDGE));
  const arrowX = Math.max(24, Math.min(centerX - left, width - 24));
  // Card on whichever side of the target has more room.
  const below = rect.top + rect.height / 2 < viewport.height / 2;
  return below
    ? { spotlight, card: { left, top: spotlight.top + spotlight.height + GAP, side: 'below', arrowX } }
    : { spotlight, card: { left, bottom: viewport.height - spotlight.top + GAP, side: 'above', arrowX } };
}

function findTarget(target: string | undefined): HTMLElement | null {
  if (!target) return null;
  const element = document.querySelector<HTMLElement>(`[data-tutorial="${target}"]`);
  if (!element) return null;
  const rect = element.getBoundingClientRect();
  // jsdom (and hidden elements) report an empty box: treat as not on screen.
  return rect.width > 0 && rect.height > 0 ? element : null;
}

/**
 * Dims the page except for `hole`: four plain panels around it plus a light
 * ring. (A huge box-shadow does the same in one element but is very slow to
 * paint, which froze software-rendered windows.)
 */
function Spotlight({ hole }: { hole: Placement['spotlight'] }) {
  const top = Math.max(0, hole.top);
  const left = Math.max(0, hole.left);
  const bottom = hole.top + hole.height;
  const right = hole.left + hole.width;
  return (
    <div aria-hidden="true">
      <div className="tutorial__shade" style={{ top: 0, left: 0, right: 0, height: top }} />
      <div className="tutorial__shade" style={{ top: bottom, left: 0, right: 0, bottom: 0 }} />
      <div className="tutorial__shade" style={{ top, left: 0, width: left, height: bottom - top }} />
      <div className="tutorial__shade" style={{ top, left: right, right: 0, height: bottom - top }} />
      <div className="tutorial__spotlight" style={hole} />
    </div>
  );
}

export interface TutorialProps {
  onClose: () => void;
  steps?: TutorialStep[];
}

export function Tutorial({ onClose, steps = TUTORIAL_STEPS }: TutorialProps) {
  const titleId = useId();
  const bodyId = useId();
  const [index, setIndex] = useState(0);
  const [placement, setPlacement] = useState<Placement | null>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const step = steps[index];
  const last = index === steps.length - 1;

  const measure = useCallback(() => {
    const element = findTarget(step.target);
    setPlacement(
      element ? placeAround(element.getBoundingClientRect(), { width: window.innerWidth, height: window.innerHeight }) : null,
    );
  }, [step.target]);

  useLayoutEffect(measure, [measure]);
  useEffect(() => {
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [measure]);
  useEffect(() => nextRef.current?.focus(), [index]);

  const next = useCallback(() => (last ? onClose() : setIndex((i) => i + 1)), [last, onClose]);
  const back = useCallback(() => setIndex((i) => Math.max(0, i - 1)), []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
      else if (event.key === 'ArrowRight') next();
      else if (event.key === 'ArrowLeft') back();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, next, back]);

  const card = placement?.card;
  return (
    <div className="tutorial" data-testid="tutorial">
      {placement ? (
        <Spotlight hole={placement.spotlight} />
      ) : (
        <div className="tutorial__backdrop" aria-hidden="true" />
      )}
      <div
        className={`tutorial__card${card ? ` tutorial__card--${card.side}` : ' tutorial__card--center'}`}
        style={card ? { left: card.left, top: card.top, bottom: card.bottom, ['--arrow-x' as string]: `${card.arrowX}px` } : undefined}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
      >
        <p className="tutorial__progress">
          Step {index + 1} of {steps.length}
        </p>
        <h2 id={titleId} className="tutorial__title">
          {step.title}
        </h2>
        <p id={bodyId} className="tutorial__body">
          {step.body}
        </p>
        {step.art}
        <div className="tutorial__dots" aria-hidden="true">
          {steps.map((s, i) => (
            <span key={s.id} className={`tutorial__dot${i === index ? ' tutorial__dot--current' : ''}`} />
          ))}
        </div>
        <div className="tutorial__actions">
          {!last && (
            <button type="button" className="link-button tutorial__skip" onClick={onClose}>
              Skip tutorial
            </button>
          )}
          {index > 0 && (
            <button type="button" className="btn btn--secondary" onClick={back}>
              Back
            </button>
          )}
          <button ref={nextRef} type="button" className="btn" onClick={next}>
            {last ? 'Start growing' : 'Next'}
          </button>
        </div>
      </div>
    </div>
  );
}
