/**
 * VarchLearn Role-Based Access Control (RBAC) & Teacher Authorization Service (Phase 7C)
 * Implements fine-grained server-side authorization separating:
 * 1. School Administrator (global oversight, provisioning, system controls)
 * 2. Teacher (strictly scoped to assigned class groups and subjects)
 * 3. Student (strictly isolated to own profile, enrolled class section, and approved content)
 *
 * STRICT SAFETY INVARIANT: Every authorization check is enforced server-side.
 * Client request bodies can NEVER spoof classId, teacherId, or role permissions.
 */

import crypto from 'crypto';
import { prisma } from '../../config/prisma';

export type UserRole = 'admin' | 'teacher' | 'student';

export interface UserAuthContext {
  userId: string;
  role: UserRole;
  usernameOrEmail: string;
  classId?: string; // Populated strictly from verified server authentication
  staffNumber?: string;
}

export interface TeacherClassAssignment {
  id: string;
  teacherId: string;
  classGroupId: string;
  subject: string;
  academicYear: string;
  status: 'Active' | 'Inactive';
  assignedAt: Date;
}

export interface ActivityAccessContext {
  id: string;
  classGroupId?: string;
  subject?: string;
  createdForStudentId?: string;
  createdById?: string; // Tracks the user who generated or submitted the activity
  approvalStatus: 'Approved' | 'Pending_Review' | 'Rejected' | 'Archived';
}

export interface AuthorizationResult {
  allowed: boolean;
  reason:
    | 'ALLOWED'
    | 'UNAUTHENTICATED'
    | 'UNAUTHORIZED_ROLE'
    | 'UNAUTHORIZED_CLASS'
    | 'UNAUTHORIZED_SUBJECT'
    | 'INACTIVE_ASSIGNMENT'
    | 'STUDENT_UNAPPROVED_CONTENT_BLOCKED'
    | 'CROSS_STUDENT_ACCESS_DENIED'
    | 'TEACHER_CROSS_CLASS_DENIED'
    | 'TEACHER_SELF_APPROVAL_DENIED';
  message: string;
}

export interface TestTeacherRecord {
  id: string;
  name: string;
  email: string;
  staffNumber: string;
  status: 'Active' | 'Inactive';
  passwordHash?: string;
}

export class RbacService {
  private static instance: RbacService | null = null;
  // Normalized relational assignment store (backed by Prisma TeacherClassSubjectAssignment in DB)
  private assignments: Map<string, TeacherClassAssignment> = new Map();
  private testTeachers: Map<string, TestTeacherRecord> = new Map();

  public static getInstance(): RbacService {
    if (!RbacService.instance) {
      RbacService.instance = new RbacService();
    }
    return RbacService.instance;
  }

  public registerTestTeacher(teacher: TestTeacherRecord): void {
    this.testTeachers.set(teacher.id, teacher);
  }

  public getTestTeacher(teacherId: string): TestTeacherRecord | undefined {
    return this.testTeachers.get(teacherId);
  }

  public findTestTeacherByEmail(email: string): TestTeacherRecord | undefined {
    const cleanEmail = email.trim().toLowerCase();
    for (const t of this.testTeachers.values()) {
      if (t.email.trim().toLowerCase() === cleanEmail) return t;
    }
    return undefined;
  }

  /**
   * Provisions or assigns a teacher to a specific class group and subject for an academic year.
   * Enforces uniqueness: @@unique([teacherId, classGroupId, subject, academicYear])
   */
  public assignTeacher(params: {
    teacherId: string;
    classGroupId: string;
    subject: string;
    academicYear?: string;
    status?: 'Active' | 'Inactive';
  }): TeacherClassAssignment {
    const academicYear = params.academicYear || '2026-2027';
    const status = params.status || 'Active';
    const cleanSubject = params.subject.trim().toLowerCase();

    // Check for existing assignment to prevent duplicates
    for (const [key, existing] of this.assignments.entries()) {
      if (
        existing.teacherId === params.teacherId &&
        existing.classGroupId === params.classGroupId &&
        existing.subject.trim().toLowerCase() === cleanSubject &&
        existing.academicYear === academicYear
      ) {
        // Update status if exists
        existing.status = status;
        this.assignments.set(key, existing);
        return existing;
      }
    }

    const id = `asgn_${crypto.randomBytes(8).toString('hex')}`;
    const newAssignment: TeacherClassAssignment = {
      id,
      teacherId: params.teacherId,
      classGroupId: params.classGroupId,
      subject: params.subject,
      academicYear,
      status,
      assignedAt: new Date(),
    };

    this.assignments.set(id, newAssignment);
    return newAssignment;
  }

