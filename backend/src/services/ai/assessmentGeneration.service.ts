import { AiProviderService } from './aiProvider.service';
import { PROMPTS } from './promptTemplates';
import { GeneratedAssessmentPayload } from './generationSchemas';
import { QualityValidationService } from './qualityValidation.service';
import { ConceptMapPayload } from './generationSchemas';
import { DifficultyLevel, ModalityKey } from '../../../../shared/types';
import { VisualDiagramGeneratorService } from './visualDiagramGenerator.service';
import { KinestheticActivityGeneratorService } from './kinestheticActivityGenerator.service';

export interface AssessmentGenerationInput {
  className: string;
  subject: string;
  chapter: string;
  topic: string;
  conceptMap: ConceptMapPayload;
  questionCount?: number;
  difficulty?: DifficultyLevel;
  forceRefresh?: boolean;
}

const MODALITIES: ModalityKey[] = ['visual', 'auditory', 'read_write', 'kinesthetic'];

export function computeModalityTargets(questionCount: number): Record<ModalityKey, number> {
  const qCount = Math.max(4, Math.min(Math.floor(questionCount || 8), 16));
  const base = Math.floor(qCount / 4);
  const rem = qCount % 4;
  return {
    visual: base + (rem > 0 ? 1 : 0),
    auditory: base + (rem > 1 ? 1 : 0),
    read_write: base + (rem > 2 ? 1 : 0),
    kinesthetic: base,
  };
}

