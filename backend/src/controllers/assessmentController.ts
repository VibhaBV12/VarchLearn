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
  ScoredQuestionItem,
} from '../services/analytics/varkDiagnostics.service';
import { AnswerEvaluationService } from '../services/ai/answerEvaluation.service';
import { calculateExpectedTimeSeconds } from '../../../shared/utils/performanceScoring';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { AssessmentTaskKind, ModalityKey, QuestionTelemetry } from '../../../shared/types';

function extractModalityStats(
  assessmentActivities: Array<{
    activityId: string;
    modality: ModalityKey;
    subject?: string;
    estimatedMinutes?: number;
    customization?: any;
    questions: Array<{ id: string; orderIndex?: number; correctIndex: number; type?: string }>;
  }>,
  resultsMap: Record<string, any>,
  rawTelemetry: Record<string, QuestionTelemetry> = {},
  shortAnswerScores: Record<string, number> = {},
  overallActualTimeSec = 0
): { inputs: ModalityInputStats[]; scoredItems: ScoredQuestionItem[]; totalExpectedTimeSec: number } {
  const byMod = new Map<ModalityKey, ModalityInputStats>();
  const scoredItems: ScoredQuestionItem[] = [];
  for (const mod of ASSESSMENT_MODALITY_ORDER) {
    byMod.set(mod, {
      modality: mod,
      correctCount: 0,
      wrongCount: 0,
      unansweredCount: 0,
      totalCount: 0,
      expectedTimeSec: 0,
      actualTimeSec: 0,
      questionTelemetry: [],
    });
  }

  let totalExpectedTimeSec = 0;

  for (const cfg of assessmentActivities) {
    const entry = resultsMap[cfg.activityId];
    const bucket = byMod.get(cfg.modality)!;
    const custom = (cfg.customization && typeof cfg.customization === 'object') ? cfg.customization : {};
    const qTaskKinds: Record<string, AssessmentTaskKind> = custom.questionTaskKinds || {};
    const qCardJumbles: Record<string, any> = custom.questionCardJumbles || {};
    const qVisualPairs: Record<string, any> = custom.questionVisualPairs || {};
    const qReadWrite: Record<string, any> = custom.questionReadWriteSpecs || {};

    const qAnswers: Record<string, any> = entry?.questionAnswers || {};
    const actExpectedSec =
      cfg.questions.length > 0
        ? calculateExpectedTimeSeconds(cfg.questions.length, cfg.estimatedMinutes)
        : 0;
    bucket.expectedTimeSec = (bucket.expectedTimeSec || 0) + actExpectedSec;
    totalExpectedTimeSec += actExpectedSec;

    if (cfg.questions.length > 0) {
      let actActualFromTelemetry = 0;
      for (let qIdx = 0; qIdx < cfg.questions.length; qIdx++) {
        const q = cfg.questions[qIdx];
        const ordKey = String(q.orderIndex ?? qIdx);
        const taskKind = qTaskKinds[ordKey] || qTaskKinds[String(qIdx)];
        const t = rawTelemetry[q.id] || entry?.questionTelemetry?.[q.id];
        const kinDone = cfg.modality === 'kinesthetic' && Boolean(t?.kinestheticCompleted);
        const kinAttempted = cfg.modality === 'kinesthetic' && Boolean(t?.kinestheticAttempted);
        const hasMcq = qAnswers[q.id] !== undefined;
        const cardSpec = qCardJumbles[ordKey] || qCardJumbles[String(qIdx)];
        const pairSpec = qVisualPairs[ordKey] || qVisualPairs[String(qIdx)];
        const rwSpec = qReadWrite[ordKey] || qReadWrite[String(qIdx)];

        let isCorrect = false;
        let hasSubmission = hasMcq || kinDone || kinAttempted;
        let rubricScore: number | undefined;

        if (taskKind === 'visual_card_jumble' && cardSpec && t?.selectedCardId) {
          hasSubmission = true;
          isCorrect = String(t.selectedCardId) === String(cardSpec.targetCardId);
        } else if (
          (taskKind === 'audio_to_visual_match' || taskKind === 'visual_spot_correct') &&
          pairSpec &&
          t?.selectedOptionId
        ) {
          hasSubmission = true;
          isCorrect = String(t.selectedOptionId) === String(pairSpec.correctOptionId);
        } else if (taskKind === 'read_write_cloze' && rwSpec?.cloze && hasMcq) {
          hasSubmission = true;
          isCorrect =
            String(qAnswers[q.id]).trim().toLowerCase() === String(rwSpec.cloze.answer).trim().toLowerCase() ||
            Number(qAnswers[q.id]) === q.correctIndex;
        } else if (taskKind === 'read_write_sequence' && rwSpec?.sequence?.orderedSentences && Array.isArray(qAnswers[q.id])) {
          hasSubmission = true;
          const expected = rwSpec.sequence.orderedSentences.map((s: string) => s.trim().toLowerCase());
          const submitted = (qAnswers[q.id] as string[]).map((s) => String(s).trim().toLowerCase());
          isCorrect = expected.length === submitted.length && expected.every((s: string, i: number) => s === submitted[i]);
        } else if (taskKind === 'read_write_short_answer' && (t?.writtenAnswer || typeof shortAnswerScores[q.id] === 'number')) {
          hasSubmission = true;
          rubricScore = typeof shortAnswerScores[q.id] === 'number' ? shortAnswerScores[q.id] : 0;
          isCorrect = rubricScore >= 60;
        } else {
          const mcqCorrect = hasMcq && Number(qAnswers[q.id]) === q.correctIndex;
          isCorrect = kinDone || mcqCorrect;
        }

        // Always include every assigned question in totalCount (timer-expired blanks count as unanswered!)
        bucket.totalCount += 1;
        if (!hasSubmission) {
          bucket.unansweredCount = (bucket.unansweredCount || 0) + 1;
        } else if (isCorrect) {
          bucket.correctCount += 1;
        } else {
          bucket.wrongCount += 1;
        }

        const qTimeSec = Number(t?.timeSpentSec || 0);
        if (qTimeSec > 0) actActualFromTelemetry += qTimeSec;

        const mergedTelemetry: QuestionTelemetry = {
          questionId: q.id,
          timeSpentSec: qTimeSec,
          audioPlayed: Boolean(t?.audioPlayed),
          audioListenPercent: Number(t?.audioListenPercent || 0),
          replayCount: Number(t?.replayCount || 0),
          audioPausedCount: t?.audioPausedCount,
          answeredBeforeAudioEnd: t?.answeredBeforeAudioEnd,
          kinestheticCompleted: kinDone,
          kinestheticAttempted: kinAttempted,
          kinestheticErrors: t?.kinestheticErrors,
          kinestheticHintUsed: t?.kinestheticHintUsed,
          firstTryCorrect: t?.firstTryCorrect,
          taskKind: taskKind || t?.taskKind,
          crossModalPair:
            taskKind === 'audio_to_visual_match'
              ? 'auditory->visual'
              : taskKind === 'visual_card_jumble'
                ? 'visual->recall'
                : taskKind === 'read_write_short_answer'
                  ? 'read->write'
                  : t?.crossModalPair,
          gridSize: cardSpec?.gridSize || t?.gridSize,
          peekDurationSec: cardSpec?.peekDurationSec || t?.peekDurationSec,
          shuffleCompleted: t?.shuffleCompleted,
          selectedCardId: t?.selectedCardId,
          selectedOptionId: t?.selectedOptionId,
          readingTimeSec: t?.readingTimeSec,
          writtenWordCount: t?.writtenWordCount,
          rubricScore: rubricScore ?? t?.rubricScore,
        };

        if (hasSubmission) {
          bucket.questionTelemetry.push(mergedTelemetry);
          scoredItems.push({
            questionId: q.id,
            modality: cfg.modality,
            isCorrect,
            telemetry: mergedTelemetry,
          });
        }
      }

      const fallbackActTime = Number(entry?.timeTakenSeconds || 0);
      bucket.actualTimeSec = (bucket.actualTimeSec || 0) + (actActualFromTelemetry > 0 ? actActualFromTelemetry : fallbackActTime);
    } else if (entry?.totalCount) {
      const total = Number(entry.totalCount) || 0;
      const correct = Number(entry.correctCount) || 0;
      bucket.totalCount += total;
      bucket.correctCount += correct;
      bucket.wrongCount += Math.max(0, total - correct);
      bucket.actualTimeSec = (bucket.actualTimeSec || 0) + Number(entry.timeTakenSeconds || 0);
      if (entry.timeTakenSeconds && total > 0) {
        bucket.questionTelemetry.push({
          questionId: cfg.activityId,
          timeSpentSec: Number(entry.timeTakenSeconds) / total,
        });
      }
    }
  }

  // If overall actual quiz time was supplied but per-modality telemetry times are 0, distribute proportionally by question count
  const totalQ = Array.from(byMod.values()).reduce((s, b) => s + b.totalCount, 0);
  const sumModTime = Array.from(byMod.values()).reduce((s, b) => s + (b.actualTimeSec || 0), 0);
  if (overallActualTimeSec > 0 && sumModTime <= 0 && totalQ > 0) {
    for (const b of byMod.values()) {
      if (b.totalCount > 0) {
        b.actualTimeSec = Math.round(((b.totalCount / totalQ) * overallActualTimeSec) * 10) / 10;
      }
    }
  }

  return { inputs: Array.from(byMod.values()), scoredItems, totalExpectedTimeSec };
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

      const { inputs: diagnosticInputs, scoredItems, totalExpectedTimeSec } = extractModalityStats(
        assessment.activities.map((cfg) => ({
          activityId: cfg.activityId,
          modality: cfg.activity.modality as ModalityKey,
          subject: cfg.activity.subject,
          estimatedMinutes: cfg.activity.estimatedMinutes,
          customization: cfg.activity.customization,
          questions: cfg.activity.questions,
        })),
        resultsMap,
        questionTelemetryMap,
        {},
        totalTimeSeconds
      );
      const diagnostics = buildVarkDiagnosticReport(diagnosticInputs, subjectName, scoredItems, {
        expectedTimeSeconds: totalExpectedTimeSec,
        actualTimeSeconds: totalTimeSeconds,
        timedOut: Boolean(req.body.timedOut),
      });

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

      const mobileFinalScores = {
        visual: diagnostics.modalities.visual.totalCount > 0 ? diagnostics.modalities.visual.combinedScorePercent ?? scores.visual : scores.visual,
        auditory: diagnostics.modalities.auditory.totalCount > 0 ? diagnostics.modalities.auditory.combinedScorePercent ?? scores.auditory : scores.auditory,
        read_write: diagnostics.modalities.read_write.totalCount > 0 ? diagnostics.modalities.read_write.combinedScorePercent ?? scores.read_write : scores.read_write,
        kinesthetic: diagnostics.modalities.kinesthetic.totalCount > 0 ? diagnostics.modalities.kinesthetic.combinedScorePercent ?? scores.kinesthetic : scores.kinesthetic,
      };

      const snapshot = await prisma.learningPreferenceSnapshot.create({
        data: {
          studentId,
          assessmentAttemptId: completedAttempt.id,
          assessmentName: assessment.name,
          visual: mobileFinalScores.visual,
          auditory: mobileFinalScores.auditory,
          readWrite: mobileFinalScores.read_write,
          kinesthetic: mobileFinalScores.kinesthetic,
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
          scores: mobileFinalScores,
          totalTimeSeconds,
          expectedTimeSeconds: totalExpectedTimeSec,
          timedOut: Boolean(req.body.timedOut),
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
              const custom = (cfg.activity.customization as any) || {};
              const qVisuals = custom.questionVisuals || {};
              const qKinesthetics = custom.questionKinesthetics || {};
              const qTaskKinds = custom.questionTaskKinds || {};
              const qCardJumbles = custom.questionCardJumbles || {};
              const qVisualPairs = custom.questionVisualPairs || {};
              const qAudioSpecs = custom.questionAudioSpecs || {};
              const qReadWriteSpecs = custom.questionReadWriteSpecs || {};
              const qChoiceImages = custom.questionChoiceImages || {};
              const qImages = custom.questionImages || {};
              const k1 = String(q.orderIndex ?? qIdx);
              const k2 = String(qIdx);

              const visualDiagram = qVisuals[k1] || qVisuals[k2] || undefined;
              const kinestheticActivity = qKinesthetics[k1] || qKinesthetics[k2] || undefined;
              const taskKind = qTaskKinds[k1] || qTaskKinds[k2] || undefined;
              const cardRecallSpec = qCardJumbles[k1] || qCardJumbles[k2] || undefined;
              const rawPair = qVisualPairs[k1] || qVisualPairs[k2] || undefined;
              const rawAudio = qAudioSpecs[k1] || qAudioSpecs[k2] || undefined;
              const rawRw = qReadWriteSpecs[k1] || qReadWriteSpecs[k2] || undefined;
              const choiceImages = qChoiceImages[k1] || qChoiceImages[k2] || undefined;
              const generatedImageUrl = qImages[k1] || qImages[k2] || undefined;

              // Strip sensitive answer keys & teacher-only mutation notes for student/share links
              const visualPairSpec = rawPair
                ? {
                    prompt: rawPair.prompt,
                    options: (rawPair.options || []).map((o: any) => ({
                      id: o.id,
                      label: o.label,
                      svgMarkup: o.svgMarkup,
                      imageUrl: o.imageUrl,
                      altText: o.altText,
                    })),
                  }
                : undefined;

              const audioAssessmentSpec = rawAudio
                ? {
                    mode: rawAudio.mode,
                    title: rawAudio.title,
                    hideTranscriptDuringTest: Boolean(rawAudio.hideTranscriptDuringTest),
                    audioMeta: rawAudio.audioMeta,
                    minListenPercentForFullCredit: rawAudio.minListenPercentForFullCredit,
                    // Keep text hidden in UI (hideTranscriptDuringTest=true); omit from network payload whenever real audio URL exists
                    ...(!rawAudio.hideTranscriptDuringTest || !rawAudio.audioMeta?.audioUrl
                      ? { narrationScript: rawAudio.narrationScript }
                      : {}),
                    ...(rawAudio.visualMatch
                      ? {
                          visualMatch: {
                            prompt: rawAudio.visualMatch.prompt,
                            options: (rawAudio.visualMatch.options || []).map((o: any) => ({
                              id: o.id,
                              label: o.label,
                              svgMarkup: o.svgMarkup,
                              imageUrl: o.imageUrl,
                              altText: o.altText,
                            })),
                          },
                        }
                      : {}),
                  }
                : undefined;

              const readWriteTaskSpec = rawRw
                ? {
                    mode: rawRw.mode,
                    title: rawRw.title,
                    passage: rawRw.passage,
                    vocabularyTerms: rawRw.vocabularyTerms,
                    ...(rawRw.cloze
                      ? {
                          cloze: {
                            textBefore: rawRw.cloze.textBefore,
                            textAfter: rawRw.cloze.textAfter,
                            pool: rawRw.cloze.pool,
                          },
                        }
                      : {}),
                    ...(rawRw.sequence
                      ? {
                          sequence: {
                            prompt: rawRw.sequence.prompt,
                            // Shuffle sentence order so students genuinely sequence them
                            shuffledSentences: [...(rawRw.sequence.orderedSentences || [])].reverse(),
                          },
                        }
                      : {}),
                    ...(rawRw.shortAnswer
                      ? {
                          shortAnswer: {
                            prompt: rawRw.shortAnswer.prompt,
                            rubricCriteria: rawRw.shortAnswer.rubricCriteria,
                            maxPoints: rawRw.shortAnswer.maxPoints,
                            minWords: rawRw.shortAnswer.minWords,
                          },
                        }
                      : {}),
                  }
                : undefined;

              return {
                id: q.id,
                type: q.type,
                prompt: q.prompt,
                options: q.options,
                hint: q.hint ?? undefined,
                ...(taskKind ? { taskKind } : {}),
                ...(visualDiagram ? { visualDiagram } : {}),
                ...(kinestheticActivity ? { kinestheticActivity } : {}),
                ...(cardRecallSpec ? { cardRecallSpec } : {}),
                ...(visualPairSpec ? { visualPairSpec } : {}),
                ...(audioAssessmentSpec ? { audioAssessmentSpec } : {}),
                ...(readWriteTaskSpec ? { readWriteTaskSpec } : {}),
                ...(choiceImages ? { choiceImages } : {}),
                ...(generatedImageUrl ? { generatedImageUrl } : {}),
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
        expectedTimeSeconds: clientExpectedTime,
        timedOut,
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

      // Grade any short written Read/Write answers server-side using AnswerEvaluationService
      const shortAnswerScores: Record<string, number> = {};
      for (const cfg of assessment.activities) {
        const custom = (cfg.activity.customization as any) || {};
        const rwSpecs = custom.questionReadWriteSpecs || {};
        const taskKinds = custom.questionTaskKinds || {};
        for (let qi = 0; qi < cfg.activity.questions.length; qi++) {
          const q = cfg.activity.questions[qi];
          const k = String(q.orderIndex ?? qi);
          const tk = taskKinds[k] || taskKinds[String(qi)];
          const rw = rwSpecs[k] || rwSpecs[String(qi)];
          const t = telemetryMap[q.id];
          if (tk === 'read_write_short_answer' && t?.writtenAnswer && String(t.writtenAnswer).trim().length > 0) {
            try {
              const evalRes = await AnswerEvaluationService.evaluateAnswer({
                grade: cfg.activity.className,
                subject: cfg.activity.subject,
                topic: cfg.activity.topic,
                question: rw?.shortAnswer?.prompt || q.prompt,
                referenceAnswer: rw?.shortAnswer?.referenceAnswer || q.explanation || undefined,
                studentAnswer: String(t.writtenAnswer).trim(),
                rubricCriteria: rw?.shortAnswer?.rubricCriteria,
                textbookId: cfg.activity.textbookId || undefined,
                maxScore: rw?.shortAnswer?.maxPoints || 10,
              });
              shortAnswerScores[q.id] = evalRes.score;
            } catch {
              shortAnswerScores[q.id] = 0;
            }
          }
        }
      }

      const { inputs: diagnosticInputs, scoredItems, totalExpectedTimeSec } = extractModalityStats(
        assessment.activities.map((cfg) => ({
          activityId: cfg.activityId,
          modality: cfg.activity.modality as ModalityKey,
          subject: cfg.activity.subject,
          estimatedMinutes: cfg.activity.estimatedMinutes,
          customization: cfg.activity.customization,
          questions: cfg.activity.questions,
        })),
        rawResults,
        telemetryMap,
        shortAnswerScores,
        finalTimeSec
      );
      const resolvedExpectedTime =
        Number(clientExpectedTime) > 0 ? Math.round(Number(clientExpectedTime)) : totalExpectedTimeSec;
      const diagnostics = buildVarkDiagnosticReport(diagnosticInputs, subjectName, scoredItems, {
        expectedTimeSeconds: resolvedExpectedTime,
        actualTimeSeconds: finalTimeSec,
        timedOut: Boolean(timedOut),
      });
      // Combined Performance Scores (70% Accuracy + 30% Time Efficiency) on 0-100 scale
      const finalScores = {
        visual: diagnostics.modalities.visual.totalCount > 0 ? diagnostics.modalities.visual.combinedScorePercent ?? diagnostics.modalities.visual.scorePercent : scores.visual,
        auditory: diagnostics.modalities.auditory.totalCount > 0 ? diagnostics.modalities.auditory.combinedScorePercent ?? diagnostics.modalities.auditory.scorePercent : scores.auditory,
        read_write: diagnostics.modalities.read_write.totalCount > 0 ? diagnostics.modalities.read_write.combinedScorePercent ?? diagnostics.modalities.read_write.scorePercent : scores.read_write,
        kinesthetic: diagnostics.modalities.kinesthetic.totalCount > 0 ? diagnostics.modalities.kinesthetic.combinedScorePercent ?? diagnostics.modalities.kinesthetic.scorePercent : scores.kinesthetic,
      };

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
              visual: finalScores.visual,
              auditory: finalScores.auditory,
              readWrite: finalScores.read_write,
              kinesthetic: finalScores.kinesthetic,
              totalTimeSeconds: finalTimeSec,
              recordedAt: new Date(),
            },
          })
        : await prisma.learningPreferenceSnapshot.create({
            data: {
              studentId: targetStudent.id,
              assessmentAttemptId: completedAttempt.id,
              assessmentName: assessment.name,
              visual: finalScores.visual,
              auditory: finalScores.auditory,
              readWrite: finalScores.read_write,
              kinesthetic: finalScores.kinesthetic,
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
          scores: finalScores,
          totalTimeSeconds: finalTimeSec,
          expectedTimeSeconds: resolvedExpectedTime,
          timedOut: Boolean(timedOut),
          completedAt: snapshot.recordedAt.toISOString().slice(0, 10),
        },
        diagnostics,
      });
    } catch (err) {
      next(err);
    }
  },
};
