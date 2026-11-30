// The app reaches Claude through the FocusGarden service (the Cloudflare Worker
// holding the API key), never with a key of its own.
import Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it, vi } from 'vitest';
import {
  checkService,
  createServiceClient,
  DEFAULT_SERVICE_URL,
  describeServiceError,
  serviceUrl,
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
