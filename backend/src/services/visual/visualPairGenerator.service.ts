import crypto from 'crypto';
import { VisualDiagramOption, VisualPairChoiceSpec } from '../../../../shared/types';
import { AiProviderService } from '../ai/aiProvider.service';
import { sanitizeSvgMarkup } from '../ai/svgSanitizer';

export interface VisualPairRequest {
  className: string;
  subject?: string;
  topic: string;
  contextSnippet?: string | null;
  narrationScript?: string | null;
  mode: 'visual_spot_correct' | 'audio_to_visual_match';
  optionCount?: 2 | 4;
  forceAi?: boolean;
}

function makePhotosynthesisDiagramSvg(opts: { input: string; output: string; inputBg: string; outputBg: string; arrowColor: string }): string {
  return `<svg viewBox="0 0 380 200" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <marker id="arr-${opts.input}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
        <path d="M0,0 L10,5 L0,10 z" fill="${opts.arrowColor}"/>
      </marker>
    </defs>
    <rect x="4" y="4" width="372" height="192" rx="16" fill="#FAF8FF" stroke="#D8C7F7" stroke-width="2.5"/>
    <circle cx="190" cy="30" r="14" fill="#FBBF24" stroke="#D97706" stroke-width="2"/>
    <path d="M190,46 L190,62" stroke="#F59E0B" stroke-width="3" stroke-dasharray="3,2"/>
    <rect x="18" y="72" width="96" height="58" rx="22" fill="${opts.inputBg}" stroke="#475569" stroke-width="2"/>
    <text x="66" y="106" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="800" font-size="14" fill="#1E293B">${opts.input}</text>
    <line x1="118" y1="101" x2="148" y2="101" stroke="${opts.arrowColor}" stroke-width="4" marker-end="url(#arr-${opts.input})"/>
    <rect x="158" y="140" width="64" height="18" rx="6" fill="#92400E"/>
    <line x1="190" y1="140" x2="190" y2="78" stroke="#15803D" stroke-width="6"/>
    <path d="M190,112 Q156,96 154,114 Q170,126 190,112 Z" fill="#4ADE80" stroke="#15803D" stroke-width="2"/>
    <path d="M190,98 Q224,82 226,100 Q210,112 190,98 Z" fill="#4ADE80" stroke="#15803D" stroke-width="2"/>
    <path d="M190,78 Q174,56 190,48 Q206,56 190,78 Z" fill="#22C55E" stroke="#15803D" stroke-width="2"/>
    <text x="190" y="178" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="700" font-size="11" fill="#166534">Green Plant</text>
    <line x1="230" y1="101" x2="260" y2="101" stroke="${opts.arrowColor}" stroke-width="4" marker-end="url(#arr-${opts.input})"/>
    <rect x="266" y="72" width="96" height="58" rx="22" fill="${opts.outputBg}" stroke="#0284C7" stroke-width="2"/>
    <text x="314" y="106" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="800" font-size="14" fill="#0C4A6E">${opts.output}</text>
  </svg>`;
}

function makeWaterCycleSvg(direction: 'correct' | 'reversed'): string {
  const arrow1 =
    direction === 'correct'
      ? `<line x1="90" y1="128" x2="90" y2="72" stroke="#F59E0B" stroke-width="4"/><polygon points="82,78 90,62 98,78" fill="#F59E0B"/>`
      : `<line x1="90" y1="68" x2="90" y2="124" stroke="#F59E0B" stroke-width="4"/><polygon points="82,118 90,134 98,118" fill="#F59E0B"/>`;
  const arrow2 =
    direction === 'correct'
      ? `<line x1="286" y1="68" x2="286" y2="124" stroke="#0EA5E9" stroke-width="4"/><polygon points="278,118 286,134 294,118" fill="#0EA5E9"/>`
      : `<line x1="286" y1="128" x2="286" y2="72" stroke="#0EA5E9" stroke-width="4"/><polygon points="278,78 286,62 294,78" fill="#0EA5E9"/>`;
  return `<svg viewBox="0 0 380 200" xmlns="http://www.w3.org/2000/svg">
    <rect x="4" y="4" width="372" height="192" rx="16" fill="#F0F9FF" stroke="#BAE6FD" stroke-width="2.5"/>
    <ellipse cx="188" cy="40" rx="52" ry="20" fill="#E2E8F0" stroke="#475569" stroke-width="2"/>
    <text x="188" y="45" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="700" font-size="12" fill="#1E293B">Clouds</text>
    <rect x="28" y="138" width="324" height="36" rx="10" fill="#38BDF8" stroke="#0284C7" stroke-width="2"/>
    <text x="190" y="161" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="700" font-size="13" fill="#FFFFFF">Ocean / Lake Water</text>
    ${arrow1}
    <text x="90" y="106" text-anchor="end" dx="-10" font-family="system-ui,sans-serif" font-weight="700" font-size="11" fill="#B45309">Evaporation</text>
    ${arrow2}
    <text x="286" y="106" text-anchor="start" dx="10" font-family="system-ui,sans-serif" font-weight="700" font-size="11" fill="#0369A1">Rain</text>
  </svg>`;
}

