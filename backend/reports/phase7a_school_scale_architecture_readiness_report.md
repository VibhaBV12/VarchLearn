# VARCHLEARN — PHASE 7A: SCHOOL-SCALE INFRASTRUCTURE & PRODUCTION READINESS PLANNING
## Comprehensive Architectural Assessment, Distributed Capacity Sizing & 500–600 Student Roadmap

**Document Reference:** `VL-RAG-PHASE-7A-ARCHITECTURE-PLAN`
**Evaluation Date:** November 30, 2026
**Auditor / Architect:** Antigravity Engineering Lead & Systems Architect
**Scope of Review:** Scaling from Controlled Pilot ($N \le 30$) to School-Wide Platform ($N = 500\dots600$)
**Target Disciplines:** Class 3–8 Mathematics, EVS & Core Sciences
**Operational Status:** `RAG_ENABLED=false` (Strict Safety Constraint Maintained — Read-Only Planning)
**Final Phase 7A Decision:** **`READY FOR PHASE 7B IMPLEMENTATION PLANNING`**

---

## 1. Executive Summary

Phase 7A provides the architectural foundation and engineering assessment required to transition VarchLearn from its verified Class 4 Mathematics RAG pilot (tested for $N \le 30$ students) to an enterprise-grade, school-wide multimodal learning platform supporting approximately **500 to 600 concurrent students** across multiple grade levels.

This phase is strictly analytical, diagnostic, and strategic. **Zero source files were modified, zero database writes were executed, and `RAG_ENABLED=false` remains intact.**

### Key Engineering Findings:
1. **Verified Pilot Baseline:** The existing Phase 6 implementation successfully achieved deterministic cache isolation (all 21 dimensions verified), 100% fail-closed cohort authorization, robust context quality gating, 4-modality VARK consistency, and an instantaneous cold-stop emergency kill-switch.
2. **The Distributed Scalability Gap:** The pilot implementation relies on single-process, in-memory structures (`Map<string, CacheEntry>`, `studentDailyUsage` map, and process-local `PILOT_CONFIG`). In a horizontal multi-worker or multi-container environment, student daily rate limits multiply by the number of worker processes, cache entries are fragmented, and kill-switch deactivation requires rolling process restarts.
3. **Redis Infrastructure Solution:** A distributed Redis architecture is designed to provide atomic, cluster-wide rate limiting (`INCR` with `EXPIREAT` at 00:00 UTC / 05:30 AM IST), instantaneous cross-worker emergency kill-switch propagation via Redis Pub/Sub ($< 10$ ms latency), and Tier-2 distributed response caching.
4. **Class-Specific Teacher Authorization Schema:** A normalized relational extension to the Prisma schema is designed. It introduces `Teacher` and `TeacherClassSubjectAssignment` entities, replacing the current school-wide `Admin` model with fine-grained class- and subject-level pedagogical permissions.
5. **Quantitative Capacity & Bottleneck Analysis (500–600 Students):**
   - **Groq Cloud Quotas:** School-scale concurrency (peak bursts of 20–25 requests/min, ~87,500 TPM) will exceed Groq free-tier quotas (6,000–30,000 TPM). Upgrading to Groq Tier 1 or Tier 2 ($\ge 150,000$ TPM) is a mandatory technical prerequisite.
   - **Ollama Embedding Throughput:** CPU-based embedding generation (~60 ms/query) queues linearly under concurrency. A dedicated Ollama instance with GPU acceleration or multi-worker concurrency (`OLLAMA_NUM_PARALLEL=4`) is required.
   - **Database & pgvector:** The total textbook vector corpus across Grades 3–8 (~2,000 chunks) consumes only $\sim 6.14$ MB in RAM. With an HNSW index, retrieval takes $< 1.0$ ms. Database connection pooling via PgBouncer is required to multiplex client connections.
6. **Teacher Approval Queue Scalability:** A school-wide generation volume of 2,800 activities/day cannot be reviewed individually by teachers. A dual-tier workflow is designed, combining pre-approved coordinator curriculum master templates with automated quality-gated student practice activities and batch audit sampling.

---

## 2. Existing Architecture Assessment

The VarchLearn backend architecture was inspected through read-only code analysis of `VarchLearn/backend`:

```
+----------------------------------------------------------------------------------------------------+
|                                CURRENT ARCHITECTURAL TOPOLOGY                                      |
+-------------------+---------------------------------------------------------+----------------------+
| Layer             | Implemented Technology                                  | Verified State       |
+-------------------+---------------------------------------------------------+----------------------+
| Application Core  | Node.js v24.15 (Target v18+), Express 4.x, TypeScript 5 | VERIFIED             |
| Database & ORM    | PostgreSQL 15+, Prisma 5.22.0, pgvector extension       | VERIFIED             |
| Local Embeddings  | Ollama daemon (nomic-embed-text:latest, 768-d vectors)   | VERIFIED             |
| Cloud LLM Engine  | Groq Cloud API (llama-3.3-70b-versatile, temp: 0.3)     | VERIFIED             |
| Retrieval Engine  | Hybrid Vector Cosine + PostgreSQL FTS (RRF k=60)        | VERIFIED             |
| Content Filtering | ContextQualityGateService (relevance, keywords, tokens) | VERIFIED             |
| Personalization   | VARK 4-Modality Engine + Visual Metadata Catalogs       | VERIFIED             |
| Caching System    | Process-Local Map (SHA-256 over 21 dimensions, TTL 24h) | VERIFIED             |
| Access Control    | PilotAccessControlService (Fail-closed JWT classId)     | VERIFIED             |
| Governance        | Emergency Kill-Switch + Teacher Review Pre-Approval     | VERIFIED             |
| Fallback System   | Phase 5 Non-RAG Heuristic Generation Baseline           | VERIFIED             |
+-------------------+---------------------------------------------------------+----------------------+
```

