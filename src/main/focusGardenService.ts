// The FocusGarden service: a Cloudflare Worker (cloudflare-worker/) that holds
// the Claude API key and relays the classifier's requests. Users never need
// a key, and no key is in the repo or in installed apps.
import Anthropic from '@anthropic-ai/sdk';
import type { ClassifierStatus } from '../shared/bridge';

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
