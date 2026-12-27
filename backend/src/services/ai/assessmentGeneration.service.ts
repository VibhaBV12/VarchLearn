import { AiProviderService } from './aiProvider.service';
import { PROMPTS } from './promptTemplates';
import { GeneratedAssessmentPayload, generatedAssessmentSchema } from './generationSchemas';
import { QualityValidationService } from './qualityValidation.service';
import { ConceptMapPayload } from './generationSchemas';
import { DifficultyLevel } from '../../../../shared/types';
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

export class AssessmentGenerationService {
  /**
   * Generates a comprehensive quiz with Groq. Every question passes the quality gate or is dropped; if fewer
   * than four playable questions remain, Groq is asked once more and then the error is raised.
   * Every visual question without a renderable diagram automatically gets a bespoke, sanitized SVG illustration.
   */
  public static async generateAssessment(input: AssessmentGenerationInput): Promise<{
    assessment: GeneratedAssessmentPayload;
    isCached: boolean;
    source: string;
  }> {
    const prompt = PROMPTS.assessmentGeneration({
      className: input.className,
      subject: input.subject,
      chapter: input.chapter,
      topic: input.topic,
      conceptMap: input.conceptMap,
      questionCount: input.questionCount || 8,
      difficulty: input.difficulty || 'Medium',
    });

    const { value, isCached, model } = await AiProviderService.generateValidated<unknown, GeneratedAssessmentPayload>(
      prompt,
      (raw) => {
        const v = QualityValidationService.validateAndRepairAssessment(raw);
        return v.isValid && v.assessment ? { ok: true, value: v.assessment } : { ok: false, error: v.errors.join('; ') };
      },
      { temperature: 0.4, maxOutputTokens: 7000, useCache: !input.forceRefresh }
    );

    // Guarantee EVERY visual question has a real, topic-specific, grade-appropriate diagram
    // AND every kinesthetic question has a single tailored interactive hands-on activity.
    await Promise.all([
      VisualDiagramGeneratorService.ensureAssessmentVisualDiagrams({
        className: input.className,
        subject: input.subject,
        topic: input.topic,
        questions: value.questions,
      }),
      KinestheticActivityGeneratorService.ensureAssessmentKinestheticActivities({
        className: input.className,
        subject: input.subject,
        topic: input.topic,
        questions: value.questions,
      }),
    ]);

    return { assessment: value, isCached, source: `groq (${model})` };
  }
}
