// npm run check:api: one extraction request for a made-up posting, with the
// real schema (structured outputs) and the configured model and effort.
//
// It prints only what shows the call works: the model, the effort, the stop
// reason, token usage, time taken, whether the reply passed the zod check, and
// the names of the fields returned (with filled / empty / item counts). It never
// prints the request, the reply's values or the key.
//
// The owner runs it: it uses the API key in .env. Exit code 0 means the call
// finished (end_turn) and the reply passed the schema check.

import { readFileSync } from 'node:fs';
import type Anthropic from '@anthropic-ai/sdk';
import { modelSettings } from '../src/config/models.ts';
import { buildExtractionRequest } from '../src/extract/request.ts';
import { Extraction } from '../src/extract/schema.ts';
import { createModelClient, describeModelError, readApiKey } from '../src/model/client.ts';

const POSTING_FILE = new URL('../examples/postings/tallowmere-backend.txt', import.meta.url);
/** A fixed date that fits the made-up posting, so every run sends the same facts. */
const TODAY = '2026-12-18';

/** filled / empty / N items: a field's status, never its value. */
function fieldStatus(value: unknown): string {
  if (value === null || value === undefined) return 'empty';
  if (Array.isArray(value)) return `${value.length} item${value.length === 1 ? '' : 's'}`;
  return 'filled';
}

function printFields(parsed: unknown): void {
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    console.log('  fields returned: (the reply is not a JSON object)');
    return;
  }
  const entries = Object.entries(parsed);
  console.log(`  fields returned: ${entries.length}`);
  const width = Math.max(...entries.map(([name]) => name.length));
  for (const [name, value] of entries) {
    console.log(`    ${name.padEnd(width)}  ${fieldStatus(value)}`);
  }
}

function printUsage(usage: Anthropic.Usage): void {
  const n = (x: number | null | undefined) => (x ?? 0).toLocaleString('en-US');
  console.log(
    `  tokens:          input ${n(usage.input_tokens)}, output ${n(usage.output_tokens)}` +
      ` (cache read ${n(usage.cache_read_input_tokens)}, cache write ${n(usage.cache_creation_input_tokens)})`,
  );
}

async function main(): Promise<number> {
  let apiKey = '';
  try {
    apiKey = readApiKey();
    const settings = modelSettings('extract');
    const posting = readFileSync(POSTING_FILE, 'utf8');
    const params = buildExtractionRequest(posting, settings, TODAY);
    const client = createModelClient(apiKey, settings.timeoutMs);

    console.log('check:api: one extraction request for a made-up posting');
    console.log(`  model:           ${settings.model}`);
    console.log(`  effort:          ${settings.effort}`);
    console.log(`  max tokens:      ${settings.maxTokens.toLocaleString('en-US')}`);

    const started = performance.now();
    const message =
      settings.maxTokens > 16_000
        ? await client.messages.stream(params).finalMessage()
        : await client.messages.create(params);
    const seconds = (performance.now() - started) / 1000;

    console.log(`  answered by:     ${message.model}`);
    console.log(`  stop reason:     ${message.stop_reason ?? 'none'}`);
    if (message.stop_reason === 'refusal') {
      console.log(`  refusal category: ${message.stop_details?.category ?? 'none given'}`);
    }
    printUsage(message.usage);
    console.log(`  time:            ${seconds.toFixed(1)} s`);

    const textBlocks = message.content.filter((block) => block.type === 'text');
    const blockTypes = [...new Set(message.content.map((block) => block.type))].join(', ');
    console.log(`  content blocks:  ${message.content.length} (${blockTypes || 'none'})`);
    if (textBlocks.length !== 1) {
      console.log(`  schema check:    FAILED (expected one text block, got ${textBlocks.length})`);
      return 1;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(textBlocks[0].text);
    } catch {
      console.log('  schema check:    FAILED (the reply is not valid JSON)');
      return 1;
    }

    const result = Extraction.safeParse(parsed);
    if (result.success) {
      console.log('  schema check:    passed');
    } else {
      console.log(`  schema check:    FAILED (${result.error.issues.length} issue(s))`);
      for (const issue of result.error.issues.slice(0, 10)) {
        console.log(`    at ${issue.path.join('.') || '(root)'}: ${issue.code}`);
      }
    }
    printFields(parsed);
    return result.success && message.stop_reason === 'end_turn' ? 0 : 1;
  } catch (error) {
    // The posting is made up, so the API's explanation of a rejected request is safe to show.
    console.error(`check:api failed: ${describeModelError(error, [apiKey], { showMessages: true })}`);
    return 1;
  }
}

process.exitCode = await main();
