import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { RbacService, UserAuthContext, ActivityAccessContext } from '../src/services/auth/rbacService';
import { PilotAccessControlService } from '../src/services/rag/pilotAccessControl.service';
import { PILOT_CONFIG } from '../src/config/pilotConfig';

describe('Phase 7C: Teacher Authorization, RBAC & Content Governance Test Suite', () => {
  let rbac: RbacService;

  beforeEach(() => {
    rbac = RbacService.getInstance();
    rbac.clearAllAssignmentsForTest();
  });

  // Setup mock identities
  const teacherA: UserAuthContext = {
    userId: 'teacher-a-id',
    role: 'teacher',
    usernameOrEmail: 'teacher.a@varchlearn.org',
    staffNumber: 'STF-001',
  };

  const teacherB: UserAuthContext = {
    userId: 'teacher-b-id',
    role: 'teacher',
    usernameOrEmail: 'teacher.b@varchlearn.org',
    staffNumber: 'STF-002',
  };

  const adminUser: UserAuthContext = {
    userId: 'admin-coordinator-id',
    role: 'admin',
    usernameOrEmail: 'admin@varchlearn.org',
    staffNumber: 'ADM-001',
  };

  const studentAlice: UserAuthContext = {
    userId: 'student-alice-id',
    role: 'student',
    usernameOrEmail: 'alice',
    classId: 'cls-4a',
  };

  const studentBob: UserAuthContext = {
    userId: 'student-bob-id',
    role: 'student',
    usernameOrEmail: 'bob',
    classId: 'cls-4b',
  };

  // 1. Teacher A accessing Teacher B's class
  it("1. Teacher A accessing Teacher B's class: denies access when teacher is not assigned to the class group", () => {
    // Teacher A assigned to Class 4A Mathematics
    rbac.assignTeacher({ teacherId: teacherA.userId, classGroupId: 'cls-4a', subject: 'Mathematics' });
    // Teacher B assigned to Class 4B Mathematics
    rbac.assignTeacher({ teacherId: teacherB.userId, classGroupId: 'cls-4b', subject: 'Mathematics' });

    assert.equal(rbac.isTeacherAuthorized(teacherA.userId, 'cls-4a', 'Mathematics'), true);
    assert.equal(rbac.isTeacherAuthorized(teacherA.userId, 'cls-4b', 'Mathematics'), false);
    assert.equal(rbac.canTeacherViewStudent(teacherA.userId, 'cls-4b'), false);
  });

  // 2. Teacher A approving Teacher B's activity
  it("2. Teacher A approving Teacher B's activity: blocks approval of activities outside teacher's assigned class", () => {
    rbac.assignTeacher({ teacherId: teacherA.userId, classGroupId: 'cls-4a', subject: 'Mathematics' });
    rbac.assignTeacher({ teacherId: teacherB.userId, classGroupId: 'cls-4b', subject: 'Mathematics' });

    const activityClassB: ActivityAccessContext = {
      id: 'act-4b-fractions',
      classGroupId: 'cls-4b',
      subject: 'Mathematics',
      approvalStatus: 'Pending_Review',
    };

    // Teacher A tries to approve Class 4B activity -> Denied
    const resTeacherA = rbac.canReviewOrApproveActivity(teacherA, activityClassB);
    assert.equal(resTeacherA.allowed, false);
    assert.equal(resTeacherA.reason, 'UNAUTHORIZED_CLASS');

    // Teacher B tries to approve Class 4B activity -> Allowed
    const resTeacherB = rbac.canReviewOrApproveActivity(teacherB, activityClassB);
    assert.equal(resTeacherB.allowed, true);
    assert.equal(resTeacherB.reason, 'ALLOWED');
  });

  // 3. Teacher accessing an unassigned subject
  it('3. Teacher accessing an unassigned subject: blocks approval if teacher is assigned to class but for a different subject', () => {
    // Teacher A is assigned to Class 4A Mathematics ONLY (not Science)
    rbac.assignTeacher({ teacherId: teacherA.userId, classGroupId: 'cls-4a', subject: 'Mathematics' });

    const scienceActivity: ActivityAccessContext = {
      id: 'act-4a-science',
      classGroupId: 'cls-4a',
      subject: 'Science',
      approvalStatus: 'Pending_Review',
    };

    const check = rbac.canReviewOrApproveActivity(teacherA, scienceActivity);
    assert.equal(check.allowed, false);
    assert.equal(check.reason, 'UNAUTHORIZED_SUBJECT');
    assert.ok(check.message.includes('not for subject "Science"'));
  });

  // 4. Student accessing another student's activity
  it("4. Student accessing another student's activity: strictly denies cross-student access to personalized activities", () => {
    const activityPersonalizedForAlice: ActivityAccessContext = {
      id: 'act-alice-001',
      classGroupId: 'cls-4a',
      createdForStudentId: studentAlice.userId,
      approvalStatus: 'Approved',
    };

    // Alice accesses her own activity -> Allowed
    const resAlice = rbac.canStudentAccessActivity(studentAlice, activityPersonalizedForAlice);
    assert.equal(resAlice.allowed, true);

    // Bob tries to access Alice's activity -> Denied
    const resBob = rbac.canStudentAccessActivity(studentBob, activityPersonalizedForAlice);
    assert.equal(resBob.allowed, false);
    assert.equal(resBob.reason, 'CROSS_STUDENT_ACCESS_DENIED');
  });

  // 5. Student attempting to access pending content
  it('5. Student attempting to access pending content: strictly blocks unapproved activities (Pending_Review)', () => {
    const pendingActivity: ActivityAccessContext = {
      id: 'act-pending-001',
      classGroupId: 'cls-4a',
      createdForStudentId: studentAlice.userId,
      approvalStatus: 'Pending_Review',
    };

    const res = rbac.canStudentAccessActivity(studentAlice, pendingActivity);
    assert.equal(res.allowed, false);
    assert.equal(res.reason, 'STUDENT_UNAPPROVED_CONTENT_BLOCKED');
    assert.ok(res.message.includes('Pending_Review'));
  });

  // 6. Student attempting to access rejected content
  it('6. Student attempting to access rejected content: strictly blocks activities marked Rejected or Archived', () => {
    const rejectedActivity: ActivityAccessContext = {
      id: 'act-rejected-001',
      classGroupId: 'cls-4a',
      createdForStudentId: studentAlice.userId,
      approvalStatus: 'Rejected',
    };

    const res = rbac.canStudentAccessActivity(studentAlice, rejectedActivity);
    assert.equal(res.allowed, false);
    assert.equal(res.reason, 'STUDENT_UNAPPROVED_CONTENT_BLOCKED');
    assert.ok(res.message.includes('Rejected'));
  });

  // 7. JWT class ID tampering
  it('7. JWT class ID tampering: fail-closed validation blocks student if classId claim is invalid or tampered', () => {
    PilotAccessControlService.setConfigForTest({ ...PILOT_CONFIG, overrideRagEnabledForTesting: true });

    const tamperedStudent: UserAuthContext = {
      userId: 'student-tampered',
      role: 'student',
      usernameOrEmail: 'tampered',
      classId: 'cls-unauthorized-section',
    };

    const check = PilotAccessControlService.checkAccess({
      user: tamperedStudent as any,
      className: 'Class 4',
      subject: 'Mathematics',
      textbookId: 'cmwwaq89n0001ovn3goxjvspb',
    });

    PilotAccessControlService.resetConfig();
    assert.equal(check.allowed, false);
    assert.equal(check.reason, 'UNAUTHORIZED_CLASS_GROUP');
  });

  // 8. Request-body identity spoofing
  it('8. Request-body identity spoofing: ignores client request-body classId; strictly checks server-side JWT classId', () => {
    PilotAccessControlService.setConfigForTest({ ...PILOT_CONFIG, overrideRagEnabledForTesting: true });

    // Student Alice is enrolled in 'cls-4a' (not authorized pilot)
    // Client tries to spoof 'cls_class4_math_pilot' in the request payload
    const check = PilotAccessControlService.checkAccess({
      user: studentAlice as any, // classId is 'cls-4a'
      className: 'Class 4',
      subject: 'Mathematics',
      classGroupId: 'cls_class4_math_pilot', // Spoofed client body attempt
      textbookId: 'cmwwaq89n0001ovn3goxjvspb',
    });

    PilotAccessControlService.resetConfig();
    // Server-side check reads user.classId ('cls-4a'), rejecting the spoofed body
    assert.equal(check.allowed, false);
    assert.equal(check.reason, 'UNAUTHORIZED_CLASS_GROUP');
  });

  // 9. Unauthorized administrative endpoints
  it('9. Unauthorized administrative endpoints: blocks students and unassigned teachers from administrative governance', () => {
    const activity: ActivityAccessContext = {
      id: 'act-admin-only',
      classGroupId: 'cls-4a',
      subject: 'Mathematics',
      approvalStatus: 'Pending_Review',
    };

    // Student attempting admin review -> 403 UNAUTHORIZED_ROLE
    const resStudent = rbac.canReviewOrApproveActivity(studentAlice, activity);
    assert.equal(resStudent.allowed, false);
    assert.equal(resStudent.reason, 'UNAUTHORIZED_ROLE');

    // Admin performing review -> Allowed school-wide
    const resAdmin = rbac.canReviewOrApproveActivity(adminUser, activity);
    assert.equal(resAdmin.allowed, true);
    assert.equal(resAdmin.reason, 'ALLOWED');
  });

  // 10. Inactive teacher assignments
  it('10. Inactive teacher assignments: denies access when assignment status is set to Inactive', () => {
    // Teacher A assigned but assignment is Inactive (e.g. on leave or semester ended)
    rbac.assignTeacher({
      teacherId: teacherA.userId,
      classGroupId: 'cls-4a',
      subject: 'Mathematics',
      status: 'Inactive',
    });

    const activity: ActivityAccessContext = {
      id: 'act-inactive-check',
      classGroupId: 'cls-4a',
      subject: 'Mathematics',
      approvalStatus: 'Pending_Review',
    };

    const check = rbac.canReviewOrApproveActivity(teacherA, activity);
    assert.equal(check.allowed, false);
    assert.equal(check.reason, 'UNAUTHORIZED_CLASS');
  });

  // 11. Expired or invalid authentication
  it('11. Expired or invalid authentication: unauthenticated requests fail closed immediately', () => {
    const activity: ActivityAccessContext = {
      id: 'act-unauth',
      classGroupId: 'cls-4a',
      approvalStatus: 'Approved',
    };

    const reviewCheck = rbac.canReviewOrApproveActivity(undefined, activity);
    assert.equal(reviewCheck.allowed, false);
    assert.equal(reviewCheck.reason, 'UNAUTHENTICATED');

    const studentCheck = rbac.canStudentAccessActivity(undefined, activity);
    assert.equal(studentCheck.allowed, false);
    assert.equal(studentCheck.reason, 'UNAUTHENTICATED');
  });

  // 12. Cross-class activity filtering
  it('12. Cross-class activity filtering: students can only access activities assigned to their enrolled class group', () => {
    const classAActivity: ActivityAccessContext = {
      id: 'act-class-a-general',
      classGroupId: 'cls-4a',
      approvalStatus: 'Approved',
    };

    // Alice in Class 4A -> Allowed
    assert.equal(rbac.canStudentAccessActivity(studentAlice, classAActivity).allowed, true);

    // Bob in Class 4B -> Denied
    const resBob = rbac.canStudentAccessActivity(studentBob, classAActivity);
    assert.equal(resBob.allowed, false);
    assert.equal(resBob.reason, 'UNAUTHORIZED_CLASS');
  });
});
