// FocusGarden's Cloudflare Worker: holds the API keys (as Worker secrets, set
// with `npx wrangler secret put`) so they are never in the repo or in an
// installed app, and runs FocusGarden's AI requests with them.
//
//   GET  /health                     -> { ok, claude, gemini }: which keys are configured (never the keys)
//   POST /v1/messages                -> Claude Messages API, only for FocusGarden's classification
//                                       request (see claudeRequest.ts); the app's Anthropic client
//                                       simply uses this Worker as its base URL.
//   POST /gemini/verify-task         -> { approved, reason }: is the typed task a real computer task?
//   POST /gemini/check-classification -> { classifications }: Gemini's review of Claude's labels
//
// Gemini prompts are written here (gemini.ts), so the Gemini key can't be used for anything else.
import { checkClassificationRequest, MAX_BODY_BYTES } from './claudeRequest';
import {
  BadRequest,
  checkClassification,
  GeminiFailure,
  parseCheckClassificationRequest,
  parseVerifyTaskRequest,
  verifyTask,
} from './gemini';

export interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface Env {
  /** Secret: the Anthropic API key used for every FocusGarden user. */
  ANTHROPIC_API_KEY?: string;
  /** Secret: the Gemini API key. */
  GEMINI_API_KEY?: string;
  /** Rate Limiting binding from wrangler.jsonc; skipped if missing. */
  RATE_LIMITER?: RateLimiter;
}

export const ANTHROPIC_MESSAGES_URL = 'https://api.anthropic.com/v1/messages';
/** Used when the app's client doesn't say which API version it speaks. */
export const DEFAULT_ANTHROPIC_VERSION = '2023-06-01';

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers },
  });
}

/** In the Anthropic API's error shape, so the app's clients report it normally. */
function error(status: number, type: string, message: string, headers?: Record<string, string>): Response {
  return json(status, { type: 'error', error: { type, message } }, headers);
}

/** A response to send back instead of carrying on, or null to carry on. */
type Refusal = Response | null;

/** Per caller address and job, so one runaway client can't use up a shared key. */
async function rateLimit(request: Request, env: Env, job: 'claude' | 'gemini'): Promise<Refusal> {
  if (!env.RATE_LIMITER) return null;
  const caller = request.headers.get('cf-connecting-ip') ?? 'unknown';
  const { success } = await env.RATE_LIMITER.limit({ key: `${job}:${caller}` });
  return success ? null : error(429, 'rate_limit_error', 'Too many requests. Wait a minute and try again.', { 'retry-after': '60' });
}

/** The body as text, or a refusal if it is too large. */
async function readBody(request: Request): Promise<string | Response> {
  const declaredLength = Number(request.headers.get('content-length') ?? 0);
  if (declaredLength > MAX_BODY_BYTES) return error(413, 'request_too_large', 'Request is too large.');
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) return error(413, 'request_too_large', 'Request is too large.');
  return text;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new BadRequest('Body must be JSON.');
  }
}

async function relayClassification(request: Request, env: Env): Promise<Response> {
  if (!env.ANTHROPIC_API_KEY) {
    return error(503, 'api_error', 'The FocusGarden service has no Claude API key configured.');
  }
  const limited = await rateLimit(request, env, 'claude');
  if (limited) return limited;
  const text = await readBody(request);
  if (text instanceof Response) return text;

  let body: unknown;
  try {
    body = parseJson(text);
  } catch {
    return error(400, 'invalid_request_error', 'Body must be JSON.');
  }
  const check = checkClassificationRequest(body);
  if (!check.ok) return error(403, 'permission_error', `This service only classifies FocusGarden activity. ${check.reason}`);

  const version = request.headers.get('anthropic-version');
  const upstream = await fetch(ANTHROPIC_MESSAGES_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': env.ANTHROPIC_API_KEY,
      'anthropic-version': version && /^\d{4}-\d{2}-\d{2}$/.test(version) ? version : DEFAULT_ANTHROPIC_VERSION,
    },
    // The checked text, unchanged: nothing the app didn't send is added.
    body: text,
  });

  // Pass Claude's answer (or error) straight back, without Anthropic's other headers.
  const headers: Record<string, string> = {
    'content-type': upstream.headers.get('content-type') ?? 'application/json',
    'cache-control': 'no-store',
  };
  const requestId = upstream.headers.get('request-id');
  if (requestId) headers['request-id'] = requestId;
  const retryAfter = upstream.headers.get('retry-after');
  if (retryAfter) headers['retry-after'] = retryAfter;
  return new Response(upstream.body, { status: upstream.status, headers });
}

/** Runs one of the Gemini jobs on a checked request body. */
async function geminiJob<T>(
  request: Request,
  env: Env,
  parse: (body: unknown) => T,
  run: (apiKey: string, input: T) => Promise<unknown>,
): Promise<Response> {
  if (!env.GEMINI_API_KEY) return error(503, 'api_error', 'The FocusGarden service has no Gemini API key configured.');
  const limited = await rateLimit(request, env, 'gemini');
  if (limited) return limited;
  const text = await readBody(request);
  if (text instanceof Response) return text;
  try {
    return json(200, await run(env.GEMINI_API_KEY, parse(parseJson(text))));
  } catch (e) {
    if (e instanceof BadRequest) return error(400, 'invalid_request_error', e.message);
    if (e instanceof GeminiFailure) return error(e.status, 'api_error', e.message);
    throw e;
  }
}

const ROUTES: Record<string, { method: 'GET' | 'POST'; handle: (request: Request, env: Env) => Promise<Response> | Response }> = {
  '/health': {
    method: 'GET',
    handle: (_request, env) =>
      json(200, { ok: true, claude: Boolean(env.ANTHROPIC_API_KEY), gemini: Boolean(env.GEMINI_API_KEY) }),
  },
  '/v1/messages': { method: 'POST', handle: relayClassification },
  '/gemini/verify-task': {
    method: 'POST',
    handle: (request, env) => geminiJob(request, env, parseVerifyTaskRequest, (key, input) => verifyTask(key, input)),
  },
  '/gemini/check-classification': {
    method: 'POST',
    handle: (request, env) =>
      geminiJob(request, env, parseCheckClassificationRequest, (key, input) => checkClassification(key, input)),
  },
};

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const route = ROUTES[new URL(request.url).pathname];
    if (!route) return error(404, 'not_found_error', 'Not found.');
    if (request.method !== route.method) {
      return error(405, 'invalid_request_error', `Use ${route.method}.`, { allow: route.method });
    }
    try {
      return await route.handle(request, env);
    } catch {
      // Never echo internals (or anything key-related) back to callers.
      return error(502, 'api_error', 'Could not reach the AI service. Try again shortly.');
    }
  },
};
