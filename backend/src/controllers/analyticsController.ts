import { Request, Response, NextFunction } from 'express';
import { prisma } from '../config/prisma';
import { SEED_ADMIN_SETTINGS } from '../../../shared/mock-data/seedData';
import { AppError } from '../middleware/errorHandler';
import { getOptionalParam } from '../utils/params';
import {
  aggregateDiagnosticReports,
  buildVarkDiagnosticReport,
} from '../services/analytics/varkDiagnostics.service';
import { ModalityKey, VarkDiagnosticReport } from '../../../shared/types';

function synthesizeReportFromScores(scores: {
  visual: number;
  auditory: number;
  readWrite: number;
  kinesthetic: number;
}, subject?: string): VarkDiagnosticReport {
  return buildVarkDiagnosticReport(
    [
      { modality: 'visual', correctCount: Math.round(scores.visual), wrongCount: Math.max(0, 100 - Math.round(scores.visual)), totalCount: 100, questionTelemetry: [] },
      { modality: 'auditory', correctCount: Math.round(scores.auditory), wrongCount: Math.max(0, 100 - Math.round(scores.auditory)), totalCount: 100, questionTelemetry: [] },
      { modality: 'read_write', correctCount: Math.round(scores.readWrite), wrongCount: Math.max(0, 100 - Math.round(scores.readWrite)), totalCount: 100, questionTelemetry: [] },
      { modality: 'kinesthetic', correctCount: Math.round(scores.kinesthetic), wrongCount: Math.max(0, 100 - Math.round(scores.kinesthetic)), totalCount: 100, questionTelemetry: [] },
    ],
    subject
  );
}