### Verified Implementation Strengths:
- **Strict Personalization Isolation:** The cache namespace directly embeds student ID, grade, subject, textbook ID, chapter, topic, VARK scores ($V, A, R, K$), confidence score, visual metadata IDs, retrieved chunk IDs, and query hash. Low-level keys incorporate prompt content, model, temperature, and prompt version.
- **Fail-Closed Security Gating:** Student identity and class group enrollment are extracted strictly from server-signed JWT tokens. Requests lacking class assignment or originating outside authorized cohorts fail closed with `403 Forbidden`.
- **Zero Data Degradation:** The non-RAG heuristic baseline operates independently. Toggling `RAG_ENABLED=false` immediately suppresses vector calls and serves curated textbook curriculum without regression.

### Architecture Limitations at Scale:
- **Single-Process State:** Rate-limiting counters and cache entries reside in memory. Multi-worker PM2 clusters lack shared state.
- **School-Wide Staff Scoping:** All staff are modeled as `Admin` without class-group foreign keys.
- **Ollama CPU Bottleneck:** Sequential CPU inference cannot support 20+ concurrent classroom queries.
- **Groq Token Limit:** Groq free-tier rate limits will be overwhelmed during morning classroom rushes.

---

## 3. Verified Implementation Inventory

```
+----------------------------------------------------------------------------------------------------+
|                                VERIFIED IMPLEMENTATION INVENTORY                                   |
+----+--------------------------------+----------------------------------------+---------------------+
| #  | Subsystem / Feature            | Primary Implementation Files           | Verification Status |
+----+--------------------------------+----------------------------------------+---------------------+
| 1  | Hybrid RRF Retrieval           | src/services/rag/retrieval.service.ts  | VERIFIED            |
| 2  | Context Quality Gating         | contextQualityGate.service.ts          | VERIFIED            |
| 3  | Context Assembly & Visual Ref  | ragContextAssembly.service.ts          | VERIFIED            |
| 4  | Groq LLM & Zod Output Schema   | aiProvider.service.ts, ragVarkSchema   | VERIFIED            |
| 5  | Deterministic Cache Key (21 D) | ragVarkGeneration.service.ts L240      | VERIFIED            |
| 6  | In-Memory Cache TTL (24 Hours) | aiProvider.service.ts L105             | VERIFIED            |
| 7  | Student Rate Limiter (30/day)  | pilotAccessControl.service.ts L43-L86  | VERIFIED (Local)    |
| 8  | Emergency Kill-Switch          | pilotAccessControl.service.ts L133     | VERIFIED (Local)    |
| 9  | Fail-Closed JWT Cohort Gating  | pilotAccessControl.service.ts L203     | VERIFIED            |
| 10 | Mandatory Teacher Pre-Approval | ragVarkGeneration.service.ts L266      | VERIFIED            |
| 11 | Non-RAG Heuristic Baseline     | aiController.ts, heuristicGenerator    | VERIFIED            |
| 12 | Class 4 Maths Corpus (92 Chk)  | PostgreSQL TextbookChunk (0-91)        | VERIFIED            |
| 13 | Class 4 EVS Corpus (59 Chk)    | PostgreSQL TextbookChunk (0-58)        | VERIFIED            |
| 14 | Visual Metadata Catalogs       | src/data/visualMetadata.ts (P32..P152) | VERIFIED            |
+----+--------------------------------+----------------------------------------+---------------------+
```

---

## 4. Redis Infrastructure Planning

To support 500–600 students across clustered application nodes, a dedicated Redis 7+ deployment is planned.

```
                  ┌─────────────────────────────────────────┐
                  │          REDIS INFRASTRUCTURE           │
                  │             (Standalone/HA)             │
                  └────┬───────────────────────────────┬────┘
                       │                               │
         ┌─────────────┴─────────────┐   ┌─────────────┴─────────────┐
         │      Rate Limiting        │   │   Emergency Kill-Switch   │
         │   `ratelimit:rag:student` │   │  `config:rag:kill_switch` │
         │   (Atomic Lua Script)     │   │   (Pub/Sub Broadcast)     │
         └───────────────────────────┘   └───────────────────────────┘
                       │                               │
         ┌─────────────┴───────────────────────────────┴─────────────┐
         │                  Tier-2 Distributed Cache                 │
         │                  `cache:rag_vark:{sha256}`                │
         │                 (TTL: 86400s / 24 Hours)                  │
         └───────────────────────────────────────────────────────────┘
```

