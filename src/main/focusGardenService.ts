// The FocusGarden service: a Cloudflare Worker (cloudflare-worker/) that holds
// the Claude API key and relays the classifier's requests. Users never need
// a key, and no key is in the repo or in installed apps.
import Anthropic from '@anthropic-ai/sdk';
import type { ClassifierStatus, TaskVerdict } from '../shared/bridge';
import type { CheckClassificationResponse, VerifyTaskResponse } from '../shared/serviceApi';
import type { ClassifiedActivity } from '../shared/types';
import type { ClassificationTask } from './classifier/prompt';

export const DEFAULT_SERVICE_URL = 'https://focusgarden-api.focusgardenserver.workers.dev';

/**
 * The Worker's address. FOCUSGARDEN_SERVICE_URL points development builds
 * elsewhere, e.g. http://localhost:8787 for `npm run dev` in cloudflare-worker/.
 */
export function serviceUrl(env: Record<string, string | undefined> = process.env): string {
  const override = env.FOCUSGARDEN_SERVICE_URL?.trim();
  return (override || DEFAULT_SERVICE_URL).replace(/\/+$/, '');
}

/**
 * The Anthropic client the classifier uses, aimed at the Worker. The SDK
 * insists on a key; this placeholder is dropped by the Worker, which adds the
 * real one.
 */
export function createServiceClient(baseURL: string = serviceUrl()): Anthropic {
  return new Anthropic({ apiKey: 'focusgarden-service', baseURL, timeout: 60_000 });
}

/** Whether the service is reachable and has its Claude key, from GET /health. */
export async function checkService(
  baseURL: string = serviceUrl(),
  { fetch: fetchImpl = fetch, timeoutMs = 8_000 }: { fetch?: typeof fetch; timeoutMs?: number } = {},
): Promise<ClassifierStatus> {
  try {
    const response = await fetchImpl(`${baseURL}/health`, { signal: AbortSignal.timeout(timeoutMs) });
    if (!response.ok) return 'unreachable';
    const health = (await response.json()) as { claude?: unknown };
    return health.claude === true ? 'ready' : 'not-configured';
  } catch {
    return 'unreachable';
  }
}

interface ServiceCallOptions {
  baseURL?: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

async function postJson(path: string, body: unknown, { baseURL = serviceUrl(), fetch: fetchImpl = fetch, timeoutMs = 10_000 }: ServiceCallOptions) {
  const response = await fetchImpl(`${baseURL}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`${path} returned ${response.status}`);
  return (await response.json()) as unknown;
}

/**
 * Asks Gemini (through the service) whether a typed task is a real task that
 * can be done on a computer. Never blocks a task: if the check can't be made
 * (offline, quota used up, odd answer), the task is approved.
 */
export async function verifyTask(
  input: { task: string; category: string },
  options: ServiceCallOptions = {},
): Promise<TaskVerdict> {
  try {
    const verdict = (await postJson('/gemini/verify-task', input, { timeoutMs: 8_000, ...options })) as VerifyTaskResponse;
    if (verdict?.approved === false && typeof verdict.reason === 'string' && verdict.reason.trim()) {
      return { approved: false, reason: verdict.reason.trim() };
    }
    return { approved: true };
  } catch {
    return { approved: true };
  }
}

/**
 * Gemini's review of Claude's labels (through the service): Gemini's label is
 * final. If the review can't be had or doesn't cover every activity exactly,
 * Claude's labels stand.
 */
export async function reviewClassifications(
  task: ClassificationTask,
  classified: ClassifiedActivity[],
  options: ServiceCallOptions = {},
): Promise<ClassifiedActivity[]> {
  if (classified.length === 0) return classified;
  try {
    // Only what the review needs: not the task's id, animal or times.
    const body = { task: { name: task.name, categoryLabel: task.categoryLabel }, activities: classified };
    const review = (await postJson('/gemini/check-classification', body, { timeoutMs: 30_000, ...options })) as CheckClassificationResponse;
    const labels = new Map<string, unknown>();
    for (const entry of Array.isArray(review?.classifications) ? review.classifications : []) labels.set(entry?.id, entry?.status);
    const complete =
      labels.size === classified.length &&
      classified.every((a) => labels.get(a.id) === 'on-task' || labels.get(a.id) === 'off-task');
    if (!complete) return classified;
    return classified.map((a) => ({ ...a, status: labels.get(a.id) as ClassifiedActivity['status'] }));
  } catch {
    return classified;
  }
}

/** A message for the user when the service fails; other errors keep their own. */
export function describeServiceError(error: unknown): string {
  if (error instanceof Anthropic.APIConnectionError) {
    return "Couldn't reach the FocusGarden service. Check your internet connection.";
  }
  if (error instanceof Anthropic.APIError) {
    if (error.status === 429) return 'The FocusGarden service is busy right now. Wait a minute and try again.';
    if (error.status === 403) return 'The FocusGarden service refused the request. FocusGarden may need an update.';
    if (error.status === 503) return "The FocusGarden service isn't set up yet.";
    return `The FocusGarden service had a problem${error.status ? ` (error ${error.status})` : ''}. Try again later.`;
  }
  return error instanceof Error ? error.message : String(error);
}