function makeStatesOfMatterSvg(solidSpacing: 'tight' | 'wide'): string {
  const solidDots =
    solidSpacing === 'tight'
      ? [0, 1, 2].map((r) => [0, 1, 2].map((c) => `<circle cx="${52 + c * 18}" cy="${74 + r * 18}" r="7" fill="#2563EB"/>`).join('')).join('')
      : `<circle cx="42" cy="68" r="6" fill="#2563EB"/><circle cx="94" cy="72" r="6" fill="#2563EB"/><circle cx="64" cy="112" r="6" fill="#2563EB"/><circle cx="98" cy="118" r="6" fill="#2563EB"/>`;
  return `<svg viewBox="0 0 380 200" xmlns="http://www.w3.org/2000/svg">
    <rect x="4" y="4" width="372" height="192" rx="16" fill="#FAF8FF" stroke="#D8C7F7" stroke-width="2.5"/>
    <rect x="26" y="54" width="90" height="90" rx="10" fill="#DBEAFE" stroke="#1D4ED8" stroke-width="2.5"/>
    ${solidDots}
    <text x="71" y="166" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="700" font-size="12" fill="#1E3A8A">Solid</text>
    <rect x="145" y="54" width="90" height="90" rx="10" fill="#CFFAFE" stroke="#0891B2" stroke-width="2.5"/>
    <circle cx="164" cy="126" r="6" fill="#06B6D4"/><circle cx="184" cy="130" r="6" fill="#06B6D4"/><circle cx="204" cy="124" r="6" fill="#06B6D4"/><circle cx="220" cy="130" r="6" fill="#06B6D4"/><circle cx="174" cy="108" r="6" fill="#06B6D4"/><circle cx="196" cy="106" r="6" fill="#06B6D4"/><circle cx="214" cy="108" r="6" fill="#06B6D4"/>
    <text x="190" y="166" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="700" font-size="12" fill="#155E75">Liquid</text>
    <rect x="264" y="54" width="90" height="90" rx="10" fill="#F3E8FF" stroke="#7E22CE" stroke-width="2.5"/>
    <circle cx="282" cy="74" r="5" fill="#9333EA"/><circle cx="332" cy="78" r="5" fill="#9333EA"/><circle cx="308" cy="102" r="5" fill="#9333EA"/><circle cx="284" cy="128" r="5" fill="#9333EA"/><circle cx="336" cy="126" r="5" fill="#9333EA"/>
    <text x="309" y="166" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="700" font-size="12" fill="#6B21A8">Gas</text>
  </svg>`;
}

function makeFractionPairSvg(num: number, den: number): string {
  const barW = 280;
  const partW = barW / den;
  let rects = '';
  for (let i = 0; i < den; i++) {
    rects += `<rect x="${50 + i * partW}" y="70" width="${partW}" height="56" fill="${i < num ? '#7041C6' : '#FFFFFF'}" stroke="#39245F" stroke-width="2.5"/>`;
  }
  return `<svg viewBox="0 0 380 200" xmlns="http://www.w3.org/2000/svg">
    <rect x="4" y="4" width="372" height="192" rx="16" fill="#FAF8FF" stroke="#D8C7F7" stroke-width="2.5"/>
    ${rects}
    <text x="190" y="160" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="700" font-size="13" fill="#39245F">Equal parts shaded</text>
  </svg>`;
}