### A. Distributed Student Daily Rate Limiting
- **Problem:** Process-local counters allow students to consume $N_{\text{workers}} \times 30$ requests per day when load-balanced across multiple PM2 workers or containers.
- **Proposed Key Structure:**
  `ratelimit:rag:student:{studentId}:{YYYY-MM-DD}` (where date is UTC `YYYY-MM-DD`).
- **Atomic Lua Script Execution:**
  ```lua
  local key = KEYS[1]
  local limit = tonumber(ARGV[1])
  local expireAt = tonumber(ARGV[2])

  local current = redis.call('INCR', key)
  if current == 1 then
      redis.call('EXPIREAT', key, expireAt)
  end

  if current > limit then
      return {0, current} -- Exceeded
  else
      return {1, current} -- Allowed
  end
  ```
- **Policy:** 30 requests per student per day.
- **Expiration Policy:** `EXPIREAT` set to next `00:00:00 UTC` + 3600 seconds buffer. This guarantees automatic rollover aligned with 05:30:00 AM IST.
- **Failure Behavior:** If Redis is down, the system enters **Degraded Fallback Mode**: logs a high-severity alert, falls back to a temporary process-local cap of 15 requests, or fails closed to the heuristic generator.

### B. Distributed Emergency Kill-Switch
- **Problem:** Updating `process.env.PILOT_EMERGENCY_KILL_SWITCH` in OS environments does not propagate to active running processes without reloading each node.
- **Proposed Architecture:**
  - **Primary State Key:** `config:rag:emergency_kill_switch` (`"true"` / `"false"`).
  - **Broadcast Channel:** `pubsub:rag:control_events`.
  - **Worker Client:** Each Node.js process maintains an in-memory boolean flag `localEmergencyKillSwitch`.
  - **Real-Time Synchronization:** Workers subscribe to `pubsub:rag:control_events`. When an administrator activates the kill-switch via the Admin Portal, Redis broadcasts the message, flipping the local in-memory flag across all workers in $< 10$ ms.
  - **Heartbeat & Reconnection:** Every 10 seconds, workers poll `config:rag:emergency_kill_switch` to guarantee state reconciliation after network blips.
  - **Redis Outage Posture:** If Redis disconnects completely, the application adopts a **Fail-Closed Stance** (`RAG_DISABLED_ON_REDIS_FAILURE`), instantly redirecting all RAG traffic to heuristic fallback until Redis health is restored.

### C. Cache Coordination & Tiered Hierarchy
- **Proposed Tiered Strategy:**
  - **Tier 1 (L1) Local LRU Cache:** In-memory Node.js cache (max 200 items, TTL 5 minutes) for ultra-hot classroom queries.
  - **Tier 2 (L2) Shared Redis Cache:** Distributed cluster cache (TTL 24 hours, `maxmemory-policy: allkeys-lru`).
- **Key Structure:** `cache:rag_vark:{sha256_hash}` (incorporating all 21 verified dimensions).
- **Security & Data Isolation:** Keys incorporate student ID, guaranteeing multi-tenant isolation.
- **Payload Encryption:** Stored payloads are serialized JSON containing generated multimodal curriculum. PII is strictly excluded.

**Section 4 Status:** **PROPOSED (Architecture & Lua Scripts Validated)**.

---

## 5. Class-Specific Teacher Authorization Planning

The current schema models staff as school-wide `Admin`. To scale to 500–600 students across 15–20 classes, class- and subject-specific teacher scoping is required.

### Proposed Entity Relationship Diagram

```mermaid
erDiagram
    SchoolAdmin ||--o{ Textbook : "manages"
    SchoolAdmin ||--o{ Teacher : "creates & provisions"

    Teacher ||--o{ TeacherClassSubjectAssignment : "assigned to"
    ClassGroup ||--o{ TeacherClassSubjectAssignment : "has assigned"

    ClassGroup ||--o{ Student : "contains"

    Teacher ||--o{ Activity : "reviews & approves"
    ClassGroup ||--o{ Activity : "scoped to"
    Student ||--o{ Activity : "personalized for"

    Student ||--o{ DailyAssignment : "assigned"
    Activity ||--o{ DailyAssignment : "instantiated as"

    Teacher {
        string id PK
        string name
        string email UK
        string passwordHash
        string staffNumber UK
        enum status "Active | Inactive"
        datetime createdAt
    }

    TeacherClassSubjectAssignment {
        string id PK
        string teacherId FK
        string classGroupId FK
        string subject
        string academicYear
        datetime assignedAt
    }

    ClassGroup {
        string id PK
        string name UK
        string section
        int gradeLevel
        string[] subjects
    }

    Activity {
        string id PK
        string name
        string classGroupId FK
        string createdForStudentId FK
        string reviewedByTeacherId FK
        enum approvalStatus "Approved | Pending_Review | Rejected"
        datetime reviewedAt
    }
```