  /**
   * Retrieves all active assignments for a teacher.
   */
  public getTeacherAssignments(teacherId: string): TeacherClassAssignment[] {
    return Array.from(this.assignments.values()).filter(
      (a) => a.teacherId === teacherId && a.status === 'Active'
    );
  }

  /**
   * Validates whether a teacher is authorized for a specific class group and subject.
   */
  public isTeacherAuthorized(
    teacherId: string,
    classGroupId: string,
    subject?: string
  ): boolean {
    const activeAssignments = this.getTeacherAssignments(teacherId);
    return activeAssignments.some((a) => {
      const classMatch = a.classGroupId === classGroupId;
      if (!classMatch) return false;
      if (subject) {
        return a.subject.trim().toLowerCase() === subject.trim().toLowerCase();
      }
      return true;
    });
  }

  /**
   * Evaluates whether a user can review or approve an activity.
   * - School Admin: School-wide approval authority.
   * - Teacher: Allowed ONLY if holding an active assignment for (activity.classGroupId, activity.subject).
   * - Student: Strictly Forbidden (403).
   */
  public canReviewOrApproveActivity(
    user: UserAuthContext | undefined,
    activity: ActivityAccessContext
  ): AuthorizationResult {
    if (!user) {
      return {
        allowed: false,
        reason: 'UNAUTHENTICATED',
        message: 'Authentication required for activity review.',
      };
    }

    // Students can NEVER review or approve activities
    if (user.role === 'student') {
      return {
        allowed: false,
        reason: 'UNAUTHORIZED_ROLE',
        message: 'Students are not authorized to review or approve learning activities.',
      };
    }

    // School Administrators have school-wide approval authority
    if (user.role === 'admin') {
      return {
        allowed: true,
        reason: 'ALLOWED',
        message: 'Administrator authorized for school-wide activity governance.',
      };
    }

    // Teachers must be assigned to the class group
    if (user.role === 'teacher') {
      // Track B: Self-Approval Denial Policy
      // Segregation of duties: Deny self-approval unless an explicitly approved school policy permits it.
      if (activity.createdById && activity.createdById === user.userId) {
        return {
          allowed: false,
          reason: 'TEACHER_SELF_APPROVAL_DENIED',
          message: 'Segregation of duties violation: Teachers are not permitted to approve activities they generated themselves.',
        };
      }

      if (!activity.classGroupId) {
        return {
          allowed: false,
          reason: 'TEACHER_CROSS_CLASS_DENIED',
          message: 'Activity is not associated with an authorized class group.',
        };
      }

      const activeAssignments = this.getTeacherAssignments(user.userId);
      const hasClassAssignment = activeAssignments.some(
        (a) => a.classGroupId === activity.classGroupId
      );

      if (!hasClassAssignment) {
        return {
          allowed: false,
          reason: 'UNAUTHORIZED_CLASS',
          message: `Teacher is not assigned to class group "${activity.classGroupId}".`,
        };
      }

      if (activity.subject) {
        const hasSubjectAssignment = activeAssignments.some(
          (a) =>
            a.classGroupId === activity.classGroupId &&
            a.subject.trim().toLowerCase() === activity.subject!.trim().toLowerCase()
        );
        if (!hasSubjectAssignment) {
          return {
            allowed: false,
            reason: 'UNAUTHORIZED_SUBJECT',
            message: `Teacher is assigned to class "${activity.classGroupId}", but not for subject "${activity.subject}".`,
          };
        }
      }

      return {
        allowed: true,
        reason: 'ALLOWED',
        message: 'Teacher authorized for assigned class group and subject.',
      };
    }

    return {
      allowed: false,
      reason: 'UNAUTHORIZED_ROLE',
      message: 'Unknown role or insufficient privileges.',
    };
  }

  /**
   * Asynchronously retrieves active teacher assignments from PostgreSQL via Prisma,
   * falling back to in-memory store in testing or before database migration is applied.
   */
  public async getTeacherAssignmentsAsync(teacherId: string): Promise<TeacherClassAssignment[]> {
    try {
      const dbAssignments = await (prisma as any).teacherClassSubjectAssignment.findMany({
        where: { teacherId, status: 'Active' },
      });
      if (dbAssignments && dbAssignments.length > 0) {
        return dbAssignments.map((a: any) => ({
          id: a.id,
          teacherId: a.teacherId,
          classGroupId: a.classGroupId,
          subject: a.subject,
          academicYear: a.academicYear,
          status: a.status,
          assignedAt: a.createdAt,
        }));
      }
    } catch {
      // Database table not yet migrated or query failed; fall through to in-memory assignments
    }
    return this.getTeacherAssignments(teacherId);
  }

