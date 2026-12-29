import { DifficultyLevel, ReadWriteTaskSpec } from '../../../../shared/types';
import { AiProviderService } from '../ai/aiProvider.service';
import { parseGradeNumber } from '../visual/visualCardDeck.service';

export interface ReadWriteTaskRequest {
  className: string;
  subject?: string;
  topic: string;
  contextSnippet?: string | null;
  mode?: 'mcq' | 'cloze' | 'sequence' | 'short_answer';
  difficulty?: DifficultyLevel;
}

export class ReadWriteTaskGeneratorService {
  /**
   * Determines the best Read/Write task mode for the student's class & difficulty:
   * - Class 1-3: cloze or sequence (gentle, no heavy essay grading)
   * - Class 4+ Medium/Hard: includes rubric-evaluated short_answer alongside cloze/sequence
   */
  public static resolveModeForLevel(className: string, difficulty?: DifficultyLevel): ReadWriteTaskSpec['mode'] {
    const g = parseGradeNumber(className);
    if (g >= 4 && difficulty === 'Hard') return 'short_answer';
    if (difficulty === 'Medium') return 'sequence';
    return 'cloze';
  }

  public static async generateTask(req: ReadWriteTaskRequest): Promise<ReadWriteTaskSpec> {
    const mode = req.mode || this.resolveModeForLevel(req.className, req.difficulty);
    const haystack = `${req.topic} ${req.contextSnippet || ''}`.trim();
    const g = parseGradeNumber(req.className);

    // Try Groq for a rich, PDF-grounded Read/Write task
    try {
      const prompt = `Create ONE structured ${mode} Read/Write learning task for ${req.className} ${req.subject || ''} on "${req.topic}".
Source text:
"""
${(req.contextSnippet || req.topic).slice(0, 1200)}
"""
Return ONLY valid JSON:
{
  "mode": "${mode}",
  "title": "Short title",
  "passage": "Clear 2-4 sentence textbook passage grounded strictly in the source text.",
  "vocabularyTerms": [{ "term": "Word", "definition": "Short child-friendly definition" }],
  "cloze": {
    "textBefore": "Sentence start before the blank ",
    "textAfter": " sentence end after the blank.",
    "answer": "exact missing word",
    "pool": ["exact missing word", "distractor 1", "distractor 2", "distractor 3"]
  },
  "sequence": {
    "prompt": "Put these steps in the correct order.",
    "orderedSentences": ["First step...", "Second step...", "Third step..."]
  },
  "shortAnswer": {
    "prompt": "In 1-2 sentences, explain ...",
    "referenceAnswer": "Concise accurate answer from the passage.",
    "rubricCriteria": ["Names the key concept", "Explains the main process accurately"],
    "maxPoints": 10,
    "minWords": ${g <= 5 ? 6 : 10}
  }
}
Populate the field matching "${mode}" carefully.`;

      const { data } = await AiProviderService.generateJson<any>(prompt, {
        temperature: 0.3,
        maxOutputTokens: 1200,
        useCache: true,
      });

      if (data?.passage) {
        const spec: ReadWriteTaskSpec = {
          mode,
          title: String(data.title || `${req.topic} Reading Challenge`),
          passage: String(data.passage),
          vocabularyTerms: Array.isArray(data.vocabularyTerms) ? data.vocabularyTerms.slice(0, 4) : [],
        };
        if (mode === 'cloze' && data.cloze?.answer && Array.isArray(data.cloze?.pool) && data.cloze.pool.length >= 3) {
          const pool = Array.from(new Set([String(data.cloze.answer), ...data.cloze.pool.map(String)])).slice(0, 4);
          spec.cloze = {
            textBefore: String(data.cloze.textBefore || ''),
            textAfter: String(data.cloze.textAfter || ''),
            answer: String(data.cloze.answer),
            pool,
          };
          return spec;
        }
        if (mode === 'sequence' && Array.isArray(data.sequence?.orderedSentences) && data.sequence.orderedSentences.length >= 3) {
          spec.sequence = {
            prompt: String(data.sequence.prompt || 'Arrange these statements in the correct order.'),
            orderedSentences: data.sequence.orderedSentences.slice(0, 5).map(String),
          };
          return spec;
        }
        if (mode === 'short_answer' && data.shortAnswer?.prompt && data.shortAnswer?.referenceAnswer) {
          spec.shortAnswer = {
            prompt: String(data.shortAnswer.prompt),
            referenceAnswer: String(data.shortAnswer.referenceAnswer),
            rubricCriteria: Array.isArray(data.shortAnswer.rubricCriteria)
              ? data.shortAnswer.rubricCriteria.slice(0, 4).map(String)
              : ['Includes the core idea', 'Uses topic vocabulary clearly'],
            maxPoints: Number(data.shortAnswer.maxPoints) || 10,
            minWords: Number(data.shortAnswer.minWords) || (g <= 5 ? 6 : 10),
          };
          return spec;
        }
      }
    } catch {
      // Fall through cleanly to grounded deterministic task below
    }

    return this.buildDeterministicFallback(req, mode, haystack, g);
  }