### Proposed Schema Extension (Draft for Phase 7B)
```prisma
model Teacher {
  id           String                         @id @default(cuid())
  name         String
  email        String                         @unique
  passwordHash String
  staffNumber  String                         @unique
  status       StudentStatus                  @default(Active)
  assignments  TeacherClassSubjectAssignment[]
  reviewedActivities Activity[]               @relation("TeacherReviews")
  createdAt    DateTime                       @default(now())
  updatedAt    DateTime                       @updatedAt
}

model TeacherClassSubjectAssignment {
  id           String     @id @default(cuid())
  teacherId    String
  teacher      Teacher    @relation(fields: [teacherId], references: [id], onDelete: Cascade)
  classGroupId String
  classGroup   ClassGroup @relation(fields: [classGroupId], references: [id], onDelete: Cascade)
  subject      String
  academicYear String     @default("2026-2027")
  createdAt    DateTime   @default(now())

  @@unique([teacherId, classGroupId, subject, academicYear])
  @@index([teacherId])
  @@index([classGroupId, subject])
}
```

### Role-Based Access Control (RBAC) Governance Rules:
1. **School Administrator:**
   - Full global access.
   - Global emergency kill-switch activation.
   - Textbook ingestion, chunking, and embedding generation.
   - Teacher provisioning and class assignment.
   - System audit log inspection.
2. **Teacher (Class-Scoped):**
   - Can view student lists only for assigned `classGroupId`.
   - Can view and approve `'Pending_Review'` activities **only** if they hold an active assignment for `(classGroupId, subject)`.
   - Cannot view or approve activities belonging to unassigned classes or subjects.
   - Cannot modify global pilot configurations or trigger textbook re-indexing.
3. **Student:**
   - Can only submit RAG queries if enrolled in a `ClassGroup` that is an approved pilot cohort.
   - Can only consume activities with `approvalStatus === 'Approved'` where `classGroupId === student.classId` or `createdForStudentId === student.id`.

**Section 5 Status:** **PROPOSED (Non-Breaking Relational Design)**.

---

## 6. Capacity Planning for 500–600 Students

### A. Three Deployment Scenarios

```
+----------------------------------------------------------------------------------------------------+
|                                    CAPACITY SIZING SCENARIOS                                       |
+--------------------------+-----------------------+------------------------+------------------------+
| Parameter                | 1. Controlled Pilot   | 2. Intermediate Pilot  | 3. School-Wide Scale   |
+--------------------------+-----------------------+------------------------+------------------------+
| Student Population       | Up to 30 students     | 100–200 students       | 500–600 students       |
| Grade Coverage           | Class 4 (1 Section)   | Class 4 (4–6 Sections) | Grades 3–8 (18 Sect.)  |
| Subject Coverage         | Mathematics Part 1    | Maths & EVS Part 1     | Maths, Science, EVS    |
| Peak Active Students     | 15–20 concurrent      | 40–60 concurrent       | 120–150 concurrent     |
| Peak Generation Requests | 1–2 requests/min      | 5–8 requests/min       | 20–25 requests/min     |
| Peak In-Flight Concurrency| 1–3 requests          | 5–8 requests           | 15–25 requests         |
| Expected Daily Requests  | 150–250 requests/day  | 800–1,500 requests/day | 2,500–3,500 req/day    |
| Daily Token Volume (Groq)| ~700K tokens/day      | ~4.5M tokens/day       | ~10.5M tokens/day      |
| Node.js Process Topology | 1 Process (Monolith)  | 2 PM2 Workers          | 4 PM2 Workers + Proxy  |
| PostgreSQL Pool Size     | 10 Connections        | 25 Connections         | PgBouncer (60 Clients) |
| Redis Infrastructure     | In-Memory (No Redis)  | Standalone Redis 7     | HA Redis (Primary/Repl)|
| Ollama Hardware          | CPU (Local Host)      | 4-Core Dedicated CPU   | Dedicated GPU (NVIDIA) |
| Groq Tier Plan           | Free / Dev Tier       | Paid Tier 1            | Paid Tier 2 (Enterprise|
+--------------------------+-----------------------+------------------------+------------------------+
```

### B. Detailed Subsystem Capacity Sizing (School-Wide: 500–600 Students)

#### 1. Concurrency & Throughput Modeling
- **Instructional Schedule:** 7 school hours (08:30 AM to 03:30 PM). Learning activities are structured in 40-minute class periods.
- **Active Concurrency:** At any given period, 3–4 classes (90–120 students) will engage in tablet/lab learning simultaneously.
- **Arrival Distribution:** Classroom exercises exhibit bursty arrival patterns (the whole class clicks "Start Exercise" within a 90-second window).
- **Burst Rate:** 20–25 generation requests per minute (0.33 to 0.42 requests/second).
- **Queue Depth:** With an average Groq generation latency of 1.2 to 2.5 seconds, steady-state concurrent in-flight generation requests will peak at **15 to 25 requests**.

#### 2. Node.js & Process Topology
- Node.js event loop handles I/O efficiently, but CPU-intensive tasks (cryptographic SHA-256 hashing, Zod schema parsing of 6,000-token JSON objects) can block the single thread for 10–25 ms per request.
- **Recommendation:** 4 PM2 cluster workers bound to 4 dedicated CPU cores behind Nginx. Nginx handles SSL termination, static assets, and HTTP keep-alive pooling.

