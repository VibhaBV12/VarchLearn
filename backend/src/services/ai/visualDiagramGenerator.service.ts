import { QuestionVisualDiagram } from '../../../../shared/types';
import { AiProviderService } from './aiProvider.service';
import { questionVisualDiagramSchema } from './generationSchemas';
import { isRenderableVisualDiagram, synthesizeVisualFromQuestion } from './qualityValidation.service';
import { sanitizeSvgMarkup, stripSpoilerTextFromSvg } from './svgSanitizer';
import { buildFlowerChoiceGridSvg, isFlowerChoiceQuestion } from '../visual/botanicalSvg';
import { SemanticDiagramBuilderService } from './semanticDiagramBuilder.service';
import { validateSvgLayout } from './activityConsistencyValidator.service';

export interface VisualDiagramRequest {
  className: string;
  subject?: string;
  topic?: string;
  contextSnippet?: string | null;
  prompt: string;
  options?: string[];
  correctAnswer?: string;
}

function parseGradeNumber(className: string): number {
  const m = String(className || '').match(/\d+/);
  return m ? parseInt(m[0], 10) : 4;
}

function gradeStyleGuidance(className: string): string {
  const g = parseGradeNumber(className);
  if (g <= 5) {
    return `AUDIENCE: ${className} students (ages ${g + 5}-${g + 6}, primary school).
ART DIRECTION — Published Children's Illustrated Textbook (DK / NCERT / Khan Academy Kids quality):
- Vibrant, joyful, high-contrast color palette: Soft Lavender background (#F7F4FF with subtle warm gradient #FFFDF8 → #F3EEFC), Royal Purple (#6D28D9 / #7C3AED), Sky Blue (#0EA5E9 / #BAE6FD), Leaf Green (#10B981 / #BBF7D0), Sunny Amber (#F59E0B / #FDE68A), Coral Red (#EF4444 / #FECACA).
- Use <defs> with subtle <linearGradient> fills and <marker> arrowheads so drawings look polished, dimensional, and alive — NEVER flat ugly boxes!
- Draw CONCRETE, RECOGNIZABLE, COUNTABLE visual objects (e.g., glossy colored dots, 10×10 hundreds flats, blue tens rods, golden unit cubes, crossed-out digits with curved borrowing arcs, potted plants with curved veins, sun rays, fluffy clouds, labeled clock hands, coins, thermometers, cute flat-vector insects/animals, batteries & glowing bulbs, layered soil/water scenes).
- Large, friendly rounded typography (font-family="system-ui, -apple-system, sans-serif", font-weight="700" for labels, font-size 12–18px).
- Generous spacing and breathing room — ZERO overlapping text, ZERO clipped elements!`;
  }
  return `AUDIENCE: ${className} students (ages ${g + 5}-${g + 6}, middle/high school).
ART DIRECTION — Modern Illustrated Educational Textbook:
- Crisp, structured palette (#39245F deep navy-purple strokes, #7041C6 primary accent, #0EA5E9 secondary, #10B981 highlight, #F59E0B callout, clean white/#F8F6FC card).
- Use <defs> linearGradients and crisp arrow <marker> heads.
- Accurate geometric angles, labeled axes, ticks, scientific cross-sections, force/flow vectors, circuit symbols, and balanced typography (font-family="system-ui, sans-serif", font-size 11–14px).`;
}