  /**
   * Asynchronously evaluates activity approval authorization, verifying persistent DB assignments.
   */
  public async canReviewOrApproveActivityAsync(
    user: UserAuthContext | undefined,
    activity: ActivityAccessContext
  ): Promise<AuthorizationResult> {
    if (!user) {
      return {
        allowed: false,
        reason: 'UNAUTHENTICATED',
        message: 'Authentication required for activity review.',
      };
    }

    if (user.role === 'student') {
      return {
        allowed: false,
        reason: 'UNAUTHORIZED_ROLE',
        message: 'Students are not authorized to review or approve learning activities.',
      };
    }

    if (user.role === 'admin') {
      return {
        allowed: true,
        reason: 'ALLOWED',
        message: 'Administrator authorized for school-wide activity governance.',
      };
    }

    if (user.role === 'teacher') {
      // Self-approval policy check
      if (activity.createdById && activity.createdById === user.userId) {
        return {
          allowed: false,
          reason: 'TEACHER_SELF_APPROVAL_DENIED',
          message: 'Segregation of duties violation: Teachers are not permitted to approve activities they generated themselves.',
        };
      }

      if (!activity.classGroupId) {
        return {
          allowed: false,
          reason: 'TEACHER_CROSS_CLASS_DENIED',
          message: 'Activity is not associated with an authorized class group.',
        };
      }

      const activeAssignments = await this.getTeacherAssignmentsAsync(user.userId);
      const hasClassAssignment = activeAssignments.some(
        (a) => a.classGroupId === activity.classGroupId
      );

      if (!hasClassAssignment) {
        return {
          allowed: false,
          reason: 'UNAUTHORIZED_CLASS',
          message: `Teacher is not assigned to class group "${activity.classGroupId}".`,
        };
      }

      if (activity.subject) {
        const hasSubjectAssignment = activeAssignments.some(
          (a) =>
            a.classGroupId === activity.classGroupId &&
            a.subject.trim().toLowerCase() === activity.subject!.trim().toLowerCase()
        );
        if (!hasSubjectAssignment) {
          return {
            allowed: false,
            reason: 'UNAUTHORIZED_SUBJECT',
            message: `Teacher is assigned to class "${activity.classGroupId}", but not for subject "${activity.subject}".`,
          };
        }
      }

      return {
        allowed: true,
        reason: 'ALLOWED',
        message: 'Teacher authorized for assigned class group and subject.',
      };
    }

    return {
      allowed: false,
      reason: 'UNAUTHORIZED_ROLE',
      message: 'Unknown role or insufficient privileges.',
    };
  }

  /**
   * Evaluates whether a student can access a generated activity.
   * STRICT SAFETY RULE: Students can ONLY consume activities marked 'Approved'
   * belonging to their own enrolled class or created for them.
   */
  public canStudentAccessActivity(
    student: UserAuthContext | undefined,
    activity: ActivityAccessContext
  ): AuthorizationResult {
    if (!student || student.role !== 'student') {
      return {
        allowed: false,
        reason: 'UNAUTHENTICATED',
        message: 'Student authentication required.',
      };
    }

    // 1. Mandatory Approval Check: Pending or Rejected activities are NEVER exposed to students
    if (activity.approvalStatus !== 'Approved') {
      return {
        allowed: false,
        reason: 'STUDENT_UNAPPROVED_CONTENT_BLOCKED',
        message: `Content is in "${activity.approvalStatus}" state and is awaiting teacher review. Unapproved activities cannot be viewed by students.`,
      };
    }

    // 2. Cross-Student Personalization Check
    if (activity.createdForStudentId && activity.createdForStudentId !== student.userId) {
      return {
        allowed: false,
        reason: 'CROSS_STUDENT_ACCESS_DENIED',
        message: 'Students cannot access personalized learning activities created for another student.',
      };
    }

    // 3. Class Group Scoping Check
    if (activity.classGroupId && student.classId && activity.classGroupId !== student.classId) {
      return {
        allowed: false,
        reason: 'UNAUTHORIZED_CLASS',
        message: `Student enrolled in class "${student.classId}" cannot access activities assigned to class "${activity.classGroupId}".`,
      };
    }

    return {
      allowed: true,
      reason: 'ALLOWED',
      message: 'Student authorized to view approved curriculum activity.',
    };
  }

  /**
   * Evaluates whether a teacher can view a student's profile or progress.
   */
  public canTeacherViewStudent(teacherId: string, studentClassId: string): boolean {
    return this.isTeacherAuthorized(teacherId, studentClassId);
  }

  public clearAllAssignmentsForTest(): void {
    this.assignments.clear();
  }
}