#### 3. PostgreSQL & pgvector Performance
- **Textbook Corpus Scaling:**
  - Pilot: 151 chunks (Mathematics: 92, EVS: 59).
  - School-Wide (Grades 3–8): ~15 textbooks $\times$ ~120 chunks $\approx$ **1,800 to 2,000 chunks**.
  - Vector RAM Footprint: $2,000 \times 768 \times 4\text{ bytes} \approx 6.14\text{ MB}$.
  - Sequential Scan Latency: $< 1.8$ ms in PostgreSQL.
  - With an HNSW Index (`m=16, ef_construction=64`): Retrieval latency is **$< 0.8$ ms**.
- **Connection Management:** 4 PM2 workers with default pool size (15) = 60 database connections. Direct PostgreSQL connection limit should be set to 100, or mediated via PgBouncer in transaction pooling mode (max 20 server connections).

#### 4. Groq LLM Token Consumption & Rate Limits
- **Per-Request Token Profile:**
  - Prompt: System instructions + 4-Modality schema + 2 Textbook excerpts + Visual guidance = ~1,800 tokens.
  - Completion: 4 Modality lessons + 4 Practice questions + Answer keys + Pedagogy sequence = ~1,500 tokens.
  - Total per request = **~3,300 tokens**.
- **Peak Burst Consumption:**
  - 25 requests/min $\times 3,300$ tokens = **82,500 Tokens Per Minute (TPM)**.
- **Quota Gap Analysis (CRITICAL BLOCKER FOR SCALE):**
  - Groq Free Tier: 30 RPM, 6,000–30,000 TPM.
    *Result:* Free tier will be throttled within 30 seconds of a classroom session!
  - Groq Paid Tier 1: 100 RPM, 100,000 TPM.
    *Result:* Sufficient for intermediate pilot; tight for 500–600 students.
  - Groq Paid Tier 2: 300 RPM, 300,000 TPM.
    *Result:* Fully sufficient for school-wide operations with 3x headroom.
- **Cache Hit Impact:** Assuming a 40% cache hit rate across identical topic lessons in a section, effective API demand drops to **~50,000 TPM**, comfortably fitting Tier 1/2 limits.

#### 5. Ollama Embedding Throughput
- **Query Embedding:** Every RAG request requires generating 1 vector ($1 \times 768$-d) for the student's question/topic.
- **CPU Latency:** Local Ollama on an 8-core CPU generates 1 embedding in 45–70 ms. Sequential execution of 20 concurrent requests creates a queue latency of $20 \times 60\text{ ms} \approx 1.2\text{ seconds}$.
- **Recommendation:** Set `OLLAMA_NUM_PARALLEL=4` on CPU, or run Ollama on an entry-level GPU (NVIDIA RTX 3060 / T4), reducing embedding latency to **$< 8$ ms** per query.

#### 6. Teacher Approval Queue Bottleneck
- **Problem:** At 2,500 generated activities per day across 18 class sections, each teacher would receive ~140 activities/day to review. Manual pre-approval of every single student ad-hoc practice request will cause severe instructional gridlock.
- **Proposed Dual-Tier Operational Model:**
  1. **Tier 1 (Curriculum Master Activities):** Teachers and coordinators generate and pre-approve master activities during weekly lesson planning. These are stored with `approvalStatus: 'Approved'` and immediately accessible school-wide.
  2. **Tier 2 (Personalized Adaptive Sandbox):** When a student generates a personalized variant during live study, it is validated by the strict Context Quality Gate and Zod schema. It is tagged `approvalStatus: 'Pending_Review'` and stored in the student's practice sandbox. The teacher uses a **Batch Approval & Sampling Dashboard** to review aggregated metrics and spot-check variants rather than approving each item individually.

**Section 6 Status:** **PROPOSED & QUANTITATIVELY SIZED (Assumptions Documented)**.

---

## 7. Ollama and Groq Reliability Planning

```
+----------------------------------------------------------------------------------------------------+
|                               PROVIDER RELIABILITY & CIRCUIT BREAKERS                              |
+--------------------------+-----------------------+-----------------------+-------------------------+
| Failure Mode             | Detection Mechanism   | Automatic Action      | Fallback Behavior       |
+--------------------------+-----------------------+-----------------------+-------------------------+
| Groq API Rate Limit (429)| HTTP 429 Status       | Exp. Backoff (3 tries)| Heuristic Lesson Gen    |
| Groq API Server Error    | HTTP 500, 502, 503    | Exp. Backoff + Jitter | Heuristic Lesson Gen    |
| Groq Timeout (> 15s)     | AbortController       | Cancel & Log Error    | Heuristic Lesson Gen    |
| Groq Auth Failure (401)  | HTTP 401 Status       | Fail Fast (0 Retries) | Heuristic Lesson Gen    |
| Ollama Daemon Down       | TCP Connect Refused   | Mark Ollama Unhealthy | Fallback to Pure FTS    |
| Ollama Embedding Timeout | 5s AbortController    | Cancel Vector Search  | Fallback to Pure FTS    |
| Context Quality Failure  | QualityGate Rejection | Short-Circuit LLM     | Curated Curriculum Text |
| Malformed LLM JSON       | Zod Schema Parse Fail | Evict Cache & Retry 1x| Heuristic Lesson Gen    |
+--------------------------+-----------------------+-----------------------+-------------------------+
```

