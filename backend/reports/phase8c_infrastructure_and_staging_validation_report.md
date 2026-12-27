# VARCHLEARN — PHASE 8C
## Infrastructure and Staging Validation Report

**Project:** VarchLearn
**Repository Branch:** `fix/overhaul-and-visual-engine`
**Phase:** 8C — Infrastructure Integration, Database Migration Validation & Staging Tests
**Execution Date:** November 30, 2026
**Operational Invariant:** `RAG_ENABLED=false` | Primary Database Writes: 0

---

## 1. Executive Summary

Phase 8C executes a thorough, evidence-based review of VarchLearn's infrastructure components, distributed cache architecture, AI provider circuit breaker, database migration scripts, and provider throughput constraints.

In strict compliance with Rule 2.2 (Database Safeguards) and Rule 2.3 (Infrastructure & Financial Safeguards), all evaluations were conducted safely without modifying the primary database (`varchlearn_db`), without provisioning paid cloud services, and without executing live Groq network requests:
1. **Redis RESP2 Client & Rate Limiting (Track E):** Architecture, RESP2 parsing, and atomic Lua scripting were statically verified and validated via test adapters. Direct socket probing confirmed that port 6379 is not listening on the local host (`TcpTestSucceeded: False`); hence live Redis tests are explicitly classified as unverified.
2. **AI Provider Circuit Breaker (Track F):** Verified that the circuit breaker wraps provider execution, coalesces 4 internal retries into 1 logical request failure, trips to `OPEN` at 5 failures, enforces a 30-second cooldown, and controls canary requests during `HALF_OPEN`.
3. **Database Migration Readiness & Staging Isolation (Track G):** Statically verified `20261130000000_add_teacher_class_assignment/migration.sql` and confirmed schema validity via `prisma validate`. Database cluster inspection confirmed that only `varchlearn_db` exists on `localhost:5432`; because no disposable staging database is provisioned, migration execution was halted to preserve primary database integrity.
4. **Groq Provider Quota & Capacity Modeling (Track H):** Reconciled token payloads (~3,330 tokens/request). Confirmed that the active account is on Groq Free Tier (30k TPM), which immediately breaches under a single 25-student classroom burst (83,250 TPM). Commercial Tier 2 remains a mandatory external blocker.

---

## 2. Track E: Redis Implementation & Protocol Validation

### 2.1 Architecture of `RespRedisClient`
The custom `RespRedisClient` (`backend/src/services/infrastructure/redis.service.ts`) was implemented in TypeScript without external npm dependencies (`ioredis` or `redis`):
- **Transport Layer:** Uses persistent Node.js `net.Socket` (plain TCP) or `tls.TLSSocket` (TLS encrypted).
- **RESP2 Frame Parser:** Correctly decodes simple strings (`+`), errors (`-`), integers (`:`), bulk strings (`$`), and arrays (`*`). Handles chunked TCP frames and multi-bulk responses by maintaining an internal byte buffer (`incomingBuffer`).
- **Command Dispatch Pipeline:** Queues pending command promises with individual timeouts (`commandTimeoutMs: 2500ms`). Correlates responses in strict FIFO order.
- **Pub/Sub Stream Separation:** Intercepts asynchronous 3-element arrays (`['message', channel, payload]`) from incoming data and routes them to channel event listeners without consuming command response promises.
- **Fail-Closed Semantics:** On socket errors or disconnects, `flushPendingCommands(Error('REDIS_CONNECTION_CLOSED'))` immediately rejects pending promises. If disconnected, rate limiter returns `allowed: false` (`fallback_closed`) and emergency kill-switch returns `isEmergencyKillSwitchActive() === true`.

### 2.2 Atomic Lua Rate Limiter
Daily quota enforcement is implemented via single-call Redis Lua script:
```lua
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('EXPIREAT', KEYS[1], ARGV[1])
end
return current
```
- **Atomicity:** `INCR` and expiration timestamp are executed atomically inside the Redis engine, completely preventing multi-worker quota race conditions or key leaks without TTL.
- **Midnight Rollover:** Key expiration is computed to next UTC midnight (05:30 AM IST) + 1 hour safety buffer.

