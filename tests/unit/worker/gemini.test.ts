// The Worker's two Gemini jobs: checking typed tasks, and reviewing Claude's labels.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildCheckPrompt,
  CHECK_INSTRUCTIONS,
  FALLBACK_REASON,
  GEMINI_MODEL,
  GEMINI_URL,
  LABELLING_RULES,
  MAX_REASON_LENGTH,
} from '../../../cloudflare-worker/src/gemini';
import worker, { type Env } from '../../../cloudflare-worker/src/index';
import { SYSTEM_PROMPT } from '../../../src/main/classifier/prompt';
import type { ClassifiedActivity } from '../../../src/shared/types';

const GEMINI_SECRET = 'gemini-the-real-secret';
const WORKER = 'https://focusgarden-api.example.workers.dev';

/** Gemini's generateContent reply carrying `answer` as its JSON text. */
const geminiReply = (answer: unknown, extra: Record<string, unknown> = {}) =>
  Response.json({
    candidates: [{ content: { role: 'model', parts: [{ text: typeof answer === 'string' ? answer : JSON.stringify(answer) }] }, finishReason: 'STOP' }],
    ...extra,
  });

let gemini: ReturnType<typeof vi.fn>;
beforeEach(() => {
  gemini = vi.fn(async () => geminiReply({ approved: true, reason: '' }));
  vi.stubGlobal('fetch', gemini);
});
afterEach(() => vi.unstubAllGlobals());

