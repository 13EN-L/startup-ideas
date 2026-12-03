// Issue #17: stopped task -> ActivityWatch -> Claude -> Gemini review -> metrics -> CompletedTask.
import { computeMetrics } from '../core/metrics';
import type { ActiveTask, ClassifiedActivity, CompletedTask } from '../shared/types';
import type { ActivityWatchClient } from './activitywatch/client';
import { collectTaskActivity } from './activitywatch/collect';
import { classifyActivities, type ClassifierModel } from './classifier/classify';
import type { ClassificationTask } from './classifier/prompt';

/**
 * A second opinion on Claude's labels, whose labels are final. It must not
 * throw: when it can't review, it returns the labels it was given.
 */
export type ClassificationReviewer = (
  task: ClassificationTask,
  classified: ClassifiedActivity[],
) => Promise<ClassifiedActivity[]>;

export interface PipelineDeps {
  activityWatch: ActivityWatchClient;
  classifier: ClassifierModel;
  /** Gemini's check of Claude's labels; omitted, Claude's labels are final. */
  reviewer?: ClassificationReviewer;
}

export async function processCompletedTask(
  deps: PipelineDeps,
  task: ActiveTask,
  endedAt: number,
): Promise<CompletedTask> {
  const { activities, idleSeconds } = await collectTaskActivity(deps.activityWatch, {
    start: new Date(task.startedAt),
    end: new Date(endedAt),
  });
  const classified = await classifyActivities(deps.classifier, task, activities);
  const reviewed = deps.reviewer && classified.length > 0 ? await deps.reviewer(task, classified) : classified;

  return {
    id: task.id,
    name: task.name,
    category: task.category,
    // Provisional: the renderer re-resolves these from the current mapping.
    categoryLabel: task.categoryLabel,
    plant: task.plant,
    startedAt: task.startedAt,
    endedAt,
    metrics: computeMetrics(reviewed, idleSeconds),
    activities: reviewed,
  };
}