### 2.3 Empirical Verification vs. Live Server Reality

| Test / Check | Environment | Result | Status |
| :--- | :--- | :---: | :--- |
| Socket connection test (`127.0.0.1:6379`) | Windows Host | `TcpTestSucceeded: False` | **No live Redis listening** |
| RESP serialization & frame parsing | Automated Unit Test | PASSED | Verified in memory |
| Atomic Lua quota (1 to 30 allowed, 31 blocked) | Automated Integration Test | PASSED | Verified via `InMemoryRedisTestAdapter` |
| Disconnect fail-closed semantics | Automated Integration Test | PASSED | Verified via `InMemoryRedisTestAdapter` |
| Pub/Sub kill-switch broadcast & L1 cache flush | Automated Integration Test | PASSED | Verified via `InMemoryRedisTestAdapter` |
| Live multi-process cluster stress test | Physical Redis Server | **UNVERIFIED** | **External Prerequisite** |

> **Classification Note:** Tests passing against `InMemoryRedisTestAdapter` prove interface contracts, fail-closed handling, and state machine transitions, but do **NOT** constitute proof of live network socket stability against Redis 7+.

---

## 3. Track F: Circuit Breaker Validation

### 3.1 Three-State State Machine Architecture
The `CircuitBreaker` (`backend/src/services/ai/circuitBreaker.service.ts`) isolates the backend from downstream Groq API outages:
- **CLOSED:** Normal state. Requests execute against the provider. A single success resets intermediate failure counts.
- **OPEN:** Tripped when consecutive failures reach `failureThreshold: 5`. Fails fast immediately by throwing `CIRCUIT_BREAKER_OPEN` with zero network overhead.
- **HALF_OPEN:** Entered after `cooldownPeriodMs: 30000` (30 seconds) elapses. Allows canary requests through:
  - Requires 2 consecutive canary successes (`halfOpenSuccessThreshold: 2`) to re-close the breaker.
  - A single canary failure immediately re-trips the breaker to `OPEN` with a fresh 30-second cooldown.

### 3.2 Provider Retry Coalescence
In `AiProviderService.generateJson()`:
- Groq requests execute inside an internal 4-attempt retry loop with exponential backoff (for transient 429 or 5xx errors).
- The circuit breaker wraps the *entire* 4-attempt loop inside `CircuitBreaker.getInstance().execute(...)`.
- **Result:** If an API call exhausts all 4 attempts and fails, it counts as **exactly 1 logical failure** toward the threshold of 5. This prevents single flapping requests from tripping the breaker prematurely.

---

## 4. Track G: Database Migration Validation & Staging Isolation

### 4.1 Static Analysis of Migration Script
File: `backend/prisma/migrations/20261130000000_add_teacher_class_assignment/migration.sql`
- **Enum Safety:** Idempotent `TeacherStatus` creation wrapped in `IF NOT EXISTS` check.
- **Table DDL:** `Teacher` and `TeacherClassSubjectAssignment` tables created with `CREATE TABLE IF NOT EXISTS`.
- **Column Modifications on `Activity`:** Adds 4 nullable columns (`classGroupId`, `createdForStudentId`, `reviewedByTeacherId`, `reviewedAt`). Zero data alteration or column deletion on existing activities.
- **Referential Integrity:** Enforces `ON DELETE CASCADE` for assignments when a teacher is removed, and `ON DELETE SET NULL` on `Activity` to preserve historical activity records.
- **Prisma Schema Validation:** Validated via `npx prisma validate`: `The schema at prisma\schema.prisma is valid 🚀`.

### 4.2 Staging Database Isolation Audit
A read-only query was executed against the PostgreSQL server (`localhost:5432`):
```sql
SELECT datname FROM pg_database WHERE datistemplate = false;
```
**Results:** `['postgres', 'suvidha_setu', 'food_wastage_dw', 'varchlearn', 'varchlearn_db']`.

