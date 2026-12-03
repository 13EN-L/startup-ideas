// The app reaches Claude through the FocusGarden service (the Cloudflare Worker
// holding the API key), never with a key of its own.
import Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it, vi } from 'vitest';
import {
  checkClassifications,
  checkService,
  createServiceClient,
  DEFAULT_SERVICE_URL,
  describeServiceError,
  reviewClassifications,
  serviceUrl,
  verifyTask,
} from '../../src/main/focusGardenService';

describe('serviceUrl', () => {
  it("is FocusGarden's Worker by default", () => {
    expect(serviceUrl({})).toBe('https://focusgarden-api.focusgardenserver.workers.dev');
    expect(DEFAULT_SERVICE_URL).toBe(serviceUrl({}));
  });

  it('can point at a local Worker for development, ignoring a trailing slash', () => {
    expect(serviceUrl({ FOCUSGARDEN_SERVICE_URL: ' http://localhost:8787/ ' })).toBe('http://localhost:8787');
    expect(serviceUrl({ FOCUSGARDEN_SERVICE_URL: '  ' })).toBe(DEFAULT_SERVICE_URL);
  });
});

describe('createServiceClient', () => {
  it('sends Claude requests to the Worker, with no real key', async () => {
    const fetch = vi.fn(async () => Response.json({ type: 'error', error: { type: 'x', message: 'x' } }, { status: 400 }));
    const client = createServiceClient('https://worker.example');
    const routed = client.withOptions({ fetch, maxRetries: 0 });
    await routed.messages.create({ model: 'm', max_tokens: 1, messages: [{ role: 'user', content: 'x' }] }).catch(() => {});
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://worker.example/v1/messages');
    expect(JSON.stringify(init.headers)).not.toMatch(/sk-ant-/);
  });
});

describe('checkService', () => {
  const health = (body: unknown, status = 200) => vi.fn(async () => Response.json(body, { status }));

  it('is ready when the Worker has its Claude key', async () => {
    const fetch = health({ ok: true, claude: true, gemini: true });
    await expect(checkService('https://worker.example', { fetch })).resolves.toBe('ready');
    expect(fetch).toHaveBeenCalledWith('https://worker.example/health', expect.anything());
  });

  it('is not configured when the Worker has no Claude key', async () => {
    await expect(checkService('https://w', { fetch: health({ ok: true, claude: false }) })).resolves.toBe('not-configured');
  });

  it('is unreachable when offline, erroring or answering nonsense', async () => {
    const offline = vi.fn(async () => Promise.reject(new TypeError('fetch failed')));
    await expect(checkService('https://w', { fetch: offline })).resolves.toBe('unreachable');
    await expect(checkService('https://w', { fetch: health({}, 500) })).resolves.toBe('unreachable');
    const html = vi.fn(async () => new Response('<html>'));
    await expect(checkService('https://w', { fetch: html })).resolves.toBe('unreachable');
  });
});

