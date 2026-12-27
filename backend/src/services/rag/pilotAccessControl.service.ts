/**
 * Pilot Access Control Service
 * Enforces server-side authorization and cohort allowlists for the controlled
 * RAG pilot deployment. Guarantees non-pilot requests never invoke RAG.
 */

import { ENV } from '../../config/env';
import { PILOT_CONFIG, GlobalPilotSettings } from '../../config/pilotConfig';
import { RedisService } from '../infrastructure/redis.service';
import { AuthPayload } from '../../types/auth';

export type PilotAccessDecisionReason =
  | 'ALLOWED'
  | 'RAG_GLOBAL_DISABLED'
  | 'EMERGENCY_KILL_SWITCH_ACTIVE'
  | 'PILOT_COHORT_DISABLED'
  | 'UNAUTHENTICATED'
  | 'UNAUTHORIZED_ROLE'
  | 'UNAUTHORIZED_GRADE'
  | 'UNAUTHORIZED_SUBJECT'
  | 'UNAUTHORIZED_TEXTBOOK'
  | 'UNAUTHORIZED_STUDENT'
  | 'NO_ACTIVE_COHORT_ENROLLMENT'
  | 'UNAUTHORIZED_CLASS_GROUP'
  | 'STUDENT_DAILY_QUOTA_EXCEEDED';

export interface PilotAccessCheckInput {
  user?: AuthPayload;
  className: string;
  subject: string;
  textbookId?: string;
  classGroupId?: string;
  isEvaluationSession?: boolean;
}

export interface PilotAccessDecision {
  allowed: boolean;
  reason: PilotAccessDecisionReason;
  message: string;
  pilotId?: string;
}

export class PilotAccessControlService {
  private static config: GlobalPilotSettings = PILOT_CONFIG;
  private static studentDailyUsage = new Map<string, { count: number; dateStr: string }>();

  /**
   * For testing only: overrides pilot configuration in memory.
   */
  public static setConfigForTest(customConfig: GlobalPilotSettings): void {
    this.config = customConfig;
  }

  /**
   * Restores default pilot configuration.
   */
  public static resetConfig(): void {
    this.config = PILOT_CONFIG;
  }

  public static resetConfigForTest(): void {
    this.resetConfig();
  }

  /**
   * Instant emergency kill-switch setter (in-memory circuit breaker).
   */
  public static setEmergencyKillSwitch(enabled: boolean): void {
    this.config.emergencyKillSwitch = enabled;
  }

  /**
   * Query student's daily RAG requests usage.
   */
  public static getDailyUsage(studentId: string): number {
    const today = new Date().toISOString().slice(0, 10);
    const record = this.studentDailyUsage.get(studentId);
    return record && record.dateStr === today ? record.count : 0;
  }

  /**
   * Records an authorized student request against the daily quota.
   */
  public static recordStudentRequest(studentId: string): void {
    const today = new Date().toISOString().slice(0, 10);
    const record = this.studentDailyUsage.get(studentId);
    if (!record || record.dateStr !== today) {
      this.studentDailyUsage.set(studentId, { count: 1, dateStr: today });
    } else {
      record.count += 1;
    }
  }

  /**
   * Clears daily rate-limiting usage for tests.
   */
  public static resetUsageForTest(): void {
    this.studentDailyUsage.clear();
  }

  /**
   * Safe audit logger that records access attempts without exposing student PII or passwords.
   */
  private static logAccessAudit(event: {
    decision: PilotAccessDecisionReason;
    allowed: boolean;
    role?: string;
    grade: string;
    subject: string;
    textbookId?: string;
  }): void {
    if (!this.config.pilotCohort.auditLoggingEnabled) return;
    const summary = `Decision: ${event.decision} | Allowed: ${event.allowed} | Role: ${event.role || 'anonymous'} | Grade: ${event.grade} | Subject: ${event.subject} | Textbook: ${event.textbookId || 'none'}`;
    if (!event.allowed && event.decision !== 'RAG_GLOBAL_DISABLED') {
      console.warn(`[Pilot Access Audit] Blocked: ${summary}`);
    }
  }