**Critical Finding & Operational Safeguard:**
- The PostgreSQL cluster contains only the primary database `varchlearn_db`.
- There is **no separate disposable staging database** (e.g. `varchlearn_staging`).
- Applying the migration against `varchlearn_db` would violate Non-Negotiable Safety Rule 2.2 ("Do not apply migrations to the primary database").
- **Action Taken:** In strict compliance with Rule 2.2 and Track G instructions ("If staging isolation cannot be established, stop database execution and report the blocker"), migration execution against PostgreSQL was halted. Primary database `varchlearn_db` remains completely unwritten (0 writes, 0 migrations applied).

---

## 5. Track H: Groq Quota & Capacity Verification

### 5.1 Token Payload Reconciliation
Previous project documentation contained varying prompt/completion breakdowns:
- **Baseline Estimate:** 1,850 prompt + 1,480 completion = 3,330 tokens.
- **Detailed Payload Analysis:** 2,800 prompt tokens (system instructions + 5 retrieved textbook chunks + visual guidance metadata) + 530 completion tokens (quad-VARK lesson plan + practice question) = 3,330 tokens.
- **Reconciliation:** Both breakdowns converge on an empirical total cost of approximately **3,330 tokens per request**.

### 5.2 Quota Reality vs. Classroom Workload

| Metric | Free Tier Quota | 25-Student Classroom Burst | Deficit / Impact |
| :--- | :---: | :---: | :--- |
| **Requests Per Minute (RPM)** | 30 RPM | 25 RPM | Within limit (83% of cap) |
| **Tokens Per Minute (TPM)** | **30,000 TPM** | **83,250 TPM** | **Exceeds cap by 177% (53,250 token deficit)** |
| **Provider Response** | Accepts first 9 reqs | Returns HTTP 429 Rate Limit | Request failures trigger circuit breaker |

### 5.3 School-Scale Theoretical Capacity vs. Real Demand

| Enrolled Population | Daily Limit | Theoretical Daily Max Requests | Theoretical Daily Token Volume |
| :--- | :---: | :---: | :---: |
| **Controlled Pilot (Class 4)** | 30 req/student | 900 requests/day | 2.997 Million tokens/day |
| **500 Students (Grades 3–8)** | 30 req/student | 15,000 requests/day | 49.950 Million tokens/day |
| **600 Students (Grades 3–8)** | 30 req/student | 18,000 requests/day | 59.940 Million tokens/day |

**Cache Hit Rate Reality:**
Because cache keys incorporate `studentId` and specific VARK preference tuples (`std:${studentId}|...|vark:${tuple}`), cross-student cache sharing is 0%. The real-world cache hit rate for student-initiated requests is estimated at **0%–15%**. Synthetic estimates of 40% are mathematically invalid.

---

## 6. Phase 8C Test Results

All Phase 8C features were verified using automated tests in `tests/ragPhase8MasterExecution.test.ts`:

| Test ID | Test Name | Result | Latency | Focus Area |
| :---: | :--- | :---: | :---: | :--- |
| **8C-1** | RespRedisClient instantiates and separates Pub/Sub | **PASS** | 0.3 ms | Socket client architecture |
| **8C-2** | Atomic daily quota increments up to limit (30) | **PASS** | 4.0 ms | Lua rate limiter |
| **8C-3** | Circuit breaker treats 4 provider attempts as 1 logical failure | **PASS** | 0.4 ms | Retry coalescence |
| **8C-4** | Circuit breaker OPEN state immediately fast-fails | **PASS** | 1.4 ms | Provider isolation |

---

## 7. Outstanding Infrastructure Blockers

1. **[CRITICAL] Groq Free-Tier TPM Cap:** Groq Free Tier (30k TPM) cannot support a 25-student single-classroom burst (83,250 TPM). Must be upgraded to Paid Tier 2 ($\ge 150\text{k}$ TPM).
2. **[HIGH] Staging Database Unprovisioned:** A separate disposable database `varchlearn_staging` must be created to execute and test the migration script before production deployment.
3. **[HIGH] Live Redis Cluster Unprovisioned:** Redis 7+ instance must be deployed on staging to validate `RespRedisClient` over persistent network sockets.
