import { prisma } from '../../config/prisma';
import {
  AudioAssessmentSpec,
  DifficultyLevel,
  ReadWriteTaskSpec,
  VisualCardJumbleSpec,
  VisualPairChoiceSpec,
} from '../../../../shared/types';
import { AudioGenerationService } from '../audio/audioGeneration.service';
import { VisualCardDeckService } from '../visual/visualCardDeck.service';
import { VisualPairGeneratorService } from '../visual/visualPairGenerator.service';
import { ReadWriteTaskGeneratorService } from '../readWrite/readWriteTaskGenerator.service';
import { KinestheticActivityGeneratorService } from '../ai/kinestheticActivityGenerator.service';
import { AiProviderService } from '../ai/aiProvider.service';
import { resolveTextbookContext } from '../rag/context.service';

export interface MultimodalBlueprintInput {
  textbookId?: string;
  classId?: string;
  className: string;
  subject: string;
  chapter: string;
  topic: string;
  difficulty?: DifficultyLevel;
  cardLevel?: 1 | 2 | 3;
  contextExcerpt?: string;
  saveAsPendingAssessment?: boolean;
  quizTitle?: string;
}

export interface MultimodalBlueprintResult {
  topic: string;
  className: string;
  subject: string;
  difficulty: DifficultyLevel;
  narrationScript: string;
  visualCardJumble: VisualCardJumbleSpec;
  visualSpotCorrect: VisualPairChoiceSpec;
  audioMcq: {
    prompt: string;
    options: string[];
    correctIndex: number;
    explanation: string;
    audioSpec: AudioAssessmentSpec;
  };
  audioToVisualMatch: AudioAssessmentSpec;
  readWriteTask: ReadWriteTaskSpec;
  kinestheticTask: any;
  savedAssessmentId?: string;
}

async function buildGroundedNarrationScript(params: {
  className: string;
  subject: string;
  topic: string;
  contextText: string;
}): Promise<{
  script: string;
  mcqPrompt: string;
  mcqOptions: string[];
  mcqCorrectIndex: number;
  mcqExplanation: string;
}> {
  const haystack = `${params.topic} ${params.contextText}`.toLowerCase();
  if (/photosynth|chlorophyll|carbon\s*dioxide|co2|co₂/.test(haystack)) {
    return {
      script:
        'Plants cannot walk to a kitchen to cook food. Instead, their green leaves make food using a process called photosynthesis. First, the roots absorb water from the soil and carry it up the stem. Next, tiny holes on the leaves take in carbon dioxide gas from the air. Using bright sunlight trapped by green chlorophyll, the leaves turn water and carbon dioxide into sugar food called glucose. As a wonderful gift, the plant releases fresh oxygen gas into the air for us to breathe.',
      mcqPrompt: 'According to the audio, which gas do green plants release into the air during photosynthesis?',
      mcqOptions: ['Oxygen', 'Carbon dioxide', 'Smoke', 'Nitrogen'],
      mcqCorrectIndex: 0,
      mcqExplanation: 'The audio explained that plants take in carbon dioxide and release fresh oxygen gas for us to breathe.',
    };
  }
  if (/water\s*cycle|evaporat|condens|precipitat/.test(haystack)) {
    return {
      script:
        'Earth recycles its water over and over in the water cycle. When the warm sun shines on oceans, rivers, and lakes, liquid water turns into invisible water vapour and rises into the sky. This step is called evaporation. High up where the air is cool, the vapour turns back into tiny water droplets that gather together to form clouds. That is called condensation. When the clouds become too heavy, water falls back to Earth as rain or snow, which is called precipitation.',
      mcqPrompt: 'According to the audio, what happens during evaporation in the water cycle?',
      mcqOptions: [
        'Liquid water warms up and rises as water vapour',
        'Clouds freeze into rocks',
        'Rain turns directly into soil',
        'Oceans stop moving forever',
      ],
      mcqCorrectIndex: 0,
      mcqExplanation: 'Evaporation happens when the sun warms liquid water so it turns into water vapour and rises into the sky.',
    };
  }

  // Grounded Groq generation for any uploaded PDF topic
  try {
    const prompt = `Write a warm, clear 35-second spoken teaching narration (70-95 words) for ${params.className} ${params.subject} students on "${params.topic}", grounded strictly in this source text:
"""${params.contextText.slice(0, 1200)}"""
Also write ONE fair listening MCQ strictly answerable from that spoken narration.
Return ONLY valid JSON:
{
  "script": "Natural spoken explanation with short sentences...",
  "mcqPrompt": "According to the audio, ...?",
  "mcqOptions": ["Option A", "Option B", "Option C", "Option D"],
  "mcqCorrectIndex": 0,
  "mcqExplanation": "Why this matches what the audio said."
}`;
    const { data } = await AiProviderService.generateJson<any>(prompt, {
      temperature: 0.3,
      maxOutputTokens: 900,
      useCache: true,
    });
    if (data?.script && Array.isArray(data?.mcqOptions) && data.mcqOptions.length >= 3) {
      return {
        script: String(data.script),
        mcqPrompt: String(data.mcqPrompt || `According to the audio, what is the main idea of ${params.topic}?`),
        mcqOptions: data.mcqOptions.slice(0, 4).map(String),
        mcqCorrectIndex: Math.min(Math.max(0, Number(data.mcqCorrectIndex || 0)), data.mcqOptions.length - 1),
        mcqExplanation: String(data.mcqExplanation || 'This matches the spoken explanation.'),
      };
    }
  } catch {
    // Graceful grounded fallback
  }

  const snippet = (params.contextText || params.topic).replace(/\s+/g, ' ').slice(0, 260);
  return {
    script: `Today we are learning about ${params.topic} in ${params.subject}. Listen carefully to the key idea. ${snippet}. Remember this concept carefully so you can match the right picture and answer the next question.`,
    mcqPrompt: `Which topic was explained in the audio clip you just heard?`,
    mcqOptions: [params.topic, 'Ancient castles', 'Ocean volcanoes', 'Space rockets'],
    mcqCorrectIndex: 0,
    mcqExplanation: `The audio narration explained ${params.topic}.`,
  };
}

