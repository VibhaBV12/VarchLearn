import { KinestheticActivitySpec, SemanticDiagramSpec } from '../../../../shared/types';

export interface ConsistencyValidationResult {
  isValid: boolean;
  errors: string[];
}

export interface SvgLayoutValidationResult {
  isValid: boolean;
  errors: string[];
}

const MATTER_TOPIC_RE =
  /\b(matter|solid|liquid|gas|particle|particles|atom|atoms|molecule|molecules|evaporat|condens|freeze|freezing|melt|melting|boil|boiling|steam|vapou?r)\b/i;

const COMPARISON_PROMPT_RE =
  /\b(compare|two\s+seeds?|one\s+\w+[,\s]+one\s+\w+|which\s+(?:one|plant|seed|ramp|object|liquid|material)\s+will\s+(?:grow|move|heat|cool|fall|dissolve|melt)|shallow.*deep|deep.*shallow)\b/i;

const DRAG_DROP_PROMPT_RE =
  /\b(drag|drop|label\s+the\s+(?:parts?|diagram)|place\s+(?:each|the)\s+(?:label|part))\b/i;

/**
 * Validates that an LLM-generated inline SVG has clean, non-overlapping, unclipped layout
 * and does NOT embed quiz answer options like "A. True" / "B. False" inside the picture.
 */