function buildUniversalVisualPrompt(req: VisualDiagramRequest): string {
  const g = parseGradeNumber(req.className);
  const optionsText = req.options?.length
    ? req.options.map((o, i) => `  ${String.fromCharCode(65 + i)}. ${o}`).join('\n')
    : '  (none)';

  const asksChoiceDiagram =
    /which\s+(option|diagram|picture|flow|model|chart|figure|image|arrangement|shows)/i.test(req.prompt) &&
    (req.options?.length || 0) >= 2;

  const layoutRecipe = asksChoiceDiagram
    ? `MULTI-PANEL 2x2 PICTURE CHOICE LAYOUT (MANDATORY for "Which diagram/option..." questions):
- Use viewBox="0 0 560 320".
- Draw 4 crisp rounded white cards with pastel border #D8C7F7 (top-left x=10,y=10,w=264,h=144; top-right x=286,y=10,w=264,h=144; bottom-left x=10,y=166,w=264,h=144; bottom-right x=286,y=166,w=264,h=144).
- Give each card a rounded purple corner badge in top-left (x+8, y+8, 24×24 rx=7 fill="#5B21B6") with bold white letter A, B, C, or D matching the EXACT option order above!
- CRITICAL: Inside EACH card, center the illustration horizontally at x=142 (left column) and x=418 (right column), spanning at least 85x85px using >= 5 layered vector shapes (NEVER a tiny 1-circle blob in the corner!).
  * STRICT ANTI-SPOILER RULE: When the question asks "Which picture/image/diagram/flower/shape shows X?", DO NOT write the answer/option names inside the cards! Show ONLY the pure recognizable illustration and the neutral A/B/C/D badge!
  * Example (Subtraction borrowing 830 − 467): Draw H | T | O column mini-charts inside each card showing the top number digits, a crisp red slash over the borrowed digit, a curved amber arrow carrying +10 or +100, and tiny blue ten-rods splitting into amber unit cubes!
  * Example (States of Matter / Solid, Liquid, Gas): Draw 3 distinct glass jars/boxes showing **tightly packed vibrating circles in a neat grid (solid)**, **closely spaced loose flowing circles (liquid)**, and **widely scattered fast-moving circles with motion lines (gas)**! For melting/evaporation, draw a real blue ice cube with heat waves turning into a rippling water puddle or rising steam swirls!
  * Example (Photosynthesis): Draw a cute potted green plant with curved leaves in the middle, gray CO₂ / sky-blue O₂ clouds on left & right, and bright purple arrow markers showing direction!
  * Example (Fractions): Draw divided shaded bars/pies with crisp dividers inside each card!
  * Example (Water Cycle / Food Chain / Life Cycle / Organs / Circuits / Clocks / Forces): Draw distinct mini vector scenes inside each card!
- Include a short 2–5 word caption at the bottom of each card if helpful, keeping ALL 4 cards identically styled so you NEVER hint which one is correct!`
    : `SINGLE HERO ILLUSTRATION LAYOUT:
- Use viewBox="0 0 520 260".
- Outer rounded card: <rect x="6" y="6" width="508" height="248" rx="18" fill="url(#bgGrad)" stroke="#DDD0F5" stroke-width="2.5"/>.
- Center a rich, colorful, textbook-worthy illustration showing the EXACT scenario/numbers from the question (e.g., for States of Matter: 3 labeled containers with tightly packed solid particles vs spaced liquid particles vs wide gas particles, OR an ice cube with wavy heat arrows melting into water; Base-10 H/T/O blocks with regrouping arrows; vertical subtraction/addition with strike-throughs and "?" carry box; analog clock with exact hands; labeled bar graph; number line with jumps; cute cross-section diagram of a flower/leaf/heart/circuit/ecosystem; geometry figure with angle arcs and side labels).
- Whenever the question asks for a missing digit, step, label, value, or fraction, draw an eye-catching glowing amber "?" badge (#FEF3C7 fill, #F59E0B dashed stroke, bold #B45309 "?") there instead of revealing the answer!`;

  return `You are an award-winning Children's Educational Textbook Illustrator (like DK Books, NCERT, and Khan Academy Kids).
Create ONE visually impressive, crystal-clear, genuinely educational inline SVG diagram for this ${req.className} student quiz question.

CLASS: ${req.className} (Grade ${g})
SUBJECT: ${req.subject || 'General'}
TOPIC: ${req.topic || 'Concept'}
${gradeStyleGuidance(req.className)}

QUESTION CONTEXT: ${req.contextSnippet || '(none)'}
QUESTION PROMPT: ${req.prompt}
OPTIONS:
${optionsText}
${req.correctAnswer ? `CORRECT ANSWER (STRICT ANTI-SPOILER — NEVER highlight, check-mark, color differently, or write this answer if it is supposed to be guessed!): ${req.correctAnswer}` : ''}

${layoutRecipe}

HARD QUALITY & SECURITY RULES:
1. Return ONLY valid JSON:
   {
     "kind": "custom_svg",
     "caption": "Short 4-8 word friendly neutral caption",
     "altText": "Concise accessibility description",
     "svgMarkup": "<svg viewBox=\\"...\\" xmlns=\\"http://www.w3.org/2000/svg\\"><defs>...</defs>...</svg>"
   }
2. NEVER draw boring generic text-only rounded rectangles connected by arrows, and NEVER draw random placeholder circles! Every visual element must depict the REAL math/science object from the question.
3. Make sure EVERY label fits comfortably inside its box/card with zero overlap or truncation. Place callout labels in clean left/right margins connected by leader lines.
4. NEVER write quiz answer options (e.g., "A. True", "B. False", "A. Option...") inside the SVG!
5. For biological/soil cross-sections, keep roots strictly BELOW the soil line unless the question explicitly states an anomaly (e.g., roots growing above soil).
6. Keep svgMarkup valid XML, self-contained, under 18000 characters.
7. Security: Use ONLY safe SVG vector tags (svg, g, rect, circle, ellipse, line, polyline, polygon, path, text, tspan, defs, linearGradient, radialGradient, stop, marker, clipPath, title, desc). NEVER use <script>, <image>, <foreignObject>, <style>, <iframe>, on* handlers, external URLs, or data: URIs.

Return ONLY valid JSON.`;
}

