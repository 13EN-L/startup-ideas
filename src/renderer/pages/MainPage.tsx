// Main page: sky with the FocusGarden window and Tasks button (top 3/4),
// recent-task clouds, and a simplified garden strip (bottom 1/4).
import { getPlantGrowth, visiblePlots, type Plants } from '../../core/growth';
import type { CompletedTask } from '../../shared/types';
import { plantImage } from '../assets';
import { Clouds } from '../components/Clouds';
import { HELP, HelpButton } from '../components/Help';

export interface MainPageProps {
  recentTasks: CompletedTask[];
  plants: Plants;
  onOpenTasks: () => void;
  /** Cloud click: open the Task page with this task's result popup. */
  onOpenTaskResult: (taskId: string) => void;
  onOpenGarden: () => void;
  onOpenSettings?: () => void;
  /** Replays the tutorial. Omit to hide the Tutorial button. */
  onOpenTutorial?: () => void;
}

export function MainPage({
  recentTasks,
  plants,
  onOpenTasks,
  onOpenTaskResult,
  onOpenGarden,
  onOpenSettings,
  onOpenTutorial,
}: MainPageProps) {
  return (
    <div className="page page--main">
      <HelpButton />
      <section className="sky sky--main">
        <Clouds tasks={recentTasks} onSelect={onOpenTaskResult} />
        <div className="corner-buttons">
          {onOpenTutorial && (
            <button
              type="button"
              className="btn btn--secondary corner-buttons__button"
              onClick={onOpenTutorial}
              data-help={HELP.tutorial}
              data-tutorial="tutorial"
            >
              Tutorial
            </button>
          )}
          {onOpenSettings && (
            <button
              type="button"
              className="btn btn--secondary corner-buttons__button"
              onClick={onOpenSettings}
              data-help={HELP.settings}
              data-tutorial="settings"
            >
              Settings
            </button>
          )}
        </div>
        <div className="window">
          <h1 className="logo">FocusGarden</h1>
          <button type="button" className="btn btn--large" onClick={onOpenTasks} data-tutorial="tasks" data-help={HELP.tasks}>
            Tasks
          </button>
        </div>
      </section>

      <button type="button" className="garden-strip" aria-label="Open garden" onClick={onOpenGarden} data-tutorial="garden" data-help={HELP.gardenStrip}>
        {visiblePlots(plants).map((plant) => (
          <span key={plant} className="garden-strip__plot">
            <img src={plantImage(plant, getPlantGrowth(plants[plant]!.totalMinutes).stage)} alt="" />
          </span>
        ))}
      </button>
    </div>
  );
}
