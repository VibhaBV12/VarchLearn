/**
 * Answer Evaluation Service (Phase 9B)
 * Provides intelligent, rubric-based AI evaluation of student answers
 * grounded in real textbook chunks and concept explanations.
 * Supports partial credit scoring (0–100), conceptual gap detection,
 * and constructive pedagogical feedback.
 */

import { z } from 'zod';
import { AiProviderService } from './aiProvider.service';
import { retrieveHybridChunks, ChunkCandidateRecord } from '../rag/retrieval.service';

export interface AnswerEvaluationInput {
  grade: string;
  subject: string;
  topic: string;
  question: string;
  referenceAnswer?: string;
  studentAnswer: string;
  rubricCriteria?: string[];
  textbookId?: string;
  maxScore?: number;
}

export interface AnswerEvaluationOutput {
  score: number;             // Percentage 0 - 100
  earnedPoints: number;      // e.g. 8.5 out of 10
  maxPoints: number;
  isConceptuallyCorrect: boolean;
  accuracyLevel: 'mastery' | 'proficient' | 'emerging' | 'needs_support';
  keyStrengths: string[];
  conceptualGaps: string[];
  constructiveFeedback: string;
  rubricBreakdown: Array<{
    criterion: string;
    pointsEarned: number;
    maxPoints: number;
    reasoning: string;
  }>;
  groundedTextbookEvidence?: string;
}

const answerEvaluationSchema = z.object({
  score: z.number().min(0).max(100),
  isConceptuallyCorrect: z.boolean(),
  accuracyLevel: z.enum(['mastery', 'proficient', 'emerging', 'needs_support']),
  keyStrengths: z.array(z.string()),
  conceptualGaps: z.array(z.string()),
  constructiveFeedback: z.string().min(10),
  rubricBreakdown: z.array(
    z.object({
      criterion: z.string(),
      pointsEarned: z.number().min(0),
      maxPoints: z.number().min(1),
      reasoning: z.string(),
    })
  ),
});

export class AnswerEvaluationService {
  /**
   * Evaluates student's answer using Groq / LLM with grounding against textbook chunks.
   */
  public static async evaluateAnswer(input: AnswerEvaluationInput): Promise<AnswerEvaluationOutput> {
    const maxPoints = input.maxScore || 10;

    // Optional RAG retrieval to ground rubric against genuine textbook excerpts
    let textbookEvidence = '';
    if (input.textbookId) {
      try {
        const retrievalRes = await retrieveHybridChunks({
          textbookId: input.textbookId,
          query: `${input.topic} ${input.question}`,
          topK: 3,
        });
        if (retrievalRes.chunks && retrievalRes.chunks.length > 0) {
          textbookEvidence = retrievalRes.chunks.map((c: ChunkCandidateRecord, i: number) => `[Textbook Excerpt ${i + 1}]: ${c.content}`).join('\n\n');
        }
      } catch (err) {
        console.warn('[AnswerEvaluationService] Textbook chunk retrieval skipped or unavailable:', err);
      }
    }

    const prompt = `You are an expert elementary and middle-school pedagogical evaluator and examiner.
Your job is to assess student responses with empathy, academic rigor, and partial credit scoring.
Ground your evaluation strictly in the provided textbook reference knowledge.
Never penalize slight grammatical imperfections or spelling errors if the core mathematical or scientific concept is clearly demonstrated.
Grade Level: ${input.grade}
Subject: ${input.subject}
Target Topic: ${input.topic}

Question:
"${input.question}"

${input.referenceAnswer ? `Expected / Reference Answer:\n"${input.referenceAnswer}"\n` : ''}
${textbookEvidence ? `Grounded Textbook Context:\n${textbookEvidence}\n` : ''}
Student's Submitted Answer:
"${input.studentAnswer}"

${input.rubricCriteria && input.rubricCriteria.length > 0 ? `Custom Rubric Criteria:\n- ${input.rubricCriteria.join('\n- ')}\n` : ''}

Output your analysis strictly as a single raw valid JSON object with no markdown formatting matching this exact structure:
{
  "score": 85,
  "isConceptuallyCorrect": true,
  "accuracyLevel": "proficient",
  "keyStrengths": ["Understands primary concept", "Provides clear reasoning"],
  "conceptualGaps": ["Missed secondary unit detail"],
  "constructiveFeedback": "Well done! You correctly explained the core concept...",
  "rubricBreakdown": [
    {
      "criterion": "Conceptual Understanding",
      "pointsEarned": 5.5,
      "maxPoints": 6,
      "reasoning": "Demonstrated sound grasp of the concept."
    },
    {
      "criterion": "Explanation & Detail",
      "pointsEarned": 3.0,
      "maxPoints": 4,
      "reasoning": "Clear explanation with good step sequence."
    }
  ]
}`;

    try {
      const response = await AiProviderService.generateJson<any>(prompt, {
        temperature: 0.1,
        maxOutputTokens: 1200,
      });

      const parsed = answerEvaluationSchema.parse(response);
      const earnedPoints = Math.round(((parsed.score / 100) * maxPoints) * 10) / 10;

      return {
        score: parsed.score,
        earnedPoints,
        maxPoints,
        isConceptuallyCorrect: parsed.isConceptuallyCorrect,
        accuracyLevel: parsed.accuracyLevel,
        keyStrengths: parsed.keyStrengths,
        conceptualGaps: parsed.conceptualGaps,
        constructiveFeedback: parsed.constructiveFeedback,
        rubricBreakdown: parsed.rubricBreakdown,
        groundedTextbookEvidence: textbookEvidence ? textbookEvidence.slice(0, 300) + '...' : undefined,
      };
    } catch (err: any) {
      console.warn('[AnswerEvaluationService] LLM evaluation fallback to rule-based analysis:', err.message);
      return this.fallbackEvaluate(input, maxPoints);
    }
  }

