import { AiProviderService } from './aiProvider.service';
import { PROMPTS } from './promptTemplates';
import { GeneratedActivityData, generatedActivitySchema } from './generationSchemas';
import { QualityValidationService } from './qualityValidation.service';
import { ImageAssetService } from './imageAssetService';
import { ActivityCategory, DifficultyLevel, ModalityKey } from '../../../../shared/types';
import { overlapWithSource } from './excerptKnowledge';

export interface ActivityGenerationInput {
  className: string;
  subject: string;
  chapter: string;
  topic: string;
  subtopic?: string;
  modality: ModalityKey;
  category: ActivityCategory;
  difficulty: DifficultyLevel;
  chapterContext?: string;
  forceRefresh?: boolean;
}

export class ActivityGenerationService {
  /**
   * Generates a single high-quality activity for a specific modality with Groq.
   * The answer must pass the question-quality gate and stay on the lesson's topic; otherwise Groq is asked
   * once more, and then the error is raised (no template substitute).
   */
  public static async generateActivity(input: ActivityGenerationInput): Promise<{
    activity: GeneratedActivityData;
    isCached: boolean;
    source: string;
  }> {
    const context = input.chapterContext?.trim() || `Subject: ${input.subject}\nChapter: ${input.chapter}\nTopic: ${input.topic}`;
    const prompt = PROMPTS.modalityActivity({
      className: input.className,
      subject: input.subject,
      chapter: input.chapter,
      topic: input.topic,
      subtopic: input.subtopic,
      modality: input.modality,
      category: input.category,
      difficulty: input.difficulty,
      excerptOrConcept: context,
    });

    const { value, isCached, model } = await AiProviderService.generateValidated<unknown, GeneratedActivityData>(
      prompt,
      (raw) => {
        const validated = QualityValidationService.validateAndRepairActivity(raw);
        if (!validated.isValid || !validated.activity) return { ok: false, error: validated.errors.join('; ') };
        if (input.chapterContext && !this.isOnTopic(validated.activity, input.chapterContext)) {
          return { ok: false, error: 'the questions did not match the lesson text' };
        }
        return { ok: true, value: validated.activity };
      },
      { temperature: 0.4, maxOutputTokens: 3500, useCache: !input.forceRefresh }
    );

    // Enrich visual activities with real image assets for cards & diagrams
    ImageAssetService.enrichActivityVisuals(value, input.topic);

    return { activity: value, isCached, source: `groq (${model})` };
  }

  /** Heuristic: do the generated questions share vocabulary with the lesson they claim to be about? */
  private static isOnTopic(activity: GeneratedActivityData, lesson: string): boolean {
    const text = activity.questions.map((q) => `${q.prompt} ${q.options.join(' ')} ${q.explanation || ''}`).join(' ');
    return overlapWithSource(text, lesson) >= 0.25;
  }

  /**
   * Batch generates activities for all 4 modalities simultaneously to minimize token usage.
   */
  public static async generateFourModalityBatch(
    baseInput: Omit<ActivityGenerationInput, 'modality'>
  ): Promise<Record<ModalityKey, GeneratedActivityData>> {
    const modalities: ModalityKey[] = ['visual', 'auditory', 'read_write', 'kinesthetic'];
    const results = await Promise.all(
      modalities.map(async (modality) => {
        const res = await this.generateActivity({ ...baseInput, modality });
        return { modality, activity: res.activity };
      })
    );

    const map: Partial<Record<ModalityKey, GeneratedActivityData>> = {};
    for (const r of results) {
      map[r.modality] = r.activity;
    }
    return map as Record<ModalityKey, GeneratedActivityData>;
  }
}
