import { KinestheticActivitySpec } from '../../../../shared/types';
import { AiProviderService } from './aiProvider.service';
import { kinestheticActivitySchema } from './generationSchemas';

export interface KinestheticActivityRequest {
  className: string;
  subject?: string;
  topic?: string;
  contextSnippet?: string | null;
  prompt: string;
  options?: string[];
  correctAnswer?: string;
  /** Enforces the same activity kind across sibling kinesthetic questions in one quiz. */
  lockedKind?: KinestheticActivitySpec['kind'];
  /** Enforces the same math_lab sub-type across sibling kinesthetic questions. */
  lockedLabType?: NonNullable<KinestheticActivitySpec['mathLab']>['labType'];
  /** Sibling activity already generated for Q1 so Q2 explores a DIFFERENT portion/target. */
  previousActivity?: { title: string; summary?: string };
  portionIndex?: number;
}

function buildKinestheticPrompt(req: KinestheticActivityRequest): string {
  const optionsText = req.options?.length
    ? req.options.map((o, i) => `  ${String.fromCharCode(65 + i)}. ${o}`).join('\n')
    : '  (none)';

  const lockedBlock = req.lockedKind
    ? `\nMANDATORY CONSISTENCY RULE FOR QUESTION ${(req.portionIndex ?? 1) + 1}:
- You MUST use the EXACT SAME activity kind as the first kinesthetic question: "kind": "${req.lockedKind}"${
        req.lockedKind === 'math_lab' && req.lockedLabType
          ? ` AND "mathLab.labType": "${req.lockedLabType}"`
          : ''
      }.
- However, you MUST focus on a DIFFERENT PORTION, range, item set, target value, or scenario of "${req.topic || req.prompt}" than Question 1!${
        req.previousActivity
          ? `\n- Previous Question 1 activity (DO NOT duplicate these exact items/targets): "${req.previousActivity.title}"${req.previousActivity.summary ? ` — ${req.previousActivity.summary}` : ''}`
          : ''
      }\n`
    : '';

  return `You are a Master Hands-On Learning Designer for ${req.className} (${req.subject || 'General'}).
Design EXACTLY ONE genuinely interactive, topic-specific kinesthetic mini-lab for the student question below.${lockedBlock}

CLASS: ${req.className}
SUBJECT: ${req.subject || 'General'}
TOPIC: ${req.topic || 'Concept'}
CONTEXT: ${req.contextSnippet || '(none)'}
QUESTION: ${req.prompt}
OPTIONS:
${optionsText}
${req.correctAnswer ? `CORRECT ANSWER (DO NOT GIVE THIS AWAY DIRECTLY — let the student explore the concept hands-on without spoiling the exact MCQ choice!): ${req.correctAnswer}` : ''}

CHOOSE THE SINGLE BEST INTERACTIVE KIND FOR THIS EXACT TOPIC (NEVER pick an unrelated subject or money game for Science!):
1. "simulation_slider" — BEST for cause-and-effect science/math changes (e.g., Temperature 0-100°C turning Ice -> Liquid -> Steam with live particles_solid / particles_liquid / particles_gas SVG, plant growth sunlight slider, circuit voltage slider, bar comparison).
   Format:
   {
     "kind": "simulation_slider",
     "title": "Short engaging title",
     "instruction": "One friendly sentence telling the student to slide and observe.",
     "simulationSlider": {
       "variableLabel": "Temperature",
       "unit": "°C",
       "min": 0,
       "max": 120,
       "initial": 20,
       "states": [
         { "maxVal": 0, "label": "Solid (Ice)", "visualKind": "particles_solid", "description": "Particles stay tightly packed in a fixed shape." },
         { "maxVal": 99, "label": "Liquid (Water)", "visualKind": "particles_liquid", "description": "Particles slide past each other and take the cup's shape." },
         { "maxVal": 120, "label": "Gas (Steam)", "visualKind": "particles_gas", "description": "Particles spread far apart and move quickly." }
       ]
     }
   }
2. "sorting_bins" — BEST for classifying topic items (e.g. Solid / Liquid / Gas, Living / Non-living, Conductors / Insulators, Even / Odd, Proper / Improper Fractions).
   Format:
   {
     "kind": "sorting_bins",
     "title": "Short title",
     "instruction": "Sort each item into the right group!",
     "sortingBins": {
       "bins": [{ "id": "b1", "label": "Group 1" }, { "id": "b2", "label": "Group 2" }],
       "items": [{ "id": "i1", "label": "Item 1", "binId": "b1" }, { "id": "i2", "label": "Item 2", "binId": "b2" }, { "id": "i3", "label": "Item 3", "binId": "b1" }, { "id": "i4", "label": "Item 4", "binId": "b2" }]
     }
   }
3. "sequence_steps" — BEST for processes, cycles, ascending/descending numbers, or steps in order.
   Format:
   {
     "kind": "sequence_steps",
     "title": "Short title",
     "instruction": "Put these stages in the right order!",
     "sequenceSteps": { "steps": ["Stage 1", "Stage 2", "Stage 3"] }
   }
4. "match_pairs" — BEST for connecting terms with properties, equations with solutions, shapes with facts.
   Format:
   {
     "kind": "match_pairs",
     "title": "Short title",
     "instruction": "Match each item on the left to its partner on the right!",
     "matchPairs": { "pairs": [{ "left": "A", "right": "B" }, { "left": "C", "right": "D" }, { "left": "E", "right": "F" }] }
   }
5. "drag_fill" — BEST for filling a missing word or number into a topic sentence or math equation (NOT the exact quiz prompt sentence so it doesn't spoil the MCQ!).
   Format:
   {
     "kind": "drag_fill",
     "title": "Short title",
     "instruction": "Drag the right piece into the blank!",
     "dragFill": { "sentenceBefore": "A ", "sentenceAfter": " keeps its own shape.", "answer": "solid", "pool": ["solid", "liquid", "gas"] }
   }
6. "math_lab" — ONLY when the subject is Mathematics (or Plant Labeling for Parts of a Plant):
   labType MUST be one of: "fraction_tiles", "array_builder", "virtual_money" (ONLY for actual rupee/money/currency lessons!), "area_perimeter", "number_line", "balance_scale", "plant_label".
   Format:
   {
     "kind": "math_lab",
     "title": "Short title",
     "instruction": "Short friendly instruction",
     "mathLab": { "labType": "fraction_tiles", "targetFraction": "1" }
   }

STRICT RULES:
- Return ONLY ONE JSON object matching the schema above.
- Keep EVERY word strictly grounded in "${req.topic || req.prompt}" and appropriate for ${req.className}.
- For States of Matter / Heating / Melting / Evaporation / Steam / Gas / Particles, prefer "simulation_slider" with particles_solid / particles_liquid / particles_gas OR "sorting_bins" with Solid/Liquid/Gas!
- NEVER choose "virtual_money" unless the lesson is actually about money/rupees/coins/currency!
- Make sure "dragFill.pool" contains the exact "dragFill.answer", and every "sortingBins.items[i].binId" matches a "sortingBins.bins[j].id".

Return ONLY valid JSON.`;
}

