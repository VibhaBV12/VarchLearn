# VarchLearn — Phase 6D: Controlled Pilot Preparation & Governance Report

**Date:** November 29, 2026
**Operational Status:** **PILOT PREPARED — ACTIVATION NOT AUTHORIZED**
**Runtime Feature Flag:** `RAG_ENABLED=false` (Verified Unchanged)
**Target Pilot Cohort:** Class 4 Mathematics (`cmwwaq89n0001ovn3goxjvspb`)

---

## 1. Controlled Pilot Activation Status

> [!WARNING]
> **ACTIVATION SAFEGUARD IN EFFECT: RAG_ENABLED=false**
> In compliance with strict project safety rules, Phase 6D preparation is **100% complete**, but **runtime activation has NOT been executed**.
> The system is held at the Phase 6D operational checkpoint awaiting explicit, unprompted administrative approval before any feature flag or student-facing toggle is enabled.

```
+-----------------------------------------------------------------------------------------+
|                                PILOT STATUS DASHBOARD                                   |
+------------------------------------+----------------------------------------------------+
| Global Feature Flag (RAG_ENABLED)  | false (ENFORCED IN .env AND RUNTIME)               |
| Pilot Operational State            | PREPARED & TESTED — ACTIVATION LOCKED              |
| Authorized Grade                   | Class 4 Only                                       |
| Authorized Subject                 | Mathematics Only                                   |
| Authorized Textbook ID             | cmwwaq89n0001ovn3goxjvspb (4th Maths Part 1)       |
| Teacher Review Mandate             | ENABLED (All RAG items default to Pending_Review)  |
| Emergency Kill Switch              | READY (Zero latency circuit breaker)               |
| Corpus Integrity                   | 92 Chunks Maths / 59 Chunks EVS (0.000% Regression)|
+------------------------------------+----------------------------------------------------+
```

---

## 2. Pilot Cohort Configuration and Scoping

The controlled rollout configuration is codified in `src/config/pilotConfig.ts` and managed by `PilotAccessControlService`:

```typescript
export const PILOT_CONFIG: GlobalPilotSettings = {
  emergencyKillSwitch: false,
  enforceTeacherReview: true,
  pilotCohort: {
    pilotId: 'pilot_math4_2026',
    name: 'Class 4 Mathematics Controlled Pilot',
    description: 'Controlled textbook-grounded VARK learning pilot for Grade 4 Mathematics',
    enabled: true,
    allowedGrades: ['Class 4', 'Grade 4', '4'],
    allowedSubjects: ['Mathematics', 'Maths'],
    allowedTextbookIds: ['cmwwaq89n0001ovn3goxjvspb'],
    allowedClassGroupIds: [], // Bound to enrolled Class 4 sections
    allowedTeacherRoles: ['admin', 'teacher'],
    maxDailyRequestsPerStudent: 30,
    auditLoggingEnabled: true,
  },
};
```

### 2.1 Allowlist Boundaries
- **Grade Boundary:** Any request specifying `Class 5`, `Class 6`, or higher is blocked with `403 Forbidden` (`UNAUTHORIZED_GRADE`).
- **Subject Boundary:** Any non-Mathematics request (e.g., *Science*, *Social Studies*) is blocked with `403 Forbidden` (`UNAUTHORIZED_SUBJECT`).
- **Textbook Boundary:** Only the validated Karnataka Textbook Society Class 4 Mathematics textbook (`cmwwaq89n0001ovn3goxjvspb`) may be queried. Requests for other textbook IDs (including the EVS regression textbook) are blocked with `403 Forbidden` (`UNAUTHORIZED_TEXTBOOK`).
- **Student Quota:** Individual student accounts are limited to 30 RAG generation requests per day to protect Groq API quota and promote deliberate teacher-student interaction.

---

## 3. Teacher-in-the-Loop Review Workflow

To prevent unvetted AI-generated pedagogical materials from reaching 9-year-old primary students, the controlled pilot mandates teacher-in-the-loop review:

```mermaid
sequenceDiagram
    autonumber
    actor Student as Student (Class 4)
    participant API as AI Controller
    participant Gate as Context Quality Gate
    participant Groq as Groq LLM
    participant DB as PostgreSQL (Activities)
    actor Teacher as Teacher / Admin

    Student->>API: Request RAG VARK Lesson
    API->>Gate: Evaluate Grounding & Relevance
    Gate-->>API: Status: SUFFICIENT
    API->>Groq: Generate Grounded VARK Content
    Groq-->>API: 4 Modalities + Practice Questions
    API->>DB: Save Activity with status = 'Pending_Review'
    DB-->>API: Activity ID Created
    API-->>Student: Return Concept Overview (Flagged Under Review)

    Note over Teacher,DB: Teacher Portal Notification
    Teacher->>DB: Inspect Lesson & Practice Questions
    alt Teacher Approves
        Teacher->>DB: Update status = 'Approved'
        DB-->>Student: Full Multimodal Experience Unlocked
    else Teacher Rejects / Edits
        Teacher->>DB: Update status = 'Rejected' / Edit Fields
        DB-->>Student: Redirection to Teacher Alternate Material
    end
```

