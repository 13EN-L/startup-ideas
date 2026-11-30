// FocusGarden's Cloudflare Worker: holds the API keys (as Worker secrets, set
// with `npx wrangler secret put`) so they are never in the repo or in an
// installed app, and relays FocusGarden's Claude classification requests.
//
//   GET  /health       -> { ok, claude, gemini }: which keys are configured (never the keys)
//   POST /v1/messages  -> Claude Messages API, only for FocusGarden's classification
//                         request (see claudeRequest.ts); the app's Anthropic client
//                         simply uses this Worker as its base URL.
import { checkClassificationRequest, MAX_BODY_BYTES } from './claudeRequest';

export interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface Env {
  /** Secret: the Anthropic API key used for every FocusGarden user. */
  ANTHROPIC_API_KEY?: string;
  /** Secret: the Gemini API key. Stored now; its route comes later. */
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

/** In the Anthropic API's error shape, so the app's client reports it normally. */
function error(status: number, type: string, message: string, headers?: Record<string, string>): Response {
  return json(status, { type: 'error', error: { type, message } }, headers);
}

async function relayClassification(request: Request, env: Env): Promise<Response> {
  if (!env.ANTHROPIC_API_KEY) {
    return error(503, 'api_error', 'The FocusGarden service has no Claude API key configured.');
  }

  // Per address, so one runaway client can't use up the shared key.
  if (env.RATE_LIMITER) {
    const key = request.headers.get('cf-connecting-ip') ?? 'unknown';
    const { success } = await env.RATE_LIMITER.limit({ key });
    if (!success) {
      return error(429, 'rate_limit_error', 'Too many requests. Wait a minute and try again.', { 'retry-after': '60' });
    }
  }

  const declaredLength = Number(request.headers.get('content-length') ?? 0);
  if (declaredLength > MAX_BODY_BYTES) return error(413, 'request_too_large', 'Request is too large.');
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) {
    return error(413, 'request_too_large', 'Request is too large.');
  }

  let body: unknown;
  try {
    body = JSON.parse(text);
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

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);

    if (pathname === '/health') {
      if (request.method !== 'GET') return error(405, 'invalid_request_error', 'Use GET.', { allow: 'GET' });
      return json(200, { ok: true, claude: Boolean(env.ANTHROPIC_API_KEY), gemini: Boolean(env.GEMINI_API_KEY) });
    }

    if (pathname === '/v1/messages') {
      if (request.method !== 'POST') return error(405, 'invalid_request_error', 'Use POST.', { allow: 'POST' });
      try {
        return await relayClassification(request, env);
      } catch {
        // Never echo internals (or anything key-related) back to callers.
        return error(502, 'api_error', 'Could not reach Claude. Try again shortly.');
      }
    }

    return error(404, 'not_found_error', 'Not found.');
  },
};
