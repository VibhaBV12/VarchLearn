import { KinestheticActivitySpec } from '../../../../shared/types';
import { AiProviderService } from './aiProvider.service';
import { kinestheticActivitySchema } from './generationSchemas';
import { ActivityConsistencyValidator } from './activityConsistencyValidator.service';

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
0. "comparison_sim" — MANDATORY whenever the question compares TWO entities, conditions, or setups side by side (e.g., two seeds at shallow vs deep depth, plant A vs B in sunlight, steep vs gentle ramp, warm vs cold water, thin vs thick wire).
   Format:
   {
     "kind": "comparison_sim",
     "title": "Compare Two Seeds: Shallow vs Deep",
     "instruction": "Adjust and compare both setups, watch the outcome change, then pick which one wins!",
     "hideMcqOptions": true,
     "comparisonSim": {
       "variableLabel": "Planting Depth",
       "unit": "cm",
       "min": 0,
       "max": 10,
       "outcomeLabel": "Plant Height",
       "outcomeUnit": "cm",
       "visualScene": "seed_depth",
       "entityA": { "id": "A", "label": "Seed A (Shallow)", "initialValue": 2 },
       "entityB": { "id": "B", "label": "Seed B (Deep)", "initialValue": 8 },
       "outcomeCurve": { "optimalValue": 2.5, "maxOutcome": 24, "minOutcome": 4, "spread": 3.5 },
       "question": "Which plant will likely grow taller after a month?",
       "correctEntityId": "A",
       "explanation": "Seeds planted moderately shallow reach sunlight and air more easily than seeds buried too deep."
     }
   }
   visualScene options: "seed_depth", "plant_sunlight", "bar_compare", "ramp_speed", "thermal_compare".
   outcomeCurve uses a smooth bell/response curve centered at optimalValue!
1. "drag_drop_diagram" — BEST when the student should drag/place unplaced labels onto parts of a diagram (e.g., parts of a plant, water cycle, layers of earth, circuit). ALWAYS set diagram.showPartLabels=false and hideMcqOptions=true!
   Format:
   {
     "kind": "drag_drop_diagram",
     "title": "Label the Diagram Parts",
     "instruction": "Drag (or tap) each unplaced label onto its matching spot, then click Check Placement.",
     "hideMcqOptions": true,
     "dragDropDiagram": {
       "diagram": {
         "archetype": "layered_cross_section",
         "sceneTheme": "plant_soil",
         "title": "Plant Parts",
         "boundaryLabel": "Soil Surface",
         "parts": [
           { "id": "flower", "label": "Flower", "zone": "above" },
           { "id": "leaf", "label": "Leaf", "zone": "above" },
           { "id": "stem", "label": "Stem", "zone": "above" },
           { "id": "roots", "label": "Roots", "zone": "below" }
         ],
         "showPartLabels": false
       },
       "labels": [
         { "id": "l_flower", "text": "Flower" },
         { "id": "l_leaf", "text": "Leaf" },
         { "id": "l_stem", "text": "Stem" },
         { "id": "l_roots", "text": "Roots" }
       ],
       "targets": [
         { "id": "t_flower", "partId": "flower", "expectedLabelId": "l_flower" },
         { "id": "t_leaf", "partId": "leaf", "expectedLabelId": "l_leaf" },
         { "id": "t_stem", "partId": "stem", "expectedLabelId": "l_stem" },
         { "id": "t_roots", "partId": "roots", "expectedLabelId": "l_roots" }
       ],
       "hideMcqOptions": true
     }
   }
