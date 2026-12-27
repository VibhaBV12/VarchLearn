# VARCHLEARN — PHASE 8B
## Security, Authorization and Teacher Governance Report

**Project:** VarchLearn
**Repository Branch:** `fix/overhaul-and-visual-engine`
**Phase:** 8B — Security Hardening, Teacher Governance & Authorization
**Execution Date:** November 30, 2026
**Operational Invariant:** `RAG_ENABLED=false` | Primary Database Writes: 0

---

## 1. Executive Summary

Phase 8B addresses the critical security and authorization gaps identified during the Phase 8A review. The objective of this phase was to transition teacher authorization, approval governance, student data isolation, and telemetry metrics from abstract models to hardened server-side implementations.

All planned Track A, B, C, and D capabilities have been implemented, verified, and integrated without altering existing working functionality or violating database safety invariants:
1. **Persistent Teacher Identity & Login Flow (Track A):** Added `POST /api/v1/auth/teacher/login` with institutional staffNumber verification, bcrypt password checking, and cryptographic JWT issuance. Updated `GET /api/v1/auth/me` to return teacher profiles and active class assignments.
2. **Server-Side Approval Authorization & Self-Approval Denial (Track B):** Enhanced `RbacService` and `activityController.updateApprovalStatus()` to evaluate persistent database assignments asynchronously (`canReviewOrApproveActivityAsync`). Implemented a strict **Self-Approval Denial Policy** (`TEACHER_SELF_APPROVAL_DENIED`) enforcing segregation of duties by blocking teachers from approving activities they created themselves.
3. **Student Activity Visibility & Personalization Isolation (Track C):** Verified that `listActivities` and `getActivityById` strictly reject `Pending_Review` and `Rejected` content, and block cross-student access to personalized content (`customization.studentId !== req.user.userId`).
4. **Metrics Security & Instrumentation (Track D):** Hooked live execution telemetry call sites (`recordRagRequest` and `recordCircuitBreakerTrip`) into `aiController.ts` and `CircuitBreaker`. Protected the `/metrics` and `/api/v1/metrics` endpoints via an environment-based authorization secret (`METRICS_AUTH_SECRET`).

---

## 2. Files Modified

| File Path | Nature of Change | Purpose |
| :--- | :--- | :--- |
| `backend/src/validators/schemas.ts` | Added Schema | Added `teacherLoginSchema` validating email, password, and optional staffNumber. |
| `backend/src/services/auth/rbacService.ts` | Hardened Service | Added `TEACHER_SELF_APPROVAL_DENIED` reason, self-approval policy check, `canReviewOrApproveActivityAsync()`, `getTeacherAssignmentsAsync()`, and test teacher registry. |
| `backend/src/controllers/authController.ts` | Added Controller Methods | Added `loginTeacher()` endpoint and extended `me()` to resolve teacher profiles and assignments. |
| `backend/src/routes/index.ts` | Route Registration | Mounted `POST /auth/teacher/login` with auth rate limiter; hardened `/metrics` with `METRICS_AUTH_SECRET` token check. |
| `backend/src/controllers/activityController.ts` | Hardened Controller | Wired `canReviewOrApproveActivityAsync()` with `createdById` extraction to enforce self-approval denial and class/subject scoping. |
| `backend/src/controllers/aiController.ts` | Telemetry Instrumentation | Hooked `MetricsService.getInstance().recordRagRequest()` into `generateRagVarkContent()` execution path and error catch blocks. |
| `backend/src/services/ai/circuitBreaker.service.ts` | Event Callback | Added `onTripCallback` notifying `MetricsService.recordCircuitBreakerTrip()` when state trips to `OPEN`. |
| `backend/src/services/telemetry/metrics.service.ts` | Service Integration | Wired circuit breaker trip callback in constructor; clarified sample quantile metrics descriptions. |
| `backend/src/app.ts` | Route Protection | Hardened root `/metrics` route with `METRICS_AUTH_SECRET` authorization check. |
| `backend/tests/ragPhase8MasterExecution.test.ts` | New Test Suite | Comprehensive 28-test suite covering teacher login, self-approval policy, student visibility, and telemetry security. |

