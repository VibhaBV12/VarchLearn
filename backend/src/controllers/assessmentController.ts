import { Request, Response, NextFunction } from 'express';
import { prisma } from '../config/prisma';
import { AppError } from '../middleware/errorHandler';
import { createAssessmentSchema } from '../validators/schemas';
import { mapDbAssessment } from '../utils/mappers';
import { getRequiredParam } from '../utils/params';
import {
  ASSESSMENT_MODALITY_ORDER,
  computeAssessmentModalityScores,
  sortActivitiesByVarkOrder,
} from '../utils/assessmentScoring';
import {
  buildVarkDiagnosticReport,
  ModalityInputStats,
} from '../services/analytics/varkDiagnostics.service';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { ModalityKey, QuestionTelemetry } from '../../../shared/types';

function extractModalityStats(
  assessmentActivities: Array<{
    activityId: string;
    modality: ModalityKey;
    subject?: string;
    questions: Array<{ id: string; correctIndex: number; type?: string }>;
  }>,
  resultsMap: Record<string, any>,
  rawTelemetry: Record<string, QuestionTelemetry> = {}
): ModalityInputStats[] {
  const byMod = new Map<ModalityKey, ModalityInputStats>();
  for (const mod of ASSESSMENT_MODALITY_ORDER) {
    byMod.set(mod, {
      modality: mod,
      correctCount: 0,
      wrongCount: 0,
      totalCount: 0,
      questionTelemetry: [],
    });
  }

  for (const cfg of assessmentActivities) {
    const entry = resultsMap[cfg.activityId];
    const bucket = byMod.get(cfg.modality)!;
    if (!entry) continue;

    const qAnswers: Record<string, number> = entry.questionAnswers || {};
    const qIds = Object.keys(qAnswers);

    if (cfg.questions.length > 0 && qIds.length > 0) {
      for (const q of cfg.questions) {
        if (qAnswers[q.id] === undefined) continue;
        bucket.totalCount += 1;
        if (Number(qAnswers[q.id]) === q.correctIndex) {
          bucket.correctCount += 1;
        } else {
          bucket.wrongCount += 1;
        }
        const t = rawTelemetry[q.id] || entry.questionTelemetry?.[q.id];
        if (t) {
          bucket.questionTelemetry.push({
            questionId: q.id,
            timeSpentSec: Number(t.timeSpentSec || 0),
            audioPlayed: Boolean(t.audioPlayed),
            audioListenPercent: Number(t.audioListenPercent || 0),
            replayCount: Number(t.replayCount || 0),
          });
        }
      }
    } else if (entry.totalCount) {
      const total = Number(entry.totalCount) || 0;
      const correct = Number(entry.correctCount) || 0;
      bucket.totalCount += total;
      bucket.correctCount += correct;
      bucket.wrongCount += Math.max(0, total - correct);
      if (entry.timeTakenSeconds && total > 0) {
        bucket.questionTelemetry.push({
          questionId: cfg.activityId,
          timeSpentSec: Number(entry.timeTakenSeconds) / total,
        });
      }
    }
  }

  return Array.from(byMod.values());
}

