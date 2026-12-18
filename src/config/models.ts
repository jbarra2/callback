// Model settings per task. The defaults live here; .env can override the model
// and the effort for each task. Model IDs are pinned: only the IDs listed in
// ModelId are accepted, never an alias.

import { z } from 'zod';

export const ModelId = z.enum(['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-haiku-5-5']);
export type ModelId = z.infer<typeof ModelId>;

export const Effort = z.enum(['low', 'medium', 'high', 'xhigh', 'max']);
export type Effort = z.infer<typeof Effort>;

export type ModelTask = 'extract' | 'tailor';

export interface ModelSettings {
  model: ModelId;
  effort: Effort;
  /** Covers thinking and the answer together. */
  maxTokens: number;
  /** Per attempt. The client retries at most once. */
  timeoutMs: number;
}

const DEFAULTS: Record<ModelTask, ModelSettings> = {
  extract: { model: 'claude-sonnet-5-5', effort: 'medium', maxTokens: 8_000, timeoutMs: 180_000 },
  tailor: { model: 'claude-sonnet-5-5', effort: 'high', maxTokens: 16_000, timeoutMs: 300_000 },
};

/** At xhigh and max, thinking needs far more room. Requests this large are streamed. */
const LARGE_EFFORT_MAX_TOKENS = 64_000;

const ENV_NAMES: Record<ModelTask, { model: string; effort: string }> = {
  extract: { model: 'CALLBACK_EXTRACT_MODEL', effort: 'CALLBACK_EXTRACT_EFFORT' },
  tailor: { model: 'CALLBACK_TAILOR_MODEL', effort: 'CALLBACK_TAILOR_EFFORT' },
};

/** Reads one optional setting. An empty value counts as unset. */
function readSetting<T extends z.ZodEnum>(
  env: Record<string, string | undefined>,
  name: string,
  schema: T,
  fallback: z.infer<T>,
): z.infer<T> {
  const raw = env[name]?.trim();
  if (raw === undefined || raw === '') return fallback;
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`${name} must be one of: ${schema.options.join(', ')}.`);
  }
  return parsed.data;
}

export function modelSettings(
  task: ModelTask,
  env: Record<string, string | undefined> = process.env,
): ModelSettings {
  const defaults = DEFAULTS[task];
  const names = ENV_NAMES[task];
  const model = readSetting(env, names.model, ModelId, defaults.model);
  const effort = readSetting(env, names.effort, Effort, defaults.effort);
  const maxTokens =
    effort === 'xhigh' || effort === 'max'
      ? Math.max(defaults.maxTokens, LARGE_EFFORT_MAX_TOKENS)
      : defaults.maxTokens;
  return { model, effort, maxTokens, timeoutMs: defaults.timeoutMs };
}