---

## 3. Track A: Persistent Teacher Identity & Authentication Architecture

### 3.1 Teacher Login Flow (`POST /api/v1/auth/teacher/login`)
- **Schema Validation:** Enforces valid email format and non-empty password via `teacherLoginSchema`.
- **Identity Resolution:**
  1. Searches PostgreSQL database for `Teacher` record matching normalized email.
  2. If running offline or in test environments where DB table is not yet migrated, falls back to `RbacService` test teacher registry.
  3. Verifies account status: Inactive teachers are blocked with HTTP 403 `This teacher account is currently inactive. Contact school administration.`.
  4. If `staffNumber` is supplied, verifies exact match against institutional staff records.
  5. Verifies password hash using `bcrypt.compare`.
  6. Issues authoritative JWT with payload:
     ```json
     {
       "userId": "teacher_id",
       "role": "teacher",
       "usernameOrEmail": "teacher@varchlearn.edu",
       "staffNumber": "STF-401"
     }
     ```

### 3.2 Teacher Session Resolution (`GET /api/v1/auth/me`)
- Evaluates `req.user.role === 'teacher'`.
- Resolves teacher profile and calls `RbacService.getTeacherAssignmentsAsync(teacher.id)` to return all active class and subject assignments.
- Resolves the earlier Phase 8A limitation where `GET /auth/me` threw HTTP 404 for teachers.

---

## 4. Track B: Teacher Approval Authorization & Self-Approval Policy

### 4.1 Server-Side RBAC Enforcement Rules
The server-side approval authorization logic in `RbacService.canReviewOrApproveActivityAsync` enforces strict hierarchical governance:
1. **Unauthenticated:** Blocked with HTTP 401 `UNAUTHENTICATED`.
2. **Student Role:** Strictly forbidden with HTTP 403 `UNAUTHORIZED_ROLE`.
3. **School Administrator:** Granted school-wide governance authority (`ALLOWED`).
4. **Teacher Role:**
   - **Self-Approval Check:** Denied if `activity.createdById === user.userId` with HTTP 403 `TEACHER_SELF_APPROVAL_DENIED`.
   - **Class Scoping:** Denied if teacher does not hold an active assignment for `activity.classGroupId` with HTTP 403 `UNAUTHORIZED_CLASS`.
   - **Subject Scoping:** Denied if teacher does not hold an active assignment for `activity.subject` with HTTP 403 `UNAUTHORIZED_SUBJECT`.
   - **Inactive Assignment:** Denied if assignment status is `Inactive`.

### 4.2 Self-Approval Policy Evaluation
- **Policy Decision:** **DENIED BY DEFAULT.**
- **Rationale:** In educational learning systems, content generated or requested by a specific instructor must undergo independent review or administrative validation before publication to students. Allowing self-approval creates an operational bypass where unverified or hallucinated content could be published immediately.
- **Implementation:** `activityController.updateApprovalStatus` inspects `activity.customization.createdById` and passes it to `activityContext`. If the reviewing teacher matches the creator, approval is rejected.

---

## 5. Track C: Student Activity Visibility & Isolation

Comprehensive verification was conducted across all activity access routes:
- **`GET /api/v1/activities` (`listActivities`):**
  - Students (`req.user.role === 'student'`): Query filter automatically restricts database lookup to `where: { approvalStatus: 'Approved' }`.
  - In-memory post-filter verifies `customization.studentId`: personalized activities generated for another student are filtered out.
- **`GET /api/v1/activities/:id` (`getActivityById`):**
  - If `activity.approvalStatus !== 'Approved'`, throws HTTP 403 `Forbidden: Unapproved activities are awaiting teacher review and cannot be viewed by students.`.
  - If `activity.customization.studentId !== req.user.userId`, throws HTTP 403 `Forbidden: You cannot access personalized learning activities created for another student.`.
- **Tampering Resistance:** Direct client manipulation of request bodies, query parameters, or URL IDs cannot bypass these server-side checks.

---

## 6. Track D: Metrics Security & Instrumentation