export const assessmentController = {
  async listAssessments(req: Request, res: Response, next: NextFunction) {
    try {
      const isStudent = req.user?.role === 'student';
      const where: any = {};
      if (isStudent) {
        where.status = 'Published';
        if (req.user?.classId) {
          where.classes = { some: { classId: req.user.classId } };
        }
      }

      const rows = await prisma.assessment.findMany({
        where,
        include: {
          classes: { include: { classGroup: true } },
          activities: { include: { activity: { include: { questions: true } } } },
        },
        orderBy: { createdAt: 'desc' },
      });

      const mapped = rows.map((row) => {
        const dto = mapDbAssessment(row);
        dto.activities = sortActivitiesByVarkOrder(dto.activities).map((cfg, idx) => ({
          ...cfg,
          order: idx + 1,
        }));
        return dto;
      });

      res.json({ success: true, assessments: mapped });
    } catch (err) {
      next(err);
    }
  },

  async getInitialAssessmentStatus(req: Request, res: Response, next: NextFunction) {
    try {
      const studentId = req.user!.userId;
      const classId = req.user!.classId;

      const assessmentRow = await prisma.assessment.findFirst({
        where: {
          status: 'Published',
          ...(classId ? { classes: { some: { classId } } } : {}),
        },
        include: {
          classes: { include: { classGroup: true } },
          activities: { include: { activity: { include: { questions: true } } } },
        },
        orderBy: { publishedAt: 'desc' },
      });

      if (!assessmentRow) {
        return res.json({
          success: true,
          status: 'completed', // No published assessment blocks student home
          assessment: null,
          progress: null,
          latestResult: null,
        });
      }

      const assessment = mapDbAssessment(assessmentRow);
      assessment.activities = sortActivitiesByVarkOrder(assessment.activities).map((cfg, idx) => ({
        ...cfg,
        order: idx + 1,
      }));

      // Check if student already completed ANY attempt for this assessment (or already has a completed initial assessment)
      const attempt = await prisma.assessmentAttempt.findUnique({
        where: {
          assessmentId_studentId: { assessmentId: assessment.id, studentId },
        },
        include: { preferenceSnapshot: true },
      });

      if (attempt?.status === 'completed') {
        const snap = attempt.preferenceSnapshot;
        return res.json({
          success: true,
          status: 'completed',
          assessment,
          progress: {
            assessmentId: attempt.assessmentId,
            studentId: attempt.studentId,
            status: 'completed',
            currentActivityIndex: attempt.currentActivityIndex,
            completedActivityIds: attempt.completedActivityIds,
            activityResults: attempt.activityResults,
            completedAt: attempt.completedAt?.toISOString(),
          },
          latestResult: snap
            ? {
                id: snap.id,
                assessmentId: assessment.id,
                assessmentName: snap.assessmentName,
                studentId,
                completedAt: snap.recordedAt.toISOString().slice(0, 10),
                scores: {
                  kinesthetic: snap.kinesthetic,
                  auditory: snap.auditory,
                  visual: snap.visual,
                  read_write: snap.readWrite,
                },
                totalTimeSeconds: snap.totalTimeSeconds,
                scoringMethodUsed: snap.scoringMethodUsed,
              }
            : null,
        });
      }

      if (attempt && (attempt.status === 'in_progress' || attempt.status === 'paused')) {
        return res.json({
          success: true,
          status: 'in_progress',
          assessment,
          progress: {
            assessmentId: attempt.assessmentId,
            studentId: attempt.studentId,
            status: attempt.status,
            currentActivityIndex: attempt.currentActivityIndex,
            completedActivityIds: attempt.completedActivityIds,
            activityResults: attempt.activityResults,
            startedAt: attempt.startedAt?.toISOString(),
            lastSavedAt: attempt.lastSavedAt?.toISOString(),
          },
          latestResult: null,
        });
      }

      res.json({
        success: true,
        status: 'not_started',
        assessment,
        progress: {
          assessmentId: assessment.id,
          studentId,
          status: 'not_started',
          currentActivityIndex: 0,
          completedActivityIds: [],
          activityResults: {},
        },
        latestResult: null,
      });
    } catch (err) {
      next(err);
    }
  },

  async createAssessment(req: Request, res: Response, next: NextFunction) {
    try {
      const body = createAssessmentSchema.parse(req.body);
      const activityIds = body.activities.map((a) => a.activityId);
      const dbActivities = await prisma.activity.findMany({
        where: { id: { in: activityIds }, approvalStatus: 'Approved' },
      });

      if (dbActivities.length !== activityIds.length) {
        throw new AppError('All assessment activities must be Approved items from Activity Bank.', 400);
      }

      const modalities = new Set(dbActivities.map((a) => a.modality));
      if (modalities.size < 4) {
        throw new AppError('Assessment must include at least one activity from all 4 VARK modalities.', 400);
      }

      const created = await prisma.assessment.create({
        data: {
          name: body.name,
          description: body.description,
          status: body.status,
          allowRetake: false, // Initial VARK assessment is one-time per student
          retakeCondition: 'Completed once per student',
          publishedAt: body.status === 'Published' ? new Date() : null,
          classes: {
            create: body.targetClassIds.map((classId) => ({ classId })),
          },
          activities: {
            create: body.activities.map((cfg) => ({
              activityId: cfg.activityId,
              orderIndex: cfg.order,
              scoringMethod: cfg.scoringMethod,
            })),
          },
        },
        include: {
          classes: { include: { classGroup: true } },
          activities: { include: { activity: { include: { questions: true } } } },
        },
      });

      res.status(201).json({ success: true, assessment: mapDbAssessment(created) });
    } catch (err) {
      next(err);
    }
  },

  async publishAssessment(req: Request, res: Response, next: NextFunction) {
    try {
      const updated = await prisma.assessment.update({
        where: { id: getRequiredParam(req.params.id, 'id') },
        data: { status: 'Published', publishedAt: new Date() },
        include: {
          classes: { include: { classGroup: true } },
          activities: { include: { activity: { include: { questions: true } } } },
        },
      });
      res.json({ success: true, assessment: mapDbAssessment(updated) });
    } catch (err) {
      next(err);
    }
  },

  async getAttempt(req: Request, res: Response, next: NextFunction) {
    try {
      const assessmentId = getRequiredParam(req.params.id, 'id');
      const studentId = req.user!.userId;

      const existing = await prisma.assessmentAttempt.findUnique({
        where: { assessmentId_studentId: { assessmentId, studentId } },
      });

      if (!existing) {
        return res.json({
          success: true,
          progress: {
            assessmentId,
            studentId,
            status: 'not_started',
            currentActivityIndex: 0,
            completedActivityIds: [],
            activityResults: {},
          },
        });
      }

      res.json({
        success: true,
        progress: {
          assessmentId: existing.assessmentId,
          studentId: existing.studentId,
          status: existing.status,
          currentActivityIndex: existing.currentActivityIndex,
          completedActivityIds: existing.completedActivityIds,
          activityResults: existing.activityResults,
          startedAt: existing.startedAt?.toISOString(),
          lastSavedAt: existing.lastSavedAt?.toISOString(),
          completedAt: existing.completedAt?.toISOString(),
        },
      });
    } catch (err) {
      next(err);
    }
  },

  async saveAttemptProgress(req: Request, res: Response, next: NextFunction) {
    try {
      const assessmentId = getRequiredParam(req.params.id, 'id');
      const studentId = req.user!.userId;
      const { status, currentActivityIndex, completedActivityIds, activityResults } = req.body;

      // Enforce one-time completion: prevent modifying or restarting a completed attempt
      const existing = await prisma.assessmentAttempt.findUnique({
        where: { assessmentId_studentId: { assessmentId, studentId } },
      });
      if (existing?.status === 'completed') {
        throw new AppError('This assessment has already been completed. Retakes are not permitted.', 409);
      }

      // Prevent client from marking completed via PUT; must go through POST /submit
      const safeStatus = status === 'paused' ? 'paused' : 'in_progress';
      const dedupCompleted = Array.from(new Set((completedActivityIds as string[]) || []));

      const saved = await prisma.assessmentAttempt.upsert({
        where: { assessmentId_studentId: { assessmentId, studentId } },
        update: {
          status: safeStatus,
          currentActivityIndex: Number(currentActivityIndex ?? 0),
          completedActivityIds: dedupCompleted,
          activityResults: activityResults || {},
          lastSavedAt: new Date(),
        },
        create: {
          assessmentId,
          studentId,
          status: safeStatus,
          currentActivityIndex: Number(currentActivityIndex ?? 0),
          completedActivityIds: dedupCompleted,
          activityResults: activityResults || {},
          startedAt: new Date(),
          lastSavedAt: new Date(),
        },
      });

      res.json({ success: true, progress: saved });
    } catch (err) {
      next(err);
    }
  },

  async submitAssessment(req: Request, res: Response, next: NextFunction) {
    try {
      const assessmentId = getRequiredParam(req.params.id, 'id');
      const studentId = req.user!.userId;

      const existingAttempt = await prisma.assessmentAttempt.findUnique({
        where: { assessmentId_studentId: { assessmentId, studentId } },
      });

      // Strict retake & duplicate submission lock
      if (existingAttempt?.status === 'completed') {
        throw new AppError('Assessment already completed. Retakes and duplicate submissions are not allowed.', 409);
      }

      const assessment = await prisma.assessment.findUnique({
        where: { id: assessmentId },
        include: { activities: { include: { activity: { include: { questions: true } } } } },
      });
      if (!assessment) throw new AppError('Assessment not found.', 404);

      const resultsMap: Record<string, any> =
        req.body.activityResults || (existingAttempt?.activityResults as Record<string, any>) || {};

      const { scores, totalTimeSeconds, completedModalities } = computeAssessmentModalityScores({
        assessmentActivities: assessment.activities.map((cfg) => ({
          activityId: cfg.activityId,
          modality: cfg.activity.modality as any,
          questions: cfg.activity.questions,
        })),
        submittedResults: resultsMap,
      });

      // Validate that all 4 VARK sections were completed before finalizing
      const missingModalities = ASSESSMENT_MODALITY_ORDER.filter(
        (m) => !completedModalities.includes(m)
      );
      if (missingModalities.length > 0) {
        throw new AppError(
          `All four VARK sections must be completed before submission. Missing: ${missingModalities.join(', ')}.`,
          400
        );
      }

      const scoringMethodUsed = assessment.activities[0]?.scoringMethod || 'correctness_only';
      const questionTelemetryMap: Record<string, QuestionTelemetry> = req.body.questionTelemetry || {};
      const subjectName = assessment.activities[0]?.activity.subject || undefined;

      const diagnosticInputs = extractModalityStats(
        assessment.activities.map((cfg) => ({
          activityId: cfg.activityId,
          modality: cfg.activity.modality as ModalityKey,
          subject: cfg.activity.subject,
          questions: cfg.activity.questions,
        })),
        resultsMap,
        questionTelemetryMap
      );
      const diagnostics = buildVarkDiagnosticReport(diagnosticInputs, subjectName);

      const storedActivityResults = {
        ...resultsMap,
        __meta: {
          subject: subjectName,
          questionTelemetry: questionTelemetryMap,
          diagnostics,
        },
      };

      const completedAttempt = await prisma.assessmentAttempt.upsert({
        where: { assessmentId_studentId: { assessmentId, studentId } },
        update: {
          status: 'completed',
          activityResults: storedActivityResults as any,
          completedActivityIds: assessment.activities.map((a) => a.activityId),
          totalTimeSeconds,
          scoringMethodUsed,
          completedAt: new Date(),
          lastSavedAt: new Date(),
        },
        create: {
          assessmentId,
          studentId,
          status: 'completed',
          activityResults: storedActivityResults as any,
          completedActivityIds: assessment.activities.map((a) => a.activityId),
          totalTimeSeconds,
          scoringMethodUsed,
          startedAt: new Date(),
          completedAt: new Date(),
          lastSavedAt: new Date(),
        },
      });

      const snapshot = await prisma.learningPreferenceSnapshot.create({
        data: {
          studentId,
          assessmentAttemptId: completedAttempt.id,
          assessmentName: assessment.name,
          visual: scores.visual,
          auditory: scores.auditory,
          readWrite: scores.read_write,
          kinesthetic: scores.kinesthetic,
          totalTimeSeconds,
          scoringMethodUsed,
        },
      });

      res.json({
        success: true,
        result: {
          id: snapshot.id,
          assessmentId,
          assessmentName: assessment.name,
          studentId,
          completedAt: snapshot.recordedAt.toISOString().slice(0, 10),
          scores,
          totalTimeSeconds,
          scoringMethodUsed,
        },
        diagnostics,
      });
    } catch (err) {
      next(err);
    }
  },

  /**
   * Fetch a quiz for Shareable Link (/quiz/:id) or Desktop Kiosk Mode (/take-quiz/:id).
   * Strips correctIndex so answers cannot be inspected on the client before submission.
   */
  async getShareableQuiz(req: Request, res: Response, next: NextFunction) {
    try {
      const assessmentId = getRequiredParam(req.params.id, 'id');
      const assessment = await prisma.assessment.findUnique({
        where: { id: assessmentId },
        include: {
          classes: { include: { classGroup: true } },
          activities: {
            include: { activity: { include: { questions: { orderBy: { orderIndex: 'asc' } } } } },
            orderBy: { orderIndex: 'asc' },
          },
        },
      });
      if (!assessment) {
        throw new AppError('Quiz not found.', 404);
      }

      const subject = assessment.activities[0]?.activity.subject || 'General';
      const chapter = assessment.activities[0]?.activity.chapter || '';
      const topic = assessment.activities[0]?.activity.topic || assessment.name;

      // Sort activities in VARK order and redact answer keys
      const sortedActivities = sortActivitiesByVarkOrder(
        assessment.activities.map((cfg) => ({
          activityId: cfg.activityId,
          order: cfg.orderIndex,
          scoringMethod: cfg.scoringMethod,
          activity: {
            id: cfg.activity.id,
            name: cfg.activity.name,
            modality: cfg.activity.modality as ModalityKey,
            subject: cfg.activity.subject,
            chapter: cfg.activity.chapter,
            topic: cfg.activity.topic,
            customization: cfg.activity.customization,
            questions: cfg.activity.questions.map((q, qIdx) => {
              const qVisuals = (cfg.activity.customization as any)?.questionVisuals || {};
              const qKinesthetics = (cfg.activity.customization as any)?.questionKinesthetics || {};
              const visualDiagram = qVisuals[String(q.orderIndex ?? qIdx)] || qVisuals[String(qIdx)] || undefined;
              const kinestheticActivity = qKinesthetics[String(q.orderIndex ?? qIdx)] || qKinesthetics[String(qIdx)] || undefined;
              return {
                id: q.id,
                type: q.type,
                prompt: q.prompt,
                options: q.options,
                hint: q.hint ?? undefined,
                ...(visualDiagram ? { visualDiagram } : {}),
                ...(kinestheticActivity ? { kinestheticActivity } : {}),
              };
            }),
          },
        }))
      );

      res.json({
        success: true,
        quiz: {
          id: assessment.id,
          name: assessment.name,
          description: assessment.description,
          status: assessment.status,
          subject,
          chapter,
          topic,
          classes: assessment.classes.map((c) => ({
            id: c.classGroup.id,
            name: c.classGroup.name,
            section: c.classGroup.section,
            gradeLevel: c.classGroup.gradeLevel,
            subjects: c.classGroup.subjects,
          })),
          activities: sortedActivities,
        },
      });
    } catch (err) {
      next(err);
    }
  },

  /**
   * Submit a quiz from Desktop Kiosk Mode OR Shareable Link.
   * Classifies student accurately by Class, Section, and Subject and computes
   * full VARK diagnostic coaching report server-side.
   */
  async submitQuizSession(req: Request, res: Response, next: NextFunction) {
    try {
      const assessmentId = getRequiredParam(req.params.id, 'id');
      const {
        studentId: requestedStudentId,
        guestStudent,
        activityResults,
        questionTelemetry,
        totalTimeSeconds: clientTotalTime,
      } = req.body;

      const assessment = await prisma.assessment.findUnique({
        where: { id: assessmentId },
        include: {
          classes: { include: { classGroup: true } },
          activities: { include: { activity: { include: { questions: true } } } },
        },
      });
      if (!assessment) throw new AppError('Quiz not found.', 404);

      const subjectName = assessment.activities[0]?.activity.subject || 'General';
      let targetStudent: any = null;

      if (req.user?.role === 'student') {
        targetStudent = await prisma.student.findUnique({
          where: { id: req.user.userId },
          include: { classGroup: true },
        });
      } else if (requestedStudentId && (req.user?.role === 'admin' || req.user?.role === 'teacher')) {
        targetStudent = await prisma.student.findUnique({
          where: { id: requestedStudentId },
          include: { classGroup: true },
        });
      } else if (guestStudent?.name && guestStudent?.classId) {
        const cleanName = String(guestStudent.name).trim();
        if (cleanName.length < 2) {
          throw new AppError('Please enter your name (at least 2 characters).', 400);
        }
        const cls = await prisma.classGroup.findUnique({ where: { id: String(guestStudent.classId) } });
        if (!cls) {
          throw new AppError('Selected class/section not found.', 400);
        }

        // Reuse existing student with matching name + classId if found, else create classified student record
        targetStudent = await prisma.student.findFirst({
          where: {
            classId: cls.id,
            name: { equals: cleanName, mode: 'insensitive' },
          },
          include: { classGroup: true },
        });

        if (!targetStudent) {
          const slug = cleanName.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12) || 'student';
          const suffix = crypto.randomBytes(2).toString('hex');
          const pwHash = await bcrypt.hash(crypto.randomBytes(12).toString('hex'), 8);
          const pinHash = await bcrypt.hash('0000', 8);

          targetStudent = await prisma.student.create({
            data: {
              name: cleanName,
              username: `${slug}_${cls.gradeLevel}${cls.section.toLowerCase()}_${suffix}`,
              classId: cls.id,
              passwordHash: pwHash,
              recoveryPinHash: pinHash,
              status: 'Active',
              avatarMascot: 'vee',
            },
            include: { classGroup: true },
          });
        }
      }

      if (!targetStudent) {
        throw new AppError('Please select a student or enter your name and class/section.', 400);
      }

      // Build complete server-verified results map
      const rawResults: Record<string, any> = activityResults || {};
      const telemetryMap: Record<string, QuestionTelemetry> = questionTelemetry || {};

      const { scores, totalTimeSeconds: computedTime } = computeAssessmentModalityScores({
        assessmentActivities: assessment.activities.map((cfg) => ({
          activityId: cfg.activityId,
          modality: cfg.activity.modality as ModalityKey,
          questions: cfg.activity.questions,
        })),
        submittedResults: rawResults,
      });

      const finalTimeSec = Number(clientTotalTime) > 0 ? Math.round(Number(clientTotalTime)) : computedTime;
      const diagnosticInputs = extractModalityStats(
        assessment.activities.map((cfg) => ({
          activityId: cfg.activityId,
          modality: cfg.activity.modality as ModalityKey,
          subject: cfg.activity.subject,
          questions: cfg.activity.questions,
        })),
        rawResults,
        telemetryMap
      );
      const diagnostics = buildVarkDiagnosticReport(diagnosticInputs, subjectName);

      const storedActivityResults = {
        ...rawResults,
        __meta: {
          subject: subjectName,
          classId: targetStudent.classId,
          className: targetStudent.classGroup?.name || '',
          section: targetStudent.classGroup?.section || '',
          gradeLevel: targetStudent.classGroup?.gradeLevel || 0,
          questionTelemetry: telemetryMap,
          diagnostics,
        },
      };

      const completedAttempt = await prisma.assessmentAttempt.upsert({
        where: { assessmentId_studentId: { assessmentId, studentId: targetStudent.id } },
        update: {
          status: 'completed',
          activityResults: storedActivityResults as any,
          completedActivityIds: assessment.activities.map((a) => a.activityId),
          totalTimeSeconds: finalTimeSec,
          completedAt: new Date(),
          lastSavedAt: new Date(),
        },
        create: {
          assessmentId,
          studentId: targetStudent.id,
          status: 'completed',
          activityResults: storedActivityResults as any,
          completedActivityIds: assessment.activities.map((a) => a.activityId),
          totalTimeSeconds: finalTimeSec,
          startedAt: new Date(),
          completedAt: new Date(),
          lastSavedAt: new Date(),
        },
      });

      const existingSnap = await prisma.learningPreferenceSnapshot.findUnique({
        where: { assessmentAttemptId: completedAttempt.id },
      });
      const snapshot = existingSnap
        ? await prisma.learningPreferenceSnapshot.update({
            where: { id: existingSnap.id },
            data: {
              visual: scores.visual,
              auditory: scores.auditory,
              readWrite: scores.read_write,
              kinesthetic: scores.kinesthetic,
              totalTimeSeconds: finalTimeSec,
              recordedAt: new Date(),
            },
          })
        : await prisma.learningPreferenceSnapshot.create({
            data: {
              studentId: targetStudent.id,
              assessmentAttemptId: completedAttempt.id,
              assessmentName: assessment.name,
              visual: scores.visual,
              auditory: scores.auditory,
              readWrite: scores.read_write,
              kinesthetic: scores.kinesthetic,
              totalTimeSeconds: finalTimeSec,
              scoringMethodUsed: assessment.activities[0]?.scoringMethod || 'correctness_only',
            },
          });

      res.json({
        success: true,
        student: {
          id: targetStudent.id,
          name: targetStudent.name,
          classId: targetStudent.classId,
          className: targetStudent.classGroup?.name || '',
          section: targetStudent.classGroup?.section || '',
          gradeLevel: targetStudent.classGroup?.gradeLevel || 0,
          subject: subjectName,
        },
        result: {
          id: snapshot.id,
          assessmentId,
          assessmentName: assessment.name,
          scores,
          totalTimeSeconds: finalTimeSec,
          completedAt: snapshot.recordedAt.toISOString().slice(0, 10),
        },
        diagnostics,
      });
    } catch (err) {
      next(err);
    }
  },
};
