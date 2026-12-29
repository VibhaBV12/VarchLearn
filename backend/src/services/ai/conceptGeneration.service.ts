import { AiProviderService } from './aiProvider.service';
import { PROMPTS } from './promptTemplates';
import { ConceptExplanationPayload, conceptExplanationSchema, ConceptMapPayload } from './generationSchemas';
import { QualityValidationService } from './qualityValidation.service';

export interface ConceptExplanationInput {
  className: string;
  subject: string;
  chapter: string;
  topic: string;
  conceptMap: ConceptMapPayload;
  forceRefresh?: boolean;
}

export class ConceptGenerationService {
  /**
   * Generates a grade-adapted conceptual explanation with Groq.
   */
  public static async generateExplanation(input: ConceptExplanationInput): Promise<{
    explanation: ConceptExplanationPayload;
    isCached: boolean;
    source: string;
  }> {
    const prompt = PROMPTS.conceptExplanation({
      className: input.className,
      subject: input.subject,
      chapter: input.chapter,
      topic: input.topic,
      conceptMap: input.conceptMap,
    });

    const { value, isCached, model } = await AiProviderService.generateValidated<unknown, ConceptExplanationPayload>(
      prompt,
      (raw) => {
        const v = QualityValidationService.validateWithSchema(conceptExplanationSchema, raw, 'ConceptExplanation');
        return v.isValid && v.data ? { ok: true, value: v.data } : { ok: false, error: v.errors.join('; ') };
      },
      { temperature: 0.3, maxOutputTokens: 3200, useCache: !input.forceRefresh }
    );

    return { explanation: value, isCached, source: `groq (${model})` };
  }
}
