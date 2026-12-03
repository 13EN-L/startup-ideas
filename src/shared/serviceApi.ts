// What the app and the FocusGarden service (cloudflare-worker/) exchange for
// the two Gemini jobs. The Worker writes the Gemini prompts itself, so the app
// only ever sends the task, or the task and its labelled activities.
import type { ActivityStatus, ClassifiedActivity } from './types';

/** POST /gemini/verify-task: is this a real task that can be done on a computer? */
export interface VerifyTaskRequest {
  /** The task as typed, 1-80 characters. */
  task: string;
  /** The category's name, 1-20 characters. */
  category: string;
}

export interface VerifyTaskResponse {
  approved: boolean;
  /** One short sentence saying why, when not approved; null when approved. */
  reason: string | null;
}

/** POST /gemini/check-classification: a second opinion on Claude's labels. */
export interface CheckClassificationRequest {
  task: { name: string; categoryLabel: string };
  /** Every activity with the label Claude gave it. */
  activities: ClassifiedActivity[];
}

export interface CheckClassificationResponse {
  /** The final label for every activity id sent, exactly once each. */
  classifications: { id: string; status: ActivityStatus }[];
}

/** Limits the Worker enforces on what it is sent. */
export const SERVICE_LIMITS = {
  taskLength: 80,
  categoryLength: 20,
  activities: 500,
  activityNameLength: 500,
} as const;
