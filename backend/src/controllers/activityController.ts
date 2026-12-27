import { Request, Response, NextFunction } from 'express';
import { prisma } from '../config/prisma';
import { AppError } from '../middleware/errorHandler';
import { createActivitySchema, generateAiActivitySchema } from '../validators/schemas';
import { generateModalityActivity } from '../services/aiGeneratorService';
import { resolveTextbookContext } from '../services/rag/context.service';
import { frontendApprovalToDb, mapDbActivity } from '../utils/mappers';
import { ApprovalStatus } from '../../../shared/types';
import { getRequiredParam } from '../utils/params';
import { RbacService, UserAuthContext, ActivityAccessContext } from '../services/auth/rbacService';

export const activityController = {
  async listActivities(req: Request, res: Response, next: NextFunction) {
    try {
      const isStudent = req.user?.role === 'student';
      const modality = req.query.modality ? String(req.query.modality) : undefined;
      const statusParam = req.query.status ? String(req.query.status) : undefined;

      const where: Record<string, unknown> = {};
      if (modality) where.modality = modality;
      if (isStudent) {
        // Students can NEVER see Pending_Review or Rejected activities
        where.approvalStatus = 'Approved';
      } else if (statusParam && statusParam !== 'All') {
        where.approvalStatus = frontendApprovalToDb(statusParam as ApprovalStatus);
      }

      const rows = await prisma.activity.findMany({
        where,
        include: { questions: true },
        orderBy: { createdAt: 'desc' },
      });

      // Student personalization isolation: If an activity was generated for a specific student,
      // other students cannot see it.
      let filteredRows = rows;
      if (isStudent && req.user?.userId) {
        filteredRows = rows.filter((act) => {
          const custom = act.customization as Record<string, any> | null;
          if (custom && custom.studentId && custom.studentId !== req.user!.userId) {
            return false;
          }
          return true;
        });
      }

      res.json({ success: true, activities: filteredRows.map(mapDbActivity) });
    } catch (err) {
      next(err);
    }
  },

  async getActivityById(req: Request, res: Response, next: NextFunction) {
    try {
      const activityId = getRequiredParam(req.params.id, 'id');
      const activity = await prisma.activity.findUnique({
        where: { id: activityId },
        include: { questions: true },
      });
      if (!activity) {
        throw new AppError('Activity not found.', 404);
      }

      // Strict student access checks
      if (req.user?.role === 'student') {
        if (activity.approvalStatus !== 'Approved') {
          throw new AppError(
            'Forbidden: Unapproved activities are awaiting teacher review and cannot be viewed by students.',
            403
          );
        }
        const custom = activity.customization as Record<string, any> | null;
        if (custom && custom.studentId && custom.studentId !== req.user.userId) {
          throw new AppError(
            'Forbidden: You cannot access personalized learning activities created for another student.',
            403
          );
        }
      }

      res.json({ success: true, activity: mapDbActivity(activity) });
    } catch (err) {
      next(err);
    }
  },

  async createManualActivity(req: Request, res: Response, next: NextFunction) {
    try {
      const body = createActivitySchema.parse(req.body);
      const created = await prisma.activity.create({
        data: {
          ...body,
          originalDifficulty: body.difficulty,
          approvalStatus: 'Approved',
          aiGenerated: false,
          generationSource: 'manual',
          customization: body.customization as never,
        },
        include: { questions: true },
      });
      res.status(201).json({ success: true, activity: mapDbActivity(created) });
    } catch (err) {
      next(err);
    }
  },

  async generateAiActivity(req: Request, res: Response, next: NextFunction) {
    try {
      const body = generateAiActivitySchema.parse(req.body);

      let resolvedChapterContext = body.chapterContext;
      let resolvedTextbookSource = body.textbookSource;

      // Retrieve stored PDF text from PostgreSQL when textbookId is provided
      if (body.textbookId) {
        const textbook = await prisma.textbook.findUnique({
          where: { id: body.textbookId },
          include: { chapters: { include: { topics: true } } },
        });
        if (!textbook) {
          throw new AppError('Selected textbook was not found in the database.', 404);
        }
        resolvedTextbookSource = resolvedTextbookSource || textbook.originalName;

        if (!textbook.extractedRawText || textbook.extractedRawText.trim().length < 40) {
          throw new AppError(
            'The selected textbook has no extracted text in the database. Please re-upload a readable PDF.',
            400
          );
        }

        const contextResult = await resolveTextbookContext({
          textbookId: body.textbookId,
          rawText: textbook.extractedRawText,
          chapterTitle: body.chapter,
          topicTitle: body.topic,
          chapters: textbook.chapters,
          queryHint: body.subtopic,
        });
        resolvedChapterContext = contextResult.context;
        if (!resolvedChapterContext || resolvedChapterContext.trim().length < 60) {
          throw new AppError(
            'Insufficient extracted textbook content for the selected chapter/topic. Please upload a readable text-based PDF.',
            400
          );
        }
      }

      const generated = await generateModalityActivity({
        ...body,
        chapterContext: resolvedChapterContext,
      });

      const created = await prisma.activity.create({
        data: {
          name: generated.name,
          modality: body.modality,
          category: body.category,
          gameType: generated.gameType,
          className: body.className,
          subject: body.subject,
          chapter: body.chapter,
          topic: body.topic,
          subtopic: body.subtopic,
          originalDifficulty: body.difficulty,
          difficulty: body.difficulty,
          targetAbility: generated.targetAbility,
          scoringMethod: 'correctness_only',
          approvalStatus: 'Pending_Review',
          textbookId: body.textbookId,
          textbookSource: resolvedTextbookSource,
          aiGenerated: true,
          generationSource: generated.generationSource,
          estimatedMinutes: generated.estimatedMinutes,
          starReward: generated.starReward,
          customization: generated.customization as never,
          questions: {
            create: generated.questions.map((q, idx) => ({
              type: q.type,
              prompt: q.prompt,
              options: q.options,
              correctIndex: q.correctIndex,
              hint: q.hint,
              explanation: q.explanation,
              orderIndex: idx,
            })),
          },
        },
        include: { questions: true },
      });

      res.status(201).json({
        success: true,
        generationSource: generated.generationSource,
        activity: mapDbActivity(created),
      });
    } catch (err) {
      next(err);
    }
  },

  async updateApprovalStatus(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) {
        throw new AppError('Authentication required.', 401);
      }

      // Students can NEVER approve or reject learning activities
      if (req.user.role === 'student') {
        throw new AppError('Forbidden: students are not authorized to review or approve activities.', 403);
      }

      const activityId = getRequiredParam(req.params.id, 'id');
      const { approvalStatus } = req.body;
      if (!approvalStatus) {
        throw new AppError('approvalStatus is required.', 400);
      }

      const validStatuses = ['Approved', 'Pending_Review', 'Rejected', 'Archived'];
      if (!validStatuses.includes(approvalStatus)) {
        throw new AppError(`Invalid approvalStatus. Allowed values: ${validStatuses.join(', ')}`, 400);
      }

      // Fetch activity from database to establish authoritative class and subject boundaries
      const existing = await prisma.activity.findUnique({
        where: { id: activityId },
        select: { id: true, className: true, subject: true, approvalStatus: true, customization: true },
      });
      if (!existing) {
        throw new AppError('Activity not found.', 404);
      }

      // Enforce server-side authorization:
      // School Administrators have school-wide approval authority
      if (req.user.role === 'admin') {
        // Admin allowed
      } else if (req.user.role === 'teacher') {
        const custom = existing.customization as Record<string, any> | null;
        const createdById = custom?.createdById || custom?.teacherId || undefined;

        const userContext: UserAuthContext = {
          userId: req.user.userId,
          role: req.user.role,
          usernameOrEmail: req.user.usernameOrEmail,
          classId: req.user.classId,
        };

        const activityContext: ActivityAccessContext = {
          id: existing.id,
          classGroupId: existing.className || undefined,
          subject: existing.subject || undefined,
          createdById,
          approvalStatus: existing.approvalStatus as any,
        };

        // Asynchronously evaluate fine-grained assignments via Prisma DB / RbacService
        const authResult = await RbacService.getInstance().canReviewOrApproveActivityAsync(userContext, activityContext);
        if (!authResult.allowed) {
          throw new AppError(`Forbidden: ${authResult.message}`, 403);
        }
      } else {
        throw new AppError('Forbidden: Insufficient permissions for activity approval governance.', 403);
      }

      const updated = await prisma.activity.update({
        where: { id: activityId },
        data: { approvalStatus: frontendApprovalToDb(approvalStatus as ApprovalStatus) },
        include: { questions: true },
      });
      res.json({ success: true, activity: mapDbActivity(updated) });
    } catch (err) {
      next(err);
    }
  },

  async updateActivity(req: Request, res: Response, next: NextFunction) {
    try {
      const activityId = getRequiredParam(req.params.id, 'id');
      const { name, difficulty, customization } = req.body;
      const data: Record<string, unknown> = {};
      if (name !== undefined) data.name = name;
      if (difficulty !== undefined) data.difficulty = difficulty;
      if (customization !== undefined) data.customization = customization;

      const updated = await prisma.activity.update({
        where: { id: activityId },
        data: data as never,
        include: { questions: true },
      });
      res.json({ success: true, activity: mapDbActivity(updated) });
    } catch (err) {
      next(err);
    }
  },
};
