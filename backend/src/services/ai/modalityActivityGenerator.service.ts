import { ActivitySpecification, ModalityKey, DifficultyLevel } from '../../../../shared/types';
import { AiProviderService } from './aiProvider.service';
import { ActivityRequestInterpreter } from './activityRequestInterpreter.service';
import { ActivityPlanner } from './activityPlanner.service';
import { ActivitySchemaValidator } from './activitySchemaValidator.service';

export interface GenerateActivitySpecInput {
  className: string;
  subject: string;
  chapter: string;
  topic: string;
  concept?: string;
  difficulty?: DifficultyLevel;
  modality?: ModalityKey;
  teacherInstruction?: string;
  learningObjective?: string;
  sourceContext?: string;
  forceRefresh?: boolean;
}

export class ModalityActivityGenerator {
  /**
   * Generates a fully validated ActivitySpecification with Groq. The specification must pass schema and
   * quality validation; otherwise Groq is asked once more and then the error is raised.
   */
  public static async generateActivitySpecification(
    input: GenerateActivitySpecInput
  ): Promise<{
    specification: ActivitySpecification;
    isCached: boolean;
    source: string;
  }> {
    const request = ActivityRequestInterpreter.interpret({
      teacherPrompt: input.teacherInstruction,
      topic: input.topic,
      concept: input.concept,
      className: input.className,
      subject: input.subject,
      difficulty: input.difficulty,
      modality: input.modality,
      learningObjective: input.learningObjective,
    });

    const plan = ActivityPlanner.plan(request, input.sourceContext);

    const { value, isCached, model } = await AiProviderService.generateValidated<unknown, ActivitySpecification>(
      plan.generationPrompt,
      (raw) => {
        const draft: any = raw && typeof raw === 'object' ? raw : {};
        // Metadata comes from the request, never from guesses.
        draft.subject = draft.subject || input.subject;
        draft.grade = draft.grade || input.className;
        draft.topic = draft.topic || input.topic;
        draft.modality = draft.modality || request.targetModality;
        const v = ActivitySchemaValidator.validateAndRepair(draft);
        return v.isValid && v.specification ? { ok: true, value: v.specification } : { ok: false, error: v.errors.join('; ') };
      },
      { temperature: 0.4, maxOutputTokens: 5000, useCache: !input.forceRefresh }
    );

    return { specification: value, isCached, source: `groq (${model})` };
  }
}