export class KinestheticActivityGeneratorService {
  /**
   * Generates ONE tailored, topic-specific, grade-appropriate interactive kinesthetic activity.
   */
  public static async generateActivityForQuestion(
    req: KinestheticActivityRequest,
    options?: { useCache?: boolean }
  ): Promise<{ activity: KinestheticActivitySpec; source: string }> {
    const prompt = buildKinestheticPrompt(req);
    const { value, model } = await AiProviderService.generateValidated<unknown, KinestheticActivitySpec>(
      prompt,
      (raw) => {
        const parsed = kinestheticActivitySchema.safeParse(raw);
        if (!parsed.success) {
          return {
            ok: false,
            error: parsed.error.issues.map((i) => `[${i.path.join('.')}]: ${i.message}`).join('; '),
          };
        }
        if (req.lockedKind && parsed.data.kind !== req.lockedKind) {
          return {
            ok: false,
            error: `Must use the same activity kind "${req.lockedKind}" as the first kinesthetic question (got "${parsed.data.kind}"). Keep the same kind but use a different portion/items/target.`,
          };
        }
        if (
          req.lockedKind === 'math_lab' &&
          req.lockedLabType &&
          parsed.data.mathLab?.labType !== req.lockedLabType
        ) {
          return {
            ok: false,
            error: `Must use mathLab.labType "${req.lockedLabType}" to match the first kinesthetic question.`,
          };
        }
        return { ok: true, value: parsed.data as KinestheticActivitySpec };
      },
      { temperature: 0.35, maxOutputTokens: 2500, useCache: options?.useCache !== false }
    );

    return { activity: value, source: `groq (${model})` };
  }

