import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert';
import { PilotAccessControlService } from '../src/services/rag/pilotAccessControl.service';
import { PILOT_CONFIG } from '../src/config/pilotConfig';
import { AuthPayload } from '../src/types/auth';

describe('Phase 6D: Controlled Pilot Operational Governance & Access Tests', () => {
  const allowedMathTextbookId = 'cmwwaq89n0001ovn3goxjvspb';

  const pilotStudent: AuthPayload = {
    userId: 'usr-student-4a',
    role: 'student',
    usernameOrEmail: 'student.math4@school.edu',
    classId: 'cls_class4_math_pilot',
  };

  const pilotTeacher: AuthPayload = {
    userId: 'usr-teacher-math4',
    role: 'teacher',
    usernameOrEmail: 'teacher.math4@school.edu',
  };

  beforeEach(() => {
    PilotAccessControlService.resetConfig();
  });

  afterEach(() => {
    PilotAccessControlService.resetConfig();
  });

  it('authorizes valid Class 4 Mathematics request when pilot is enabled', () => {
    PilotAccessControlService.setConfigForTest({
      ...PILOT_CONFIG,
      overrideRagEnabledForTesting: true,
    });

    const check = PilotAccessControlService.checkAccess({
      user: pilotStudent,
      className: 'Class 4',
      subject: 'Mathematics',
      textbookId: allowedMathTextbookId,
    });

    assert.strictEqual(check.allowed, true);
    assert.strictEqual(check.reason, 'ALLOWED');
    assert.strictEqual(check.pilotId, 'pilot_math4_2026');
  });

  it('blocks Grade 5 students even within Mathematics', () => {
    PilotAccessControlService.setConfigForTest({
      ...PILOT_CONFIG,
      overrideRagEnabledForTesting: true,
    });

    const check = PilotAccessControlService.checkAccess({
      user: pilotStudent,
      className: 'Class 5',
      subject: 'Mathematics',
      textbookId: allowedMathTextbookId,
    });

    assert.strictEqual(check.allowed, false);
    assert.strictEqual(check.reason, 'UNAUTHORIZED_GRADE');
    assert.ok(check.message.includes('outside the authorized pilot scope'));
  });

  it('blocks non-mathematics subjects for Class 4', () => {
    PilotAccessControlService.setConfigForTest({
      ...PILOT_CONFIG,
      overrideRagEnabledForTesting: true,
    });

    const check = PilotAccessControlService.checkAccess({
      user: pilotStudent,
      className: 'Class 4',
      subject: 'Science',
      textbookId: allowedMathTextbookId,
    });

    assert.strictEqual(check.allowed, false);
    assert.strictEqual(check.reason, 'UNAUTHORIZED_SUBJECT');
  });

  it('blocks unauthorized textbooks outside Class 4 Mathematics pilot', () => {
    PilotAccessControlService.setConfigForTest({
      ...PILOT_CONFIG,
      overrideRagEnabledForTesting: true,
    });

    // EVS textbook ID
    const evsTextbookId = 'cmwwe9l0h00015yd80c4w7qei';

    const check = PilotAccessControlService.checkAccess({
      user: pilotStudent,
      className: 'Class 4',
      subject: 'Mathematics',
      textbookId: evsTextbookId,
    });

    assert.strictEqual(check.allowed, false);
    assert.strictEqual(check.reason, 'UNAUTHORIZED_TEXTBOOK');
  });

  it('enforces specific student username allowlist when specified', () => {
    PilotAccessControlService.setConfigForTest({
      ...PILOT_CONFIG,
      overrideRagEnabledForTesting: true,
      pilotCohort: {
        ...PILOT_CONFIG.pilotCohort,
        allowedStudentUsernames: ['authorized.student@school.edu'],
      },
    });

    const blockedCheck = PilotAccessControlService.checkAccess({
      user: pilotStudent, // username is student.math4@school.edu
      className: 'Class 4',
      subject: 'Mathematics',
      textbookId: allowedMathTextbookId,
    });

    assert.strictEqual(blockedCheck.allowed, false);
    assert.strictEqual(blockedCheck.reason, 'UNAUTHORIZED_STUDENT');

    const authorizedUser: AuthPayload = {
      userId: 'usr-student-authorized',
      role: 'student',
      usernameOrEmail: 'authorized.student@school.edu',
      classId: 'cls_class4_math_pilot',
    };

    const allowedCheck = PilotAccessControlService.checkAccess({
      user: authorizedUser,
      className: 'Class 4',
      subject: 'Mathematics',
      textbookId: allowedMathTextbookId,
    });

    assert.strictEqual(allowedCheck.allowed, true);
    assert.strictEqual(allowedCheck.reason, 'ALLOWED');
  });

  it('immediately blocks requests when emergency kill-switch is engaged', () => {
    PilotAccessControlService.setConfigForTest({
      ...PILOT_CONFIG,
      overrideRagEnabledForTesting: true,
      emergencyKillSwitch: true,
    });

    const check = PilotAccessControlService.checkAccess({
      user: pilotTeacher,
      className: 'Class 4',
      subject: 'Mathematics',
      textbookId: allowedMathTextbookId,
    });

    assert.strictEqual(check.allowed, false);
    assert.strictEqual(check.reason, 'EMERGENCY_KILL_SWITCH_ACTIVE');
    assert.ok(check.message.includes('emergency administrator kill-switch'));
  });

  it('immediately blocks requests when cohort is disabled', () => {
    PilotAccessControlService.setConfigForTest({
      ...PILOT_CONFIG,
      overrideRagEnabledForTesting: true,
      pilotCohort: {
        ...PILOT_CONFIG.pilotCohort,
        enabled: false,
      },
    });

    const check = PilotAccessControlService.checkAccess({
      user: pilotStudent,
      className: 'Class 4',
      subject: 'Mathematics',
      textbookId: allowedMathTextbookId,
    });

    assert.strictEqual(check.allowed, false);
    assert.strictEqual(check.reason, 'PILOT_COHORT_DISABLED');
  });

  it('guarantees teacher review requirement is enabled by default in pilot configuration', () => {
    assert.strictEqual(PILOT_CONFIG.enforceTeacherReview, true);
  });
});
