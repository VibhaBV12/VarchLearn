/**
 * VarchLearn Observability & Telemetry Metrics Service (Phase 7F)
 * Collects low-cardinality Prometheus-compatible operational metrics and exports
 * Prometheus standard text exposition format (version 0.0.4).
 *
 * STRICT PRIVACY REQUIREMENT:
 * Zero student PII (no student names, usernames, or student IDs) permitted in labels.
 */

import { CircuitBreaker } from '../ai/circuitBreaker.service';

export interface RagRequestMetric {
  grade: string;
  subject: string;
  status: 'success' | 'failed' | 'fallback' | 'rate_limited' | 'kill_switch';
  durationMs: number;
  tokensConsumed?: {
    prompt: number;
    completion: number;
  };
  cacheTier?: 'L1' | 'L2' | 'none';
}

export class MetricsService {
  private static instance: MetricsService | null = null;

  // In-memory Prometheus metric counters
  private requestCounts: Map<string, number> = new Map();
  private latencyBuckets: Map<string, number[]> = new Map();
  private cacheHits: { L1: number; L2: number; miss: number } = { L1: 0, L2: 0, miss: 0 };
  private tokenUsage: { prompt: number; completion: number; total: number } = { prompt: 0, completion: 0, total: 0 };
  private circuitBreakerTrips: number = 0;

  public constructor() {
    try {
      CircuitBreaker.getInstance().setOnTripCallback(() => {
        this.recordCircuitBreakerTrip();
      });
    } catch {}
  }

  public static getInstance(): MetricsService {
    if (!MetricsService.instance) {
      MetricsService.instance = new MetricsService();
    }
    return MetricsService.instance;
  }

  public recordRagRequest(metric: RagRequestMetric): void {
    const cleanGrade = metric.grade ? metric.grade.trim().replace(/[^a-zA-Z0-9_-]/g, '_') : 'unknown';
    const cleanSubject = metric.subject ? metric.subject.trim().replace(/[^a-zA-Z0-9_-]/g, '_') : 'unknown';
    const key = `rag_req:${cleanGrade}:${cleanSubject}:${metric.status}`;
    this.requestCounts.set(key, (this.requestCounts.get(key) || 0) + 1);

    const latKey = `${cleanGrade}:${cleanSubject}`;
    if (!this.latencyBuckets.has(latKey)) {
      this.latencyBuckets.set(latKey, []);
    }
    this.latencyBuckets.get(latKey)!.push(metric.durationMs);

    if (metric.cacheTier === 'L1') this.cacheHits.L1 += 1;
    else if (metric.cacheTier === 'L2') this.cacheHits.L2 += 1;
    else this.cacheHits.miss += 1;

    if (metric.tokensConsumed) {
      this.tokenUsage.prompt += metric.tokensConsumed.prompt;
      this.tokenUsage.completion += metric.tokensConsumed.completion;
      this.tokenUsage.total += metric.tokensConsumed.prompt + metric.tokensConsumed.completion;
    }
  }

  public recordCircuitBreakerTrip(): void {
    this.circuitBreakerTrips += 1;
  }

  public getSummary(): {
    totalRequests: number;
    cacheHits: { L1: number; L2: number; miss: number };
    cacheHitRatio: number;
    tokenUsage: { prompt: number; completion: number; total: number };
    circuitBreakerTrips: number;
    percentiles: { p50: number; p95: number; p99: number; avg: number };
  } {
    let totalReqs = 0;
    for (const count of this.requestCounts.values()) {
      totalReqs += count;
    }

    const allLatencies: number[] = [];
    for (const lats of this.latencyBuckets.values()) {
      allLatencies.push(...lats);
    }
    allLatencies.sort((a, b) => a - b);

    const len = allLatencies.length;
    const p50 = len > 0 ? allLatencies[Math.floor(len * 0.5)] : 0;
    const p95 = len > 0 ? allLatencies[Math.floor(len * 0.95)] : 0;
    const p99 = len > 0 ? allLatencies[Math.floor(len * 0.99)] : 0;
    const avg = len > 0 ? allLatencies.reduce((a, b) => a + b, 0) / len : 0;

    const totalCacheLookups = this.cacheHits.L1 + this.cacheHits.L2 + this.cacheHits.miss;
    const cacheHitRatio = totalCacheLookups > 0 ? (this.cacheHits.L1 + this.cacheHits.L2) / totalCacheLookups : 0;

    return {
      totalRequests: totalReqs,
      cacheHits: { ...this.cacheHits },
      cacheHitRatio: Math.round(cacheHitRatio * 1000) / 1000,
      tokenUsage: { ...this.tokenUsage },
      circuitBreakerTrips: this.circuitBreakerTrips,
      percentiles: {
        p50: Math.round(p50 * 10) / 10,
        p95: Math.round(p95 * 10) / 10,
        p99: Math.round(p99 * 10) / 10,
        avg: Math.round(avg * 10) / 10,
      },
    };
  }

