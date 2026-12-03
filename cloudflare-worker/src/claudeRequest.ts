// Which Claude requests the Worker is willing to pay for: only FocusGarden's
// activity classification, exactly as src/main/classifier builds it. Anyone
// can find the Worker's address in an installed app, so anything else (other
// models, other instructions, tools, streaming, huge inputs) is refused rather
// than relayed with the FocusGarden API key.
import { SYSTEM_PROMPT } from '../../src/main/classifier/prompt';
import { CLASSIFIER_MAX_ATTEMPTS, CLASSIFIER_MODEL } from '../../src/shared/constants';

/** Generous for a long session's activity list plus two retries. */
export const MAX_BODY_BYTES = 256 * 1024;
export const MAX_OUTPUT_TOKENS = 4096;
/** The first ask plus an answer and a correction for each retry. */
export const MAX_MESSAGES = 2 * CLASSIFIER_MAX_ATTEMPTS - 1;

/**
 * output_config as zodOutputFormat(ClassificationSchema) sends it, with low
 * effort. tests/worker/claudeRequest.test.ts fails if the app's drifts from this.
 */
export const EXPECTED_OUTPUT_CONFIG = {
  effort: 'low',
  format: {
    type: 'json_schema',
    schema: {
      type: 'object',
      properties: {
        classifications: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              status: { type: 'string', description: '{enum: ["on-task","off-task"]}' },
            },
            additionalProperties: false,
            required: ['id', 'status'],
          },
        },
      },
      additionalProperties: false,
      required: ['classifications'],
      description: '{$schema: "https://json-schema.org/draft/2020-12/schema"}',
    },
  },
} as const;

const ALLOWED_FIELDS = new Set(['model', 'max_tokens', 'system', 'messages', 'output_config']);

export type RequestCheck = { ok: true } | { ok: false; reason: string };

/** Key order doesn't matter; everything else must match exactly. */
function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  return (
    aKeys.length === bKeys.length &&
    aKeys.every((k) => Object.hasOwn(b, k) && sameJson((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
  );
}

/** Whether a parsed /v1/messages body is a FocusGarden classification request. */
export function checkClassificationRequest(body: unknown): RequestCheck {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, reason: 'Body must be a JSON object.' };
  const fields = body as Record<string, unknown>;

  const extra = Object.keys(fields).filter((k) => !ALLOWED_FIELDS.has(k));
  if (extra.length > 0) return { ok: false, reason: `Unsupported fields: ${extra.join(', ')}.` };

  if (fields.model !== CLASSIFIER_MODEL) return { ok: false, reason: 'Unsupported model.' };

  const maxTokens = fields.max_tokens;
  if (typeof maxTokens !== 'number' || !Number.isInteger(maxTokens) || maxTokens < 1 || maxTokens > MAX_OUTPUT_TOKENS) {
    return { ok: false, reason: `max_tokens must be an integer from 1 to ${MAX_OUTPUT_TOKENS}.` };
  }

  if (fields.system !== SYSTEM_PROMPT) return { ok: false, reason: 'Unsupported system prompt.' };
  if (!sameJson(fields.output_config, EXPECTED_OUTPUT_CONFIG)) return { ok: false, reason: 'Unsupported output_config.' };

  const messages = fields.messages;
  if (!Array.isArray(messages) || messages.length < 1 || messages.length > MAX_MESSAGES) {
    return { ok: false, reason: `messages must hold 1 to ${MAX_MESSAGES} turns.` };
  }
  for (const [i, message] of messages.entries()) {
    const expectedRole = i % 2 === 0 ? 'user' : 'assistant';
    if (
      !message ||
      typeof message !== 'object' ||
      Object.keys(message).some((k) => k !== 'role' && k !== 'content') ||
      (message as { role?: unknown }).role !== expectedRole ||
      typeof (message as { content?: unknown }).content !== 'string'
    ) {
      return { ok: false, reason: `messages[${i}] must be a plain-text ${expectedRole} turn.` };
    }
  }
  const first = (messages[0] as { content: string }).content;
  if (!first.startsWith('Task: ') || !first.includes('<activities>')) {
    return { ok: false, reason: 'The first turn must be a FocusGarden task and its activities.' };
  }
  return { ok: true };
}