export class VisualPairGeneratorService {
  /**
   * Generates a paired (2 or 4) correct-vs-mutated diagram challenge.
   * Ensures identical visual style across options so students cannot guess by polish.
   * `factualMutation` is kept strictly for teacher review and stripped before sending to students.
   */
  public static async generateVisualPair(req: VisualPairRequest): Promise<VisualPairChoiceSpec> {
    const haystack = `${req.topic} ${req.contextSnippet || ''} ${req.narrationScript || ''}`.toLowerCase();
    const isPhotosynth = /photosynth|carbon\s*dioxide|co2|co₂|chlorophyll|oxygen/.test(haystack);
    const isWaterCycle = /water\s*cycle|evaporat|condens|precipitat/.test(haystack);
    const isMatter = /solid|liquid|gas|matter|particles/.test(haystack);
    const fracMatch = haystack.match(/\b([1-7])\s*\/\s*([2-8])\b/);

    let rawOptions: VisualDiagramOption[];
    let correctId = 'opt-correct';
    let explanation = '';
    let prompt =
      req.mode === 'audio_to_visual_match'
        ? 'Based on the audio you just heard, which image is scientifically correct?'
        : 'Look carefully at both diagrams. Which one shows the concept correctly?';

    if (!req.forceAi && isPhotosynth) {
      rawOptions = [
        {
          id: 'opt-correct',
          label: 'Image A',
          altText: 'Plant taking in carbon dioxide (CO₂) and releasing oxygen (O₂) in sunlight',
          svgMarkup: makePhotosynthesisDiagramSvg({ input: 'CO₂', output: 'O₂', inputBg: '#E2E8F0', outputBg: '#BAE6FD', arrowColor: '#7041C6' }),
        },
        {
          id: 'opt-wrong-1',
          label: 'Image B',
          altText: 'Plant taking in oxygen (O₂) and releasing carbon dioxide (CO₂)',
          svgMarkup: makePhotosynthesisDiagramSvg({ input: 'O₂', output: 'CO₂', inputBg: '#BAE6FD', outputBg: '#E2E8F0', arrowColor: '#7041C6' }),
          factualMutation: 'Swapped input and output gases (shows O₂ entering and CO₂ exiting during photosynthesis).',
        },
      ];
      explanation = 'During photosynthesis, green plants take in carbon dioxide (CO₂), use sunlight and water, and release oxygen (O₂).';
    } else if (!req.forceAi && isWaterCycle) {
      rawOptions = [
        {
          id: 'opt-correct',
          label: 'Image A',
          altText: 'Evaporation rising from water to clouds, and rain falling down',
          svgMarkup: makeWaterCycleSvg('correct'),
        },
        {
          id: 'opt-wrong-1',
          label: 'Image B',
          altText: 'Evaporation pointing down and rain pointing upward',
          svgMarkup: makeWaterCycleSvg('reversed'),
          factualMutation: 'Reversed evaporation and rain arrows.',
        },
      ];
      explanation = 'In the water cycle, evaporation rises up from water bodies to form clouds, and rain falls back down.';
    } else if (!req.forceAi && isMatter) {
      rawOptions = [
        {
          id: 'opt-correct',
          label: 'Image A',
          altText: 'Solid particles tightly packed, liquid loosely packed, gas widely spaced',
          svgMarkup: makeStatesOfMatterSvg('tight'),
        },
        {
          id: 'opt-wrong-1',
          label: 'Image B',
          altText: 'Solid particles widely scattered like a gas',
          svgMarkup: makeStatesOfMatterSvg('wide'),
          factualMutation: 'Drew solid particles far apart instead of tightly packed.',
        },
      ];
      explanation = 'In a solid, particles are tightly packed together. Liquids have slight space to flow, and gases are far apart.';
    } else if (!req.forceAi && fracMatch) {
      const n = Math.max(1, parseInt(fracMatch[1], 10));
      const d = Math.max(n + 1, parseInt(fracMatch[2], 10));
      const wrongN = n === 1 ? Math.min(d - 1, 2) : Math.max(1, n - 1);
      rawOptions = [
        {
          id: 'opt-correct',
          label: 'Image A',
          altText: `Bar with ${n} of ${d} equal parts shaded`,
          svgMarkup: makeFractionPairSvg(n, d),
        },
        {
          id: 'opt-wrong-1',
          label: 'Image B',
          altText: `Bar with ${wrongN} of ${d} equal parts shaded`,
          svgMarkup: makeFractionPairSvg(wrongN, d),
          factualMutation: `Shaded ${wrongN}/${d} instead of ${n}/${d}.`,
        },
      ];
      prompt =
        req.mode === 'audio_to_visual_match'
          ? `Listen to the fraction described in the audio. Which picture shows it correctly?`
          : `Which bar correctly shows ${n}/${d}?`;
      explanation = `${n}/${d} means exactly ${n} out of ${d} equal parts are shaded.`;
    } else {
      return this.generateAiVisualPair(req);
    }

    // Shuffle positions deterministically so the correct image isn't always Image A!
    const swap = crypto.randomBytes(1)[0] % 2 === 1;
    const ordered = swap ? [rawOptions[1], rawOptions[0]] : rawOptions;
    const relabeled = ordered.map((o, idx) => ({
      ...o,
      label: `Image ${String.fromCharCode(65 + idx)}`,
    }));

    return {
      prompt,
      options: relabeled,
      correctOptionId: correctId,
      explanation,
    };
  }

