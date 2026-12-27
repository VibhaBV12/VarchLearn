import { AiProviderService } from './aiProvider.service';
import { PROMPTS } from './promptTemplates';
import { ConceptMapPayload, conceptMapSchema } from './generationSchemas';
import { QualityValidationService } from './qualityValidation.service';
import { AppError } from '../../middleware/errorHandler';

export interface ConceptExtractionInput {
  className: string;
  subject: string;
  chapter: string;
  topic: string;
  excerpt: string;
  forceRefresh?: boolean;
}

export class ConceptExtractionService {
  /**
   * Extracts grounded concepts from the textbook text with Groq.
   */
  public static async extractConcepts(input: ConceptExtractionInput): Promise<{
    conceptMap: ConceptMapPayload;
    isCached: boolean;
    source: string;
  }> {
    if (!input.excerpt || input.excerpt.trim().length < 20) {
      throw new AppError('Textbook content excerpt is required to extract concepts.', 400);
    }

    const prompt = PROMPTS.conceptExtraction({
      className: input.className,
      subject: input.subject,
      chapter: input.chapter,
      topic: input.topic,
      excerpt: input.excerpt,
    });

    const { value, isCached, model } = await AiProviderService.generateValidated<unknown, ConceptMapPayload>(
      prompt,
      (raw) => {
        const v = QualityValidationService.validateWithSchema(conceptMapSchema, raw, 'ConceptMap');
        return v.isValid && v.data ? { ok: true, value: v.data } : { ok: false, error: v.errors.join('; ') };
      },
      { temperature: 0.2, maxOutputTokens: 5000, useCache: !input.forceRefresh }
    );

    return { conceptMap: value, isCached, source: `groq (${model})` };
  }
}