  /**
   * Deterministic heuristic fallback when LLM is offline or rate-limited.
   */
  private static fallbackEvaluate(input: AnswerEvaluationInput, maxPoints: number): AnswerEvaluationOutput {
    const studentWords = input.studentAnswer.toLowerCase().split(/\s+/).filter(Boolean);
    const referenceWords = (input.referenceAnswer || input.question).toLowerCase().split(/\s+/).filter(Boolean);

    // Compute basic keyword overlap
    const matched = referenceWords.filter((w) => w.length > 3 && studentWords.includes(w));
    const overlapRatio = referenceWords.length > 0 ? matched.length / referenceWords.length : 0.5;
    const score = Math.min(100, Math.max(20, Math.round(overlapRatio * 100)));
    const earnedPoints = Math.round(((score / 100) * maxPoints) * 10) / 10;

    return {
      score,
      earnedPoints,
      maxPoints,
      isConceptuallyCorrect: score >= 60,
      accuracyLevel: score >= 85 ? 'mastery' : score >= 65 ? 'proficient' : score >= 45 ? 'emerging' : 'needs_support',
      keyStrengths: matched.length > 0 ? [`Identified relevant key concepts: ${matched.slice(0, 3).join(', ')}`] : ['Attempted response with relevant vocabulary'],
      conceptualGaps: score < 70 ? ['Needs elaboration on underlying principles and mechanisms'] : [],
      constructiveFeedback: `Good effort! Your response addresses key elements of "${input.topic}". Review the chapter examples to strengthen your conceptual reasoning.`,
      rubricBreakdown: [
        {
          criterion: 'Conceptual Understanding',
          pointsEarned: Math.round(earnedPoints * 0.6 * 10) / 10,
          maxPoints: Math.round(maxPoints * 0.6 * 10) / 10,
          reasoning: 'Grounded concept presence assessed via topic keyword correlation.',
        },
        {
          criterion: 'Reasoning & Explanation',
          pointsEarned: Math.round(earnedPoints * 0.4 * 10) / 10,
          maxPoints: Math.round(maxPoints * 0.4 * 10) / 10,
          reasoning: 'Clarity and depth of explanation provided.',
        },
      ],
    };
  }
}