  private static async generateAiVisualPair(req: VisualPairRequest): Promise<VisualPairChoiceSpec> {
    const prompt = `Create a 2-image spot-the-correct-diagram challenge for ${req.className} ${req.subject || ''} on "${req.topic}".
${req.narrationScript ? `Spoken Audio Explanation:\n"""${req.narrationScript}"""\n` : ''}
Context: ${req.contextSnippet || '(none)'}

CRITICAL FAIRNESS RULE:
- Create 1 factually ACCURATE simple SVG diagram (viewBox="0 0 380 200").
- Create 1 DISTRACTOR SVG diagram with the EXACT same layout/colors/style, changing ONLY ONE factual relationship (e.g., reversed arrow, swapped label, wrong count).
- Return ONLY valid JSON:
{
  "prompt": "Clear student question",
  "correctSvg": "<svg viewBox=\\"0 0 380 200\\" xmlns=\\"http://www.w3.org/2000/svg\\">...</svg>",
  "correctAlt": "Neutral accessibility description",
  "wrongSvg": "<svg viewBox=\\"0 0 380 200\\" xmlns=\\"http://www.w3.org/2000/svg\\">...</svg>",
  "wrongAlt": "Neutral accessibility description",
  "factualMutation": "Exact single error introduced in wrongSvg",
  "explanation": "1-2 friendly sentences explaining why correctSvg is right"
}`;
    try {
      const { data } = await AiProviderService.generateJson<any>(prompt, {
        temperature: 0.3,
        maxOutputTokens: 2800,
        useCache: !req.forceAi,
      });
      const cSvg = sanitizeSvgMarkup(data?.correctSvg);
      const wSvg = sanitizeSvgMarkup(data?.wrongSvg);
      if (cSvg && wSvg) {
        const swap = crypto.randomBytes(1)[0] % 2 === 1;
        const pair: VisualDiagramOption[] = [
          { id: 'opt-correct', label: 'Image A', svgMarkup: cSvg, altText: String(data?.correctAlt || 'Diagram option A') },
          {
            id: 'opt-wrong-1',
            label: 'Image B',
            svgMarkup: wSvg,
            altText: String(data?.wrongAlt || 'Diagram option B'),
            factualMutation: String(data?.factualMutation || 'Modified one key fact.'),
          },
        ];
        const ordered = (swap ? [pair[1], pair[0]] : pair).map((o, idx) => ({
          ...o,
          label: `Image ${String.fromCharCode(65 + idx)}`,
        }));
        return {
          prompt: String(
            data?.prompt ||
              (req.mode === 'audio_to_visual_match'
                ? 'Which diagram matches what you heard in the audio?'
                : 'Which diagram shows the correct concept?')
          ),
          options: ordered,
          correctOptionId: 'opt-correct',
          explanation: String(data?.explanation || 'Compare the labels and arrows carefully with the lesson.'),
        };
      }
    } catch {
      // Safe deterministic fallback so callers always receive valid paired diagrams
    }

    const fallbackSvg = (label: string, arrow: string) =>
      `<svg viewBox="0 0 380 200" xmlns="http://www.w3.org/2000/svg"><rect x="4" y="4" width="372" height="192" rx="16" fill="#FAF8FF" stroke="#D8C7F7" stroke-width="2.5"/><rect x="26" y="72" width="110" height="56" rx="12" fill="#EDE9FE" stroke="#6D28D9" stroke-width="2.5"/><text x="81" y="105" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="700" font-size="13" fill="#39245F">${req.topic.slice(0, 14)}</text><text x="190" y="106" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="800" font-size="22" fill="#7041C6">${arrow}</text><rect x="244" y="72" width="110" height="56" rx="12" fill="#E0F2FE" stroke="#0284C7" stroke-width="2.5"/><text x="299" y="105" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="700" font-size="12" fill="#0C4A6E">${label}</text></svg>`;
    return {
      prompt: 'Which diagram correctly matches the lesson?',
      options: [
        { id: 'opt-correct', label: 'Image A', svgMarkup: fallbackSvg('Result', '→'), altText: 'Forward cause to result diagram' },
        {
          id: 'opt-wrong-1',
          label: 'Image B',
          svgMarkup: fallbackSvg('Result', '←'),
          altText: 'Reversed direction diagram',
          factualMutation: 'Arrow direction is reversed.',
        },
      ],
      correctOptionId: 'opt-correct',
      explanation: `Review the correct sequence for ${req.topic}.`,
    };
  }
}