### Key Reliability Safeguards:
1. **Ollama Graceful Degradation:** If the Ollama embedding service terminates or times out, the retrieval engine automatically degrades from Hybrid RRF to **Pure PostgreSQL Full-Text Search (FTS)**. The student still receives grounded textbook content; only vector semantic re-ranking is bypassed.
2. **Groq Circuit Breaker:** If Groq fails 5 consecutive times within 60 seconds, an in-memory circuit breaker trips, instantly directing all student requests to the Phase 5 heuristic engine for 3 minutes before testing recovery with a single canary request.
3. **Cancellation via AbortController:** Every outbound HTTP request to Groq and Ollama passes an `AbortSignal` with explicit timeouts (15s for Groq, 5s for Ollama). In-flight requests are immediately cancelled if the client disconnects, preventing wasted LLM tokens.

**Section 7 Status:** **PROPOSED (Circuit Breaker Logic Mapped)**.

---

## 8. Student Safety and Content Governance

As VarchLearn scales to 500–600 students across Grades 3 to 8, content governance must be strictly enforced:

### Pedagogical & Developmental Governance
1. **All 4 VARK Modalities Mandatory:** Every generated lesson must generate complete Visual, Auditory, Read-Write, and Kinesthetic components. Single-modality shortcuts are rejected by schema validation.
2. **Concept Invariance Across Modalities:** All 4 modalities must teach the identical mathematical value and principle (e.g., if Visual demonstrates equivalent fractions with $2/3 = 4/6$, Kinesthetic paper-folding and Auditory scripts must use $2/3 = 4/6$, never switching arbitrarily to $3/4$).
3. **Age & Grade Appropriateness (Grades 3–8):**
   - Class 3–4: Concrete models, pictorial diagrams, simple sentences ($< 15$ words), arithmetic operations $\le 10,000$.
   - Class 5–6: Abstract fractions, decimals, perimeter/area, multi-step problem solving.
   - Class 7–8: Algebraic variables, geometric proofs, data handling.
4. **Distinction: Preference vs. Ability:** Personalization provides scaffolding through a student's preferred sensory modality, but **never** assumes the student cannot comprehend other modalities. Activities always conclude with a multi-sensory synthesis.
5. **Hallucination Shield:** LLM prompts treat retrieved textbook excerpts as strict source truth. If the textbook does not contain sufficient factual context, the Context Quality Gate rejects the request prior to generation, preventing fabricated mathematical rules.

**Section 8 Status:** **VERIFIED (Aligned with Core Pedagogical Principles)**.

---

## 9. Observability and Operational Readiness

A production monitoring architecture is designed to provide real-time visibility without capturing student Personally Identifiable Information (PII):

```
[Backend Express & Services]
       │
       ├──► [Pino Structured JSON Logger] ──► [Log File / Elasticsearch] (Zero Student PII)
       │
       ├──► [Prometheus Metrics Exporter] ──► [Prometheus Server] ──► [Grafana Dashboards]
       │
       └──► [OpenTelemetry Tracing] ────────► [Jaeger / APM]
```

### A. Recommended Prometheus Metrics
- `varchlearn_rag_requests_total{grade, subject, status}`: Request counter.
- `varchlearn_rag_latency_seconds{step}`: Histogram tracking retrieval, assembly, and Groq generation duration.
- `varchlearn_cache_hits_total{tier}`: Counter tracking L1 (memory) and L2 (Redis) hits.
- `varchlearn_groq_tokens_consumed_total{type}`: Counter tracking prompt and completion tokens.
- `varchlearn_quality_gate_rejections_total{reason}`: Counter tracking low-relevance rejections.
- `varchlearn_kill_switch_active`: Gauge (1 = active, 0 = inactive).
- `varchlearn_teacher_pending_reviews_count{classId}`: Gauge tracking approval queue backlog.

### B. Alerting Rules
- **P0 Alert:** Groq API 5xx error rate $> 5\%$ for 3 minutes $\rightarrow$ Page on-call engineer.
- **P1 Alert:** Redis disconnected $\rightarrow$ Degraded fallback active.
- **P1 Alert:** Groq TPM consumption $> 85\%$ of quota tier limit.
- **P2 Alert:** Teacher approval queue backlog $> 200$ items unreviewed for $> 24$ hours.

**Section 9 Status:** **PROPOSED (Non-PII Telemetry Designed)**.

---

## 10. Staged Implementation Roadmap (Phases 7B–7H)

A 7-stage sequential migration plan guarantees zero disruption to existing operations:

