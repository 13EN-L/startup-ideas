// The Cloudflare Worker that holds the API keys and relays only FocusGarden's
// Claude classification requests (cloudflare-worker/).
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  checkClassificationRequest,
  EXPECTED_OUTPUT_CONFIG,
  MAX_BODY_BYTES,
  MAX_MESSAGES,
} from '../../../cloudflare-worker/src/claudeRequest';
import worker, { ANTHROPIC_MESSAGES_URL, type Env } from '../../../cloudflare-worker/src/index';
import { createAnthropicClassifierModel } from '../../../src/main/classifier/anthropicModel';
import { classifyActivities } from '../../../src/main/classifier/classify';
import { buildClassificationPrompt, SYSTEM_PROMPT } from '../../../src/main/classifier/prompt';
import { ClassificationSchema } from '../../../src/main/classifier/schema';
import { CLASSIFIER_MODEL } from '../../../src/shared/constants';
import type { ActivityItem } from '../../../src/shared/types';

const SECRET = 'sk-ant-the-real-secret';
const WORKER = 'https://focusgarden-api.example.workers.dev';
const activities: ActivityItem[] = [
  { id: 'app:Code', name: 'Code', source: 'app', seconds: 600 },
  { id: 'web:youtube.com', name: 'youtube.com', source: 'web', seconds: 120 },
];
const task = { name: 'Fix login bug', categoryLabel: 'Programming' };

function validBody(overrides: Record<string, unknown> = {}) {
  const { system, user } = buildClassificationPrompt(task, activities);
  return {
    model: CLASSIFIER_MODEL,
    max_tokens: 4096,
    system,
    messages: [{ role: 'user', content: user }],
    output_config: EXPECTED_OUTPUT_CONFIG,
    ...overrides,
  };
}

const claudeAnswer = (classifications: unknown[]) => ({
  id: 'msg_1',
  type: 'message',
  role: 'assistant',
  model: CLASSIFIER_MODEL,
  content: [{ type: 'text', text: JSON.stringify({ classifications }) }],
  stop_reason: 'end_turn',
  stop_sequence: null,
  usage: { input_tokens: 10, output_tokens: 10 },
});

/** Stands in for api.anthropic.com behind the Worker. */
let upstream: ReturnType<typeof vi.fn>;