  private static buildDeterministicFallback(
    req: ReadWriteTaskRequest,
    mode: ReadWriteTaskSpec['mode'],
    haystack: string,
    grade: number
  ): ReadWriteTaskSpec {
    const isPhotosynth = /photosynth|plant|leaf|chlorophyll|oxygen|carbon\s*dioxide/i.test(haystack);
    if (isPhotosynth) {
      const passage =
        'Green plants make their own food by a process called photosynthesis. Their roots absorb water from the soil, and their leaves take in carbon dioxide from the air. Using sunlight trapped by chlorophyll, the leaves turn water and carbon dioxide into food (glucose) and release oxygen.';
      const base: ReadWriteTaskSpec = {
        mode,
        title: 'Photosynthesis Reading Lab',
        passage,
        vocabularyTerms: [
          { term: 'Chlorophyll', definition: 'Green pigment in leaves that traps sunlight.' },
          { term: 'Oxygen', definition: 'Fresh gas released by plants during photosynthesis.' },
        ],
      };
      if (mode === 'sequence') {
        base.sequence = {
          prompt: 'Order the steps of photosynthesis from start to finish.',
          orderedSentences: [
            'Roots absorb water from the soil and leaves take in carbon dioxide.',
            'Sunlight is trapped by green chlorophyll in the leaves.',
            'Leaves make glucose food and release oxygen into the air.',
          ],
        };
      } else if (mode === 'short_answer') {
        base.shortAnswer = {
          prompt: 'In 1–2 sentences, explain what plants need for photosynthesis and what they release.',
          referenceAnswer: 'Plants need sunlight, water, and carbon dioxide to make food and they release oxygen.',
          rubricCriteria: ['Mentions sunlight, water, and carbon dioxide as inputs', 'States that plants produce food and release oxygen'],
          maxPoints: 10,
          minWords: grade <= 5 ? 6 : 10,
        };
      } else {
        base.cloze = {
          textBefore: 'During photosynthesis, green leaves take in carbon dioxide and release ',
          textAfter: ' into the air.',
          answer: 'oxygen',
          pool: ['oxygen', 'smoke', 'soil', 'plastic'],
        };
      }
      return base;
    }

    const basePassage = (req.contextSnippet || `${req.topic} is an important concept in ${req.subject || 'your lesson'}. Read each key idea carefully before answering.`).slice(0, 420);
    return {
      mode,
      title: `${req.topic} Read & Write`,
      passage: basePassage,
      ...(mode === 'sequence'
        ? {
            sequence: {
              prompt: `Put these learning steps for ${req.topic} in order.`,
              orderedSentences: [
                `Identify the main idea of ${req.topic}.`,
                `Connect the key terms and facts from the lesson.`,
                `Apply the idea to solve a real example.`,
              ],
            },
          }
        : mode === 'short_answer'
          ? {
              shortAnswer: {
                prompt: `In 1–2 sentences, explain the main idea of "${req.topic}" in your own words.`,
                referenceAnswer: basePassage,
                rubricCriteria: ['Captures the central concept accurately', 'Uses clear vocabulary from the lesson'],
                maxPoints: 10,
                minWords: grade <= 5 ? 6 : 10,
              },
            }
          : {
              cloze: {
                textBefore: `The main concept we are studying in this reading passage is `,
                textAfter: `.`,
                answer: req.topic,
                pool: [req.topic, 'Weather', 'History', 'Music'],
              },
            }),
    };
  }
}
