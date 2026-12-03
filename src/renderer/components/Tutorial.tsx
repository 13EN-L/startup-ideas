// The first-launch tour of FocusGarden, replayable from the Tutorial button on
// the Main page. Like Help, it dims the page and rings every button or area a
// step talks about (elements marked data-tutorial="..."); the step's card is a
// speech bubble pointing at the first of them. Steps about other pages ring
// the Main page button that leads there; steps with nothing to point at show
// the card in the middle. Some cards have an illustration from the app's art.
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { GROWTH_STAGES } from '../../shared/constants';
import type { AnimalId, PlantId } from '../../shared/types';
import { animalImage, plantImage, plantPreviewImage, trophyImage } from '../assets';
import { boxOf, placeBubble, type Box, type PlacedBubble } from './Help';

export interface TutorialStep {
  id: string;
  title: string;
  body: ReactNode;
/**
   * data-tutorial values of everything this step talks about; each matching
   * element on screen gets a ring, and the card points at the first. With
   * none on screen the card is centered.
   */
  targets?: string[];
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
    targets: ['tasks'],
  },
  {
    id: 'pen',
    title: 'Each task gets an animal',
    body: (
      <>
        On the Task page, every running task adds an animal to the pen, up to three at once. When you're done,
        click its animal and press <strong>Stop</strong>. You can close FocusGarden while a task runs.
      </>
    ),
    targets: ['tasks'],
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
    body: 'Every 6 minutes of on-task time grows a plant in your garden one stage. A full-grown plant starts over with +1 prestige, and your total prestige earns trophies.',
    targets: ['garden'],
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
    targets: ['settings'],
    art: <MappingArt />,
  },
  {
    id: 'garden',
    title: 'Visit your garden',
    body: 'Click here to see your plants. Click any plant for its growth and every task that grew it.',
    targets: ['garden'],
  },
  {
    id: 'clouds',
    title: 'Recent tasks float by',
    body: 'Your five most recent tasks appear as clouds in the sky. Click one to see what you did and how much was on-task.',
    targets: ['clouds'],
  },
  {
    id: 'corner',
    title: 'Help, Settings and this tour',
    body: 'Help explains every button on the page you are on. Settings checks your setup and has the category editor. Replay this tutorial any time with the Tutorial button.',
    targets: ['help', 'tutorial', 'settings'],
  },
];

/** The on-screen boxes of everything a step talks about, in the step's order. */
function findTargets(targets: string[] | undefined): Box[] {
  return (targets ?? [])
    .flatMap((t) => [...document.querySelectorAll(`[data-tutorial="${t}"]`)])
    .map(boxOf)
    .filter(
      (b) => b.width > 0 && b.height > 0 && b.left + b.width > 0 && b.top + b.height > 0 && b.left < window.innerWidth && b.top < window.innerHeight,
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
  const [rings, setRings] = useState<Box[]>([]);
  // Where the card goes, worked out for one set of rings (bubble null: centered).
  // compact drops the illustration, for when the full card doesn't fit.
  const [layout, setLayout] = useState<{ rings: Box[]; compact: boolean; bubble: PlacedBubble | null; done: boolean } | null>(
    null,
  );
  const cardRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const step = steps[index];
  const last = index === steps.length - 1;

  const collect = useCallback(() => setRings(findTargets(step.targets)), [step]);
  useLayoutEffect(collect, [collect]);
  useEffect(() => {
    window.addEventListener('resize', collect);
    return () => window.removeEventListener('resize', collect);
  }, [collect]);

  // Second pass: the card renders hidden first so its real size can be
  // measured. If it fits nowhere clear of the rings, it tries again without its
  // illustration, and only then goes in the middle.
  useLayoutEffect(() => {
    const current = layout?.rings === rings ? layout : null;
    if (current?.done) return;
    const compact = current?.compact ?? false;
    const size = cardRef.current?.getBoundingClientRect();
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const help = [...document.querySelectorAll('[data-help-obstacle]')].map(boxOf);
    const bubble =
      rings.length > 0 && size
        ? placeBubble(rings[0], size.width, size.height, viewport, [...rings.map(padded), ...help])
        : null;
    if (!bubble && rings.length > 0 && step.art && !compact) {
      setLayout({ rings, compact: true, bubble: null, done: false });
      return;
    }
    setLayout({ rings, compact, bubble, done: true });
  }, [rings, layout, step.art]);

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

  const current = layout?.rings === rings ? layout : null;
  const placed = current?.done ?? false;
  const compact = current?.compact ?? false;
  const bubble = placed ? current!.bubble : null;
  const cardClass = bubble ? `tutorial__card--${bubble.side}` : 'tutorial__card--center';
  const cardStyle = !placed
    ? { left: 0, top: 0, visibility: 'hidden' as const }
    : bubble
      ? { left: bubble.left, top: bubble.top, ['--tail' as string]: `${bubble.tail}px` }
      : undefined;

  return (
    <div className="tutorial" data-testid="tutorial">
      <div className="tutorial__backdrop" aria-hidden="true" />
      {rings.map((box, i) => (
        <div key={`${index}-${i}`} className="tutorial__ring" style={padded(box)} aria-hidden="true" />
      ))}
      <div
        ref={cardRef}
        className={`tutorial__card ${cardClass}`}
        style={cardStyle}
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
        {!compact && step.art}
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

/** A ring sits a little outside the element it highlights. */
function padded(box: Box): Box {
  return { left: box.left - 6, top: box.top - 6, width: box.width + 12, height: box.height + 12 };
}