export class MultimodalAssessmentOrchestrator {
  /**
   * Coordinates all 4 VARK engines + Cross-Modal Audio->Visual matching sequentially
   * from a single uploaded PDF / RAG textbook topic.
   * Every saved activity is forced to `approvalStatus: 'Pending_Review'`.
   */
  public static async generateBlueprint(input: MultimodalBlueprintInput): Promise<MultimodalBlueprintResult> {
    const difficulty: DifficultyLevel = input.difficulty || 'Easy';

    // 1. Resolve real textbook context if textbookId supplied
    let contextText = input.contextExcerpt || '';
    if (!contextText && input.textbookId) {
      try {
        const tb = await prisma.textbook.findUnique({
          where: { id: input.textbookId },
          include: { chapters: { select: { id: true, number: true, title: true } } },
        });
        if (tb?.extractedRawText) {
          const ctx = await resolveTextbookContext({
            textbookId: input.textbookId,
            rawText: tb.extractedRawText,
            chapterTitle: input.chapter || input.topic,
            topicTitle: input.topic,
            chapters: tb.chapters,
          });
          contextText = ctx.context || '';
        }
      } catch {
        contextText = '';
      }
    }

    // 2. Shared grounded audio script + Audio->MCQ
    const narration = await buildGroundedNarrationScript({
      className: input.className,
      subject: input.subject,
      topic: input.topic,
      contextText,
    });

    // 3. Real Neural Audio synthesis (Groq Orpheus w/ disk cache + safe browser fallback)
    const audioMeta = await AudioGenerationService.synthesizeSpeech({
      text: narration.script,
    });

    // 4. Visual Card-Jumble Deck (4 / 8 / 12 cards scaled by level & class standard)
    const visualCardJumble = await VisualCardDeckService.generateCardDeck({
      className: input.className,
      subject: input.subject,
      topic: input.topic,
      contextSnippet: contextText,
      level: input.cardLevel,
      difficulty,
    });

    // 5. Visual Spot-the-Correct & Cross-Modal Audio->Visual 2-Image Match
    const audioVisualPair = await VisualPairGeneratorService.generateVisualPair({
      className: input.className,
      subject: input.subject,
      topic: input.topic,
      contextSnippet: contextText,
      narrationScript: narration.script,
      mode: 'audio_to_visual_match',
    });

    const visualSpotCorrect = await VisualPairGeneratorService.generateVisualPair({
      className: input.className,
      subject: input.subject,
      topic: input.topic,
      contextSnippet: contextText,
      mode: 'visual_spot_correct',
    });

    // 6. Read/Write structured suite (Cloze / Sequence / Short Answer for Class 4+)
    const readWriteTask = await ReadWriteTaskGeneratorService.generateTask({
      className: input.className,
      subject: input.subject,
      topic: input.topic,
      contextSnippet: contextText,
      difficulty,
    });

    // 7. Topic-specific Kinesthetic interactive lab (with safe fallback)
    let kinestheticTask: any = null;
    try {
      const kinRes = await KinestheticActivityGeneratorService.generateActivityForQuestion({
        className: input.className,
        subject: input.subject,
        topic: input.topic,
        contextSnippet: contextText,
        prompt: `Complete the hands-on activity for ${input.topic}.`,
        options: [],
      });
      kinestheticTask = kinRes.activity;
    } catch {
      kinestheticTask = null;
    }

    const audioMcqSpec: AudioAssessmentSpec = {
      mode: 'audio_mcq',
      title: `${input.topic} — Listening Explainer`,
      narrationScript: narration.script,
      hideTranscriptDuringTest: true,
      audioMeta,
      minListenPercentForFullCredit: 75,
    };

    const audioToVisualMatch: AudioAssessmentSpec = {
      mode: 'audio_to_visual_match',
      title: `${input.topic} — Listen & Match Picture`,
      narrationScript: narration.script,
      hideTranscriptDuringTest: true,
      audioMeta,
      minListenPercentForFullCredit: 75,
      visualMatch: audioVisualPair,
    };

    const result: MultimodalBlueprintResult = {
      topic: input.topic,
      className: input.className,
      subject: input.subject,
      difficulty,
      narrationScript: narration.script,
      visualCardJumble,
      visualSpotCorrect,
      audioMcq: {
        prompt: narration.mcqPrompt,
        options: narration.mcqOptions,
        correctIndex: narration.mcqCorrectIndex,
        explanation: narration.mcqExplanation,
        audioSpec: audioMcqSpec,
      },
      audioToVisualMatch,
      readWriteTask,
      kinestheticTask,
    };

    // 8. Optionally persist as a complete Draft Assessment with Pending_Review activities
    if (input.saveAsPendingAssessment) {
      const quizName = input.quizTitle?.trim() || `${input.topic} — Multimodal VARK Quiz`;
      const baseActivity = {
        className: input.className,
        subject: input.subject,
        chapter: input.chapter || 'Chapter',
        topic: input.topic,
        originalDifficulty: difficulty,
        difficulty,
        approvalStatus: 'Pending_Review' as const,
        aiGenerated: true,
        generationSource: 'multimodal_orchestrator',
        textbookId: input.textbookId || null,
        classGroupId: input.classId || null,
      };

      const visualAct = await prisma.activity.create({
        data: {
          ...baseActivity,
          name: `${input.topic} — Visual Memory & Diagram`,
          modality: 'visual',
          category: 'question_sets',
          gameType: 'Question Set',
          targetAbility: 'Visual Working Memory & Diagram Recognition',
          customization: {
            questionTaskKinds: { '0': 'visual_card_jumble', '1': 'visual_spot_correct' },
            questionCardJumbles: { '0': visualCardJumble },
            questionVisualPairs: { '1': visualSpotCorrect },
          } as any,
          questions: {
            create: [
              {
                orderIndex: 0,
                type: 'academic',
                prompt: visualCardJumble.prompt,
                options: visualCardJumble.cards.slice(0, 4).map((c) => c.label),
                correctIndex: 0,
                explanation: visualCardJumble.explanation,
              },
              {
                orderIndex: 1,
                type: 'academic',
                prompt: visualSpotCorrect.prompt,
                options: visualSpotCorrect.options.map((o) => o.label),
                correctIndex: Math.max(
                  0,
                  visualSpotCorrect.options.findIndex((o) => o.id === visualSpotCorrect.correctOptionId)
                ),
                explanation: visualSpotCorrect.explanation,
              },
            ],
          },
        },
      });

      const audioAct = await prisma.activity.create({
        data: {
          ...baseActivity,
          name: `${input.topic} — Audio & Listen-to-Visual`,
          modality: 'auditory',
          category: 'question_sets',
          gameType: 'Question Set',
          targetAbility: 'Auditory Comprehension & Audio-to-Visual Transfer',
          customization: {
            questionTaskKinds: { '0': 'audio_mcq', '1': 'audio_to_visual_match' },
            questionAudioSpecs: { '0': audioMcqSpec, '1': audioToVisualMatch },
            questionVisualPairs: { '1': audioVisualPair },
          } as any,
          questions: {
            create: [
              {
                orderIndex: 0,
                type: 'academic',
                prompt: narration.mcqPrompt,
                options: narration.mcqOptions,
                correctIndex: narration.mcqCorrectIndex,
                explanation: narration.mcqExplanation,
              },
              {
                orderIndex: 1,
                type: 'academic',
                prompt: audioVisualPair.prompt,
                options: audioVisualPair.options.map((o) => o.label),
                correctIndex: Math.max(
                  0,
                  audioVisualPair.options.findIndex((o) => o.id === audioVisualPair.correctOptionId)
                ),
                explanation: audioVisualPair.explanation,
              },
            ],
          },
        },
      });

      const rwModeKind =
        readWriteTask.mode === 'sequence'
          ? 'read_write_sequence'
          : readWriteTask.mode === 'short_answer'
            ? 'read_write_short_answer'
            : 'read_write_cloze';

      const rwAct = await prisma.activity.create({
        data: {
          ...baseActivity,
          name: `${input.topic} — Read & Write Lab`,
          modality: 'read_write',
          category: 'question_sets',
          gameType: 'Question Set',
          targetAbility: 'Reading Comprehension & Written Recall',
          customization: {
            questionTaskKinds: { '0': rwModeKind },
            questionReadWriteSpecs: { '0': readWriteTask },
          } as any,
          questions: {
            create: [
              {
                orderIndex: 0,
                type: 'academic',
                prompt:
                  readWriteTask.shortAnswer?.prompt ||
                  readWriteTask.sequence?.prompt ||
                  `Complete the blank: ${readWriteTask.cloze?.textBefore || ''} ___ ${readWriteTask.cloze?.textAfter || ''}`,
                options: readWriteTask.cloze?.pool || ['Option A', 'Option B', 'Option C', 'Option D'],
                correctIndex: 0,
                explanation: readWriteTask.passage,
              },
            ],
          },
        },
      });

      const kinAct = await prisma.activity.create({
        data: {
          ...baseActivity,
          name: `${input.topic} — Hands-On Activity`,
          modality: 'kinesthetic',
          category: 'question_sets',
          gameType: 'Question Set',
          targetAbility: 'Hands-On Application & Exploration',
          customization: {
            questionTaskKinds: { '0': 'kinesthetic_interactive' },
            ...(kinestheticTask ? { questionKinesthetics: { '0': kinestheticTask } } : {}),
          } as any,
          questions: {
            create: [
              {
                orderIndex: 0,
                type: 'academic',
                prompt: kinestheticTask?.instruction || `Complete the hands-on activity for ${input.topic}.`,
                options: ['Completed', 'Needs retry'],
                correctIndex: 0,
                explanation: kinestheticTask?.title || `Hands-on practice for ${input.topic}.`,
              },
            ],
          },
        },
      });

      const assessment = await prisma.assessment.create({
        data: {
          name: quizName,
          description: `Coordinated multimodal VARK assessment for ${input.className} ${input.subject} — ${input.topic} (Card Jumble ${visualCardJumble.gridSize} cards, Audio→MCQ, Cross-Modal Audio→Visual Match, Read/Write, Kinesthetic).`,
          status: 'Draft',
          ...(input.classId
            ? { classes: { create: [{ classId: input.classId }] } }
            : {}),
          activities: {
            create: [
              { activityId: visualAct.id, orderIndex: 1, scoringMethod: 'correctness_only' },
              { activityId: audioAct.id, orderIndex: 2, scoringMethod: 'correctness_only' },
              { activityId: rwAct.id, orderIndex: 3, scoringMethod: 'correctness_only' },
              { activityId: kinAct.id, orderIndex: 4, scoringMethod: 'correctness_only' },
            ],
          },
        },
      });

      result.savedAssessmentId = assessment.id;
    }

    return result;
  }
}