  /**
   * Core authorization check for controlled RAG requests.
   * Strictly evaluates global flag, emergency switches, grade/subject boundaries, and allowlists.
   */
  public static checkAccess(input: PilotAccessCheckInput): PilotAccessDecision {
    const { user, className, subject, textbookId, isEvaluationSession } = input;
    const cohort = this.config.pilotCohort;

    const redisService = RedisService.getInstance();
    const explicitKillSwitchActive =
      process.env.PILOT_EMERGENCY_KILL_SWITCH === 'true' ||
      this.config.emergencyKillSwitch ||
      (redisService.isConnected() && redisService.isEmergencyKillSwitchActive());

    // 1. Explicit Emergency Kill-Switch Check MUST take precedence even over admin evaluation sessions
    if (explicitKillSwitchActive) {
      this.logAccessAudit({ decision: 'EMERGENCY_KILL_SWITCH_ACTIVE', allowed: false, role: user?.role, grade: className, subject, textbookId });
      return {
        allowed: false,
        reason: 'EMERGENCY_KILL_SWITCH_ACTIVE',
        message: 'RAG pilot generation is temporarily suspended via emergency administrator kill-switch.',
      };
    }

    // 2. Controlled Admin Evaluation Pathway (Phase 9A):
    // Authenticated administrators (verified server-side via JWT) performing controlled evaluation
    // sessions are authorized to test RAG retrieval and generation while global RAG_ENABLED remains false.
    if (isEvaluationSession && user?.role === 'admin') {
      this.logAccessAudit({ decision: 'ALLOWED', allowed: true, role: 'admin', grade: className, subject, textbookId });
      return {
        allowed: true,
        reason: 'ALLOWED',
        message: 'Controlled evaluation access authorized for verified administrator session.',
        pilotId: cohort.pilotId,
      };
    }

    // 3. Mandatory Global Feature Flag Check
    const ragEnabled = this.config.overrideRagEnabledForTesting || ENV.ragEnabled;
    if (!ragEnabled) {
      this.logAccessAudit({ decision: 'RAG_GLOBAL_DISABLED', allowed: false, role: user?.role, grade: className, subject, textbookId });
      return {
        allowed: false,
        reason: 'RAG_GLOBAL_DISABLED',
        message: 'RAG integration is currently disabled globally (RAG_ENABLED=false). Production requests follow existing non-RAG generation workflows.',
      };
    }

    // 4. Fail-Closed Distributed Redis Kill-Switch Check for Production / Pilot Traffic
    if (redisService.isEmergencyKillSwitchActive()) {
      this.logAccessAudit({ decision: 'EMERGENCY_KILL_SWITCH_ACTIVE', allowed: false, role: user?.role, grade: className, subject, textbookId });
      return {
        allowed: false,
        reason: 'EMERGENCY_KILL_SWITCH_ACTIVE',
        message: 'RAG pilot generation is temporarily suspended via emergency administrator kill-switch.',
      };
    }

    // 5. Cohort Specific Activation Flag
    if (!cohort.enabled) {
      this.logAccessAudit({ decision: 'PILOT_COHORT_DISABLED', allowed: false, role: user?.role, grade: className, subject, textbookId });
      return {
        allowed: false,
        reason: 'PILOT_COHORT_DISABLED',
        message: `Pilot cohort "${cohort.name}" is currently deactivated.`,
      };
    }

    // 4. Authentication Check
    if (!user) {
      this.logAccessAudit({ decision: 'UNAUTHENTICATED', allowed: false, grade: className, subject, textbookId });
      return {
        allowed: false,
        reason: 'UNAUTHENTICATED',
        message: 'Authentication is required to access pilot RAG generation.',
      };
    }

    // 5. Grade Boundary Enforcement
    const gradeClean = className.trim().toLowerCase();
    const gradeMatched = cohort.allowedGrades.some((g) => g.trim().toLowerCase() === gradeClean || gradeClean.includes(g.trim().toLowerCase()));
    if (!gradeMatched) {
      this.logAccessAudit({ decision: 'UNAUTHORIZED_GRADE', allowed: false, role: user.role, grade: className, subject, textbookId });
      return {
        allowed: false,
        reason: 'UNAUTHORIZED_GRADE',
        message: `Grade "${className}" is outside the authorized pilot scope (${cohort.allowedGrades.join(', ')}).`,
      };
    }

    // 6. Subject Boundary Enforcement
    const subjectClean = subject.trim().toLowerCase();
    const subjectMatched = cohort.allowedSubjects.some((s) => s.trim().toLowerCase() === subjectClean || subjectClean.includes(s.trim().toLowerCase()));
    if (!subjectMatched) {
      this.logAccessAudit({ decision: 'UNAUTHORIZED_SUBJECT', allowed: false, role: user.role, grade: className, subject, textbookId });
      return {
        allowed: false,
        reason: 'UNAUTHORIZED_SUBJECT',
        message: `Subject "${subject}" is outside the authorized pilot scope (${cohort.allowedSubjects.join(', ')}).`,
      };
    }

    // 7. Textbook Boundary Enforcement
    if (textbookId && cohort.allowedTextbookIds.length > 0) {
      const tbMatched = cohort.allowedTextbookIds.includes(textbookId);
      if (!tbMatched) {
        this.logAccessAudit({ decision: 'UNAUTHORIZED_TEXTBOOK', allowed: false, role: user.role, grade: className, subject, textbookId });
        return {
          allowed: false,
          reason: 'UNAUTHORIZED_TEXTBOOK',
          message: `Textbook ID "${textbookId}" is not permitted in this controlled pilot. Only approved pilot textbooks may be queried.`,
        };
      }
    }

    // 8. Class Group & Cohort Enrollment Enforcement for Students (Fail-Closed)
    if (user.role === 'student') {
      const hasClassGroups = cohort.allowedClassGroupIds && cohort.allowedClassGroupIds.length > 0;
      const hasSpecificStudents = cohort.allowedStudentUsernames && cohort.allowedStudentUsernames.length > 0;

      // Fail-closed: If no class groups and no specific students are configured, deny access
      if (!hasClassGroups && !hasSpecificStudents) {
        this.logAccessAudit({ decision: 'NO_ACTIVE_COHORT_ENROLLMENT', allowed: false, role: user.role, grade: className, subject, textbookId });
        return {
          allowed: false,
          reason: 'NO_ACTIVE_COHORT_ENROLLMENT',
          message: 'No active student cohort or class section is configured for this pilot. Student access is denied until an enrolled section is designated.',
        };
      }

      // Check specific student allowlist first if configured
      if (hasSpecificStudents) {
        const studentMatched = cohort.allowedStudentUsernames!.includes(user.usernameOrEmail);
        if (!studentMatched) {
          this.logAccessAudit({ decision: 'UNAUTHORIZED_STUDENT', allowed: false, role: user.role, grade: className, subject, textbookId });
          return {
            allowed: false,
            reason: 'UNAUTHORIZED_STUDENT',
            message: `Student account "${user.usernameOrEmail}" is not in the active pilot cohort group.`,
          };
        }
      }

      // If class groups are configured, verify student's authenticated enrolled classId
      if (hasClassGroups) {
        const studentClass = user.classId; // Strictly enforce authenticated classId; ignore client-spoofed body
        const classMatched = !!studentClass && cohort.allowedClassGroupIds.includes(studentClass);
        if (!classMatched) {
          this.logAccessAudit({ decision: 'UNAUTHORIZED_CLASS_GROUP', allowed: false, role: user.role, grade: className, subject, textbookId });
          return {
            allowed: false,
            reason: 'UNAUTHORIZED_CLASS_GROUP',
            message: `Student enrolled class section (${studentClass || 'unassigned'}) is not in the authorized pilot cohort (${cohort.allowedClassGroupIds.join(', ')}).`,
          };
        }
      }

      // 9. Student Daily Request Quota Enforcement
      const maxDaily = cohort.maxDailyRequestsPerStudent ?? 30;
      const currentUsage = this.getDailyUsage(user.userId);
      if (currentUsage >= maxDaily) {
        this.logAccessAudit({ decision: 'STUDENT_DAILY_QUOTA_EXCEEDED', allowed: false, role: user.role, grade: className, subject, textbookId });
        return {
          allowed: false,
          reason: 'STUDENT_DAILY_QUOTA_EXCEEDED',
          message: `Daily pilot limit of ${maxDaily} requests reached for student account. Limit resets at 00:00 UTC.`,
        };
      }
    }

    // Authorized
    this.logAccessAudit({ decision: 'ALLOWED', allowed: true, role: user.role, grade: className, subject, textbookId });
    return {
      allowed: true,
      reason: 'ALLOWED',
      message: 'Access authorized for controlled pilot.',
      pilotId: cohort.pilotId,
    };
  }

  /**
   * Distributed asynchronous access check integrating Redis-backed atomic quota and Pub/Sub kill-switch.
   */
  public static async checkAccessAsync(input: PilotAccessCheckInput): Promise<PilotAccessDecision> {
    const syncResult = this.checkAccess(input);
    if (!syncResult.allowed) {
      return syncResult;
    }

    const { user, className, subject, textbookId } = input;
    if (user?.role === 'student') {
      const cohort = this.config.pilotCohort;
      const maxDaily = cohort.maxDailyRequestsPerStudent ?? 30;
      const rateLimitResult = await RedisService.getInstance().checkAndIncrementStudentQuota(
        user.userId,
        maxDaily
      );

      if (!rateLimitResult.allowed) {
        this.logAccessAudit({
          decision: 'STUDENT_DAILY_QUOTA_EXCEEDED',
          allowed: false,
          role: user.role,
          grade: className,
          subject,
          textbookId,
        });
        return {
          allowed: false,
          reason: 'STUDENT_DAILY_QUOTA_EXCEEDED',
          message: `Daily pilot limit of ${maxDaily} requests reached for student account. Limit resets at 00:00 UTC.`,
        };
      }
    }

    return syncResult;
  }
}
