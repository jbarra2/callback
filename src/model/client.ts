// The one place an Anthropic client is made.
//
// - The key comes only from CALLBACK_ANTHROPIC_API_KEY, never ANTHROPIC_API_KEY.
//   Passing it explicitly stops the SDK from looking up another key, token or
//   profile in the environment or on disk.
// - The host is fixed, so ANTHROPIC_BASE_URL can't send the key anywhere else.
// - Every request goes through guardedFetch, which sees exactly what goes over
//   the wire. It refuses any request to another host, or with any credential
//   but this key (for example one added through ANTHROPIC_CUSTOM_HEADERS, which
//   the SDK merges in after its own auth header). It never follows a redirect.
// - At most one retry (the SDK backs off on 408, 409, 429, 5xx and dropped
//   connections), and a timeout on every attempt.
// - The SDK's own logging and tracing are off: logs carry no content, and errors
//   are summarised by describeModelError, which leaves out every message that
//   could quote a request or a reply, with the key scrubbed out.

import Anthropic from '@anthropic-ai/sdk';

export const API_KEY_ENV = 'CALLBACK_ANTHROPIC_API_KEY';
export const ANTHROPIC_API_HOST = 'https://api.anthropic.com';

/** Thrown by guardedFetch for a request it won't send. */
export class RefusedRequestError extends Error {
  override name = 'RefusedRequestError';
}

/**
 * A fetch that sends a request only to the Anthropic API host, and only when
 * its one credential is `apiKey`: exactly one Authorization header with it,
 * and no X-Api-Key header. A redirect is an error, whatever the caller asked
 * for, so the request body goes to that host and nowhere else.
 */
export function guardedFetch(apiKey: string, send: typeof fetch = fetch): typeof fetch {
  const expectedAuthorization = `Bearer ${apiKey}`;
  return (input, init) => {
    const href = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (new URL(href).origin !== ANTHROPIC_API_HOST) {
      return Promise.reject(new RefusedRequestError('Refused a request to a host other than the Anthropic API.'));
    }
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    if (headers.get('authorization') !== expectedAuthorization || headers.has('x-api-key')) {
      return Promise.reject(
        new RefusedRequestError(
          `Refused a request with a credential other than ${API_KEY_ENV}. Check ANTHROPIC_CUSTOM_HEADERS for an Authorization or X-Api-Key line.`,
        ),
      );
    }
    return send(input, { ...init, redirect: 'error' });
  };
}

export function readApiKey(env: Record<string, string | undefined> = process.env): string {
  const key = env[API_KEY_ENV]?.trim();
  if (!key) {
    throw new Error(`${API_KEY_ENV} is not set. Put the key in .env (see .env.example).`);
  }
  return key;
}

export function createModelClient(apiKey: string, timeoutMs: number): Anthropic {
  return new Anthropic({
    apiKey,
    baseURL: ANTHROPIC_API_HOST,
    fetch: guardedFetch(apiKey),
    maxRetries: 1,
    timeout: timeoutMs,
    logLevel: 'off',
    openTelemetry: false,
  });
}

/** Replaces every occurrence of each secret in `text`. */
export function redact(text: string, secrets: readonly string[]): string {
  let out = text;
  for (const secret of secrets) {
    if (secret.length >= 8) out = out.split(secret).join('[redacted]');
  }
  return out;
}

/** The shape of the API's error types, like invalid_request_error. */
const API_ERROR_TYPE = /^[a-z_]{1,64}$/;

export interface DescribeOptions {
  /**
   * Also show the API's message for a rejected request (that is where a schema
   * or model problem is explained) and a plain error's message. Those can quote
   * the request, so this is only for calls that send made-up data.
   */
  showMessages?: boolean;
}

/**
 * A one-line summary of a failed call: the error class, the HTTP status, the
 * API's error type and the request ID. It carries no content from the request
 * or the reply, unless `showMessages` is set for a call with made-up data.
 */
export function describeModelError(
  error: unknown,
  secrets: readonly string[],
  { showMessages = false }: DescribeOptions = {},
): string {
  let summary: string;
  if (error instanceof RefusedRequestError) {
    summary = `RefusedRequestError: ${error.message}`;
  } else if (error instanceof Anthropic.APIConnectionTimeoutError) {
    summary = 'APIConnectionTimeoutError: the request timed out.';
  } else if (error instanceof Anthropic.APIConnectionError) {
    summary =
      error.cause instanceof RefusedRequestError
        ? `RefusedRequestError: ${error.cause.message}`
        : 'APIConnectionError: could not reach the API.';
  } else if (error instanceof Anthropic.APIError) {
    const body = error.error as { error?: { type?: unknown; message?: unknown } } | undefined;
    const rawType = body?.error?.type;
    const type = typeof rawType === 'string' && API_ERROR_TYPE.test(rawType) ? rawType : 'unknown';
    const parts = [`${error.constructor.name}: HTTP ${error.status ?? '?'}`, `type ${type}`];
    if (error.requestID) parts.push(`request ${error.requestID}`);
    if (showMessages && (error.status === 400 || error.status === 404 || error.status === 422)) {
      const message = typeof body?.error?.message === 'string' ? body.error.message : '';
      if (message) parts.push(`message: ${message}`);
    }
    summary = parts.join(', ');
  } else if (error instanceof SyntaxError || (error instanceof Error && error.cause instanceof SyntaxError)) {
    // JSON.parse quotes the text it couldn't read, so its message is never
    // shown. When streaming, the SDK wraps that error in one of its own.
    summary = 'SyntaxError: the reply could not be read as JSON.';
  } else if (error instanceof Error) {
    // The SDK's other errors can quote the reply as well, so only a plain
    // error's message is ever shown.
    summary =
      showMessages && !(error instanceof Anthropic.AnthropicError)
        ? `${error.constructor.name}: ${error.message}`
        : `${error.constructor.name} (message left out: it could carry content).`;
  } else {
    summary = 'Unknown error.';
  }
  return redact(summary, secrets);
}
