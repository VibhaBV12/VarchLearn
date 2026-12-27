/**
 * VarchLearn AI Provider Circuit Breaker (Phase 7D)
 * Protects downstream LLM services and isolates failures.
 *
 * Implements a three-state state machine:
 * - CLOSED: Normal operations; all requests pass through.
 * - OPEN: Failure threshold exceeded; requests fail fast to non-RAG heuristic generator.
 * - HALF_OPEN: Cooldown elapsed; a canary request tests provider recovery.
 */

export type CircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

export interface CircuitBreakerConfig {
  failureThreshold?: number; // Consecutive failures before tripping (default: 5)
  cooldownPeriodMs?: number; // Time in OPEN state before trying canary (default: 30,000ms)
  halfOpenSuccessThreshold?: number; // Canary successes before closing (default: 2)
}

export class CircuitBreaker {
  private static instance: CircuitBreaker | null = null;
  private state: CircuitState = 'CLOSED';
  private failureCount: number = 0;
  private successCount: number = 0;
  private lastFailureTime: number = 0;
  private nextAttemptTime: number = 0;

  private failureThreshold: number;
  private cooldownPeriodMs: number;
  private halfOpenSuccessThreshold: number;
  private onTripCallback?: () => void;

  public constructor(config: CircuitBreakerConfig = {}) {
    this.failureThreshold = config.failureThreshold || 5;
    this.cooldownPeriodMs = config.cooldownPeriodMs || 30000;
    this.halfOpenSuccessThreshold = config.halfOpenSuccessThreshold || 2;
  }

  public setOnTripCallback(callback: () => void): void {
    this.onTripCallback = callback;
  }

  public static getInstance(): CircuitBreaker {
    if (!CircuitBreaker.instance) {
      CircuitBreaker.instance = new CircuitBreaker();
    }
    return CircuitBreaker.instance;
  }

  public getState(): CircuitState {
    const now = Date.now();
    if (this.state === 'OPEN' && now >= this.nextAttemptTime) {
      this.state = 'HALF_OPEN';
      this.successCount = 0;
    }
    return this.state;
  }

  /**
   * Executes a protected call through the circuit breaker.
   * If OPEN, throws immediately with CIRCUIT_BREAKER_OPEN.
   */
  public async execute<T>(action: () => Promise<T>): Promise<T> {
    const currentState = this.getState();

    if (currentState === 'OPEN') {
      throw new Error('CIRCUIT_BREAKER_OPEN: Downstream LLM provider is temporarily unavailable. Routed to heuristic fallback.');
    }

    try {
      const result = await action();
      this.recordSuccess();
      return result;
    } catch (err) {
      this.recordFailure();
      throw err;
    }
  }

  public recordSuccess(): void {
    const currentState = this.getState();
    if (currentState === 'HALF_OPEN') {
      this.successCount += 1;
      if (this.successCount >= this.halfOpenSuccessThreshold) {
        this.reset();
      }
    } else if (currentState === 'CLOSED') {
      this.failureCount = 0;
    }
  }

  public recordFailure(): void {
    const now = Date.now();
    this.failureCount += 1;
    this.lastFailureTime = now;

    if (this.state === 'HALF_OPEN') {
      // Canary failed; trip back to OPEN immediately
      this.state = 'OPEN';
      this.nextAttemptTime = now + this.cooldownPeriodMs;
      this.onTripCallback?.();
    } else if (this.state === 'CLOSED' && this.failureCount >= this.failureThreshold) {
      this.state = 'OPEN';
      this.nextAttemptTime = now + this.cooldownPeriodMs;
      this.onTripCallback?.();
    }
  }

  public reset(): void {
    this.state = 'CLOSED';
    this.failureCount = 0;
    this.successCount = 0;
    this.lastFailureTime = 0;
    this.nextAttemptTime = 0;
  }

  public tripForTest(): void {
    this.state = 'OPEN';
    this.nextAttemptTime = Date.now() + this.cooldownPeriodMs;
  }
}
