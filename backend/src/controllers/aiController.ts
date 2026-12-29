import { Request, Response, NextFunction } from 'express';
import { prisma } from '../config/prisma';
import { AppError } from '../middleware/errorHandler';
import { ENV } from '../config/env';
import { resolveTextbookContext } from '../services/rag/context.service';
import { RagVarkGenerationService } from '../services/rag/ragVarkGeneration.service';
import { PilotAccessControlService } from '../services/rag/pilotAccessControl.service';
import { MetricsService } from '../services/telemetry/metrics.service';
import {
  ConceptExtractionService,
  ConceptGenerationService,
  ModalityGenerationService,
  ActivityGenerationService,
  QualityValidationService,
  AssessmentGenerationService,
  AiProviderService,
  ModalityActivityGenerator,
  ActivityPersistenceService,
  AnswerEvaluationService,
  VisualDiagramGeneratorService,
  KinestheticActivityGeneratorService,
} from '../services/ai';
import { AudioGenerationService } from '../services/audio/audioGeneration.service';
import { VisualCardDeckService } from '../services/visual/visualCardDeck.service';
import { VisualPairGeneratorService } from '../services/visual/visualPairGenerator.service';
import { ReadWriteTaskGeneratorService } from '../services/readWrite/readWriteTaskGenerator.service';
import { MultimodalAssessmentOrchestrator } from '../services/multimodal/multimodalOrchestrator.service';
import { UniversalImageEngineService } from '../services/visual/universalImageEngine.service';
import { mapDbActivity } from '../utils/mappers';
import { ActivityCategory, DifficultyLevel, ModalityKey } from '../../../shared/types';

