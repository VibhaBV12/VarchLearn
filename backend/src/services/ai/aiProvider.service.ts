import crypto from 'crypto';
import dns from 'dns';
import { ENV } from '../../config/env';
import { AppError } from '../../middleware/errorHandler';
import { CircuitBreaker } from './circuitBreaker.service';

// Prioritize IPv4 resolution to prevent Windows IPv6 getaddrinfo ENOTFOUND issues
try {
  dns.setDefaultResultOrder('ipv4first');
} catch {}

interface CacheEntry {
  response: string;
  createdAt: number;
}

// In-memory cache for generated responses to prevent redundant API calls
const generationCache = new Map<string, CacheEntry>();
const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

export type GroqRequestStage =
  | 'dns_resolution'
  | 'socket_connection'
  | 'tls_handshake'
  | 'request_timeout'
  | 'authentication'
  | 'rate_limit'
  | 'invalid_model'
  | 'server_error'
  | 'response_parsing'
  | 'unknown';

export interface GroqDiagnosticEvent {
  stage: GroqRequestStage;
  hostname: string;
  model: string;
  attempt: number;
  maxAttempts: number;
  statusCode?: number;
  errorCode?: string;
  errorMessage: string;
}

export interface GroqCallConfig {
  temperature?: number;
  maxOutputTokens?: number;
  useCache?: boolean;
  timeoutMs?: number;
  cacheNamespace?: string;
  promptVersion?: string;
}

export class AiProviderService {
  /**
   * Safe diagnostic logger for Groq API events.
   * GUARANTEE: Never logs API keys, tokens, or authorization headers.
   */
  private static logDiagnostic(event: GroqDiagnosticEvent): void {
    const details = [
      `Stage: ${event.stage}`,
      `Host: ${event.hostname}`,
      `Model: ${event.model}`,
      `Attempt: ${event.attempt}/${event.maxAttempts}`,
      event.statusCode ? `Status: ${event.statusCode}` : null,
      event.errorCode ? `Code: ${event.errorCode}` : null,
      `Message: ${event.errorMessage}`,
    ].filter(Boolean).join(' | ');

    console.error(`[Groq AI Diagnostic] Request Failed | ${details}`);
  }
  public static hashKey(
    content: string,
    model: string,
    namespace?: string,
    version?: string,
    temperature?: number
  ): string {
    const ns = namespace ? `::ns:${namespace}` : '';
    const ver = version ? `::v:${version}` : '::v:1';
    const temp = temperature !== undefined ? `::t:${temperature}` : '';
    return crypto.createHash('sha256').update(`${model}${ver}${temp}${ns}::${content}`).digest('hex');
  }

  /** Strips markdown fences / stray prose and returns the outermost JSON object text. */
  private static extractJson(raw: string): string {
    const text = raw.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
    const first = text.indexOf('{');
    const last = text.lastIndexOf('}');
    return first >= 0 && last > first ? text.slice(first, last + 1) : text;
  }