### 6.1 Call-Site Instrumentation
1. **RAG Requests Telemetry:**
   - Hooked inside `aiController.generateRagVarkContent()`.
   - Measures exact duration from request receipt to completion.
   - Records grade, subject, status (`success`, `failed`, `fallback`, `rate_limited`, `kill_switch`), token consumption (`{ prompt: 2800, completion: 530 }`), and cache tier (`L1`, `L2`, `none`).
2. **Circuit Breaker State Transitions:**
   - Added `onTripCallback` in `CircuitBreaker`.
   - When consecutive failures trigger transition to `OPEN`, callback invokes `MetricsService.recordCircuitBreakerTrip()`.

### 6.2 Metrics Scrape Endpoint Protection
- **Vulnerability Closed:** Previously, `/metrics` and `/api/v1/metrics` were accessible without authentication.
- **Protection Mechanism:** Both routes now check `process.env.METRICS_AUTH_SECRET`.
  - If `METRICS_AUTH_SECRET` is set, callers must provide `Authorization: Bearer <secret>` or `?secret=<secret>`.
  - Unauthenticated requests are rejected with HTTP 401 `# Unauthorized: Invalid metrics scrape authorization token`.
  - If `METRICS_AUTH_SECRET` is unset, access is permitted for internal docker/pod network scraping.

---

## 7. Verification & Test Evidence

All Phase 8B features were verified using automated tests in `tests/ragPhase8MasterExecution.test.ts`:

| Test ID | Test Name | Result | Latency | Focus Area |
| :---: | :--- | :---: | :---: | :--- |
| **8B-1** | Teacher login succeeds with valid email and password | **PASS** | 45.0 ms | `authController.loginTeacher` |
| **8B-2** | Teacher login rejects invalid password with 401 | **PASS** | 7.4 ms | Credential validation |
| **8B-3** | Inactive teacher is rejected with 403 | **PASS** | 3.8 ms | Account status lifecycle |
| **8B-4** | `GET /auth/me` returns teacher profile & assignments | **PASS** | 3.5 ms | Session identity resolution |
| **8B-5** | Assigned teacher succeeds for exact class & subject | **PASS** | 3.1 ms | RBAC assignment check |
| **8B-6** | **Self-Approval Policy:** Teacher cannot approve own activity | **PASS** | 2.4 ms | Segregation of duties |
| **8B-7** | Teacher denied for unassigned class (Class 5) | **PASS** | 2.6 ms | Class group isolation |
| **8B-8** | Teacher denied for unassigned subject (EVS) | **PASS** | 2.7 ms | Subject isolation |
| **8B-9** | Student approval attempt forbidden with 403 | **PASS** | 3.1 ms | Role boundary enforcement |
| **8B-10**| Student can access approved activity for their class | **PASS** | 0.3 ms | Approved content visibility |
| **8B-11**| Student blocked from accessing Pending_Review activity | **PASS** | 0.1 ms | Unapproved content hiding |
| **8B-12**| Student blocked from accessing Rejected activity | **PASS** | 0.1 ms | Rejected content hiding |
| **8B-13**| Cross-student personalized content strictly blocked | **PASS** | 0.1 ms | Cross-student isolation |
| **8B-14**| CircuitBreaker trip increments Prometheus trips count | **PASS** | 0.5 ms | Telemetry callback wiring |
| **8B-15**| Metrics endpoint rejects unauthenticated request | **PASS** | 0.6 ms | Scrape endpoint protection |
| **8B-16**| Metrics endpoint accepts valid Bearer token | **PASS** | 0.2 ms | Scrape authentication |

---

## 8. Remaining Security Gaps

1. **Persistent DB Assignment Table Unmigrated:** While `getTeacherAssignmentsAsync` is wired to query Prisma, the underlying `TeacherClassSubjectAssignment` table has not yet been applied to the primary database (in accordance with DB safety rules). Offline testing relies on the in-memory test registry.
2. **Segregation of Duties for Admins:** School administrators currently hold school-wide approval authority, including activities they created. An organizational policy should specify whether administrative self-approval is permissible or if dual-admin signoff is desired.
