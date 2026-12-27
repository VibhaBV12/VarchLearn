import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert';
import { PilotAccessControlService } from '../src/services/rag/pilotAccessControl.service';
import { PILOT_CONFIG } from '../src/config/pilotConfig';
import { AuthPayload } from '../src/types/auth';

describe('Phase 6E: Pilot Cohort & Fail-Closed Authorization Audit', () => {
  const allowedMathTextbookId = 'cmwwaq89n0001ovn3goxjvspb';
  const pilotClassGroupId = 'cls_class4_math_pilot';

  const authorizedStudent: AuthPayload = {
    userId: 'usr-student-4a',
    role: 'student',
    usernameOrEmail: 'student4a@school.edu',
    classId: pilotClassGroupId,
  };

  const studentOtherSection: AuthPayload = {
    userId: 'usr-student-4b',
    role: 'student',
    usernameOrEmail: 'student4b@school.edu',
    classId: 'cls_class4_unauthorized_section',
  };

  const studentGrade5: AuthPayload = {
    userId: 'usr-student-5a',
    role: 'student',
    usernameOrEmail: 'student5a@school.edu',
    classId: 'cls_class5_section_a',
  };

  const studentNoClass: AuthPayload = {
    userId: 'usr-student-unassigned',
    role: 'student',
    usernameOrEmail: 'unassigned@school.edu',
  };

  const authorizedTeacher: AuthPayload = {
    userId: 'usr-teacher-math',
    role: 'admin',
    usernameOrEmail: 'teacher.math@school.edu',
  };

  beforeEach(() => {
    PilotAccessControlService.resetConfig();
    PilotAccessControlService.setConfigForTest({
      ...PILOT_CONFIG,
      overrideRagEnabledForTesting: true,
      pilotCohort: {
        ...PILOT_CONFIG.pilotCohort,
        allowedClassGroupIds: [pilotClassGroupId],
      },
    });
  });

  afterEach(() => {
    PilotAccessControlService.resetConfig();
  });

  it('1. Authorizes Class 4 student enrolled in designated pilot class group', () => {
    const check = PilotAccessControlService.checkAccess({
      user: authorizedStudent,
      className: 'Class 4',
      subject: 'Mathematics',
      textbookId: allowedMathTextbookId,
    });

    assert.strictEqual(check.allowed, true);
    assert.strictEqual(check.reason, 'ALLOWED');
    assert.strictEqual(check.pilotId, 'pilot_math4_2026');
  });

  it('2. Denies Class 4 student enrolled in an unauthorized class group', () => {
    const check = PilotAccessControlService.checkAccess({
      user: studentOtherSection,
      className: 'Class 4',
      subject: 'Mathematics',
      textbookId: allowedMathTextbookId,
    });

    assert.strictEqual(check.allowed, false);
    assert.strictEqual(check.reason, 'UNAUTHORIZED_CLASS_GROUP');
    assert.ok(check.message.includes('not in the authorized pilot cohort'));
  });

  it('3. Denies Class 5 student regardless of subject', () => {
    const check = PilotAccessControlService.checkAccess({
      user: studentGrade5,
      className: 'Class 5',
      subject: 'Mathematics',
      textbookId: allowedMathTextbookId,
    });

    assert.strictEqual(check.allowed, false);
    assert.strictEqual(check.reason, 'UNAUTHORIZED_GRADE');
    assert.ok(check.message.includes('outside the authorized pilot scope'));
  });

  it('4. Denies student with no class assignment (fail-closed)', () => {
    const check = PilotAccessControlService.checkAccess({
      user: studentNoClass,
      className: 'Class 4',
      subject: 'Mathematics',
      textbookId: allowedMathTextbookId,
    });

    assert.strictEqual(check.allowed, false);
    assert.strictEqual(check.reason, 'UNAUTHORIZED_CLASS_GROUP');
    assert.ok(check.message.includes('unassigned'));
  });

  it('5. Prevents student client from spoofing classId via body if JWT classId is unauthorized', () => {
    // Malicious request passes classGroupId in body matching the pilot, but authenticated JWT is unauthorized section
    const check = PilotAccessControlService.checkAccess({
      user: studentOtherSection, // JWT classId is cls_class4_unauthorized_section
      className: 'Class 4',
      subject: 'Mathematics',
      textbookId: allowedMathTextbookId,
      classGroupId: pilotClassGroupId, // spoofed attempt in request
    });

    assert.strictEqual(check.allowed, false);
    assert.strictEqual(check.reason, 'UNAUTHORIZED_CLASS_GROUP');
  });

  it('6. Empty allowlist behavior: strictly fails closed when no class groups or students are configured', () => {
    // Misconfiguration scenario: administrator sets allowedClassGroupIds: [] and no student allowlist
    PilotAccessControlService.setConfigForTest({
      ...PILOT_CONFIG,
      overrideRagEnabledForTesting: true,
      pilotCohort: {
        ...PILOT_CONFIG.pilotCohort,
        allowedClassGroupIds: [],
        allowedStudentUsernames: [],
      },
    });

    const check = PilotAccessControlService.checkAccess({
      user: authorizedStudent,
      className: 'Class 4',
      subject: 'Mathematics',
      textbookId: allowedMathTextbookId,
    });

    assert.strictEqual(check.allowed, false);
    assert.strictEqual(check.reason, 'NO_ACTIVE_COHORT_ENROLLMENT');
    assert.ok(check.message.includes('No active student cohort'));
  });

  it('7. Authorizes teacher/admin for curriculum preparation and oversight', () => {
    const check = PilotAccessControlService.checkAccess({
      user: authorizedTeacher,
      className: 'Class 4',
      subject: 'Mathematics',
      textbookId: allowedMathTextbookId,
    });

    assert.strictEqual(check.allowed, true);
    assert.strictEqual(check.reason, 'ALLOWED');
  });

  it('8. Denies unauthorized textbook ID', () => {
    const check = PilotAccessControlService.checkAccess({
      user: authorizedStudent,
      className: 'Class 4',
      subject: 'Mathematics',
      textbookId: 'cmw-random-unauthorized-id',
    });

    assert.strictEqual(check.allowed, false);
    assert.strictEqual(check.reason, 'UNAUTHORIZED_TEXTBOOK');
  });

  it('9. Denies unauthorized subject', () => {
    const check = PilotAccessControlService.checkAccess({
      user: authorizedStudent,
      className: 'Class 4',
      subject: 'Social Studies',
      textbookId: allowedMathTextbookId,
    });

    assert.strictEqual(check.allowed, false);
    assert.strictEqual(check.reason, 'UNAUTHORIZED_SUBJECT');
  });

  it('10. Denies unauthenticated request with 401 UNAUTHENTICATED', () => {
    const check = PilotAccessControlService.checkAccess({
      user: undefined,
      className: 'Class 4',
      subject: 'Mathematics',
      textbookId: allowedMathTextbookId,
    });

    assert.strictEqual(check.allowed, false);
    assert.strictEqual(check.reason, 'UNAUTHENTICATED');
  });
});