  /**
   * Primary entry point to call Groq API with caching, validation, and error handling.
   */
  public static async generateJson<T>(
    prompt: string,
    config: GroqCallConfig = {}
  ): Promise<{ data: T; isCached: boolean; model: string }> {
    const model = ENV.groqModel || 'llama-3.3-70b-versatile';
    const useCache = config.useCache !== false;
    const cacheKey = this.hashKey(prompt, model, config.cacheNamespace, config.promptVersion, config.temperature);

    // 1. Check in-memory cache
    if (useCache && generationCache.has(cacheKey)) {
      const entry = generationCache.get(cacheKey)!;
      if (Date.now() - entry.createdAt < CACHE_TTL_MS) {
        try {
          const parsed = JSON.parse(entry.response) as T;
          return { data: parsed, isCached: true, model };
        } catch {
          generationCache.delete(cacheKey);
        }
      } else {
        generationCache.delete(cacheKey);
      }
    }

    // 2. Groq is the only supported provider
    if (ENV.aiProvider !== 'groq') {
      throw new AppError(`AI_PROVIDER="${ENV.aiProvider}" is not supported. Set AI_PROVIDER="groq" in backend/.env.`, 500);
    }

    // 3. Validate GROQ_API_KEY
    if (!ENV.groqApiKey) {
      throw new AppError(
        'GROQ_API_KEY is not configured in backend/.env. Please add your Groq API key and restart the backend.',
        500
      );
    }

    // 4. Groq OpenAI-compatible Chat Completions endpoint protected by Circuit Breaker
    const endpoint = 'https://api.groq.com/openai/v1/chat/completions';
    const timeoutMs = config.timeoutMs ?? 75000;
    const maxAttempts = 4;
    let lastError: Error | null = null;
    let parsed: T | undefined;

    // Dynamically keep (estimated prompt tokens + max_completion_tokens) safely under Groq's 8k TPM
    // ceiling so a single request is never rejected with 429 even when the bucket is full.
    const estPromptTokens = Math.ceil(prompt.length / 3.5) + 160;
    const requestedMax = config.maxOutputTokens ?? 6000;
    const tpmSafeCeiling = Math.max(1200, 7600 - estPromptTokens);
    const effectiveMaxTokens = requestedMax + estPromptTokens > 7600 ? tpmSafeCeiling : requestedMax;
    let activeModel = model;
    let useJsonObjectFormat = true;
    let sendReasoningEffort = /^openai\/gpt-oss/i.test(model);

    try {
      await CircuitBreaker.getInstance().execute(async () => {

    for (let attempt = 1; attempt <= maxAttempts && parsed === undefined; attempt++) {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const requestBody: Record<string, any> = {
          model: activeModel,
          messages: [
            {
              role: 'system',
              content:
                'You are an award-winning children\'s educator and assessment designer. Return ONLY a single raw valid JSON object matching the requested schema, with no prose and no markdown fences.',
            },
            { role: 'user', content: prompt },
          ],
          // Retries get a little more variety so a bad sample is not repeated.
          temperature: (config.temperature ?? 0.4) + (attempt - 1) * 0.1,
          max_completion_tokens: effectiveMaxTokens,
        };
        if (useJsonObjectFormat) {
          requestBody.response_format = { type: 'json_object' };
        }
        if (sendReasoningEffort && /^openai\/gpt-oss/i.test(activeModel)) {
          requestBody.reasoning_effort = 'low';
        }

        const response = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${ENV.groqApiKey}`,
          },
          body: JSON.stringify(requestBody),
          signal: controller.signal,
        });

        if (response.status === 401) {
          AiProviderService.logDiagnostic({
            stage: 'authentication',
            hostname: 'api.groq.com',
            model,
            attempt,
            maxAttempts,
            statusCode: 401,
            errorCode: 'UNAUTHORIZED',
            errorMessage: 'Invalid or unauthorized GROQ_API_KEY. Verify key in backend/.env.',
          });
          throw new AppError('Invalid or unauthorized GROQ_API_KEY. Please verify your Groq API key in backend/.env.', 401);
        }

        if (response.status === 404) {
          const errBody = await response.text().catch(() => '');
          AiProviderService.logDiagnostic({
            stage: 'invalid_model',
            hostname: 'api.groq.com',
            model,
            attempt,
            maxAttempts,
            statusCode: 404,
            errorCode: 'MODEL_NOT_FOUND',
            errorMessage: `Model "${model}" not found or unauthorized on Groq.`,
          });
          throw new AppError(`Groq model "${model}" does not exist or you do not have access to it. Check GROQ_MODEL in backend/.env.`, 404);
        }

        if (response.status === 429) {
          const retryAfter = Number(response.headers.get('retry-after'));
          const remTok = response.headers.get('x-ratelimit-remaining-tokens');
          const remReq = response.headers.get('x-ratelimit-remaining-requests');
          const errBody = await response.text().catch(() => '');
          const isTpdExhausted = /tokens per day|TPD/i.test(errBody);
          const isRequestTooLarge = /request too large/i.test(errBody) && Number(remTok) >= 7500;
          const waitMs = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter * 1000, 15000) : 5000 * attempt;
          AiProviderService.logDiagnostic({
            stage: 'rate_limit',
            hostname: 'api.groq.com',
            model: activeModel,
            attempt,
            maxAttempts,
            statusCode: 429,
            errorCode: isTpdExhausted ? 'TPD_EXHAUSTED' : 'RATE_LIMIT_EXCEEDED',
            errorMessage: `Rate limit hit (429, remTokens=${remTok ?? '?'}, remReqs=${remReq ?? '?'}, maxTok=${effectiveMaxTokens}, estPrompt=${estPromptTokens}): ${errBody.slice(0, 180)}`,
          });
          // Automatic failover when primary model hits its daily TPD quota (each model has its own 200k TPD bucket!)
          if (isTpdExhausted && activeModel === 'openai/gpt-oss-120b' && attempt < maxAttempts) {
            console.warn('[Groq AI] openai/gpt-oss-120b daily TPD exhausted; failing over to openai/gpt-oss-20b.');
            activeModel = 'openai/gpt-oss-20b';
            continue;
          }
          lastError = new AppError('Groq API rate limit exceeded. Please wait a moment and try again.', 429);
          if (isRequestTooLarge) {
            throw new AppError(
              'Prompt + output exceeded Groq free-tier 8,000 TPM limit. Pick a shorter chapter/topic or try again.',
              429
            );
          }
          if (attempt < maxAttempts) {
            await new Promise((res) => setTimeout(res, waitMs));
            continue;
          }
          throw lastError;
        }

        if (response.status >= 500) {
          const waitMs = 3000 * attempt;
          AiProviderService.logDiagnostic({
            stage: 'server_error',
            hostname: 'api.groq.com',
            model,
            attempt,
            maxAttempts,
            statusCode: response.status,
            errorCode: `HTTP_${response.status}`,
            errorMessage: `Groq server error (${response.status}); retrying in ${waitMs}ms.`,
          });
          lastError = new AppError(`Groq API error (${response.status}).`, 502);
          if (attempt < maxAttempts) {
            await new Promise((res) => setTimeout(res, waitMs));
            continue;
          }
          throw lastError;
        }

        if (!response.ok) {
          const errBody = await response.text().catch(() => '');
          const isJsonValidateFailed =
            response.status === 400 && /json_validate_failed|failed to validate json|failed to generate json/i.test(errBody);
          const isReasoningParamError =
            response.status === 400 && /reasoning_effort/i.test(errBody) && sendReasoningEffort;

          AiProviderService.logDiagnostic({
            stage: isJsonValidateFailed ? 'response_parsing' : 'unknown',
            hostname: 'api.groq.com',
            model: activeModel,
            attempt,
            maxAttempts,
            statusCode: response.status,
            errorCode: isJsonValidateFailed ? 'JSON_VALIDATE_FAILED' : `HTTP_${response.status}`,
            errorMessage: `Groq returned HTTP ${response.status}: ${errBody.slice(0, 180) || response.statusText}`,
          });

          if (isReasoningParamError && attempt < maxAttempts) {
            sendReasoningEffort = false;
            continue;
          }
          if (isJsonValidateFailed && attempt < maxAttempts) {
            // Retry without strict json_object validator; extractJson() cleanly strips fences/prose.
            useJsonObjectFormat = false;
            lastError = new AppError('Groq JSON validation failed; retrying in flexible JSON mode.', 502);
            continue;
          }
          throw new AppError(`Groq API error (${response.status}): ${errBody.slice(0, 220) || response.statusText}`, 502);
        }

        const json = (await response.json()) as {
          choices?: Array<{ message?: { content?: string }; finish_reason?: string }>;
        };
        const choice = json.choices?.[0];
        const rawText = choice?.message?.content || '';
        if (!rawText.trim()) {
          lastError = new AppError('Groq returned an empty response.', 502);
          continue;
        }
        if (choice?.finish_reason === 'length') {
          // Output hit the token ceiling, so the JSON is cut off mid-structure. Retry rather than repair.
          lastError = new AppError('Groq output was truncated (token limit reached).', 502);
          continue;
        }

        const candidate = AiProviderService.extractJson(rawText);
        try {
          parsed = JSON.parse(candidate) as T;
          if (useCache) generationCache.set(cacheKey, { response: candidate, createdAt: Date.now() });
        } catch (err: any) {
          AiProviderService.logDiagnostic({
            stage: 'response_parsing',
            hostname: 'api.groq.com',
            model,
            attempt,
            maxAttempts,
            errorCode: 'INVALID_JSON',
            errorMessage: `Unparseable JSON: ${err?.message || 'Syntax error'}.`,
          });
          lastError = new AppError(
            `Groq returned unparseable JSON: ${err?.message || 'Syntax error'}. Response preview: ${candidate.slice(0, 150)}`,
            502
          );
        }
      } catch (err: any) {
        // If it's a fatal AppError (e.g. 401 auth or 404 invalid model), fail fast without retrying
        if (err instanceof AppError && err.statusCode !== 502 && err.statusCode !== 429) {
          throw err;
        }

        if (err?.name === 'AbortError') {
          AiProviderService.logDiagnostic({
            stage: 'request_timeout',
            hostname: 'api.groq.com',
            model,
            attempt,
            maxAttempts,
            errorCode: 'TIMEOUT',
            errorMessage: `Groq API request timed out after ${Math.round(timeoutMs / 1000)} seconds.`,
          });
          lastError = new AppError(`Groq API request timed out after ${Math.round(timeoutMs / 1000)} seconds.`, 504);
        } else if (err instanceof AppError) {
          lastError = err;
          if (attempt >= maxAttempts) throw err;
        } else {
          const cause = (err as any)?.cause || {};
          const code = String(cause.code || err.code || 'UNKNOWN');
          const syscall = cause.syscall || err.syscall;
          const isDns = code === 'ENOTFOUND' || code === 'EAI_AGAIN' || syscall === 'getaddrinfo';
          const isConn =
            code === 'ECONNREFUSED' ||
            code === 'ECONNRESET' ||
            code === 'ETIMEDOUT' ||
            code === 'EHOSTUNREACH' ||
            code === 'UND_ERR_CONNECT_TIMEOUT';
          const isTls = code.includes('CERT') || code.includes('TLS');

          const stage: GroqRequestStage = isDns
            ? 'dns_resolution'
            : isConn
            ? 'socket_connection'
            : isTls
            ? 'tls_handshake'
            : 'unknown';

          const cleanDetail = isDns
            ? `DNS resolution failed for api.groq.com (${code})`
            : isConn
            ? `Connection to api.groq.com failed (${code})`
            : isTls
            ? `TLS handshake with api.groq.com failed (${code})`
            : cause.message || err.message || 'Network error';

          AiProviderService.logDiagnostic({
            stage,
            hostname: 'api.groq.com',
            model,
            attempt,
            maxAttempts,
            errorCode: code,
            errorMessage: cleanDetail,
          });

          lastError = new AppError(`Failed to reach Groq API: ${cleanDetail}`, 502);
        }

        if (attempt < maxAttempts) {
          await new Promise((res) => setTimeout(res, 2500 * attempt));
        } else {
          throw lastError;
        }
      } finally {
        clearTimeout(timeoutId);
      }
    }

    if (parsed === undefined) {
      throw lastError || new AppError('Failed to obtain response from Groq API.', 502);
    }
    });
    } catch (cbErr: any) {
      if (cbErr instanceof Error && cbErr.message.includes('CIRCUIT_BREAKER_OPEN')) {
        throw new AppError(
          'Groq AI is temporarily cooling down after hitting rate limits. Please wait ~30 seconds and try again.',
          503
        );
      }
      throw cbErr;
    }

    return { data: parsed!, isCached: false, model: activeModel };
  }

  /**
   * Calls Groq and runs the caller's quality validation on the result. If the answer does not pass,
   * the cached copy is evicted and Groq is asked again (bypassing the cache). After the last attempt the
   * error is raised to the caller: there is no template substitute.
   * Network / auth / rate-limit failures propagate immediately with their own clear message.
   */
  public static async generateValidated<TRaw, TOut>(
    prompt: string,
    validate: (raw: TRaw) => { ok: true; value: TOut } | { ok: false; error: string },
    config: GroqCallConfig & { attempts?: number } = {}
  ): Promise<{ value: TOut; isCached: boolean; model: string }> {
    const attempts = config.attempts ?? 2;
    let lastProblem = 'unknown';
    for (let i = 1; i <= attempts; i++) {
      const { data, isCached, model } = await this.generateJson<TRaw>(prompt, {
        ...config,
        useCache: i === 1 && config.useCache !== false,
      });
      let result: { ok: true; value: TOut } | { ok: false; error: string };
      try {
        result = validate(data);
      } catch (err: any) {
        result = { ok: false, error: err?.message || 'validation error' };
      }
      if (result.ok) return { value: result.value, isCached, model };
      lastProblem = result.error;
      this.invalidate(prompt, config.cacheNamespace, config.promptVersion);
    }
    throw new AppError(
      `The AI's answer did not pass our quality checks (${lastProblem.slice(0, 200)}). Please try again; if it keeps happening, pick a chapter with more text.`,
      502
    );
  }

  /** Evicts one prompt's cached response (used when the cached output failed quality validation). */
  public static invalidate(prompt: string, namespace?: string, version?: string, temperature?: number): void {
    generationCache.delete(this.hashKey(prompt, ENV.groqModel || 'llama-3.3-70b-versatile', namespace, version, temperature));
  }

  /**
   * Clear cache for testing or administration
   */
  public static clearCache(): void {
    generationCache.clear();
  }

  /**
   * Get cache stats for diagnostics
   */
  public static getCacheStats(): { size: number } {
    return { size: generationCache.size };
  }
}