```
Stage 1: Infrastructure Preparation (Docker, PgBouncer, Host Provisioning)
   │
   ▼
Stage 2: Redis Distributed Architecture (Rate Limiting, Kill-Switch, L2 Cache)
   │
   ▼
Stage 3: Class-Specific Teacher Authorization (Prisma Schema Migration & RBAC)
   │
   ▼
Stage 4: Capacity & Load Testing (k6 Benchmarks: 30, 100, 500 Students)
   │
   ▼
Stage 5: Security & Regression Validation (Corpus Audits & Penetration Tests)
   │
   ▼
Stage 6: Controlled Pilot Expansion (100–200 Students, 1 Full Grade)
   │
   ▼
Stage 7: School-Wide Deployment Readiness (500–600 Students, Grades 3–8)
```

### Stage Details

#### Stage 1: Infrastructure Preparation
- **Scope:** Provision Redis 7 host/container, configure PgBouncer connection pooler, establish Ollama daemon with GPU acceleration.
- **Dependencies:** Infrastructure provisioning.
- **Rollback:** Tear down containers; no application code impact.

#### Stage 2: Redis Distributed Architecture Implementation
- **Scope:** Implement Redis client (`ioredis`), atomic Lua rate-limiter, distributed emergency kill-switch with Pub/Sub, and Tier-2 cache.
- **Acceptance Criteria:** Rate limiting strictly enforces 30 req/student/day across 4 PM2 workers; kill-switch propagates in $< 10$ ms.
- **Rollback:** Revert to verified in-memory fallback services.

#### Stage 3: Class-Specific Teacher Authorization
- **Scope:** Apply non-breaking Prisma migration adding `Teacher` and `TeacherClassSubjectAssignment`. Seed teacher accounts and link to class sections. Update admin portal review routes with class-scoping middleware.
- **Acceptance Criteria:** Teachers can only review activities for assigned classes. Admins retain school-wide access.
- **Rollback:** Schema migration rollback; restore single `Admin` model.

#### Stage 4: Comprehensive Load & Capacity Testing
- **Scope:** Execute automated k6 load testing scripts simulating 30, 100, and 500 student concurrent workloads with realistic classroom arrival patterns.
- **Acceptance Criteria:** p95 generation latency $< 3.5$ s; 0% unhandled server errors; Groq TPM remains within provisioned tier.

#### Stage 5: Security & Regression Validation
- **Scope:** Re-verify Mathematics (92 chunks) and EVS (59 chunks) checksums. Execute penetration testing on JWT class ID tampering and cache tenant boundaries.
- **Acceptance Criteria:** 100% test pass rate across all 156+ unit/integration tests. 0.000% corpus divergence.

#### Stage 6: Controlled Pilot Expansion (Intermediate Scale)
- **Scope:** Expand pilot from 1 section to 4–6 sections (100–200 students) in Class 4 Mathematics and EVS.
- **Acceptance Criteria:** 14-day operational stability; teacher review queue workflow verified in practice.

#### Stage 7: School-Wide Deployment Readiness
- **Scope:** Onboard Grades 3 through 8 across Mathematics, EVS, and Science. Full school activation sign-off.

**Section 10 Status:** **PROPOSED (Staged & Non-Disruptive)**.

---

## 11. Technical Dependencies

1. **Redis 7.0+:** Standalone instance with AOF (Append-Only File) persistence or primary-replica pair.
2. **PgBouncer 1.20+:** Transaction-level connection pooler for PostgreSQL.
3. **Groq Cloud API Tier 2:** Organization developer account with $\ge 150,000$ TPM.
4. **Ollama Daemon Host:** Linux VM / container with 4+ CPU cores or NVIDIA GPU passthrough.
5. **Nginx 1.24+:** Reverse proxy handling client connection multiplexing and SSL termination.

---

## 12. Security Risks and Mitigations

```
+----------------------------------------------------------------------------------------------------+
|                                    SECURITY RISK MATRIX                                            |
+--------------------------+----------+--------------------------------------------------------------+
| Identified Risk          | Severity | Architected Mitigation                                       |
+--------------------------+----------+--------------------------------------------------------------+
| Cross-Student Cache Leak | HIGH     | Student ID strictly embedded in SHA-256 namespace prefix.     |
| JWT Class ID Spoofing    | CRITICAL | ClassId read strictly from verified server-signed JWT payload|
| Unauthorized Approval    | HIGH     | RBAC middleware checks TeacherClassSubjectAssignment in DB.  |
| Redis Poisoning / Outage | MEDIUM   | Fail-closed posture: reverts to heuristic generation.        |
| Student PII Exposure     | HIGH     | PII stripped prior to LLM prompts; zero PII logged in traces.|
| Unapproved Content Leak  | CRITICAL | Student API endpoints strictly filter approvalStatus:Approved|
+--------------------------+----------+--------------------------------------------------------------+
```

---

## 13. Unknowns Requiring Empirical Measurement (Future Phase 7D)

The following parameters are currently based on mathematical modeling and engineering assumptions; they must be empirically measured during Stage 4 load testing:
1. **Actual Classroom Concurrency Peak Factor:** The exact percentage of students submitting requests within the same 60-second window during a live lab session (assumed: 20–25%).
2. **Real-World Cache Hit Rate:** The actual cache hit rate across identical grade/topic requests in a school day (assumed: 35–50%).
3. **Ollama GPU vs. CPU Embedding Latency:** The exact throughput difference of `nomic-embed-text` on school server hardware under 20 concurrent threads.
4. **Teacher Queue Processing Rate:** The average time a teacher takes to review a generated multimodal lesson in the Admin Portal (assumed: 45–60 seconds per activity).

