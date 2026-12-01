// Main page: sky with the FocusGarden window and Tasks button (top 3/4),
// recent-task clouds, and a simplified garden strip (bottom 1/4).
import { getPlantGrowth, visiblePlots, type Plants } from '../../core/growth';
import type { CompletedTask } from '../../shared/types';
import { plantImage } from '../assets';
import { Clouds } from '../components/Clouds';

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
      <section className="sky sky--main">
        <Clouds tasks={recentTasks} onSelect={onOpenTaskResult} />
        {(onOpenSettings || onOpenTutorial) && (
          <div className="corner-buttons" data-tutorial="corner">
            {onOpenTutorial && (
              <button type="button" className="btn btn--secondary corner-buttons__button" onClick={onOpenTutorial}>
                Tutorial
              </button>
            )}
            {onOpenSettings && (
              <button type="button" className="btn btn--secondary corner-buttons__button" onClick={onOpenSettings}>
                Settings
              </button>
            )}
          </div>
        )}
        <div className="window">
          <h1 className="logo">FocusGarden</h1>
          <button type="button" className="btn btn--large" onClick={onOpenTasks} data-tutorial="tasks">
            Tasks
          </button>
        </div>
      </section>

      <button type="button" className="garden-strip" aria-label="Open garden" onClick={onOpenGarden} data-tutorial="garden">
        {visiblePlots(plants).map((plant) => (
          <span key={plant} className="garden-strip__plot">
            <img src={plantImage(plant, getPlantGrowth(plants[plant]!.totalMinutes).stage)} alt="" />
          </span>
        ))}
      </button>
    </div>
  );
}