export class VisualDiagramGeneratorService {
  /**
   * Generates a crisp, sanitized, grade-appropriate visual diagram for ANY topic/subject/question.
   * Checks deterministic math/flow synthesizer first (instant & exact), then invokes Groq SVG illustrator.
   */
  public static async generateVisualForQuestion(
    req: VisualDiagramRequest,
    options?: { forceAi?: boolean; useCache?: boolean }
  ): Promise<{ diagram: QuestionVisualDiagram; source: 'derived' | 'ai_svg' | 'ai_structured' }> {
    // High-accuracy botanical vector gallery for flower identification (zero blobs, zero leaked labels!)
    if (isFlowerChoiceQuestion(req.prompt, req.options || [])) {
      return {
        diagram: {
          kind: 'custom_svg',
          caption: 'Look closely at each flower picture and pick the right letter.',
          altText: 'Four botanical flower illustrations labeled A, B, C, and D',
          svgMarkup: buildFlowerChoiceGridSvg(req.options || []),
        },
        source: 'derived',
      };
    }

    // Deterministic collision-free semantic diagram builder for anatomical/soil/polarity/seed-depth questions
    // (fixes inverted roots polarity, missing roots below soil, overlapping labels, and embedded T/F text!)
    const semanticSpec = SemanticDiagramBuilderService.detectFromQuestion(
      req.prompt,
      req.contextSnippet,
      req.options || []
    );
    if (semanticSpec) {
      return {
        diagram: {
          kind: 'custom_svg',
          caption:
            semanticSpec.archetype === 'callout_identify'
              ? 'Look closely at each lettered part and choose the matching letter.'
              : semanticSpec.caption || semanticSpec.title || 'Observe the diagram carefully.',
          altText: semanticSpec.anomaly?.description || semanticSpec.title || 'Structured educational diagram',
          svgMarkup: SemanticDiagramBuilderService.buildSvg(semanticSpec),
        },
        source: 'derived',
      };
    }

    if (!options?.forceAi) {
      const synthesized = synthesizeVisualFromQuestion(req.contextSnippet, req.prompt, req.options || []);
      if (synthesized && isRenderableVisualDiagram(synthesized)) {
        return { diagram: synthesized, source: 'derived' };
      }
    }

    const prompt = buildUniversalVisualPrompt(req);
    const { value } = await AiProviderService.generateValidated<unknown, QuestionVisualDiagram>(
      prompt,
      (raw) => {
        if (!raw || typeof raw !== 'object') {
          return { ok: false, error: 'Response must be a JSON object representing a visual diagram.' };
        }
        const candidate: any = { ...(raw as any) };
        if (candidate.kind === 'custom_svg') {
          const cleanSvg = sanitizeSvgMarkup(candidate.svgMarkup);
          if (!cleanSvg) {
            return { ok: false, error: 'svgMarkup failed safety or validity checks. Return clean <svg viewBox="0 0 460 230">...</svg> with only safe vector tags and no external refs/scripts.' };
          }
          candidate.svgMarkup = stripSpoilerTextFromSvg(cleanSvg, req.options || [], req.prompt);
          const layoutCheck = validateSvgLayout(candidate.svgMarkup);
          if (!layoutCheck.isValid) {
            return {
              ok: false,
              error: `SVG layout check failed: ${layoutCheck.errors.join(' ')} Separate overlapping labels into clear margins, keep text inside viewBox, and NEVER embed "A. True / B. False" answer options inside the diagram.`,
            };
          }
        }
        const parsed = questionVisualDiagramSchema.safeParse(candidate);
        if (!parsed.success) {
          return { ok: false, error: parsed.error.issues.map((i) => i.message).join('; ') };
        }
        if (!isRenderableVisualDiagram(parsed.data)) {
          return { ok: false, error: 'Diagram contains no renderable visual primitives.' };
        }
        return { ok: true, value: parsed.data };
      },
      { temperature: 0.4, maxOutputTokens: 2800, useCache: options?.useCache !== false }
    );

    return {
      diagram: value,
      source: value.kind === 'custom_svg' ? 'ai_svg' : 'ai_structured',
    };
  }