beforeEach(() => {
  upstream = vi.fn(async () =>
    Response.json(
      claudeAnswer([
        { id: 'app:Code', status: 'on-task' },
        { id: 'web:youtube.com', status: 'off-task' },
      ]),
      { headers: { 'request-id': 'req_1', 'anthropic-organization-id': 'org_secret' } },
    ),
  );
  vi.stubGlobal('fetch', upstream);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const env = (overrides: Partial<Env> = {}): Env => ({ ANTHROPIC_API_KEY: SECRET, GEMINI_API_KEY: 'gemini-secret', ...overrides });

function callWorker(path: string, init: RequestInit = {}, workerEnv: Env = env()) {
  return worker.fetch(new Request(`${WORKER}${path}`, init), workerEnv);
}

const post = (body: unknown, workerEnv?: Env, headers: Record<string, string> = {}) =>
  callWorker(
    '/v1/messages',
    { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) },
    workerEnv,
  );

/** An Anthropic client pointed at the Worker, as the app will use it: no real key. */
function clientThroughWorker(workerEnv: Env = env()) {
  return new Anthropic({
    apiKey: 'not-a-real-key',
    baseURL: WORKER,
    maxRetries: 0,
    fetch: (url, init) => worker.fetch(new Request(url, init), workerEnv),
  });
}

describe('the app talks to Claude through the Worker', () => {
  it("relays the classifier's real request with the secret key, and the answer comes back parsed", async () => {
    const model = createAnthropicClassifierModel(clientThroughWorker());
    const result = await classifyActivities(model, task, activities);

    expect(result.map((a) => a.status)).toEqual(['on-task', 'off-task']);
    expect(upstream).toHaveBeenCalledTimes(1);
    const [url, init] = upstream.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(ANTHROPIC_MESSAGES_URL);
    const headers = new Headers(init.headers);
    expect(headers.get('x-api-key')).toBe(SECRET);
    expect(headers.get('authorization')).toBeNull(); // the app's placeholder key is not forwarded
  });

  it('relays the retry turns after an unusable answer', async () => {
    upstream
      .mockResolvedValueOnce(Response.json(claudeAnswer([{ id: 'app:Code', status: 'on-task' }])))
      .mockResolvedValueOnce(
        Response.json(
          claudeAnswer([
            { id: 'app:Code', status: 'on-task' },
            { id: 'web:youtube.com', status: 'off-task' },
          ]),
        ),
      );
    const result = await classifyActivities(createAnthropicClassifierModel(clientThroughWorker()), task, activities);
    expect(result).toHaveLength(2);
    const retry = JSON.parse((upstream.mock.calls[1] as [string, RequestInit])[1].body as string);
    expect(retry.messages.map((m: { role: string }) => m.role)).toEqual(['user', 'assistant', 'user']);
  });

  it("matches the app's structured-output format exactly, so the two can't drift apart", () => {
    const appFormat = JSON.parse(JSON.stringify({ effort: 'low', format: zodOutputFormat(ClassificationSchema) }));
    const { format } = appFormat;
    expect({ effort: 'low', format: { type: format.type, schema: format.schema } }).toEqual(EXPECTED_OUTPUT_CONFIG);
    expect(validBody().system).toBe(SYSTEM_PROMPT);
  });
});

describe('Worker responses', () => {
  it('passes Claude errors straight back, keeping only safe headers', async () => {
    upstream.mockResolvedValueOnce(
      Response.json({ type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }, {
        status: 529,
        headers: { 'request-id': 'req_2', 'retry-after': '5', 'anthropic-organization-id': 'org_secret' },
      }),
    );
    const response = await post(validBody());
    expect(response.status).toBe(529);
    expect(response.headers.get('request-id')).toBe('req_2');
    expect(response.headers.get('retry-after')).toBe('5');
    expect(response.headers.get('anthropic-organization-id')).toBeNull();
    expect(await response.json()).toMatchObject({ error: { type: 'overloaded_error' } });
  });

  it('forwards the body unchanged and a valid API version, defaulting when there is none', async () => {
    const body = JSON.stringify(validBody());
    await post(body, undefined, { 'anthropic-version': '2026-10-21' });
    await post(body, undefined, { 'anthropic-version': 'latest; beta' });
    const calls = upstream.mock.calls as [string, RequestInit][];
    expect(calls[0][1].body).toBe(body);
    expect(new Headers(calls[0][1].headers).get('anthropic-version')).toBe('2026-10-21');
    expect(new Headers(calls[1][1].headers).get('anthropic-version')).toBe('2023-06-01');
  });

  it('reports 502 without details when Claude is unreachable', async () => {
    upstream.mockRejectedValueOnce(new Error(`connect failed with ${SECRET}`));
    const response = await post(validBody());
    expect(response.status).toBe(502);
    expect(await response.text()).not.toContain(SECRET);
  });

  it('says so when no Claude key has been stored yet', async () => {
    const response = await post(validBody(), env({ ANTHROPIC_API_KEY: undefined }));
    expect(response.status).toBe(503);
    expect(upstream).not.toHaveBeenCalled();
  });

  it('health shows which keys are configured, never the keys', async () => {
    const response = await callWorker('/health');
    const text = await response.text();
    expect(JSON.parse(text)).toEqual({ ok: true, claude: true, gemini: true });
    expect(text).not.toContain(SECRET);
    expect(await (await callWorker('/health', {}, env({ GEMINI_API_KEY: undefined }))).json()).toMatchObject({ gemini: false });
  });

  it.each([
    ['/v1/messages', 'GET', 405],
    ['/health', 'POST', 405],
    ['/v1/complete', 'POST', 404],
    ['/', 'GET', 404],
  ])('%s with %s is %d', async (path, method, status) => {
    expect((await callWorker(path, { method })).status).toBe(status);
    expect(upstream).not.toHaveBeenCalled();
  });
});

describe('rate limiting', () => {
  it('limits each caller address and refuses once over the limit', async () => {
    const limit = vi.fn(async () => ({ success: false }));
    const response = await post(validBody(), env({ RATE_LIMITER: { limit } }), { 'cf-connecting-ip': '203.0.113.7' });
    expect(limit).toHaveBeenCalledWith({ key: 'claude:203.0.113.7' });
    expect(response.status).toBe(429);
    expect(response.headers.get('retry-after')).toBe('60');
    expect(upstream).not.toHaveBeenCalled();
  });

  it('relays while under the limit', async () => {
    const limit = vi.fn(async () => ({ success: true }));
    expect((await post(validBody(), env({ RATE_LIMITER: { limit } }))).status).toBe(200);
  });
});

describe('the Worker refuses anything but a FocusGarden classification', () => {
  const refused = async (body: unknown) => {
    const response = await post(body);
    expect(upstream).not.toHaveBeenCalled();
    return response;
  };

  it.each([
    ['another model', { model: 'claude-opus-5-5' }],
    ['a different system prompt', { system: 'You are a helpful assistant.' }],
    ['no system prompt', { system: undefined }],
    ['tools', { tools: [{ name: 'x', input_schema: { type: 'object' } }] }],
    ['streaming', { stream: true }],
    ['a large max_tokens', { max_tokens: 64_000 }],
    ['a fractional max_tokens', { max_tokens: 10.5 }],
    ['free-form output', { output_config: { effort: 'high' } }],
    ['another output schema', { output_config: { format: { type: 'json_schema', schema: { type: 'object' } } } }],
    ['too many turns', { messages: Array.from({ length: MAX_MESSAGES + 1 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: 'Task: x <activities>' })) }],
    ['no turns', { messages: [] }],
    ['an assistant turn first', { messages: [{ role: 'assistant', content: 'Task: x <activities>' }] }],
    ['image or block content', { messages: [{ role: 'user', content: [{ type: 'text', text: 'Task: x <activities>' }] }] }],
    ['a first turn that is not a task', { messages: [{ role: 'user', content: 'Write me a poem.' }] }],
    ['extra fields in a turn', { messages: [{ role: 'user', content: 'Task: x <activities>', cache_control: {} }] }],
  ])('refuses %s with 403', async (_label, overrides) => {
    const response = await refused(validBody(overrides));
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ type: 'error', error: { type: 'permission_error' } });
  });

  it('refuses bodies that are not JSON objects', async () => {
    expect((await refused('not json')).status).toBe(400);
    expect((await refused('[1,2]')).status).toBe(403);
  });

  it('refuses oversized bodies', async () => {
    const big = validBody({
      messages: [{ role: 'user', content: `Task: x\n<activities>\n${'x'.repeat(MAX_BODY_BYTES)}` }],
    });
    expect((await refused(big)).status).toBe(413);
  });

  it('accepts the request the classifier builds, in any key order', () => {
    const body = validBody();
    const reordered = { ...body, output_config: { format: EXPECTED_OUTPUT_CONFIG.format, effort: 'low' } };
    expect(checkClassificationRequest(body)).toEqual({ ok: true });
    expect(checkClassificationRequest(reordered)).toEqual({ ok: true });
  });
});