export function validateSvgLayout(svg: string): SvgLayoutValidationResult {
  const errors: string[] = [];
  if (!svg || typeof svg !== 'string') {
    return { isValid: false, errors: ['Empty SVG markup.'] };
  }

  // 1. Reject embedded True/False or A./B. MCQ options inside diagram text
  if (/\bA\.\s*True\b|\bB\.\s*False\b|\bA\.\s*Option\b|\bB\.\s*Option\b/i.test(svg)) {
    errors.push('Diagram contains embedded answer options (e.g., "A. True / B. False").');
  }

  // 2. Parse viewBox bounds
  const vbMatch = svg.match(/viewBox\s*=\s*['"]([\d.\s-]+)['"]/i);
  const vb = vbMatch ? vbMatch[1].trim().split(/[\s,]+/).map(Number) : [0, 0, 560, 320];
  const [, , vbW, vbH] = vb.length === 4 && vb.every(Number.isFinite) ? vb : [0, 0, 560, 320];

  // 3. Extract <text> elements with (x, y) and detect clipping or bounding-box overlaps
  const textBoxes: Array<{ text: string; x1: number; y1: number; x2: number; y2: number }> = [];
  const textRe = /<text\b([^>]*)>([\s\S]*?)<\/text>/gi;
  let m: RegExpExecArray | null;
  while ((m = textRe.exec(svg)) !== null) {
    const attrs = m[1];
    const plain = m[2].replace(/<[^>]+>/g, '').trim();
    if (!plain) continue;
    const xM = attrs.match(/\bx\s*=\s*['"](-?[\d.]+)['"]/i);
    const yM = attrs.match(/\by\s*=\s*['"](-?[\d.]+)['"]/i);
    const fsM = attrs.match(/font-size\s*=\s*['"]([\d.]+)/i);
    const anchorM = attrs.match(/text-anchor\s*=\s*['"](middle|end|start)['"]/i);
    if (!xM || !yM) continue;

    const x = Number(xM[1]);
    const y = Number(yM[1]);
    const fontSize = fsM ? Number(fsM[1]) : 12;
    const estW = Math.max(8, plain.length * fontSize * 0.56);
    const anchor = anchorM ? anchorM[1] : 'start';
    const x1 = anchor === 'middle' ? x - estW / 2 : anchor === 'end' ? x - estW : x;
    const x2 = x1 + estW;
    const y1 = y - fontSize * 0.9;
    const y2 = y + fontSize * 0.25;

    if (x < -4 || y < -4 || x > vbW + 4 || y > vbH + 4) {
      errors.push(`Label "${plain}" is clipped outside viewBox (${vbW}x${vbH}).`);
    }
    textBoxes.push({ text: plain, x1, y1, x2, y2 });
  }

  for (let i = 0; i < textBoxes.length; i++) {
    for (let j = i + 1; j < textBoxes.length; j++) {
      const a = textBoxes[i];
      const b = textBoxes[j];
      const overlapX = Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1);
      const overlapY = Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1);
      if (overlapX > 3 && overlapY > 2) {
        errors.push(`Overlapping labels detected: "${a.text}" overlaps "${b.text}".`);
      }
    }
  }

  return { isValid: errors.length === 0, errors };
}

/**
 * Validates strict semantic consistency across question prompt, topic, activity kind,
 * interactive visuals, diagram polarity, and expected answer BEFORE rendering to students.
 */
export class ActivityConsistencyValidator {
  public static validateActivityForQuestion(params: {
    topic: string;
    subject?: string;
    prompt: string;
    activity: KinestheticActivitySpec;
    diagramSpec?: SemanticDiagramSpec;
  }): ConsistencyValidationResult {
    const errors: string[] = [];
    const combined = `${params.topic} ${params.subject || ''} ${params.prompt}`.toLowerCase();
    const { activity, diagramSpec } = params;

    // 1. Visual-Kind Domain Guard: NEVER allow solid/liquid/gas particles on non-matter topics!
    if (activity.kind === 'simulation_slider' && activity.simulationSlider) {
      const usesParticles = activity.simulationSlider.states.some((s) =>
        /^particles_(solid|liquid|gas)$/.test(s.visualKind)
      );
      if (usesParticles && !MATTER_TOPIC_RE.test(combined)) {
        errors.push(
          `Invalid visualKind: particle simulation cannot be used for non-matter topic "${params.topic}" / question "${params.prompt}".`
        );
      }
    }

    // 2. Question <-> Activity Kind Match: comparing two entities MUST use comparison_sim!
    if (COMPARISON_PROMPT_RE.test(params.prompt)) {
      if (activity.kind === 'math_lab' && activity.mathLab?.labType === 'plant_label') {
        errors.push(
          'Activity mismatch: question compares two conditions/entities, so "plant_label" drag-and-drop is unrelated.'
        );
      }
      if (activity.kind === 'simulation_slider') {
        errors.push(
          'Activity mismatch: question compares two conditions/entities; provide a side-by-side "comparison_sim" with Entity A and Entity B, not a single slider.'
        );
      }
    }

    // 3. Drag-and-drop integrity: zero pre-filled labels, 1:1 mapping, no redundant MCQs, labels hidden
    if (activity.kind === 'drag_drop_diagram') {
      const dd = activity.dragDropDiagram;
      if (!dd) {
        errors.push('drag_drop_diagram is missing dragDropDiagram payload.');
      } else {
        if (dd.diagram.showPartLabels) {
          errors.push('drag_drop_diagram must set showPartLabels=false before submission.');
        }
        if (dd.labels.length !== dd.targets.length || dd.labels.length < 2) {
          errors.push('drag_drop_diagram must have equal, >=2 unplaced labels and targets.');
        }
        if (!dd.hideMcqOptions) {
          errors.push('drag_drop_diagram must set hideMcqOptions=true to avoid redundant MCQs.');
        }
      }
    }

    // 4. Plant-label hijack guard: reject plant_label unless question actually asks to label parts
    if (
      activity.kind === 'math_lab' &&
      activity.mathLab?.labType === 'plant_label' &&
      !DRAG_DROP_PROMPT_RE.test(params.prompt) &&
      /\b(depth|two seeds|shallow|deep|germinat|taller|sunlight|water|photosynth.*flow)\b/i.test(params.prompt)
    ) {
      errors.push('Activity mismatch: plant_label is unrelated to a growth/depth/comparison question.');
    }

    // 5. Diagram anomaly polarity check (e.g., "roots growing above soil")
    if (diagramSpec) {
      if (/\broots?\b.{0,30}\babove\b.{0,20}\bsoil\b/i.test(params.prompt)) {
        if (!diagramSpec.anomaly || diagramSpec.anomaly.placement !== 'above_boundary') {
          errors.push(
            'Diagram polarity mismatch: question states roots grow above soil, so diagramSpec.anomaly must set placement="above_boundary".'
          );
        }
      }
      if (diagramSpec.archetype === 'callout_identify' && diagramSpec.showPartLabels) {
        errors.push('Anti-spoiler violation: callout_identify diagrams must set showPartLabels=false.');
      }
    }

    return { isValid: errors.length === 0, errors };
  }
}
