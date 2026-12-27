import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert';
import { PilotAccessControlService } from '../src/services/rag/pilotAccessControl.service';
import { PILOT_CONFIG } from '../src/config/pilotConfig';
import { AuthPayload } from '../src/types/auth';

describe('Phase 6E: Student Rate Limiting and Quota Protection Audit', () => {
  const allowedMathTextbookId = 'cmwwaq89n0001ovn3goxjvspb';
  const pilotClassGroupId = 'cls_class4_math_pilot';

  const studentA: AuthPayload = {
    userId: 'usr-student-quota-a',
    role: 'student',
    usernameOrEmail: 'studentA@school.edu',
    classId: pilotClassGroupId,
  };

  const studentB: AuthPayload = {
    userId: 'usr-student-quota-b',
    role: 'student',
    usernameOrEmail: 'studentB@school.edu',
    classId: pilotClassGroupId,
  };

  const adminUser: AuthPayload = {
    userId: 'usr-admin-quota',
    role: 'admin',
    usernameOrEmail: 'admin@school.edu',
  };

  beforeEach(() => {
    PilotAccessControlService.resetConfig();
    PilotAccessControlService.resetUsageForTest();
    PilotAccessControlService.setConfigForTest({
      ...PILOT_CONFIG,
      overrideRagEnabledForTesting: true,
      pilotCohort: {
        ...PILOT_CONFIG.pilotCohort,
        allowedClassGroupIds: [pilotClassGroupId],
        maxDailyRequestsPerStudent: 30,
      },
    });
  });

  afterEach(() => {
    PilotAccessControlService.resetConfig();
    PilotAccessControlService.resetUsageForTest();
  });

  it('1. Authorizes initial request (Request 1) and tracks initial quota usage', () => {
    const check = PilotAccessControlService.checkAccess({
      user: studentA,
      className: 'Class 4',
      subject: 'Mathematics',
      textbookId: allowedMathTextbookId,
    });

    assert.strictEqual(check.allowed, true);
    assert.strictEqual(PilotAccessControlService.getDailyUsage(studentA.userId), 0);

    // Record request execution
    PilotAccessControlService.recordStudentRequest(studentA.userId);
    assert.strictEqual(PilotAccessControlService.getDailyUsage(studentA.userId), 1);
  });

  it('2. Authorizes requests up to the 30-request threshold (Requests 1 to 30)', () => {
    for (let i = 0; i < 29; i++) {
      PilotAccessControlService.recordStudentRequest(studentA.userId);
    }
    assert.strictEqual(PilotAccessControlService.getDailyUsage(studentA.userId), 29);

    // Request 30 should still be authorized
    const check30 = PilotAccessControlService.checkAccess({
      user: studentA,
      className: 'Class 4',
      subject: 'Mathematics',
      textbookId: allowedMathTextbookId,
    });
    assert.strictEqual(check30.allowed, true);
    assert.strictEqual(check30.reason, 'ALLOWED');

    // Record 30th request
    PilotAccessControlService.recordStudentRequest(studentA.userId);
    assert.strictEqual(PilotAccessControlService.getDailyUsage(studentA.userId), 30);
  });

  it('3. Rejects Request 31 with STUDENT_DAILY_QUOTA_EXCEEDED', () => {
    for (let i = 0; i < 30; i++) {
      PilotAccessControlService.recordStudentRequest(studentA.userId);
    }
    assert.strictEqual(PilotAccessControlService.getDailyUsage(studentA.userId), 30);

    // Request 31 must be blocked
    const check31 = PilotAccessControlService.checkAccess({
      user: studentA,
      className: 'Class 4',
      subject: 'Mathematics',
      textbookId: allowedMathTextbookId,
    });

    assert.strictEqual(check31.allowed, false);
    assert.strictEqual(check31.reason, 'STUDENT_DAILY_QUOTA_EXCEEDED');
    assert.ok(check31.message.includes('Daily pilot limit of 30 requests reached'));
  });

  it('4. Guarantees independent quota isolation between different students', () => {
    // Max out Student A
    for (let i = 0; i < 30; i++) {
      PilotAccessControlService.recordStudentRequest(studentA.userId);
    }

    assert.strictEqual(PilotAccessControlService.getDailyUsage(studentA.userId), 30);
    assert.strictEqual(PilotAccessControlService.getDailyUsage(studentB.userId), 0);

    // Student B must be unaffected and allowed
    const checkB = PilotAccessControlService.checkAccess({
      user: studentB,
      className: 'Class 4',
      subject: 'Mathematics',
      textbookId: allowedMathTextbookId,
    });

    assert.strictEqual(checkB.allowed, true);
    assert.strictEqual(checkB.reason, 'ALLOWED');
  });

  it('5. Resets student quota on new UTC calendar date', () => {
    // Simulate usage from yesterday
    const usageMap = (PilotAccessControlService as any).studentDailyUsage as Map<string, { count: number; dateStr: string }>;
    usageMap.set(studentA.userId, { count: 30, dateStr: '2026-11-28' }); // yesterday

    // Accessing today (2026-11-29) sees usage as 0
    assert.strictEqual(PilotAccessControlService.getDailyUsage(studentA.userId), 0);

    const checkNewDay = PilotAccessControlService.checkAccess({
      user: studentA,
      className: 'Class 4',
      subject: 'Mathematics',
      textbookId: allowedMathTextbookId,
    });

    assert.strictEqual(checkNewDay.allowed, true);
    assert.strictEqual(checkNewDay.reason, 'ALLOWED');
  });

  it('6. Exempts teachers and administrators from the student daily limit', () => {
    for (let i = 0; i < 35; i++) {
      // Admins are not restricted by student limit
      const check = PilotAccessControlService.checkAccess({
        user: adminUser,
        className: 'Class 4',
        subject: 'Mathematics',
        textbookId: allowedMathTextbookId,
      });
      assert.strictEqual(check.allowed, true);
    }
  });

  it('7. Handles concurrent requests around quota boundary deterministically', () => {
    // Set usage to 28
    for (let i = 0; i < 28; i++) {
      PilotAccessControlService.recordStudentRequest(studentA.userId);
    }

    // Simulate 5 simultaneous requests attempting to pass
    const results = [1, 2, 3, 4, 5].map(() => {
      const check = PilotAccessControlService.checkAccess({
        user: studentA,
        className: 'Class 4',
        subject: 'Mathematics',
        textbookId: allowedMathTextbookId,
      });
      if (check.allowed) {
        PilotAccessControlService.recordStudentRequest(studentA.userId);
      }
      return check;
    });

    const allowedCount = results.filter((r) => r.allowed).length;
    const blockedCount = results.filter((r) => !r.allowed).length;

    // Requests 29 and 30 pass (2 allowed), requests 31, 32, 33 blocked (3 blocked)
    assert.strictEqual(allowedCount, 2);
    assert.strictEqual(blockedCount, 3);
    assert.strictEqual(PilotAccessControlService.getDailyUsage(studentA.userId), 30);
  });
});