function normalizePromptKey(prompt: string): string {
  return String(prompt || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export class AssessmentGenerationService {
  /**
   * Generates an assessment matching the requested question count, exact per-modality split,
   * and exact difficulty level (Easy / Medium / Hard) for any topic.
   * Automatically runs up to 2 compact targeted top-up calls if Groq returns fewer questions
   * or if quality validation drops any item (respecting Groq's free-tier 8,000 TPM limit!).
   */
  public static async generateAssessment(input: AssessmentGenerationInput): Promise<{
    assessment: GeneratedAssessmentPayload;
    isCached: boolean;
    source: string;
  }> {
    const targetCount = Math.max(4, Math.min(Math.floor(input.questionCount || 8), 16));
    const targetDifficulty: DifficultyLevel = input.difficulty || 'Medium';
    const targets = computeModalityTargets(targetCount);

    const primaryPrompt = PROMPTS.assessmentGeneration({
      className: input.className,
      subject: input.subject,
      chapter: input.chapter,
      topic: input.topic,
      conceptMap: input.conceptMap,
      questionCount: targetCount,
      difficulty: targetDifficulty,
      targetsOverride: targets,
    });

    const primaryMaxTokens = targetCount > 8 ? 4800 : 3500;
    const { value, isCached, model } = await AiProviderService.generateValidated<unknown, GeneratedAssessmentPayload>(
      primaryPrompt,
      (raw) => {
        const v = QualityValidationService.validateAndRepairAssessment(raw, {
          minQuestions: 4,
          targetDifficulty,
        });
        return v.isValid && v.assessment ? { ok: true, value: v.assessment } : { ok: false, error: v.errors.join('; ') };
      },
      { temperature: 0.4, maxOutputTokens: primaryMaxTokens, useCache: !input.forceRefresh }
    );

    // Collect deduplicated questions, preserving exact requested difficulty
    const seenPrompts = new Set<string>();
    const collected: GeneratedAssessmentPayload['questions'] = [];
    for (const q of value.questions) {
      const key = normalizePromptKey(q.prompt);
      if (seenPrompts.has(key)) continue;
      seenPrompts.add(key);
      collected.push({ ...q, difficulty: targetDifficulty });
    }

    // Targeted exact-count top-up loop (max 2 rounds) whenever any modality is short of its target
    for (let round = 1; round <= 2; round++) {
      const deficit: Record<ModalityKey, number> = {
        visual: Math.max(0, targets.visual - collected.filter((q) => q.modality === 'visual').length),
        auditory: Math.max(0, targets.auditory - collected.filter((q) => q.modality === 'auditory').length),
        read_write: Math.max(0, targets.read_write - collected.filter((q) => q.modality === 'read_write').length),
        kinesthetic: Math.max(0, targets.kinesthetic - collected.filter((q) => q.modality === 'kinesthetic').length),
      };
      const deficitTotal = MODALITIES.reduce((sum, m) => sum + deficit[m], 0);
      if (deficitTotal <= 0) break;

      const topUpPrompt = PROMPTS.assessmentGeneration({
        className: input.className,
        subject: input.subject,
        chapter: input.chapter,
        topic: input.topic,
        conceptMap: input.conceptMap,
        questionCount: Math.max(4, deficitTotal),
        difficulty: targetDifficulty,
        targetsOverride: deficit,
        avoidPrompts: collected.map((q) => q.prompt),
      });

      let addedThisRound = 0;
      try {
        const extra = await AiProviderService.generateValidated<unknown, GeneratedAssessmentPayload>(
          topUpPrompt,
          (raw) => {
            const v = QualityValidationService.validateAndRepairAssessment(raw, {
              minQuestions: 1,
              targetDifficulty,
            });
            return v.isValid && v.assessment ? { ok: true, value: v.assessment } : { ok: false, error: v.errors.join('; ') };
          },
          {
            temperature: 0.45 + round * 0.05,
            maxOutputTokens: Math.min(3500, Math.max(1500, deficitTotal * 550)),
            useCache: false,
            attempts: 1,
          }
        );

        // First fill exact deficits by matching modality
        for (const mod of MODALITIES) {
          const needed = Math.max(0, targets[mod] - collected.filter((q) => q.modality === mod).length);
          if (needed <= 0) continue;
          const matches = extra.value.questions.filter((q) => q.modality === mod);
          for (const q of matches) {
            if (collected.filter((c) => c.modality === mod).length >= targets[mod]) break;
            const key = normalizePromptKey(q.prompt);
            if (seenPrompts.has(key)) continue;
            seenPrompts.add(key);
            collected.push({ ...q, difficulty: targetDifficulty });
            addedThisRound++;
          }
        }
      } catch (err: any) {
        const msg = String(err?.message || err);
        if (/rate limit|429|CIRCUIT_BREAKER_OPEN/i.test(msg)) break;
        break;
      }

      // Guard against static duplicate replies / exhausted topics so we never loop endlessly
      if (addedThisRound === 0) break;
    }

    // Rebalance excess per modality ONLY if total exceeds targetCount
    const finalQuestions: GeneratedAssessmentPayload['questions'] = [];
    if (collected.length > targetCount) {
      for (const mod of MODALITIES) {
        const modQs = collected.filter((q) => q.modality === mod).slice(0, targets[mod]);
        finalQuestions.push(...modQs);
      }
      if (finalQuestions.length < targetCount) {
        const usedIds = new Set(finalQuestions.map((q) => q.prompt));
        for (const q of collected) {
          if (finalQuestions.length >= targetCount) break;
          if (!usedIds.has(q.prompt)) finalQuestions.push(q);
        }
      }
    } else {
      finalQuestions.push(...collected);
    }

    // Re-index cleanly and recompute accurate totals & coverage
    const indexedQuestions = finalQuestions.map((q, idx) => ({
      ...q,
      id: q.id || `asmt-q-${idx + 1}`,
      difficulty: targetDifficulty,
    }));

    const finalAssessment: GeneratedAssessmentPayload = {
      ...value,
      questions: indexedQuestions,
      totalQuestions: indexedQuestions.length,
      totalMarks: indexedQuestions.reduce((sum, q) => sum + (q.marks || 1), 0),
      estimatedMinutes: Math.min(120, Math.max(5, Math.round(indexedQuestions.length * 1.5))),
      modalityCoverage: {
        visual: indexedQuestions.filter((q) => q.modality === 'visual').length,
        auditory: indexedQuestions.filter((q) => q.modality === 'auditory').length,
        read_write: indexedQuestions.filter((q) => q.modality === 'read_write').length,
        kinesthetic: indexedQuestions.filter((q) => q.modality === 'kinesthetic').length,
      },
    };

    // Run visual and kinesthetic enrichment sequentially (never concurrent bursts)
    await VisualDiagramGeneratorService.ensureAssessmentVisualDiagrams({
      className: input.className,
      subject: input.subject,
      topic: input.topic,
      questions: finalAssessment.questions,
    });
    await KinestheticActivityGeneratorService.ensureAssessmentKinestheticActivities({
      className: input.className,
      subject: input.subject,
      topic: input.topic,
      questions: finalAssessment.questions,
    });

    return { assessment: finalAssessment, isCached, source: `groq (${model})` };
  }
}