1. **Automatic Pending_Review Tagging:** When non-admin users invoke RAG generation with `saveAsActivity: true`, the activity is saved in PostgreSQL with `approvalStatus: 'Pending_Review'`.
2. **Teacher Oversight:** School educators can preview the exact textbook excerpts, visual metadata, and generated modality scripts before approving publication to the classroom stream.

---

## 4. Multi-Tier Emergency Rollback Procedures

If anomalous output, Groq latency, or unexpected curriculum behavior is observed during pilot trials, administrators have three immediate, non-disruptive rollback mechanisms:

### Tier 1: Instant Emergency Kill-Switch (Zero Deployment Time)
- **Mechanism:** Set `PILOT_CONFIG.emergencyKillSwitch = true` in `src/config/pilotConfig.ts`.
- **Latency:** Instant (in-memory evaluation).
- **Impact:** All RAG generation calls are immediately halted with `503 Service Unavailable` (`EMERGENCY_KILL_SWITCH_ACTIVE`).
- **System Stability:** The rest of the platform (authentication, student dashboards, teacher portals, static lesson viewer) continues operating normally.

### Tier 2: Cohort Deactivation
- **Mechanism:** Set `PILOT_CONFIG.pilotCohort.enabled = false`.
- **Latency:** Instant.
- **Impact:** Blocks requests specifically for `pilot_math4_2026` while allowing administrative tests or future cohorts to remain configured.

### Tier 3: Global Environment Switch (Full Cold Stop)
- **Mechanism:** Verify `RAG_ENABLED=false` in `VarchLearn/backend/.env`.
- **Latency:** Persists across server restarts.
- **Impact:** Completely disengages the RAG pipeline. The application reverts to Phase 4 heuristic textbook extraction with zero vector or FTS retrieval calls.

---

## 5. Verification Test Suite Matrix

The entire Phase 6 test suite was executed against the active backend. All 11 dedicated suites passed with **100% success rate (75 passing, 0 failing)**:

| Test Suite | Focus Area | Tests | Status |
| :--- | :--- | :---: | :---: |
| `ragSecurityAudit.test.ts` | Access control boundaries, flag invariants, prompt injection | 6/6 | **PASS** |
| `ragControlledPilot.test.ts` | Cohort allowlists, teacher review, emergency switches | 8/8 | **PASS** |
| `ragQualityGateAudit.test.ts` | Concise formulas, definitions, diagram context, junk rejection | 9/9 | **PASS** |
| `ragPersonalizationCache.test.ts` | Student isolation, VARK profiles, cache key separation | 4/4 | **PASS** |
| `ragFeatureFlag.test.ts` | Production flag safety, heuristic fallback verification | 4/4 | **PASS** |
| `ragUnit.test.ts` | Query preparation, deduplication, schema validation | 11/11 | **PASS** |
| `ragVisualMetadataIntegration.test.ts` | Verified diagrams for pages 32, 133, 150, 152 | 7/7 | **PASS** |
| `ragVarkQuality.test.ts` | Pedagogical grounding across 6 primary curriculum concepts | 6/6 | **PASS** |
| `ragGroqIntegration.test.ts` | Groq JSON parsing, markdown repair, error propagation | 6/6 | **PASS** |
| `ragEndToEndRetrieval.test.ts` | Benchmark retrieval precision on Class 4 Mathematics | 9/9 | **PASS** |
| `ragDatabaseRegression.test.ts` | Invariance of 92 Maths chunks & 59 EVS chunks (0% regression) | 5/5 | **PASS** |
| **Total Phase 6 Tests** | **Complete RAG Pipeline Verification** | **75/75** | **100% PASS** |

---

## 6. Pilot Activation Checkpoint Recommendation

All architectural components, security controls, quality gates, and governance policies for Phase 6D are fully implemented, verified, and operational.

### Checkpoint Condition
- **Current Runtime Status:** `RAG_ENABLED=false`.
- **Next Step:** The implementation team is stopped at this checkpoint. Production RAG activation will not occur until the user provides explicit, separate authorization.