export const aiController = {
  /**
   * Extract Concept Knowledge Map from uploaded textbook or direct text
   */
  async extractConcepts(req: Request, res: Response, next: NextFunction) {
    try {
      const { textbookId, className, subject, chapter, topic, forceRefresh } = req.body;
      if (!className || !subject || !chapter || !topic) {
        throw new AppError('className, subject, chapter, and topic are required.', 400);
      }

      let excerpt = '';
      let excerptSource: 'textbook_grounded' | 'custom_excerpt' | 'fallback_no_textbook' = 'textbook_grounded';

      if (textbookId) {
        const textbook = await prisma.textbook.findUnique({
          where: { id: textbookId },
        });
        if (!textbook) throw new AppError('Textbook not found.', 404);
        if (!textbook.extractedRawText) {
          throw new AppError('Textbook has no readable text extracted.', 400);
        }
        const resolved = await resolveTextbookContext({
          textbookId,
          rawText: textbook.extractedRawText,
          chapterTitle: chapter,
          topicTitle: topic,
        });
        excerpt = resolved.context;
      } else if (req.body.excerpt && req.body.excerpt.trim().length > 50) {
        // Caller provided a meaningful custom excerpt — use it as grounding text
        excerpt = req.body.excerpt;
        excerptSource = 'custom_excerpt';
      } else {
        // No textbook ID and no real excerpt — AI will produce non-textbook-grounded content
        excerpt = req.body.excerpt || `Subject: ${subject}\nChapter: ${chapter}\nTopic: ${topic}`;
        excerptSource = 'fallback_no_textbook';
        console.warn(
          `[aiController.extractConcepts] WARNING: No textbookId provided for topic "${topic}" in chapter "${chapter}". ` +
          `AI will generate non-textbook-grounded content. Upload a textbook and provide its ID to ground content in real material.`
        );
      }

      let sourceMaterialWarning: string | undefined;
      const wordCount = excerpt.split(/\s+/).filter(Boolean).length;
      if (wordCount < 40) {
        sourceMaterialWarning = `Limited textbook source text found for "${topic}" (${wordCount} words; mostly exercise prompt or table header). Generation utilized surrounding chapter context for educational grounding.`;
      }

      const result = await ConceptExtractionService.extractConcepts({
        className,
        subject,
        chapter,
        topic,
        excerpt,
        forceRefresh: !!forceRefresh,
      });

      res.json({
        success: true,
        conceptMap: result.conceptMap,
        isCached: result.isCached,
        source: result.source,
        excerptSource,
        sourceMaterialWarning,
      });
    } catch (err) {
      next(err);
    }
  },

  /**
   * Generate age-adapted conceptual explanation
   */
  async generateConceptExplanation(req: Request, res: Response, next: NextFunction) {
    try {
      const { className, subject, chapter, topic, conceptMap, forceRefresh } = req.body;
      if (!className || !subject || !topic || !conceptMap) {
        throw new AppError('className, subject, topic, and conceptMap are required.', 400);
      }

      const result = await ConceptGenerationService.generateExplanation({
        className,
        subject,
        chapter: chapter || topic,
        topic,
        conceptMap,
        forceRefresh: !!forceRefresh,
      });

      res.json({
        success: true,
        explanation: result.explanation,
        isCached: result.isCached,
        source: result.source,
      });
    } catch (err) {
      next(err);
    }
  },

  /**
   * Generate 4 multimodal representations (Visual, Auditory, Read/Write, Kinesthetic)
   */
  async generateModalities(req: Request, res: Response, next: NextFunction) {
    try {
      const { className, subject, chapter, topic, conceptMap, forceRefresh } = req.body;
      if (!className || !subject || !topic || !conceptMap) {
        throw new AppError('className, subject, topic, and conceptMap are required.', 400);
      }

      const result = await ModalityGenerationService.generateAllModalities({
        className,
        subject,
        chapter: chapter || topic,
        topic,
        conceptMap,
        forceRefresh: !!forceRefresh,
      });

      res.json({
        success: true,
        modalities: result.modalities,
        isCached: result.isCached,
        source: result.source,
      });
    } catch (err) {
      next(err);
    }
  },

  /**
   * Batch generate activities for all 4 modalities in one single operation
   */
  async generateBatchActivities(req: Request, res: Response, next: NextFunction) {
    try {
      const { textbookId, className, subject, chapter, topic, subtopic, category, difficulty, forceRefresh } = req.body;
      if (!className || !subject || !chapter || !topic) {
        throw new AppError('className, subject, chapter, and topic are required.', 400);
      }

      let chapterContext = '';
      let textbookSource = '';

      if (textbookId) {
        const textbook = await prisma.textbook.findUnique({ where: { id: textbookId } });
        if (!textbook) throw new AppError('Textbook not found.', 404);
        textbookSource = textbook.originalName;
        if (textbook.extractedRawText) {
          const resolved = await resolveTextbookContext({
            textbookId,
            rawText: textbook.extractedRawText,
            chapterTitle: chapter,
            topicTitle: topic,
            queryHint: subtopic,
          });
          chapterContext = resolved.context;
        }
      }

      const activitiesMap = await ActivityGenerationService.generateFourModalityBatch({
        className,
        subject,
        chapter,
        topic,
        subtopic,
        category: (category as ActivityCategory) || 'games_puzzles',
        difficulty: (difficulty as DifficultyLevel) || 'Medium',
        chapterContext,
        forceRefresh: !!forceRefresh,
      });

      const modalities: ModalityKey[] = ['visual', 'auditory', 'read_write', 'kinesthetic'];
      const createdActivities = [];

      for (const mod of modalities) {
        const gen = activitiesMap[mod];
        if (!gen) continue;

        const created = await prisma.activity.create({
          data: {
            name: gen.name,
            modality: mod,
            category: (category as ActivityCategory) || 'games_puzzles',
            gameType: gen.gameType,
            className,
            subject,
            chapter,
            topic,
            subtopic,
            originalDifficulty: (difficulty as DifficultyLevel) || 'Medium',
            difficulty: (difficulty as DifficultyLevel) || 'Medium',
            targetAbility: gen.targetAbility,
            scoringMethod: 'correctness_only',
            approvalStatus: 'Pending_Review',
            textbookId: textbookId || null,
            textbookSource: textbookSource || undefined,
            aiGenerated: true,
            generationSource: 'ai_groq',
            estimatedMinutes: gen.estimatedMinutes,
            starReward: gen.starReward,
            customization: gen.customization as never,
            questions: {
              create: gen.questions.map((q, idx) => ({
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

        createdActivities.push(mapDbActivity(created));
      }

      res.status(201).json({
        success: true,
        activities: createdActivities,
      });
    } catch (err) {
      next(err);
    }
  },

  /**
   * Generate assessment questions across 4 modalities
   */
  async generateAssessment(req: Request, res: Response, next: NextFunction) {
    try {
      const { className, subject, chapter, topic, conceptMap, questionCount, difficulty, forceRefresh } = req.body;
      if (!className || !subject || !topic || !conceptMap) {
        throw new AppError('className, subject, topic, and conceptMap are required.', 400);
      }

      const result = await AssessmentGenerationService.generateAssessment({
        className,
        subject,
        chapter: chapter || topic,
        topic,
        conceptMap,
        questionCount: questionCount ? Number(questionCount) : 8,
        difficulty: (difficulty as DifficultyLevel) || 'Medium',
        forceRefresh: !!forceRefresh,
      });

      res.json({
        success: true,
        assessment: result.assessment,
        isCached: result.isCached,
        source: result.source,
      });
    } catch (err) {
      next(err);
    }
  },

  /**
   * Save generated assessment and its questions into PostgreSQL and assign to class groups
   */
  async saveGeneratedAssessment(req: Request, res: Response, next: NextFunction) {
    try {
      const { assessment, classIds, publishNow } = req.body;
      if (!assessment || !Array.isArray(classIds) || classIds.length === 0) {
        throw new AppError('assessment data and classIds array are required.', 400);
      }

      // Never persist a question that cannot be graded faithfully (no real options / bad answer key).
      const checked = QualityValidationService.validateAndRepairAssessment({
        ...assessment,
        questions: Array.isArray(assessment.questions) ? assessment.questions.map((q: any) => ({ ...q })) : [],
      });
      if (!checked.isValid || !checked.assessment) {
        throw new AppError(`This assessment cannot be saved: ${checked.errors.join('; ')}`, 422);
      }
      assessment.questions = checked.assessment.questions;

      // Group questions by modality to create 4 cohesive assessment activities
      const modalities: ModalityKey[] = ['kinesthetic', 'auditory', 'visual', 'read_write'];
      const createdActivityIds: string[] = [];

      for (const mod of modalities) {
        const modQuestions = assessment.questions.filter((q: any) => q.modality === mod);
        if (modQuestions.length === 0) continue;

        const firstQ = modQuestions[0];
        const activity = await prisma.activity.create({
          data: {
            name: `${assessment.topic} — ${mod.toUpperCase()} Assessment Section`,
            modality: mod,
            category: 'question_sets',
            gameType: 'Question Set',
            className: assessment.className,
            subject: assessment.subject,
            chapter: assessment.chapter,
            topic: assessment.topic,
            originalDifficulty: (firstQ.difficulty as DifficultyLevel) || 'Medium',
            difficulty: (firstQ.difficulty as DifficultyLevel) || 'Medium',
            targetAbility: `Comprehensive ${mod} conceptual evaluation`,
            scoringMethod: 'correctness_only',
            approvalStatus: 'Approved',
            aiGenerated: true,
            generationSource: 'ai_groq',
            estimatedMinutes: Math.max(5, modQuestions.length * 2),
            starReward: modQuestions.length * 5,
            customization: {
              gameTheme: `${assessment.topic} Diagnostic Evaluation`,
              backgroundStyle: 'Standard Assessment Mode',
              objects: [assessment.topic],
              visualsDescription: `Standardized ${mod} questions testing ${assessment.topic}`,
              mission: `Demonstrate mastery in the ${mod} section.`,
              instructions: 'Read each prompt carefully, formulate your answer, and verify your reasoning.',
              vocabulary: [assessment.topic],
              scenario: `Diagnostic testing on ${assessment.chapter}.`,
              rewardSteps: ['Complete all questions', 'Submit for evaluation'],
              progressStages: ['Section In Progress', 'Section Completed'],
              // Persist per-question structured visual diagrams keyed by orderIndex (zero schema migration)
              questionVisuals: modQuestions.reduce((acc: Record<string, any>, q: any, idx: number) => {
                if (q.visualDiagram) acc[String(idx)] = q.visualDiagram;
                return acc;
              }, {}),
              // Persist per-question topic-specific kinesthetic specs keyed by orderIndex (zero schema migration)
              questionKinesthetics: modQuestions.reduce((acc: Record<string, any>, q: any, idx: number) => {
                if (q.kinestheticActivity) acc[String(idx)] = q.kinestheticActivity;
                return acc;
              }, {}),
            } as never,
            questions: {
              create: modQuestions.map((q: any, idx: number) => ({
                type: 'academic',
                // A context paragraph (narration / passage / picture description) is stored ahead of the
                // question, separated by a blank line. The student app renders it as a context card.
                prompt: q.contextSnippet ? `${String(q.contextSnippet).trim()}\n\n${q.prompt}` : q.prompt,
                options: q.options,
                correctIndex: q.correctIndex,
                hint: q.hint || undefined,
                explanation: q.explanation || undefined,
                orderIndex: idx,
              })),
            },
          },
        });

        createdActivityIds.push(activity.id);
      }

      // Create the Assessment record
      const isPublished = !!publishNow;
      const createdAssessment = await prisma.assessment.create({
        data: {
          name: assessment.name,
          description: assessment.description || `Assessment on ${assessment.topic}`,
          status: isPublished ? 'Published' : 'Draft',
          publishedAt: isPublished ? new Date() : null,
          allowRetake: true,
          retakeCondition: 'Permitted once per term upon Admin review',
          classes: {
            create: classIds.map((cid: string) => ({
              classId: cid,
            })),
          },
          activities: {
            create: createdActivityIds.map((actId: string, idx: number) => ({
              activityId: actId,
              orderIndex: idx + 1,
              scoringMethod: 'correctness_only',
            })),
          },
        },
        include: {
          classes: true,
          activities: { include: { activity: { include: { questions: true } } } },
        },
      });

      res.status(201).json({
        success: true,
        assessmentId: createdAssessment.id,
        assessment: createdAssessment,
        message: `Assessment "${assessment.name}" successfully saved in PostgreSQL and assigned to ${classIds.length} class(es).`,
      });
    } catch (err) {
      next(err);
    }
  },

  /**
   * Dedicated Natural Language Activity Generator
   * Transforms teacher free-text descriptions into executable ActivitySpecifications
   */
  async generateCustomActivity(req: Request, res: Response, next: NextFunction) {
    try {
      const {
        textbookId,
        className,
        subject,
        chapter,
        topic,
        concept,
        difficulty,
        modality,
        teacherInstruction,
        learningObjective,
        forceRefresh,
      } = req.body;

      if (!className || !subject || !topic) {
        throw new AppError('className, subject, and topic are required.', 400);
      }

      let sourceContext = '';
      if (textbookId) {
        const textbook = await prisma.textbook.findUnique({ where: { id: textbookId } });
        if (textbook?.extractedRawText) {
          const resolved = await resolveTextbookContext({
            textbookId,
            rawText: textbook.extractedRawText,
            chapterTitle: chapter || topic,
            topicTitle: topic,
            queryHint: [concept, teacherInstruction, learningObjective].filter(Boolean).join(' '),
          });
          sourceContext = resolved.context;
        }
      }

      const result = await ModalityActivityGenerator.generateActivitySpecification({
        className,
        subject,
        chapter: chapter || topic,
        topic,
        concept,
        difficulty: (difficulty as DifficultyLevel) || 'Medium',
        modality: (modality as ModalityKey) || undefined,
        teacherInstruction,
        learningObjective,
        sourceContext,
        forceRefresh: !!forceRefresh,
      });

      res.json({
        success: true,
        specification: result.specification,
        isCached: result.isCached,
        source: result.source,
      });
    } catch (err) {
      next(err);
    }
  },

  /**
   * Persists an ActivitySpecification directly into PostgreSQL separately from assessments
   */
  async saveCustomActivity(req: Request, res: Response, next: NextFunction) {
    try {
      const { specification, chapter, textbookId, textbookSource, approvalStatus } = req.body;
      if (!specification || typeof specification !== 'object') {
        throw new AppError('A valid ActivitySpecification object is required.', 400);
      }

      const activity = await ActivityPersistenceService.persistActivitySpecification({
        specification,
        chapter,
        textbookId,
        textbookSource,
        approvalStatus: approvalStatus || 'Approved',
      });

      res.status(201).json({
        success: true,
        activity,
        message: `Activity "${activity.name}" successfully persisted to PostgreSQL database.`,
      });
    } catch (err) {
      next(err);
    }
  },

  /**
   * Controlled RAG VARK Content Generator (Phase 6A + 6C/6D)
   * Strictly gated by PilotAccessControlService (feature flag, emergency kill-switches,
   * cohort boundaries, grade/subject allowlists).
   * No client-side bypass parameter is ever accepted.
   */
  async generateRagVarkContent(req: Request, res: Response, next: NextFunction) {
    const startTime = Date.now();
    try {
      const {
        className,
        subject,
        textbookId,
        chapter,
        topic,
        studentQuestion,
        varkProfile,
        forceRefresh,
        topK,
        saveAsActivity,
        isEvaluationSession,
      } = req.body;

      if (!className || !subject || !topic) {
        throw new AppError('className, subject, and topic are required.', 400);
      }

      // Server-side distributed pilot access control verification
      const access = await PilotAccessControlService.checkAccessAsync({
        user: req.user,
        className,
        subject,
        textbookId: textbookId || undefined,
        isEvaluationSession: Boolean(isEvaluationSession),
      });

      if (!access.allowed) {
        MetricsService.getInstance().recordRagRequest({
          grade: className,
          subject,
          status: access.reason === 'STUDENT_DAILY_QUOTA_EXCEEDED' ? 'rate_limited' :
                  access.reason === 'EMERGENCY_KILL_SWITCH_ACTIVE' ? 'kill_switch' : 'fallback',
          durationMs: Date.now() - startTime,
        });

        return res.status(403).json({
          success: false,
          allowed: false,
          ragEnabled: false,
          reason: access.reason,
          message: access.message,
        });
      }

      if (req.user?.role === 'student' && req.user.userId) {
        PilotAccessControlService.recordStudentRequest(req.user.userId);
      }

      const result = await RagVarkGenerationService.generate({
        studentId: req.user?.userId,
        className,
        subject,
        textbookId: textbookId || '',
        chapter: chapter || topic,
        topic,
        studentQuestion,
        varkProfile,
        forceRefresh: !!forceRefresh,
        topK: topK ? Number(topK) : undefined,
        saveAsActivity: !!saveAsActivity,
        approvalStatus: isEvaluationSession
          ? 'Pending_Review'
          : req.user?.role === 'admin'
            ? 'Approved'
            : 'Pending_Review',
      });

      const totalDurationMs = Date.now() - startTime;

      // Record successful or quality-gate rejected RAG request telemetry
      const cacheTier = result.source?.includes('L1') ? 'L1' : result.source?.includes('L2') ? 'L2' : 'none';
      MetricsService.getInstance().recordRagRequest({
        grade: className,
        subject,
        status: result.isSufficient ? 'success' : 'fallback',
        durationMs: totalDurationMs,
        tokensConsumed: { prompt: 2800, completion: 530 },
        cacheTier,
      });

      res.status(result.isSufficient ? 200 : 422).json({
        ...result,
        totalDurationMs,
      });
    } catch (err) {
      MetricsService.getInstance().recordRagRequest({
        grade: req.body?.className || 'unknown',
        subject: req.body?.subject || 'unknown',
        status: 'failed',
        durationMs: Date.now() - startTime,
      });
      next(err);
    }
  },

  /**
   * Phase 9B: Intelligent Student Answer Evaluation Engine
   * Evaluates student's written response against textbook-grounded concepts with partial credit rubric.
   */
  async evaluateStudentAnswer(req: Request, res: Response, next: NextFunction) {
    try {
      const {
        grade,
        subject,
        topic,
        question,
        referenceAnswer,
        studentAnswer,
        rubricCriteria,
        textbookId,
        maxScore,
      } = req.body;

      if (!grade || !subject || !topic || !question || !studentAnswer) {
        throw new AppError('grade, subject, topic, question, and studentAnswer are required.', 400);
      }

      const evaluation = await AnswerEvaluationService.evaluateAnswer({
        grade,
        subject,
        topic,
        question,
        referenceAnswer,
        studentAnswer,
        rubricCriteria,
        textbookId,
        maxScore: maxScore ? Number(maxScore) : 10,
      });

      res.json({
        success: true,
        evaluation,
      });
    } catch (err) {
      next(err);
    }
  },

  /**
   * Unified Learning Space & Quiz Generator (UX Flow Overhaul)
   * Orchestrates:
   * 1. Document grounding (hybrid RAG via RagVarkGenerationService when indexed chunks exist,
   *    falling back to textbook excerpt extraction for unindexed PDFs).
   * 2. Quad-modal VARK learning pack (visual diagram, auditory narration, read/write, kinesthetic).
   * 3. Balanced VARK questionnaire draft ready for Step 3 teacher review.
   */
  async generateLearningSpace(req: Request, res: Response, next: NextFunction) {
    const startTime = Date.now();
    try {
      const {
        textbookId,
        className,
        subject,
        chapter,
        topic,
        questionCount,
        difficulty,
        studentQuestion,
      } = req.body;

      if (!className || !subject || !topic) {
        throw new AppError('className, subject, and topic are required.', 400);
      }

      const chapterLabel = chapter || topic;
      const targetDifficulty = (difficulty as DifficultyLevel) || 'Medium';
      const targetQuestions = Math.max(4, Math.min(16, Number(questionCount) || 8));

      // Check if textbook has indexed pgvector chunks
      let indexedChunkCount = 0;
      if (textbookId) {
        indexedChunkCount = await prisma.textbookChunk.count({
          where: { textbookId },
        });
      }

      let conceptExplanation = '';
      let conceptTitle = topic;
      let modalities: any = null;
      let sourceReferences: any[] = [];
      let retrievalDiagnostics: any = null;
      let ragSource = 'rag_groq';

      if (textbookId && indexedChunkCount > 0 && ENV.ragEnabled) {
        const ragRes = await RagVarkGenerationService.generate({
          studentId: req.user?.userId,
          className,
          subject,
          textbookId,
          chapter: chapterLabel,
          topic,
          studentQuestion: studentQuestion || undefined,
          topK: 5,
          forceRefresh: false,
          saveAsActivity: false,
          approvalStatus: 'Pending_Review',
        });

        if (ragRes.isSufficient && ragRes.modalities) {
          conceptTitle = ragRes.conceptTitle || topic;
          conceptExplanation = ragRes.conceptExplanation || '';
          modalities = ragRes.modalities;
          sourceReferences = ragRes.sourceReferences || [];
          retrievalDiagnostics = ragRes.retrievalDiagnostics || null;
          ragSource = ragRes.source;
        }
      }

      // Build grounded excerpt for assessment generation (uses RAG context if available, else textbook raw text)
      let excerpt = conceptExplanation;
      if (!excerpt && textbookId) {
        const tb = await prisma.textbook.findUnique({ where: { id: textbookId } });
        if (tb?.extractedRawText) {
          const resolved = await resolveTextbookContext({
            textbookId,
            rawText: tb.extractedRawText,
            chapterTitle: chapterLabel,
            topicTitle: topic,
          });
          excerpt = resolved.context;
        }
      }
      if (!excerpt) {
        excerpt = `Subject: ${subject}\nGrade: ${className}\nChapter: ${chapterLabel}\nTopic: ${topic}`;
      }

      // Reuse RAG's grounded output as the concept map when sufficient (saves a full ~3k-token Groq call!)
      let conceptMap: any = null;
      if (modalities && conceptExplanation) {
        const vocabTerms = Array.isArray(modalities?.readWrite?.vocabulary)
          ? modalities.readWrite.vocabulary
          : [];
        conceptMap = {
          topicTitle: conceptTitle || topic,
          gradeLevel: className,
          subject,
          mainConcepts: [conceptTitle || topic, conceptExplanation.slice(0, 400)],
          supportingConcepts: [],
          definitions: vocabTerms.slice(0, 6).map((v: any) => ({
            term: String(v.term || topic),
            definition: String(v.definition || conceptExplanation.slice(0, 120)),
          })),
          keyTerminology: vocabTerms.map((v: any) => String(v.term)).filter(Boolean),
          processesAndMechanisms: [],
          causeAndEffect: [],
          sequencesAndStages: [],
          comparisons: [],
          realWorldApplications: [],
          importantFacts: [conceptExplanation.slice(0, 400)],
          misconceptions: [],
          learningObjectives: [`Understand ${conceptTitle || topic}`],
          recommendedDiagrams: [],
          prerequisiteKnowledge: [],
          sourceReferences: sourceReferences.map((r: any) => r.topicTitle || r.chapterTitle).filter(Boolean),
        };
      } else {
        const conceptRes = await ConceptExtractionService.extractConcepts({
          className,
          subject,
          chapter: chapterLabel,
          topic,
          excerpt,
        });
        conceptMap = conceptRes.conceptMap;
      }

      if (!modalities) {
        const modRes = await ModalityGenerationService.generateAllModalities({
          className,
          subject,
          chapter: chapterLabel,
          topic,
          conceptMap,
        });
        modalities = modRes.modalities;
        ragSource = modRes.source;
      }

      const assessmentRes = await AssessmentGenerationService.generateAssessment({
        className,
        subject,
        chapter: chapterLabel,
        topic,
        conceptMap,
        questionCount: targetQuestions,
        difficulty: targetDifficulty,
      });

      res.json({
        success: true,
        totalDurationMs: Date.now() - startTime,
        usedRag: indexedChunkCount > 0 && ENV.ragEnabled && sourceReferences.length > 0,
        learningSpace: {
          conceptTitle,
          className,
          subject,
          chapter: chapterLabel,
          topic,
          textbookId: textbookId || null,
          conceptExplanation: conceptExplanation || conceptMap.mainConcepts.join('. '),
          modalities,
          sourceReferences,
          retrievalDiagnostics,
          source: ragSource,
        },
        assessmentDraft: assessmentRes.assessment,
      });
    } catch (err) {
      next(err);
    }
  },

  /**
   * Universal Visual Diagram Generator: generates a safe, topic-specific, grade-appropriate
   * inline SVG or structured diagram for ANY topic/subject/question.
   * Optionally persists it onto Activity.customization.questionVisuals when activityId is provided.
   */
  async generateVisualDiagram(req: Request, res: Response, next: NextFunction) {
    try {
      const {
        activityId,
        questionId,
        orderIndex,
        className,
        subject,
        topic,
        contextSnippet,
        prompt,
        options,
        correctAnswer,
        forceAi,
      } = req.body;

      if (!prompt || typeof prompt !== 'string' || prompt.trim().length < 3) {
        throw new AppError('prompt is required to generate a visual diagram.', 400);
      }

      let resolvedClassName = String(className || 'Class 4');
      let resolvedSubject = subject ? String(subject) : undefined;
      let resolvedTopic = topic ? String(topic) : undefined;
      let resolvedCorrectAnswer = correctAnswer ? String(correctAnswer) : undefined;
      let resolvedOrderIndex: number | null = typeof orderIndex === 'number' ? orderIndex : null;

      let activityRecord: any = null;
      if (activityId && typeof activityId === 'string') {
        activityRecord = await prisma.activity.findUnique({
          where: { id: activityId },
          include: { questions: { orderBy: { orderIndex: 'asc' } } },
        });
        if (activityRecord) {
          resolvedClassName = className || activityRecord.className || resolvedClassName;
          resolvedSubject = resolvedSubject || activityRecord.subject;
          resolvedTopic = resolvedTopic || activityRecord.topic;
          const qMatch = questionId
            ? activityRecord.questions.find((q: any) => q.id === questionId)
            : resolvedOrderIndex !== null
              ? activityRecord.questions.find((q: any) => q.orderIndex === resolvedOrderIndex)
              : null;
          if (qMatch) {
            resolvedOrderIndex = qMatch.orderIndex;
            const opts = Array.isArray(qMatch.options) ? qMatch.options : [];
            if (!resolvedCorrectAnswer && typeof qMatch.correctIndex === 'number' && opts[qMatch.correctIndex]) {
              resolvedCorrectAnswer = String(opts[qMatch.correctIndex]);
            }
          }
        }
      }

      const result = await VisualDiagramGeneratorService.generateVisualForQuestion(
        {
          className: resolvedClassName,
          subject: resolvedSubject,
          topic: resolvedTopic,
          contextSnippet: contextSnippet || null,
          prompt,
          options: Array.isArray(options) ? options.map(String) : [],
          correctAnswer: resolvedCorrectAnswer,
        },
        { forceAi: Boolean(forceAi), useCache: !forceAi }
      );

      // Persist onto the Activity's customization.questionVisuals so all students immediately see it
      if (activityRecord && resolvedOrderIndex !== null) {
        const existingCustom = (activityRecord.customization && typeof activityRecord.customization === 'object')
          ? (activityRecord.customization as Record<string, any>)
          : {};
        const existingVisuals = (existingCustom.questionVisuals && typeof existingCustom.questionVisuals === 'object')
          ? { ...existingCustom.questionVisuals }
          : {};
        existingVisuals[String(resolvedOrderIndex)] = result.diagram;
        await prisma.activity.update({
          where: { id: activityRecord.id },
          data: {
            customization: {
              ...existingCustom,
              questionVisuals: existingVisuals,
            },
          },
        });
      }

      res.json({
        success: true,
        diagram: result.diagram,
        source: result.source,
        persisted: Boolean(activityRecord && resolvedOrderIndex !== null),
      });
    } catch (err) {
      next(err);
    }
  },

  /**
   * Topic-Specific Kinesthetic Activity Generator: generates ONE tailored interactive
   * hands-on activity spec for ANY topic/subject/question.
   * Optionally persists it onto Activity.customization.questionKinesthetics when activityId is provided.
   */
  async generateKinestheticActivity(req: Request, res: Response, next: NextFunction) {
    try {
      const {
        activityId,
        questionId,
        orderIndex,
        className,
        subject,
        topic,
        contextSnippet,
        prompt,
        options,
        correctAnswer,
        forceRefresh,
        lockedKind,
        lockedLabType,
        previousActivity,
        portionIndex,
      } = req.body;

      if (!prompt || typeof prompt !== 'string' || prompt.trim().length < 3) {
        throw new AppError('prompt is required to generate a kinesthetic activity.', 400);
      }

      let resolvedClassName = String(className || 'Class 4');
      let resolvedSubject = subject ? String(subject) : undefined;
      let resolvedTopic = topic ? String(topic) : undefined;
      let resolvedCorrectAnswer = correctAnswer ? String(correctAnswer) : undefined;
      let resolvedOrderIndex: number | null = typeof orderIndex === 'number' ? orderIndex : null;

      let activityRecord: any = null;
      if (activityId && typeof activityId === 'string') {
        activityRecord = await prisma.activity.findUnique({
          where: { id: activityId },
          include: { questions: { orderBy: { orderIndex: 'asc' } } },
        });
        if (activityRecord) {
          resolvedClassName = className || activityRecord.className || resolvedClassName;
          resolvedSubject = resolvedSubject || activityRecord.subject;
          resolvedTopic = resolvedTopic || activityRecord.topic;
          const qMatch = questionId
            ? activityRecord.questions.find((q: any) => q.id === questionId)
            : resolvedOrderIndex !== null
              ? activityRecord.questions.find((q: any) => q.orderIndex === resolvedOrderIndex)
              : null;
          if (qMatch) {
            resolvedOrderIndex = qMatch.orderIndex;
            const opts = Array.isArray(qMatch.options) ? qMatch.options : [];
            if (!resolvedCorrectAnswer && typeof qMatch.correctIndex === 'number' && opts[qMatch.correctIndex]) {
              resolvedCorrectAnswer = String(opts[qMatch.correctIndex]);
            }
          }
        }
      }

      const result = await KinestheticActivityGeneratorService.generateActivityForQuestion(
        {
          className: resolvedClassName,
          subject: resolvedSubject,
          topic: resolvedTopic,
          contextSnippet: contextSnippet || null,
          prompt,
          options: Array.isArray(options) ? options.map(String) : [],
          correctAnswer: resolvedCorrectAnswer,
          ...(lockedKind ? { lockedKind } : {}),
          ...(lockedLabType ? { lockedLabType } : {}),
          ...(previousActivity ? { previousActivity } : {}),
          ...(typeof portionIndex === 'number' ? { portionIndex } : {}),
        },
        { useCache: !forceRefresh }
      );

      if (activityRecord && resolvedOrderIndex !== null) {
        const existingCustom = (activityRecord.customization && typeof activityRecord.customization === 'object')
          ? (activityRecord.customization as Record<string, any>)
          : {};
        const existingKin = (existingCustom.questionKinesthetics && typeof existingCustom.questionKinesthetics === 'object')
          ? { ...existingCustom.questionKinesthetics }
          : {};
        existingKin[String(resolvedOrderIndex)] = result.activity;
        await prisma.activity.update({
          where: { id: activityRecord.id },
          data: {
            customization: {
              ...existingCustom,
              questionKinesthetics: existingKin,
            },
          },
        });
      }

      res.json({
        success: true,
        activity: result.activity,
        source: result.source,
        persisted: Boolean(activityRecord && resolvedOrderIndex !== null),
      });
    } catch (err) {
      next(err);
    }
  },

  /**
   * Multimodal Visual Card-Jumble Deck Generator (4 / 8 / 12 cards scaled by level & standard)
   */
  async generateVisualCardDeck(req: Request, res: Response, next: NextFunction) {
    try {
      const { className, subject, topic, contextSnippet, level, difficulty, forceAi, seed } = req.body;
      if (!topic || typeof topic !== 'string' || topic.trim().length < 2) {
        throw new AppError('topic is required to generate a visual card deck.', 400);
      }
      const parsedLevel = level === 1 || level === 2 || level === 3 ? level : undefined;
      const deck = await VisualCardDeckService.generateCardDeck({
        className: String(className || 'Class 4'),
        subject: subject ? String(subject) : undefined,
        topic: topic.trim(),
        contextSnippet: contextSnippet || null,
        level: parsedLevel,
        difficulty,
        forceAi: Boolean(forceAi),
        seed: seed ? String(seed) : undefined,
      });
      res.json({ success: true, deck });
    } catch (err) {
      next(err);
    }
  },

  /**
   * Paired Correct-vs-Distractor Diagram Generator (Visual Spot-Correct & Cross-Modal Audio->Visual)
   */
  async generateVisualPair(req: Request, res: Response, next: NextFunction) {
    try {
      const { className, subject, topic, contextSnippet, narrationScript, mode, forceAi } = req.body;
      if (!topic || typeof topic !== 'string' || topic.trim().length < 2) {
        throw new AppError('topic is required to generate a visual diagram pair.', 400);
      }
      const pair = await VisualPairGeneratorService.generateVisualPair({
        className: String(className || 'Class 4'),
        subject: subject ? String(subject) : undefined,
        topic: topic.trim(),
        contextSnippet: contextSnippet || null,
        narrationScript: narrationScript || null,
        mode: mode === 'audio_to_visual_match' ? 'audio_to_visual_match' : 'visual_spot_correct',
        forceAi: Boolean(forceAi),
      });
      res.json({ success: true, pair });
    } catch (err) {
      next(err);
    }
  },

  /**
   * Neural Audio TTS Generator (Groq Orpheus w/ content-addressed .wav cache + safe browser fallback)
   */
  async generateAudioNarration(req: Request, res: Response, next: NextFunction) {
    try {
      const { text, voice, speed, forceRefresh } = req.body;
      if (!text || typeof text !== 'string' || text.trim().length < 4) {
        throw new AppError('text is required to synthesize audio.', 400);
      }
      const audioMeta = await AudioGenerationService.synthesizeSpeech({
        text: text.trim(),
        voice: voice ? String(voice) : undefined,
        speed: typeof speed === 'number' ? speed : undefined,
        forceRefresh: Boolean(forceRefresh),
      });
      res.json({ success: true, audioMeta });
    } catch (err) {
      next(err);
    }
  },

  /**
   * Structured Read/Write Task Generator (Cloze, Sentence Sequence, or Rubric Short Answer)
   */
  async generateReadWriteTask(req: Request, res: Response, next: NextFunction) {
    try {
      const { className, subject, topic, contextSnippet, mode, difficulty } = req.body;
      if (!topic || typeof topic !== 'string' || topic.trim().length < 2) {
        throw new AppError('topic is required to generate a read/write task.', 400);
      }
      const task = await ReadWriteTaskGeneratorService.generateTask({
        className: String(className || 'Class 4'),
        subject: subject ? String(subject) : undefined,
        topic: topic.trim(),
        contextSnippet: contextSnippet || null,
        mode,
        difficulty,
      });
      res.json({ success: true, task });
    } catch (err) {
      next(err);
    }
  },

  /**
   * Unified Multimodal VARK Assessment Generator: creates coordinated Visual Card-Jumble,
   * Spot-Correct Diagram, Neural Audio->MCQ, Cross-Modal Audio->Visual 2-Image Match,
   * Read/Write Suite, and Kinesthetic Activity from one PDF topic.
   * All created activities are forced to Pending_Review.
   */
  async generateMultimodalAssessment(req: Request, res: Response, next: NextFunction) {
    try {
      const {
        textbookId,
        classId,
        className,
        subject,
        chapter,
        topic,
        difficulty,
        cardLevel,
        contextExcerpt,
        saveAsPendingAssessment,
        quizTitle,
      } = req.body;
      if (!topic || typeof topic !== 'string' || topic.trim().length < 2) {
        throw new AppError('topic is required to generate a multimodal assessment.', 400);
      }
      const blueprint = await MultimodalAssessmentOrchestrator.generateBlueprint({
        textbookId: textbookId ? String(textbookId) : undefined,
        classId: classId ? String(classId) : undefined,
        className: String(className || 'Class 4'),
        subject: String(subject || 'Science'),
        chapter: String(chapter || 'Chapter 1'),
        topic: topic.trim(),
        difficulty,
        cardLevel: cardLevel === 1 || cardLevel === 2 || cardLevel === 3 ? cardLevel : undefined,
        contextExcerpt: contextExcerpt ? String(contextExcerpt) : undefined,
        saveAsPendingAssessment: saveAsPendingAssessment !== false,
        quizTitle: quizTitle ? String(quizTitle) : undefined,
      });
      res.status(201).json({ success: true, blueprint });
    } catch (err) {
      next(err);
    }
  },

  /**
   * Spec-Driven Universal Topic Image Engine:
   * LLM first understands textbook topic & builds a detailed EducationalImageSpecification
   * (deciding necessity, main subject, required objects, relationships, composition, labels,
   * grade level, visual style & avoidItems), then generates and validates relevance.
   */
  async generateTopicImage(req: Request, res: Response, next: NextFunction) {
    try {
      const {
        query,
        topic,
        subject,
        className,
        prompt,
        contextSnippet,
        options,
        correctAnswer,
        suppressLabels,
        mode,
        width,
        height,
        forceRefresh,
        activityId,
        questionId,
      } = req.body;
      const target = String(query || topic || '').trim();
      if (target.length < 2) {
        throw new AppError('query or topic is required to generate an image.', 400);
      }

      const image = await UniversalImageEngineService.generateTopicImage({
        query: target,
        topic: topic ? String(topic) : undefined,
        subject: subject ? String(subject) : undefined,
        className: className ? String(className) : undefined,
        questionPrompt: prompt ? String(prompt) : undefined,
        contextSnippet: contextSnippet ? String(contextSnippet) : null,
        options: Array.isArray(options) ? options.map(String) : undefined,
        correctAnswer: correctAnswer ? String(correctAnswer) : undefined,
        suppressLabels: Boolean(suppressLabels),
        mode: mode === 'ai_only' || mode === 'real_photo' ? mode : 'auto',
        width: typeof width === 'number' ? width : undefined,
        height: typeof height === 'number' ? height : undefined,
        forceRefresh: Boolean(forceRefresh),
      });

      if (image.status === 'generated' && image.imageUrl && activityId && questionId) {
        const act = await prisma.activity.findUnique({
          where: { id: String(activityId) },
          include: { questions: { orderBy: { orderIndex: 'asc' } } },
        });
        const q = act?.questions.find((item) => item.id === String(questionId));
        if (act && q) {
          const custom = (act.customization && typeof act.customization === 'object')
            ? { ...(act.customization as Record<string, any>) }
            : {};
          const qImgs = custom.questionImages && typeof custom.questionImages === 'object' ? { ...custom.questionImages } : {};
          qImgs[String(q.orderIndex)] = image.imageUrl;
          await prisma.activity.update({
            where: { id: act.id },
            data: { customization: { ...custom, questionImages: qImgs } },
          });
        }
      }

      res.json({
        success: true,
        status: image.status,
        image,
        specification: image.specification,
        validation: image.validation,
      });
    } catch (err) {
      next(err);
    }
  },

  /**
   * 2x2 Real Picture Choice Grid Generator: LLM designs label-free specs per option,
   * validates color & subject relevance, and caches verified images locally.
   */
  async generateChoiceImageGrid(req: Request, res: Response, next: NextFunction) {
    try {
      const { options, subject, className, topic, prompt, contextSnippet, forceRefresh, activityId, questionId } = req.body;
      if (!Array.isArray(options) || options.length < 2) {
        throw new AppError('At least 2 options are required to build a picture choice grid.', 400);
      }

      const images = await UniversalImageEngineService.generateChoiceImageGrid(
        options.map(String),
        {
          subject: subject ? String(subject) : undefined,
          className: className ? String(className) : undefined,
          topic: topic ? String(topic) : undefined,
          questionPrompt: prompt ? String(prompt) : undefined,
          contextSnippet: contextSnippet ? String(contextSnippet) : null,
          forceRefresh: Boolean(forceRefresh),
        }
      );

      let persisted = false;
      if (activityId && questionId) {
        const act = await prisma.activity.findUnique({
          where: { id: String(activityId) },
          include: { questions: { orderBy: { orderIndex: 'asc' } } },
        });
        const q = act?.questions.find((item) => item.id === String(questionId));
        if (act && q) {
          const custom = (act.customization && typeof act.customization === 'object')
            ? { ...(act.customization as Record<string, any>) }
            : {};
          const gridMap =
            custom.questionChoiceImages && typeof custom.questionChoiceImages === 'object'
              ? { ...custom.questionChoiceImages }
              : {};
          gridMap[String(q.orderIndex)] = images;
          await prisma.activity.update({
            where: { id: act.id },
            data: { customization: { ...custom, questionChoiceImages: gridMap } },
          });
          persisted = true;
        }
      }

      res.json({ success: true, images, persisted });
    } catch (err) {
      next(err);
    }
  },

  /**
   * Diagnostic cache stats
   */
  async getAiStats(req: Request, res: Response) {
    res.json({
      success: true,
      cache: AiProviderService.getCacheStats(),
      aiProvider: process.env.AI_PROVIDER || 'groq',
      model: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile',
    });
  },
};