export const analyticsController = {
  async getDashboardStats(_req: Request, res: Response, next: NextFunction) {
    try {
      const [
        totalClasses,
        totalStudents,
        activeStudents,
        publishedAssessments,
        totalActivities,
        pendingAiActivities,
        snapshots,
        recentAssessments,
        recentSnapshots,
      ] = await Promise.all([
        prisma.classGroup.count(),
        prisma.student.count(),
        prisma.student.count({ where: { status: 'Active' } }),
        prisma.assessment.count({ where: { status: 'Published' } }),
        prisma.activity.count(),
        prisma.activity.count({ where: { approvalStatus: 'Pending_Review' } }),
        prisma.learningPreferenceSnapshot.findMany(),
        prisma.assessment.findMany({ orderBy: { createdAt: 'desc' }, take: 3, include: { classes: { include: { classGroup: true } } } }),
        prisma.learningPreferenceSnapshot.findMany({ orderBy: { recordedAt: 'desc' }, take: 3, include: { student: { include: { classGroup: true } } } }),
      ]);

      const avg = (vals: number[]) =>
        vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : 0;

      const recentActivity = [
        ...recentSnapshots.map((s) => ({
          title: `${s.student.name} (${s.student.classGroup?.name || 'Class'}) completed ${s.assessmentName}`,
          time: s.recordedAt.toISOString().slice(0, 10),
          tag: 'Quiz Result',
        })),
        ...recentAssessments.map((a) => ({
          title: `${a.name} (${a.status})`,
          time: a.createdAt.toISOString().slice(0, 10),
          tag: 'Learning Space',
        })),
      ].slice(0, 5);

      res.json({
        success: true,
        stats: {
          totalClasses,
          totalStudents,
          activeStudents,
          publishedAssessments,
          totalActivities,
          pendingAiActivities,
          modalityAverages: {
            visual: avg(snapshots.map((s) => s.visual)),
            auditory: avg(snapshots.map((s) => s.auditory)),
            read_write: avg(snapshots.map((s) => s.readWrite)),
            kinesthetic: avg(snapshots.map((s) => s.kinesthetic)),
          },
          recentActivity,
        },
      });
    } catch (err) {
      next(err);
    }
  },

  /**
   * Consolidated Multi-Level Overview & Insights API
   * Supports slicing by School, Standard/Grade (all sections combined), Class/Section, Subject, and Student.
   */
  async getInsights(req: Request, res: Response, next: NextFunction) {
    try {
      const gradeFilter = req.query.gradeLevel ? Number(req.query.gradeLevel) : undefined;
      const classIdFilter = req.query.classId ? String(req.query.classId) : undefined;
      const subjectFilter = req.query.subject ? String(req.query.subject).trim() : undefined;
      const studentIdFilter = req.query.studentId ? String(req.query.studentId) : undefined;

      const [classes, students, attempts] = await Promise.all([
        prisma.classGroup.findMany({ orderBy: [{ gradeLevel: 'asc' }, { section: 'asc' }] }),
        prisma.student.findMany({
          include: {
            classGroup: true,
            learningPreferences: { orderBy: { recordedAt: 'desc' } },
          },
          orderBy: { name: 'asc' },
        }),
        prisma.assessmentAttempt.findMany({
          where: { status: 'completed' },
          include: {
            student: { include: { classGroup: true } },
            assessment: { include: { activities: { include: { activity: true } } } },
            preferenceSnapshot: true,
          },
          orderBy: { completedAt: 'desc' },
        }),
      ]);

      // Extract enriched attempt records
      const enrichedAttempts = attempts.map((att) => {
        const meta = ((att.activityResults as any)?.__meta || {}) as {
          subject?: string;
          diagnostics?: VarkDiagnosticReport;
        };
        const subject = meta.subject || att.assessment.activities[0]?.activity.subject || 'General';
        const snap = att.preferenceSnapshot;
        const report: VarkDiagnosticReport =
          meta.diagnostics ||
          (snap
            ? synthesizeReportFromScores(
                { visual: snap.visual, auditory: snap.auditory, readWrite: snap.readWrite, kinesthetic: snap.kinesthetic },
                subject
              )
            : synthesizeReportFromScores({ visual: 0, auditory: 0, readWrite: 0, kinesthetic: 0 }, subject));

        return {
          attemptId: att.id,
          assessmentId: att.assessmentId,
          assessmentName: att.assessment.name,
          studentId: att.studentId,
          studentName: att.student.name,
          classId: att.student.classId,
          className: att.student.classGroup?.name || '',
          section: att.student.classGroup?.section || '',
          gradeLevel: att.student.classGroup?.gradeLevel || 0,
          subject,
          completedAt: (att.completedAt || att.updatedAt).toISOString().slice(0, 10),
          report,
        };
      });

      // Apply optional filters
      const filteredAttempts = enrichedAttempts.filter((a) => {
        if (gradeFilter && a.gradeLevel !== gradeFilter) return false;
        if (classIdFilter && a.classId !== classIdFilter) return false;
        if (subjectFilter && subjectFilter !== 'All' && a.subject.toLowerCase() !== subjectFilter.toLowerCase()) return false;
        if (studentIdFilter && a.studentId !== studentIdFilter) return false;
        return true;
      });

      const availableSubjects = Array.from(
        new Set(enrichedAttempts.map((a) => a.subject).filter(Boolean))
      ).sort();

      const overview = aggregateDiagnosticReports(filteredAttempts.map((a) => a.report));

      // Standard / Grade rollup (combining multiple sections of the same standard)
      const gradeMap = new Map<number, typeof enrichedAttempts>();
      for (const a of enrichedAttempts) {
        if (subjectFilter && subjectFilter !== 'All' && a.subject.toLowerCase() !== subjectFilter.toLowerCase()) continue;
        if (!gradeMap.has(a.gradeLevel)) gradeMap.set(a.gradeLevel, []);
        gradeMap.get(a.gradeLevel)!.push(a);
      }
      const byGrade = Array.from(gradeMap.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([gradeLevel, items]) => {
          const gradeClasses = classes.filter((c) => c.gradeLevel === gradeLevel);
          const studentCount = students.filter((s) => s.classGroup.gradeLevel === gradeLevel).length;
          return {
            gradeLevel,
            label: `Class ${gradeLevel} (Standard ${gradeLevel})`,
            sectionCount: gradeClasses.length,
            studentCount,
            completedCount: items.length,
            ...aggregateDiagnosticReports(items.map((i) => i.report)),
          };
        });

      // Class / Section breakdown
      const byClass = classes
        .filter((c) => (!gradeFilter ? true : c.gradeLevel === gradeFilter))
        .map((cls) => {
          const clsAttempts = enrichedAttempts.filter(
            (a) => a.classId === cls.id && (!subjectFilter || subjectFilter === 'All' || a.subject.toLowerCase() === subjectFilter.toLowerCase())
          );
          const clsStudents = students.filter((s) => s.classId === cls.id);
          return {
            classId: cls.id,
            className: cls.name,
            section: cls.section,
            gradeLevel: cls.gradeLevel,
            subjects: cls.subjects,
            studentCount: clsStudents.length,
            completedCount: clsAttempts.length,
            ...aggregateDiagnosticReports(clsAttempts.map((i) => i.report)),
          };
        });

      // Subject breakdown
      const bySubject = availableSubjects.map((subj) => {
        const subjAttempts = enrichedAttempts.filter(
          (a) =>
            a.subject === subj &&
            (!gradeFilter || a.gradeLevel === gradeFilter) &&
            (!classIdFilter || a.classId === classIdFilter)
        );
        return {
          subject: subj,
          completedCount: subjAttempts.length,
          ...aggregateDiagnosticReports(subjAttempts.map((i) => i.report)),
        };
      });

      // Student profile summaries
      const studentSummaries = students
        .filter((s) => {
          if (gradeFilter && s.classGroup.gradeLevel !== gradeFilter) return false;
          if (classIdFilter && s.classId !== classIdFilter) return false;
          if (studentIdFilter && s.id !== studentIdFilter) return false;
          return true;
        })
        .map((s) => {
          const stuAttempts = enrichedAttempts.filter(
            (a) =>
              a.studentId === s.id &&
              (!subjectFilter || subjectFilter === 'All' || a.subject.toLowerCase() === subjectFilter.toLowerCase())
          );
          const latest = stuAttempts[0] || null;
          return {
            id: s.id,
            name: s.name,
            username: s.username,
            classId: s.classId,
            className: s.classGroup.name,
            section: s.classGroup.section,
            gradeLevel: s.classGroup.gradeLevel,
            subjects: Array.from(new Set(stuAttempts.map((a) => a.subject))),
            attemptCount: stuAttempts.length,
            latestAssessmentName: latest?.assessmentName || null,
            latestSubject: latest?.subject || null,
            latestCompletedAt: latest?.completedAt || null,
            latestReport: latest?.report || null,
            history: stuAttempts.map((a) => ({
              assessmentId: a.assessmentId,
              assessmentName: a.assessmentName,
              subject: a.subject,
              completedAt: a.completedAt,
              scores: {
                visual: a.report.modalities.visual.scorePercent,
                auditory: a.report.modalities.auditory.scorePercent,
                read_write: a.report.modalities.read_write.scorePercent,
                kinesthetic: a.report.modalities.kinesthetic.scorePercent,
              } as Record<ModalityKey, number>,
            })),
          };
        });

      res.json({
        success: true,
        filters: {
          availableGrades: Array.from(new Set(classes.map((c) => c.gradeLevel))).sort((a, b) => a - b),
          availableClasses: classes.map((c) => ({ id: c.id, name: c.name, section: c.section, gradeLevel: c.gradeLevel })),
          availableSubjects,
        },
        overview,
        totalSubmissions: filteredAttempts.length,
        byGrade,
        byClass,
        bySubject,
        students: studentSummaries,
      });
    } catch (err) {
      next(err);
    }
  },

  async getStudentProgress(req: Request, res: Response, next: NextFunction) {
    try {
      const studentId = getOptionalParam(req.params.studentId) || req.user!.userId;
      if (req.user!.role === 'student' && studentId !== req.user!.userId) {
        throw new AppError('Forbidden.', 403);
      }

      const [snapshots, difficultyHistory, completedNodes] = await Promise.all([
        prisma.learningPreferenceSnapshot.findMany({
          where: { studentId },
          orderBy: { recordedAt: 'asc' },
        }),
        prisma.difficultyAdjustment.findMany({
          where: { studentId },
          orderBy: { adjustedAt: 'desc' },
        }),
        prisma.dailyAssignment.findMany({
          where: { studentId, status: 'completed' },
          include: { activity: true },
          orderBy: { completedAt: 'desc' },
        }),
      ]);

      res.json({
        success: true,
        assessmentSnapshots: snapshots,
        difficultyHistory,
        completedDailyActivities: completedNodes,
      });
    } catch (err) {
      next(err);
    }
  },

  async getStudentRewards(req: Request, res: Response, next: NextFunction) {
    try {
      const studentId = getOptionalParam(req.params.studentId) || req.user!.userId;
      if (req.user!.role === 'student' && studentId !== req.user!.userId) {
        throw new AppError('Forbidden.', 403);
      }

      const [student, events] = await Promise.all([
        prisma.student.findUnique({
          where: { id: studentId },
          select: { id: true, name: true, stars: true, badges: true, completedActivitiesCount: true },
        }),
        prisma.rewardEvent.findMany({
          where: { studentId },
          orderBy: { createdAt: 'desc' },
        }),
      ]);

      res.json({ success: true, student, rewardEvents: events });
    } catch (err) {
      next(err);
    }
  },

  async getSettings(_req: Request, res: Response, next: NextFunction) {
    try {
      const row = await prisma.appSettings.findUnique({ where: { key: 'admin_settings' } });
      res.json({
        success: true,
        settings: row ? row.value : SEED_ADMIN_SETTINGS,
      });
    } catch (err) {
      next(err);
    }
  },

  async updateSettings(req: Request, res: Response, next: NextFunction) {
    try {
      const updated = await prisma.appSettings.upsert({
        where: { key: 'admin_settings' },
        update: { value: req.body },
        create: { key: 'admin_settings', value: req.body },
      });
      res.json({ success: true, settings: updated.value });
    } catch (err) {
      next(err);
    }
  },
};