  /**
   * Produces a compact summary of an activity's items/target so the sibling question
   * covers a genuinely different portion of the same topic.
   */
  private static summarizeActivityPortion(spec: KinestheticActivitySpec): string {
    if (spec.sortingBins) return `items: ${spec.sortingBins.items.map((i) => i.label).join(', ')}`;
    if (spec.sequenceSteps) return `steps: ${spec.sequenceSteps.steps.join(' -> ')}`;
    if (spec.matchPairs) return `pairs: ${spec.matchPairs.pairs.map((p) => p.left).join(', ')}`;
    if (spec.dragFill) return `blank: ${spec.dragFill.sentenceBefore}___${spec.dragFill.sentenceAfter}`;
    if (spec.simulationSlider) return `${spec.simulationSlider.variableLabel} initial=${spec.simulationSlider.initial}${spec.simulationSlider.unit}`;
    if (spec.mathLab) return `${spec.mathLab.labType} target=${spec.mathLab.targetValue ?? spec.mathLab.targetFraction ?? 'default'}`;
    return spec.title;
  }

  /**
   * Ensures every kinesthetic question in an assessment uses the SAME interactive activity kind
   * while focusing on DIFFERENT portions/targets/scenarios of the topic.
   */
  public static async ensureAssessmentKinestheticActivities(assessment: {
    className: string;
    subject: string;
    topic: string;
    questions: any[];
  }): Promise<void> {
    const kinIndices: number[] = [];
    assessment.questions.forEach((q, idx) => {
      if (q.modality === 'kinesthetic') kinIndices.push(idx);
    });

    if (kinIndices.length === 0) return;

    // Preserve any already-existing first kinesthetic spec as the anchor
    let anchor: KinestheticActivitySpec | null =
      assessment.questions[kinIndices[0]]?.kinestheticActivity || null;

    // Generate sequentially so Q2+ strictly inherit Q1's activity kind with different portions
    for (let p = 0; p < Math.min(kinIndices.length, 4); p++) {
      const idx = kinIndices[p];
      const q = assessment.questions[idx];
      if (q.kinestheticActivity) {
        if (!anchor) anchor = q.kinestheticActivity;
        continue;
      }
      try {
        const { activity } = await this.generateActivityForQuestion({
          className: assessment.className,
          subject: assessment.subject,
          topic: assessment.topic,
          contextSnippet: q.contextSnippet,
          prompt: q.prompt,
          options: q.options,
          correctAnswer: q.correctAnswer,
          ...(anchor
            ? {
                lockedKind: anchor.kind,
                lockedLabType: anchor.mathLab?.labType,
                previousActivity: {
                  title: anchor.title,
                  summary: this.summarizeActivityPortion(anchor),
                },
                portionIndex: p,
              }
            : { portionIndex: 0 }),
        });
        q.kinestheticActivity = activity;
        if (!anchor) anchor = activity;
      } catch (err: any) {
        console.warn(
          `[KinestheticActivityGenerator] Could not generate activity for Q${idx + 1} (${assessment.topic}):`,
          err?.message || err
        );
      }
    }
  }
}
