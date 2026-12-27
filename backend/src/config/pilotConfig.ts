/**
 * Controlled Pilot Rollout Configuration
 * Defines explicit boundaries, allowlists, and emergency kill-switches
 * for the VarchLearn Controlled RAG Pilot (Phase 6D).
 */

export interface PilotCohortConfig {
  pilotId: string;
  name: string;
  description: string;
  enabled: boolean; // Per-pilot kill switch
  allowedGrades: string[];
  allowedSubjects: string[];
  allowedTextbookIds: string[];
  allowedClassGroupIds: string[];
  allowedStudentUsernames?: string[]; // Empty/undefined means all students in allowedClassGroupIds
  allowedTeacherRoles: string[];
  maxDailyRequestsPerStudent: number;
  auditLoggingEnabled: boolean;
}

export interface GlobalPilotSettings {
  emergencyKillSwitch: boolean; // Instant school-wide freeze
  enforceTeacherReview: boolean; // Mandates Pending_Review for student-facing items
  overrideRagEnabledForTesting?: boolean; // For automated unit tests only
  pilotCohort: PilotCohortConfig;
}

/**
 * Approved Phase 6D Controlled Pilot Scope:
 * - Grade: Class 4
 * - Subject: Mathematics
 * - Textbook: 4th English Maths Part 1 (cmwwaq89n0001ovn3goxjvspb)
 * - Restricts access to authorized Class 4 cohort only
 */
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
    allowedClassGroupIds: ['cls_class4_math_pilot', 'cls-4'], // Explicit Class 4 Mathematics pilot sections (fail-closed, aligned with seed 'cls-4')
    allowedTeacherRoles: ['admin', 'teacher'],
    maxDailyRequestsPerStudent: 30,
    auditLoggingEnabled: true,
  },
};
