/**
 * RAG VARK Generation Service
 * Orchestrates grounded textbook retrieval, quality gating, visual metadata inclusion,
 * Groq LLM generation, schema validation, and teacher review persistence.
 */

import crypto from 'node:crypto';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { AiProviderService } from '../ai/aiProvider.service';
import { RagContextAssemblyService, AssembledContextResult } from './ragContextAssembly.service';
import { RagVarkPrompts, VarkProfileData } from './ragVarkPrompts';
import { QualityValidationService } from '../ai/qualityValidation.service';
import { mapDbActivity } from '../../utils/mappers';
import { RedisService } from '../infrastructure/redis.service';

// ---------------------------------------------------------------------------
// Schemas for Runtime Output Validation
// ---------------------------------------------------------------------------

export const visualElementSchema = z.object({
  id: z.string().default('v1'),
  label: z.string(),
  description: z.string().optional(),
  x: z.number().default(50),
  y: z.number().default(50),
});

export const visualModalitySchema = z.object({
  modality: z.literal('visual').default('visual'),
  title: z.string().default('Visual Exploration'),
  diagramType: z.string().default('annotated_diagram'),
  description: z.string(),
  visualExplanation: z.string(),
  elements: z.array(visualElementSchema).default([]),
  connections: z.array(z.object({ from: z.string(), to: z.string(), label: z.string().optional() })).default([]),
  practiceTask: z.string().optional(),
});

export const audioSegmentSchema = z.object({
  title: z.string(),
  snippet: z.string(),
  listenFor: z.string().optional(),
});

export const auditoryModalitySchema = z.object({
  modality: z.literal('auditory').default('auditory'),
  title: z.string().default('Audio Guided Walkthrough'),
  narrationScript: z.string(),
  soundCues: z.array(z.string()).default([]),
  audioSegments: z.array(audioSegmentSchema).default([]),
  comprehensionCheck: z.object({
    question: z.string(),
    answer: z.string(),
  }).optional(),
});

export const readWriteModalitySchema = z.object({
  modality: z.literal('read_write').default('read_write'),
  title: z.string().default('Guided Reading & Vocabulary'),
  readingPassage: z.string(),
  vocabulary: z.array(z.object({ term: z.string(), definition: z.string() })).default([]),
  fillInTheBlank: z.object({
    sentence: z.string(),
    answer: z.string(),
  }).optional(),
  shortAnswerQuestion: z.object({
    prompt: z.string(),
    sampleAnswer: z.string(),
  }).optional(),
});

export const kinestheticModalitySchema = z.object({
  modality: z.literal('kinesthetic').default('kinesthetic'),
  title: z.string().default('Hands-on Action Activity'),
  activityFormat: z.string().default('manipulative_task'),
  materialsNeeded: z.array(z.string()).default([]),
  stepByStepInstructions: z.array(z.string()).default([]),
  activeChallenge: z.string(),
  expectedOutcome: z.string(),
});

export const practiceQuestionSchema = z.object({
  prompt: z.string(),
  options: z.array(z.string()).min(2),
  correctIndex: z.number().int().min(0),
  hint: z.string().optional(),
  explanation: z.string().optional(),
});

export const ragVarkOutputSchema = z.object({
  conceptTitle: z.string(),
  gradeLevel: z.string(),
  subject: z.string(),
  conceptExplanation: z.string(),
  pedagogicalSequence: z.array(z.string()).default([]),
  modalities: z.object({
    visual: visualModalitySchema,
    auditory: auditoryModalitySchema,
    readWrite: readWriteModalitySchema,
    kinesthetic: kinestheticModalitySchema,
  }),
  practiceQuestions: z.array(practiceQuestionSchema).min(1),
  weakerModalityReinforcement: z.object({
    targetedModality: z.string(),
    rationale: z.string(),
    scaffoldedStep: z.string(),
  }).optional(),
});

export type RagVarkOutput = z.infer<typeof ragVarkOutputSchema>;

// ---------------------------------------------------------------------------
// Service Types
// ---------------------------------------------------------------------------

export interface RagVarkGenerationInput {
  studentId?: string;
  className: string;
  subject: string;
  textbookId: string;
  chapter: string;
  topic: string;
  studentQuestion?: string;
  varkProfile?: VarkProfileData;
  forceRefresh?: boolean;
  topK?: number;
  saveAsActivity?: boolean;
  approvalStatus?: 'Pending_Review' | 'Approved';
}