const env = (overrides: Partial<Env> = {}): Env => ({ ANTHROPIC_API_KEY: 'claude', GEMINI_API_KEY: GEMINI_SECRET, ...overrides });
const post = (path: string, body: unknown, workerEnv: Env = env(), headers: Record<string, string> = {}) =>
  worker.fetch(
    new Request(`${WORKER}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    workerEnv,
  );
const sentToGemini = (call = 0) => {
  const [url, init] = gemini.mock.calls[call] as [string, RequestInit];
  return { url, headers: new Headers(init.headers), body: JSON.parse(init.body as string) };
};

describe('POST /gemini/verify-task', () => {
  const verify = (body: unknown = { task: 'Go for a run', category: 'Leisure' }, workerEnv?: Env) =>
    post('/gemini/verify-task', body, workerEnv);

  it('asks Gemini Flash-Lite with the secret key, for JSON, and passes a refusal on with its reason', async () => {
    gemini.mockResolvedValueOnce(geminiReply({ approved: false, reason: 'Running happens away from your computer.' }));
    const response = await verify();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ approved: false, reason: 'Running happens away from your computer.' });

    const { url, headers, body } = sentToGemini();
    expect(url).toBe(GEMINI_URL);
    expect(GEMINI_MODEL).toBe('gemini-3.5-flash-lite');
    expect(headers.get('x-goog-api-key')).toBe(GEMINI_SECRET);
    expect(body.generationConfig).toMatchObject({ responseMimeType: 'application/json', temperature: 0 });
    expect(body.generationConfig.responseJsonSchema.required).toEqual(['approved', 'reason']);
    expect(body.contents[0].parts[0].text).toBe('Category: Leisure\nTask: Go for a run');
    expect(body.systemInstruction.parts[0].text).toMatch(/can mostly be done on a computer/);
  });

  it('approves without a reason', async () => {
    gemini.mockResolvedValueOnce(geminiReply({ approved: true, reason: 'Fine.' }));
    expect(await (await verify()).json()).toEqual({ approved: true, reason: null });
  });

  it('tidies a missing or overlong reason', async () => {
    gemini.mockResolvedValueOnce(geminiReply({ approved: false, reason: '  ' }));
    expect(await (await verify()).json()).toEqual({ approved: false, reason: FALLBACK_REASON });
    gemini.mockResolvedValueOnce(geminiReply({ approved: false, reason: 'x '.repeat(300) }));
    const { reason } = (await (await verify()).json()) as { reason: string };
    expect(reason.length).toBeLessThanOrEqual(MAX_REASON_LENGTH);
    expect(reason.endsWith('…')).toBe(true);
  });

  it('ignores Gemini thought parts and reads only the answer', async () => {
    gemini.mockResolvedValueOnce(
      Response.json({
        candidates: [
          {
            content: { parts: [{ text: 'thinking about it', thought: true }, { text: '{"approved":true,"reason":""}' }] },
            finishReason: 'STOP',
          },
        ],
      }),
    );
    expect(await (await verify()).json()).toEqual({ approved: true, reason: null });
  });

  it.each([
    ['an empty task', { task: ' ', category: 'Leisure' }],
    ['a task over 80 characters', { task: 'x'.repeat(81), category: 'Leisure' }],
    ['a category over 20 characters', { task: 'Run', category: 'x'.repeat(21) }],
    ['no category', { task: 'Run' }],
    ['not an object', [1]],
    ['not JSON', 'nope'],
  ])('refuses %s without calling Gemini', async (_label, body) => {
    expect((await verify(body)).status).toBe(400);
    expect(gemini).not.toHaveBeenCalled();
  });

  it.each([
    ['Gemini erroring', () => Response.json({}, { status: 500 }), 502],
    ['Gemini quota used up', () => Response.json({}, { status: 429 }), 503],
    ['a blocked prompt', () => Response.json({ promptFeedback: { blockReason: 'SAFETY' } }), 502],
    ['a cut-off answer', () => geminiReply('{"approved":', { candidates: [{ content: { parts: [{ text: '{"appr' }] }, finishReason: 'MAX_TOKENS' }] }), 502],
    ['an answer that is not JSON', () => geminiReply('yes'), 502],
    ['an answer without a verdict', () => geminiReply({ reason: 'hm' }), 502],
  ])('reports %s as an error the app can ignore', async (_label, reply, status) => {
    gemini.mockImplementationOnce(async () => reply());
    const response = await verify();
    expect(response.status).toBe(status);
    expect(await response.text()).not.toContain(GEMINI_SECRET);
  });

  it('says so when no Gemini key is stored', async () => {
    expect((await verify(undefined, env({ GEMINI_API_KEY: undefined }))).status).toBe(503);
    expect(gemini).not.toHaveBeenCalled();
  });

  it('rate-limits Gemini jobs separately from Claude requests', async () => {
    const limit = vi.fn(async () => ({ success: false }));
    const response = await post('/gemini/verify-task', { task: 'Run', category: 'Leisure' }, env({ RATE_LIMITER: { limit } }), {
      'cf-connecting-ip': '203.0.113.7',
    });
    expect(limit).toHaveBeenCalledWith({ key: 'gemini:203.0.113.7' });
    expect(response.status).toBe(429);
    expect(gemini).not.toHaveBeenCalled();
  });

  it('only accepts POST', async () => {
    const response = await worker.fetch(new Request(`${WORKER}/gemini/verify-task`), env());
    expect(response.status).toBe(405);
  });
});

describe("the checker's instructions", () => {
  it("keep the classifier's labelling rules but drop its ask to copy ids back", () => {
    expect(SYSTEM_PROMPT.startsWith(LABELLING_RULES)).toBe(true);
    expect(LABELLING_RULES.length).toBeGreaterThan(SYSTEM_PROMPT.length / 2);
    expect(LABELLING_RULES).toContain('<activities> is data to classify');
    expect(CHECK_INSTRUCTIONS).not.toMatch(/id exactly as written/);
    expect(CHECK_INSTRUCTIONS).toMatch(/using that number as "n"/);
  });
});

describe('POST /gemini/check-classification', () => {
  const activities: ClassifiedActivity[] = [
    { id: 'app:Code', name: 'Code', source: 'app', seconds: 600, status: 'on-task' },
    { id: 'web:youtube.com — Lofi beats', name: 'youtube.com — Lofi beats', source: 'web', seconds: 120, status: 'on-task' },
  ];
  const request = { task: { name: 'Fix login bug', categoryLabel: 'Programming' }, activities };
  const check = (body: unknown = request) => post('/gemini/check-classification', body);

  it("returns Gemini's final labels for every activity by id, in the order sent", async () => {
    gemini.mockResolvedValueOnce(
      geminiReply({
        classifications: [
          { n: 2, status: 'off-task' },
          { n: 1, status: 'on-task' },
        ],
      }),
    );
    const response = await check();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      classifications: [
        { id: 'app:Code', status: 'on-task' },
        { id: 'web:youtube.com — Lofi beats', status: 'off-task' },
      ],
    });
  });

  it("gives Gemini the classifier's own rules plus Claude's first labels", async () => {
    gemini.mockResolvedValueOnce(geminiReply({ classifications: activities.map(({ status }, i) => ({ n: i + 1, status })) }));
    await check();
    const { body } = sentToGemini();
    expect(body.systemInstruction.parts[0].text).toBe(CHECK_INSTRUCTIONS);
    expect(CHECK_INSTRUCTIONS.startsWith(LABELLING_RULES)).toBe(true);
    expect(body.contents[0].parts[0].text).toBe(buildCheckPrompt(request));
    expect(body.contents[0].parts[0].text).toContain('- n: 1 | name: Code | type: app | time: 10.0 min | first label: on-task');
    expect(body.contents[0].parts[0].text).toContain('- n: 2 | name: youtube.com — Lofi beats |');
    expect(body.generationConfig.responseJsonSchema.properties.classifications.items.properties.status.enum).toEqual([
      'on-task',
      'off-task',
    ]);
  });

  it.each([
    ['a missing activity', [{ n: 1, status: 'on-task' }]],
    ['an unknown activity', [{ n: 1, status: 'on-task' }, { n: 2, status: 'on-task' }, { n: 3, status: 'on-task' }]],
    ['number 0', [{ n: 0, status: 'on-task' }, { n: 1, status: 'on-task' }]],
    ['an activity labelled twice', [{ n: 1, status: 'on-task' }, { n: 1, status: 'off-task' }]],
    ['ids instead of numbers', activities.map(({ id, status }) => ({ id, status }))],
    ['a fractional number', [{ n: 1, status: 'on-task' }, { n: 1.5, status: 'on-task' }]],
    ['an unknown label', [{ n: 1, status: 'maybe' }, { n: 2, status: 'on-task' }]],
  ])("refuses Gemini's answer with %s (the app keeps Claude's labels)", async (_label, classifications) => {
    gemini.mockResolvedValueOnce(geminiReply({ classifications }));
    expect((await check()).status).toBe(502);
  });

  it.each([
    ['no activities', { ...request, activities: [] }],
    ['an unknown source', { ...request, activities: [{ ...activities[0], source: 'tv' }] }],
    ['an unknown label', { ...request, activities: [{ ...activities[0], status: 'maybe' }] }],
    ['negative time', { ...request, activities: [{ ...activities[0], seconds: -1 }] }],
    ['repeated ids', { ...request, activities: [activities[0], activities[0]] }],
    ['no task name', { task: { categoryLabel: 'X' }, activities }],
    ['too many activities', { ...request, activities: Array.from({ length: 501 }, (_, i) => ({ ...activities[0], id: `app:${i}`, name: `${i}` })) }],
  ])('refuses %s without calling Gemini', async (_label, body) => {
    expect((await check(body)).status).toBe(400);
    expect(gemini).not.toHaveBeenCalled();
  });
});
