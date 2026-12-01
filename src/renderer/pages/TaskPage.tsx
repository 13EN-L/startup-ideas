// Issue #19/#20: sky window with the task form (top 2/3), recent-task clouds,
// animal pen (bottom 1/3) and the Home sign.
import { useState } from 'react';
import { canStartTask, type StartTaskInput } from '../../core/tasks';
import type { TaskVerdict } from '../../shared/bridge';
import type { ActiveTask, Category, CompletedTask } from '../../shared/types';
import { AnimalPen } from '../components/AnimalPen';
import { Clouds } from '../components/Clouds';
import { HELP, HelpButton } from '../components/Help';
import { HomeButton } from '../components/HomeButton';
import { TaskForm } from '../components/TaskForm';
import { TaskResultPopup } from '../components/TaskResultPopup';

export interface TaskPageProps {
  activeTasks: ActiveTask[];
  categories: Category[];
  recentTasks: CompletedTask[];
  now: number;
  /** Result popup to show on arrival (set when a Main page cloud was clicked). */
  initialResultTaskId?: string;
  onStartTask: (input: StartTaskInput) => void;
  /** Gemini's check of a typed task before it starts. */
  onVerifyTask?: (input: { task: string; category: string }) => Promise<TaskVerdict>;
  onStopTask: (taskId: string, endedAt: number) => void;
  onNavigateHome: () => void;
}

export function TaskPage({
  activeTasks,
  categories,
  recentTasks,
  now,
  initialResultTaskId,
  onStartTask,
  onVerifyTask,
  onStopTask,
  onNavigateHome,
}: TaskPageProps) {
  const [resultTaskId, setResultTaskId] = useState(initialResultTaskId);
  const resultTask = recentTasks.find((t) => t.id === resultTaskId);

  return (
    <div className="page page--task">
      <section className="sky sky--task">
        <Clouds tasks={recentTasks} onSelect={setResultTaskId} />
        <div className="window">
          <TaskForm
            categories={categories}
            disabled={!canStartTask(activeTasks)}
            onStart={onStartTask}
            onVerify={onVerifyTask}
          />
        </div>
        <HomeButton activeTasks={activeTasks} onClick={onNavigateHome} help={HELP.homeFromTasks} />
        <HelpButton className="help-button--corner" />
      </section>

      <AnimalPen activeTasks={activeTasks} now={now} onStopTask={onStopTask} />

      {resultTask && <TaskResultPopup task={resultTask} onClose={() => setResultTaskId(undefined)} />}
    </div>
  );
}
