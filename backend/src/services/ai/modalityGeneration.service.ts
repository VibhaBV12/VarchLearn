import { AiProviderService } from './aiProvider.service';
import { PROMPTS } from './promptTemplates';
import {
  AllModalitiesPayload,
  allModalitiesRepresentationSchema,
  ConceptMapPayload,
  visualRepresentationSchema,
  auditoryRepresentationSchema,
  readWriteRepresentationSchema,
  kinestheticRepresentationSchema,
} from './generationSchemas';
import { QualityValidationService } from './qualityValidation.service';
import { ImageAssetService } from './imageAssetService';
import { ModalityKey } from '../../../../shared/types';

export interface ModalityGenerationInput {
  className: string;
  subject: string;
  chapter: string;
  topic: string;
  conceptMap: ConceptMapPayload;
  forceRefresh?: boolean;
}

export class ModalityGenerationService {
  /**
   * Generates all 4 modalities in a single AI request (highly token-efficient).
   */
  public static async generateAllModalities(input: ModalityGenerationInput): Promise<{
    modalities: AllModalitiesPayload;
    isCached: boolean;
    source: string;
  }> {
    const prompt = PROMPTS.fourModalities({
      className: input.className,
      subject: input.subject,
      chapter: input.chapter,
      topic: input.topic,
      conceptMap: input.conceptMap,
    });

    const { value, isCached, model } = await AiProviderService.generateValidated<unknown, AllModalitiesPayload>(
      prompt,
      (raw) => {
        const v = QualityValidationService.validateWithSchema(allModalitiesRepresentationSchema, raw, 'AllModalities');
        return v.isValid && v.data ? { ok: true, value: v.data } : { ok: false, error: v.errors.join('; ') };
      },
      { temperature: 0.4, maxOutputTokens: 4200, useCache: !input.forceRefresh }
    );

    // Generate real visual image assets so the visual modality and picture games never render empty
    if (value.visual) {
      if (!value.visual.imageUrl) {
        value.visual.imageUrl = ImageAssetService.generateEducationalImageUrl(
          value.visual.imagePrompt || `${input.topic} educational diagram`,
          input.topic
        );
      }
      if (Array.isArray(value.visual.elements)) {
        value.visual.elements = value.visual.elements.map((el, idx) => ({
          ...el,
          imageUrl: el.imageUrl || ImageAssetService.generateEducationalImageUrl(`${el.label} in ${input.topic}`, input.topic, idx + 1),
        }));
      }
    }

    // Validate conceptual consistency across all 4 modalities
    const consistency = QualityValidationService.validateConceptualConsistency(input.conceptMap, value);
    value.consistencyMetrics = {
      consistencyScore: consistency.consistencyScore,
      centralConcept: input.topic,
      learningObjectivesAlignment: consistency.alignedObjectives,
      isConsistent: consistency.isConsistent,
      reviewWarnings: consistency.reviewWarnings,
    };

    return { modalities: value, isCached, source: `groq (${model})` };
  }
}