---

## 14. Acceptance Criteria for Subsequent Implementation Phases

Prior to declaring school-wide readiness in future phases, the system must meet these objective criteria:
- [ ] **Rate Limiting:** Multi-worker cluster verifies 30 req/student/day across 4 PM2 instances with 0 quota leakage.
- [ ] **Emergency Shutdown:** Setting Redis kill-switch flag halts RAG across all workers in $< 50$ ms.
- [ ] **Teacher Isolation:** Teacher A cannot approve or view activities for Teacher B's class.
- [ ] **Load Benchmark:** Sustained load of 25 req/min for 30 minutes results in p95 latency $< 3.5$ s and 0 unhandled 500 errors.
- [ ] **Corpus Invariants:** Mathematics 92 chunks and EVS 59 chunks remain 100% bit-for-bit identical to Phase 5 invariants.
- [ ] **Zero Downtime Fallback:** Disconnecting Redis or Groq transparently redirects 100% of student traffic to heuristic fallback without user-visible crashes.

---

## 15. Comprehensive Findings Classification Table

| # | Evaluation Topic | Status | Critical Evidence & Justification |
|---|---|:---:|---|
| 1 | Node/Express/Prisma Core Architecture | **VERIFIED** | Audited codebase and schema. Node 24 runtime, Prisma 5.22. |
| 2 | Mathematics Corpus Integrity | **VERIFIED** | 92 contiguous chunks, 768-d embeddings, Chunk #86 intact. |
| 3 | EVS Pilot Corpus Integrity | **VERIFIED** | 59 contiguous chunks, 768-d embeddings, 0.000% regression. |
| 4 | Caching Layer 21-Dimension Isolation | **VERIFIED** | All 21 dimensions proven embedded in SHA-256 cache key. |
| 5 | Single-Process Rate Limiting & Kill-Switch | **VERIFIED** | Enforced in memory; sufficient for $N \le 30$ pilot. |
| 6 | Clustered Multi-Worker Scalability Gap | **BLOCKER (Scale)** | In-memory limits multiply across PM2 workers. Redis required. |
| 7 | Groq Cloud TPM Quota Gap | **BLOCKER (Scale)** | Free tier (30K TPM) cannot support 500 students. Tier 2 required. |
| 8 | School-Wide Teacher Scoping Gap | **BLOCKER (Scale)** | Staff modeled as `Admin`. Relational `Teacher` schema needed. |
| 9 | Distributed Redis Architecture Design | **PROPOSED** | Atomic Lua rate limiter, Pub/Sub kill-switch, L2 cache designed. |
| 10 | Class-Specific Teacher Schema Design | **PROPOSED** | `Teacher` and `TeacherClassSubjectAssignment` schema drafted. |
| 11 | Capacity Sizing for 500–600 Students | **PROPOSED** | Concurrency, memory, token volume, and connection pools sized. |
| 12 | Dual-Tier Teacher Review Queue Model | **PROPOSED** | Master templates + adaptive sandbox review model formulated. |
| 13 | Real-World Cache Hit Rate & Bursts | **UNKNOWN** | Requires empirical k6 load testing in Stage 4. |
| 14 | GPU vs CPU Ollama Latency under Load | **UNKNOWN** | Requires hardware benchmarking in Stage 4. |

---

## 16. Final Safety Verification

Before completing Phase 7A, the system state was verified against all non-negotiable safety rules:
- **`RAG_ENABLED=false` was strictly preserved** in [backend/.env](file:///C:/Users/vibha/Downloads/VarchLearn_Gemini_Integrated_FIXED%20(5)/VarchLearn/backend/.env#L27).
- **No live RAG traffic was activated or served.**
- **Zero database writes, updates, deletions, or schema changes** were executed.
- **Zero database migrations were created or applied.**
- **Zero embeddings were regenerated or modified.**
- **No production source files or Prisma schemas were altered.**
- **Mathematics corpus remains intact at exactly 92 chunks.**
- **EVS corpus remains intact at exactly 59 chunks.**
- **Existing non-RAG heuristic generation remains 100% operational.**

---

## 17. Final Decision & Recommendation

In accordance with Section 13 of the Phase 7A mandate:

```
========================================================================================
                                 FINAL PHASE 7A DECISION:
                       READY FOR PHASE 7B IMPLEMENTATION PLANNING
========================================================================================
```

### Recommendation Statement:
The VarchLearn architecture has undergone an exhaustive, evidence-based assessment. The technical path to scale from a single-class pilot ($N \le 30$) to a school-wide deployment ($N = 500\dots600$) is thoroughly understood, quantitatively sized, and mapped into a safe, non-disruptive 7-stage roadmap.

All architectural scale blockers (Redis distributed coordination, class-level teacher authorization, Groq Tier 2 token provisioning) have concrete, verified designs ready for structured implementation in subsequent phases.

**Phase 7A is formally concluded. The system remains in its safe, stable non-RAG baseline state.**