export interface RagVarkGenerationResult {
  success: boolean;
  isSufficient: boolean;
  sufficiencyStatus: string;
  insufficientContextMessage?: string;
  conceptTitle: string;
  gradeLevel: string;
  subject: string;
  conceptExplanation?: string;
  pedagogicalSequence?: string[];
  modalities?: RagVarkOutput['modalities'];
  practiceQuestions?: RagVarkOutput['practiceQuestions'];
  weakerModalityReinforcement?: RagVarkOutput['weakerModalityReinforcement'];
  sourceReferences: AssembledContextResult['sourceReferences'];
  visualMetadataCount: number;
  createdActivityId?: string;
  approvalStatus?: string;
  retrievalDiagnostics: AssembledContextResult['diagnostics'];
  source: string;
}

export class RagVarkGenerationService {
  /**
   * Main entry point: Executes end-to-end RAG VARK teaching content generation.
   */
  public static async generate(
    input: RagVarkGenerationInput,
    deps?: {
      assembleContext?: typeof RagContextAssemblyService.assemble;
      generateJson?: typeof AiProviderService.generateValidated;
    }
  ): Promise<RagVarkGenerationResult> {
    const assemble = deps?.assembleContext ?? RagContextAssemblyService.assemble;
    const generate = deps?.generateJson ?? AiProviderService.generateValidated.bind(AiProviderService);

    // 1. If studentId is provided but varkProfile is not, attempt to fetch the student's latest assessment snapshot
    let profile = input.varkProfile;
    if (!profile && input.studentId) {
      try {
        const snapshot = await prisma.learningPreferenceSnapshot.findFirst({
          where: { studentId: input.studentId },
          orderBy: { recordedAt: 'desc' },
        });
        if (snapshot) {
          profile = {
            visual: snapshot.visual,
            auditory: snapshot.auditory,
            readWrite: snapshot.readWrite,
            kinesthetic: snapshot.kinesthetic,
          };
        }
      } catch (err) {
        console.warn(`[RagVarkGeneration] Could not fetch student profile: ${err}`);
      }
    }

    // 2. Assemble context: Query Prep -> Hybrid Retrieval -> Quality Gate -> Visual Metadata
    const assembled = await assemble({
      className: input.className,
      subject: input.subject,
      textbookId: input.textbookId,
      chapter: input.chapter,
      topic: input.topic,
      studentQuestion: input.studentQuestion,
      topK: input.topK ?? 5,
    });

    // 3. Quality Gate check: If context is insufficient, return structured insufficient-context response
    if (!assembled.qualityGate.isSufficient) {
      return {
        success: false,
        isSufficient: false,
        sufficiencyStatus: assembled.qualityGate.status,
        insufficientContextMessage:
          assembled.qualityGate.insufficientContextMessage ||
          'Available textbook material does not adequately support generating a grounded explanation.',
        conceptTitle: input.topic,
        gradeLevel: input.className,
        subject: input.subject,
        sourceReferences: assembled.sourceReferences,
        visualMetadataCount: assembled.visualMetadata.length,
        retrievalDiagnostics: assembled.diagnostics,
        source: 'quality_gate_rejection',
      };
    }

    // 4. Construct prompt
    const prompt = RagVarkPrompts.buildTeachingPrompt({
      className: input.className,
      subject: input.subject,
      chapter: input.chapter,
      topic: input.topic,
      studentQuestion: input.studentQuestion,
      textbookExcerpt: assembled.formattedContext,
      visualGuidance: assembled.formattedVisualContext || undefined,
      varkProfile: profile,
    });

    // Build deterministic personalization cache namespace to guarantee strict isolation
    // across students, grades, subjects, textbooks, chapters, topics, student queries, and VARK profiles
    const confSuffix = (profile as any)?.confidence !== undefined ? `_c${(profile as any).confidence}` : '';
    const varkTuple = profile
      ? `v${profile.visual ?? 5}_a${profile.auditory ?? 5}_rw${profile.readWrite ?? 5}_k${profile.kinesthetic ?? 5}${confSuffix}`
      : 'balanced';
    const visualIds = assembled.visualMetadata.map((v) => v.id).sort().join(',');
    const chunkIds = assembled.sourceReferences.map((s) => s.chunkId).sort().join(',');
    const qPart = input.studentQuestion
      ? `|q:${crypto.createHash('sha256').update(input.studentQuestion.trim()).digest('hex').slice(0, 8)}`
      : '';
    const cacheNamespace = `std:${input.studentId || 'anon'}|grd:${input.className}|sub:${input.subject}|tb:${input.textbookId}|ch:${input.chapter}|top:${input.topic}${qPart}|vark:${varkTuple}|vis:${visualIds}|chk:${chunkIds}`;

    // 5. Tier-2 Distributed Cache Check (L1 LRU + L2 Redis)
    let value: RagVarkOutput = undefined as any;
    let isCached = false;
    let model = 'llama-3.3-70b-versatile';

    if (!input.forceRefresh) {
      const tieredCache = await RedisService.getInstance().getCachedResponse<RagVarkOutput>(cacheNamespace);
      if (tieredCache) {
        value = tieredCache.data;
        isCached = true;
        model = `llama-3.3-70b (${tieredCache.tier} cache)`;
      }
    }

    if (!isCached) {
      // Invoke Groq LLM with strict Zod validation
      const generated = await generate<unknown, RagVarkOutput>(
        prompt,
        (raw) => {
          const validated = QualityValidationService.validateWithSchema(
            ragVarkOutputSchema,
            raw,
            'RagVarkContent'
          );
          return validated.isValid && validated.data
            ? { ok: true, value: validated.data }
            : { ok: false, error: validated.errors.join('; ') };
        },
        {
          temperature: 0.3,
          maxOutputTokens: 6000,
          useCache: !input.forceRefresh,
          cacheNamespace,
          promptVersion: 'vark_v1',
        }
      );
      value = generated.value;
      isCached = generated.isCached;
      model = generated.model;

      // Store in L1 Memory + L2 Redis
      await RedisService.getInstance().setCachedResponse(cacheNamespace, value, 86400);
    }

    // 6. Optional: Persist as an Activity with 'Pending_Review' approval status (Teacher-in-the-loop)
    let createdActivityId: string | undefined;
    const approvalStatus = input.approvalStatus || 'Pending_Review';

    if (input.saveAsActivity) {
      try {
        const created = await prisma.activity.create({
          data: {
            name: `${value.conceptTitle} — Multimodal Lesson`,
            modality: (profile?.weakerModality?.toLowerCase() as any) || 'visual',
            category: 'games_puzzles',
            gameType: 'Multimodal Guided Lesson',
            className: input.className,
            subject: input.subject,
            chapter: input.chapter,
            topic: input.topic,
            originalDifficulty: 'Medium',
            difficulty: 'Medium',
            targetAbility: `Multimodal mastery of ${input.topic}`,
            scoringMethod: 'correctness_only',
            approvalStatus: approvalStatus as any,
            textbookId: input.textbookId,
            aiGenerated: true,
            generationSource: `rag_groq_${model}`,
            estimatedMinutes: 15,
            starReward: 25,
            customization: {
              conceptExplanation: value.conceptExplanation,
              modalities: value.modalities,
              pedagogicalSequence: value.pedagogicalSequence,
              weakerModalityReinforcement: value.weakerModalityReinforcement,
            } as never,
            questions: {
              create: value.practiceQuestions.map((q, idx) => ({
                type: 'academic',
                prompt: q.prompt,
                options: q.options,
                correctIndex: q.correctIndex,
                hint: q.hint,
                explanation: q.explanation,
                orderIndex: idx,
              })),
            },
          },
        });
        createdActivityId = created.id;
      } catch (err) {
        console.warn(`[RagVarkGeneration] Error saving activity to database: ${err}`);
      }
    }

    return {
      success: true,
      isSufficient: true,
      sufficiencyStatus: 'SUFFICIENT',
      conceptTitle: value.conceptTitle,
      gradeLevel: value.gradeLevel,
      subject: value.subject,
      conceptExplanation: value.conceptExplanation,
      pedagogicalSequence: value.pedagogicalSequence,
      modalities: value.modalities,
      practiceQuestions: value.practiceQuestions,
      weakerModalityReinforcement: value.weakerModalityReinforcement,
      sourceReferences: assembled.sourceReferences,
      visualMetadataCount: assembled.visualMetadata.length,
      createdActivityId,
      approvalStatus: createdActivityId ? approvalStatus : undefined,
      retrievalDiagnostics: assembled.diagnostics,
      source: `rag_groq (${model}${isCached ? ', cached' : ''})`,
    };
  }
}