  /**
   * Returns true when a visual diagram is only bland text boxes (generic flow_options,
   * labeled_diagram, process_flow, or comparison_cards with no real pictorial SVG artwork)
   * that should be upgraded into a bespoke illustrated custom_svg for primary learners (Classes 1-5)
   * or any non-trivial Science/EVS topic.
   */
  public static needsVisualIllustrationUpgrade(diagram: any, className: string): boolean {
    if (!diagram || !isRenderableVisualDiagram(diagram)) return true;
    if (
      diagram.kind === 'custom_svg' ||
      diagram.kind === 'dot_groups' ||
      diagram.kind === 'fraction_bar' ||
      diagram.kind === 'fraction_compare' ||
      diagram.kind === 'array_grid' ||
      diagram.kind === 'place_value' ||
      diagram.kind === 'geometry_shape'
    ) {
      return false;
    }

    // Any labeled_diagram / process_flow / comparison_cards with plain text nodes lacks real artwork!
    if (
      diagram.kind === 'labeled_diagram' ||
      diagram.kind === 'process_flow' ||
      diagram.kind === 'comparison_cards'
    ) {
      return true;
    }

    const g = parseGradeNumber(className);
    if (g > 5) return false;
    if (diagram.kind === 'flow_options') {
      const opts = diagram.optionDiagrams || [];
      const hasFractions = opts.some((o: any) => Boolean(o?.fraction));
      const hasKnownIcon = opts.some((o: any) =>
        /plant|leaf|tree|flower|photosynth|sun|light|water|rain|drop|cloud|vapou?r|bulb|electric|circuit/i.test(
          `${o?.iconHint || ''} ${(o?.steps || []).join(' ')}`
        )
      );
      if (!hasFractions && !hasKnownIcon) return true;
    }
    return false;
  }

  /**
   * Ensures every visual question in an assessment has a REAL, visually impressive diagram.
   * For Classes 1-5, also upgrades plain text-only flow_options into bespoke illustrated custom_svg.
   * Runs missing/upgrade visual generations in parallel with graceful error isolation.
   */
  public static async ensureAssessmentVisualDiagrams(
    assessment: {
      className: string;
      subject: string;
      topic: string;
      questions: any[];
    }
  ): Promise<void> {
    const targetIndices: number[] = [];
    assessment.questions.forEach((q, idx) => {
      if (q.modality !== 'visual') return;
      // Zero-cost deterministic upgrade for plant/soil/root-polarity/seed-depth questions
      const semanticSpec = SemanticDiagramBuilderService.detectFromQuestion(
        q.prompt || '',
        q.contextSnippet,
        q.options || []
      );
      if (semanticSpec) {
        q.visualDiagram = {
          kind: 'custom_svg',
          caption:
            semanticSpec.archetype === 'callout_identify'
              ? 'Look closely at each lettered part and choose the matching letter.'
              : semanticSpec.caption || semanticSpec.title || 'Observe the diagram carefully.',
          altText: semanticSpec.anomaly?.description || semanticSpec.title || 'Structured educational diagram',
          svgMarkup: SemanticDiagramBuilderService.buildSvg(semanticSpec),
        };
        return;
      }
      const existingSvgBroken =
        q.visualDiagram?.kind === 'custom_svg' &&
        q.visualDiagram?.svgMarkup &&
        !validateSvgLayout(q.visualDiagram.svgMarkup).isValid;
      if (existingSvgBroken || this.needsVisualIllustrationUpgrade(q.visualDiagram, assessment.className)) {
        targetIndices.push(idx);
      }
    });

    if (targetIndices.length === 0) return;

    // Cap automatic extra SVG calls to 1 per quiz creation to fit Groq's 8,000 TPM free tier.
    // Teachers can click "Regenerate Picture" on any other visual question on demand.
    const indices = targetIndices.slice(0, 1);
    for (let i = 0; i < indices.length; i++) {
      const idx = indices[i];
      const q = assessment.questions[idx];
      const hadExisting = isRenderableVisualDiagram(q.visualDiagram);
      try {
        const { diagram } = await this.generateVisualForQuestion(
          {
            className: assessment.className,
            subject: assessment.subject,
            topic: assessment.topic,
            contextSnippet: q.contextSnippet,
            prompt: q.prompt,
            options: q.options,
            correctAnswer: q.correctAnswer,
          },
          { forceAi: hadExisting, useCache: true }
        );
        q.visualDiagram = diagram;
      } catch (err: any) {
        const msg = String(err?.message || err);
        console.warn(
          `[VisualDiagramGenerator] Could not auto-generate SVG for visual Q${idx + 1} (${assessment.topic}):`,
          msg
        );
        if (/rate limit|429|CIRCUIT_BREAKER_OPEN/i.test(msg)) {
          break;
        }
      }
      if (i < indices.length - 1) {
        await new Promise((res) => setTimeout(res, 400));
      }
    }
  }
}
