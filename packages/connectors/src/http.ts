import { CaseSystemError } from "./types.js";

export interface RetryPolicy { attempts: number; baseMs: number; maxMs: number; timeoutMs: number }
export const DEFAULT_RETRY: RetryPolicy = { attempts: 6, baseMs: 250, maxMs: 15_000, timeoutMs: 60_000 };

export interface Reply { status: number; headers: Headers; body: unknown }

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Seconds or an HTTP date, as milliseconds from now. */
export function retryAfterMs(value: string | null, now = Date.now()): number | null {
  if (!value) return null;
  const ms = /^\d+$/.test(value.trim()) ? Number(value) * 1000 : Date.parse(value) - now;
  return Number.isFinite(ms) ? Math.max(0, ms) : null;
}

/**
 * Sends a request and retries lost connections, rate limits and server errors. After a lost connection the
 * caller cannot know whether the write happened, which is why every write also needs an idempotency key.
 */
export async function send(
  url: string,
  init: { method: string; headers?: Record<string, string>; body?: string },
  policy: RetryPolicy,
  isTransient: (r: Reply) => boolean = (r) => r.status === 429 || r.status >= 500,
  wait: (ms: number) => Promise<void> = sleep,
): Promise<Reply> {
  let last = "";
  for (let attempt = 1; attempt <= policy.attempts; attempt++) {
    let asked: number | null = null;
    try {
      const res = await fetch(url, { ...init, redirect: "error", signal: AbortSignal.timeout(policy.timeoutMs) });
      const text = await res.text();
      let body: unknown = text;
      try { body = text ? JSON.parse(text) : null; } catch { /* not JSON, keep the text */ }
      const reply = { status: res.status, headers: res.headers, body };
      if (!isTransient(reply)) return reply;
      last = `HTTP ${res.status}`;
      asked = retryAfterMs(res.headers.get("retry-after"));
    } catch (e) {
      last = e instanceof Error ? e.name : "network error";
    }
    if (attempt < policy.attempts) {
      const backoff = Math.min(policy.maxMs, policy.baseMs * 2 ** (attempt - 1));
      await wait(Math.min(policy.maxMs, asked ?? backoff * (0.5 + Math.random() / 2)));
    }
  }
  throw new CaseSystemError(`gave up after ${policy.attempts} attempts (${last})`, "UNAVAILABLE");
}