describe('describeServiceError', () => {
  const apiError = (status: number) => Anthropic.APIError.generate(status, { type: 'error', error: { type: 'x', message: 'x' } }, 'x', new Headers());

  it.each([
    [429, /busy right now/],
    [403, /refused the request.*update/],
    [503, /isn't set up yet/],
    [500, /had a problem \(error 500\)/],
  ])('explains HTTP %d', (status, message) => {
    expect(describeServiceError(apiError(status))).toMatch(message);
  });

  it('explains being offline', () => {
    expect(describeServiceError(new Anthropic.APIConnectionError({ message: 'x' }))).toMatch(/internet connection/);
  });

  it('keeps other errors as they are', () => {
    expect(describeServiceError(new Error('ActivityWatch is not running'))).toBe('ActivityWatch is not running');
  });
});

describe('verifyTask (Gemini, through the service)', () => {
  const answer = (body: unknown, status = 200) => vi.fn(async () => Response.json(body, { status }));
  const input = { task: 'Go for a run', category: 'Leisure' };

  it('posts the task and category to the service', async () => {
    const fetch = answer({ approved: true, reason: null });
    await expect(verifyTask(input, { baseURL: 'https://w', fetch })).resolves.toEqual({ approved: true });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://w/gemini/verify-task');
    expect(JSON.parse(init.body as string)).toEqual(input);
  });

  it('passes on a refusal with its reason', async () => {
    const fetch = answer({ approved: false, reason: ' Running is done away from a computer. ' });
    await expect(verifyTask(input, { baseURL: 'https://w', fetch })).resolves.toEqual({
      approved: false,
      reason: 'Running is done away from a computer.',
    });
  });

  it.each([
    ['offline', vi.fn(async () => Promise.reject(new TypeError('fetch failed')))],
    ['a service error', answer({}, 503)],
    ['a refusal with no reason', answer({ approved: false, reason: '' })],
    ['nonsense', answer({ hello: 1 })],
  ])('approves when the check gives %s, so it never blocks a task', async (_label, fetch) => {
    await expect(verifyTask(input, { baseURL: 'https://w', fetch })).resolves.toEqual({ approved: true });
  });
});

describe('reviewClassifications (Gemini, through the service)', () => {
  const classified = [
    { id: 'app:Code', name: 'Code', source: 'app' as const, seconds: 600, status: 'on-task' as const },
    { id: 'web:youtube.com', name: 'youtube.com', source: 'web' as const, seconds: 60, status: 'on-task' as const },
  ];
  const task = { name: 'Fix bug', categoryLabel: 'Programming' };
  const answer = (body: unknown, status = 200) => vi.fn(async () => Response.json(body, { status }));

  it("sends only the task's name and category with the labelled activities, and uses Gemini's labels", async () => {
    const fetch = answer({ classifications: [{ id: 'app:Code', status: 'on-task' }, { id: 'web:youtube.com', status: 'off-task' }] });
    const activeTask = { ...task, id: 'secret-id', animal: 'cow', startedAt: 1 };
    const result = await reviewClassifications(activeTask, classified, { baseURL: 'https://w', fetch });
    expect(result.map((a) => a.status)).toEqual(['on-task', 'off-task']);
    expect(result[1]).toMatchObject({ name: 'youtube.com', seconds: 60 });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://w/gemini/check-classification');
    expect(JSON.parse(init.body as string)).toEqual({ task, activities: classified });
  });

  it.each([
    ['offline', vi.fn(async () => Promise.reject(new TypeError('fetch failed')))],
    ['a service error', answer({}, 502)],
    ['a label missing', answer({ classifications: [{ id: 'app:Code', status: 'off-task' }] })],
    ['an unknown label', answer({ classifications: [{ id: 'app:Code', status: 'x' }, { id: 'web:youtube.com', status: 'on-task' }] })],
  ])("keeps Claude's labels when the review gives %s", async (_label, fetch) => {
    await expect(reviewClassifications(task, classified, { baseURL: 'https://w', fetch })).resolves.toBe(classified);
  });

  it('skips the review when there is nothing to review', async () => {
    const fetch = vi.fn();
    await expect(reviewClassifications(task, [], { fetch })).resolves.toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('checkClassifications (strict review, used by the benchmark)', () => {
  const classified = [{ id: 'app:Code', name: 'Code', source: 'app' as const, seconds: 60, status: 'on-task' as const }];
  const task = { name: 'Fix bug', categoryLabel: 'Programming' };

  it("returns Gemini's labels", async () => {
    const fetch = vi.fn(async () => Response.json({ classifications: [{ id: 'app:Code', status: 'off-task' }] }));
    await expect(checkClassifications(task, classified, { baseURL: 'https://w', fetch })).resolves.toEqual([
      { ...classified[0], status: 'off-task' },
    ]);
  });

  it('throws instead of falling back, with the status when the service is busy', async () => {
    const busy = vi.fn(async () => Response.json({}, { status: 429 }));
    await expect(checkClassifications(task, classified, { baseURL: 'https://w', fetch: busy })).rejects.toMatchObject({ status: 429 });
    const partial = vi.fn(async () => Response.json({ classifications: [] }));
    await expect(checkClassifications(task, classified, { baseURL: 'https://w', fetch: partial })).rejects.toThrow(/every activity/);
  });
});