2. "simulation_slider" — BEST for single-variable cause-and-effect science/math changes (ONLY use particles_solid / particles_liquid / particles_gas for States of Matter / particles / heating ice/water/steam!). For non-matter topics use "depth_scale", "growth_bar", "level_gauge", "temperature_gauge", "plant_growth", "circuit", "thermometer", or "bar".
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
- NEVER use particles_solid, particles_liquid, or particles_gas on non-matter topics (like plants, seeds, soil, motion, electricity, or math)!
- NEVER choose "plant_label" for planting depth, seed comparison, germination, or growth questions!
- Whenever the question compares TWO seeds, plants, ramps, materials, or conditions, you MUST choose "comparison_sim" (with entityA and entityB side by side and hideMcqOptions: true)!
- Whenever you choose "drag_drop_diagram", diagram.showPartLabels MUST be false, hideMcqOptions MUST be true, and labels.length MUST equal targets.length!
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
        const activity = parsed.data as KinestheticActivitySpec;
        if (activity.kind === 'drag_drop_diagram' || activity.kind === 'comparison_sim') {
          activity.hideMcqOptions = true;
        }
        const consistency = ActivityConsistencyValidator.validateActivityForQuestion({
          topic: req.topic || '',
          subject: req.subject,
          prompt: req.prompt,
          activity,
        });
        if (!consistency.isValid) {
          return {
            ok: false,
            error: `Activity consistency check failed: ${consistency.errors.join(' | ')}`,
          };
        }
        return { ok: true, value: activity };
      },
      { temperature: 0.35, maxOutputTokens: 1200, useCache: options?.useCache !== false }
    );

    return { activity: value, source: `groq (${model})` };
  }

  /**
   * Produces a compact summary of an activity's items/target so the sibling question
   * covers a genuinely different portion of the same topic.
   */
  private static summarizeActivityPortion(spec: KinestheticActivitySpec): string {
    if (spec.comparisonSim) return `compare ${spec.comparisonSim.entityA.label} vs ${spec.comparisonSim.entityB.label} (${spec.comparisonSim.variableLabel})`;
    if (spec.dragDropDiagram) return `label diagram ${spec.dragDropDiagram.diagram.sceneTheme}: ${spec.dragDropDiagram.labels.map((l) => l.text).join(', ')}`;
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

    // Skip extra Groq calls during quiz creation ONLY for topics cleanly covered by instant
    // interactive labs when none of the kinesthetic questions ask for a two-entity comparison!
    const hasComparisonPrompt = kinIndices.some((idx) =>
      /\b(compare|two\s+seeds?|shallow.*deep|deep.*shallow|which\s+(?:one|plant|seed|ramp|object|liquid|material)\s+will\s+(?:grow|move|heat|cool|fall|dissolve|melt))\b/i.test(
        String(assessment.questions[idx]?.prompt || '')
      )
    );
    const coveredByLocalLab =
      !hasComparisonPrompt &&
      /state.*matter|solid|liquid|\bgas\b|steam|vapou?r|melt|boil|freeze|evaporat|condens|particle|\bplant\b|\bflower\b|\bleaf\b|\broots?\b|\bstem\b|photosynth|water\s+cycle|butterfly|\bfractions?\b|\bmultipl|\barray\b|\bmoney\b|\brupees?\b|\bcoins?\b|\bperimeter\b|\barea\b|\bnumber\s*line\b|\binteger\b|\bbalance\b|\balgebra\b|\bdivision\b|\bdivide\b|\bgrouping\b|\baddition\b|\bcarry\b|\bsubtraction\b|\bborrow\b|festival.*food|food.*festival/i.test(
        `${assessment.topic} ${assessment.subject}`
      );
    if (coveredByLocalLab) return;

    // Generate sequentially so Q2+ strictly inherit Q1's activity kind with different portions,
    // and abort immediately on 429/CIRCUIT_BREAKER_OPEN so we never trip the global breaker.
    const maxCalls = Math.min(kinIndices.length, 2);
    for (let p = 0; p < maxCalls; p++) {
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
        const msg = String(err?.message || err);
        console.warn(
          `[KinestheticActivityGenerator] Could not generate activity for Q${idx + 1} (${assessment.topic}):`,
          msg
        );
        if (/rate limit|429|CIRCUIT_BREAKER_OPEN/i.test(msg)) {
          break;
        }
      }
      if (p < maxCalls - 1) {
        await new Promise((res) => setTimeout(res, 400));
      }
    }
  }
}