  /**
   * Generates standard Prometheus exposition format (version 0.0.4) text.
   * Guaranteed zero student PII in metric labels.
   */
  public toPrometheusText(): string {
    const lines: string[] = [];

    // 1. RAG Requests Counter
    lines.push('# HELP varchlearn_rag_requests_total Total number of RAG requests by grade, subject, and status');
    lines.push('# TYPE varchlearn_rag_requests_total counter');
    if (this.requestCounts.size === 0) {
      lines.push('varchlearn_rag_requests_total{grade="none",subject="none",status="none"} 0');
    } else {
      for (const [key, count] of this.requestCounts.entries()) {
        const parts = key.replace('rag_req:', '').split(':');
        const grade = parts[0] || 'unknown';
        const subject = parts[1] || 'unknown';
        const status = parts[2] || 'unknown';
        lines.push(`varchlearn_rag_requests_total{grade="${grade}",subject="${subject}",status="${status}"} ${count}`);
      }
    }

    // 2. Cache Hits Counter
    lines.push('# HELP varchlearn_rag_cache_hits_total Total RAG cache lookups by tier');
    lines.push('# TYPE varchlearn_rag_cache_hits_total counter');
    lines.push(`varchlearn_rag_cache_hits_total{tier="L1"} ${this.cacheHits.L1}`);
    lines.push(`varchlearn_rag_cache_hits_total{tier="L2"} ${this.cacheHits.L2}`);
    lines.push(`varchlearn_rag_cache_hits_total{tier="miss"} ${this.cacheHits.miss}`);

    // 3. Token Usage Counter
    lines.push('# HELP varchlearn_rag_tokens_total Estimated token usage by type');
    lines.push('# TYPE varchlearn_rag_tokens_total counter');
    lines.push(`varchlearn_rag_tokens_total{type="prompt"} ${this.tokenUsage.prompt}`);
    lines.push(`varchlearn_rag_tokens_total{type="completion"} ${this.tokenUsage.completion}`);
    lines.push(`varchlearn_rag_tokens_total{type="total"} ${this.tokenUsage.total}`);

    // 4. Circuit Breaker Trips & State
    lines.push('# HELP varchlearn_circuit_breaker_trips_total Total times the AI circuit breaker tripped to OPEN');
    lines.push('# TYPE varchlearn_circuit_breaker_trips_total counter');
    lines.push(`varchlearn_circuit_breaker_trips_total ${this.circuitBreakerTrips}`);

    lines.push('# HELP varchlearn_circuit_breaker_state Current state of AI circuit breaker (0=CLOSED, 1=HALF_OPEN, 2=OPEN)');
    lines.push('# TYPE varchlearn_circuit_breaker_state gauge');
    const cbState = CircuitBreaker.getInstance().getState();
    const stateVal = cbState === 'CLOSED' ? 0 : cbState === 'HALF_OPEN' ? 1 : 2;
    lines.push(`varchlearn_circuit_breaker_state ${stateVal}`);

    // 5. Latency Percentiles
    const summary = this.getSummary();
    lines.push('# HELP varchlearn_rag_request_duration_ms RAG request latency summary in milliseconds');
    lines.push('# TYPE varchlearn_rag_request_duration_ms gauge');
    lines.push(`varchlearn_rag_request_duration_ms{quantile="0.5"} ${summary.percentiles.p50}`);
    lines.push(`varchlearn_rag_request_duration_ms{quantile="0.95"} ${summary.percentiles.p95}`);
    lines.push(`varchlearn_rag_request_duration_ms{quantile="0.99"} ${summary.percentiles.p99}`);
    lines.push(`varchlearn_rag_request_duration_ms{quantile="avg"} ${summary.percentiles.avg}`);

    return lines.join('\n') + '\n';
  }

  public resetMetricsForTest(): void {
    this.requestCounts.clear();
    this.latencyBuckets.clear();
    this.cacheHits = { L1: 0, L2: 0, miss: 0 };
    this.tokenUsage = { prompt: 0, completion: 0, total: 0 };
    this.circuitBreakerTrips = 0;
  }
}
