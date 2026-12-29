import { DifficultyLevel, ModalityKey, ActivityCategory } from '../../../../shared/types';

function gradeNumber(className: string): number {
  const m = className.match(/\d+/);
  return m ? parseInt(m[0], 10) : 6;
}

export function audienceLine(className: string): string {
  const g = gradeNumber(className);
  return `${className} students, roughly ${g + 5}-${g + 6} years old`;
}

/** Quality rules shared by every prompt that produces questions students will answer. */
export const SOURCE_RULES = `SOURCE RULES
- Use ONLY facts, terms and relationships found in the SOURCE MATERIAL. Never add outside facts, numbers or names.
- If the material is thin, write fewer and simpler questions. Never pad with invented content.
- Reuse the lesson's own words for key terms, and explain any science word the first time you use it.`;

export const QUESTION_CRAFT = `QUESTION CRAFT (every question must follow all of these)
1. One clear idea per question. Stem of 25 words or fewer. Phrase positively (never "which is NOT").
2. Blend of thinking: about a third recall in the lesson's words, about half understanding or application inside a tiny real-life scenario (e.g. "Maya leaves a plant in a dark cupboard for a week..."), the rest reasoning (why / what would happen if).
3. Exactly 4 answer options (3 for Easy). Options are similar in length and style. Exactly one is unambiguously correct.
4. Wrong options must be believable: common misconceptions or look-alike terms that appear in the same lesson. Never silly, never "all of the above", "none of the above" or "both A and B".
5. Do NOT always put the correct answer first. Vary its position, and make correctIndex match.
6. hint: nudges thinking without revealing the answer (15 words or fewer).
7. explanation: one or two friendly sentences saying WHY the answer is right and, when useful, why the tempting wrong answer is not (35 words or fewer).
8. No two questions may test the same fact.`;

export const VOICE = `VOICE
- Warm, upbeat and clear, like a favourite teacher. Short sentences, everyday words.
- Playful but never babyish: no baby talk, and at most one exclamation mark per item.`;

export const PROMPTS = {
  /**
   * Concept Extraction Prompt:
   * Extracts grounded conceptual knowledge map from textbook text.
   */
  conceptExtraction(params: {
    className: string;
    subject: string;
    chapter: string;
    topic: string;
    excerpt: string;
  }): string {
    return `You are a Senior Educational Content Architect and Curriculum Specialist.
Extract a comprehensive, scientifically rigorous Concept Knowledge Map from the textbook excerpt below for students in ${params.className} (${params.subject}).

SOURCE MATERIAL:
Chapter: ${params.chapter}
Topic: ${params.topic}
Textbook Excerpt:
"""
${params.excerpt}
"""

GROUNDING RULE:
Extract concepts, definitions, relationships, sequences, and misconceptions STRICTLY grounded in the provided text. Do not invent external trivia.

Output ONLY valid JSON matching this schema:
{
  "topicTitle": "${params.topic}",
  "gradeLevel": "${params.className}",
  "subject": "${params.subject}",
  "mainConcepts": ["primary concepts taught"],
  "supportingConcepts": ["sub-concepts, secondary mechanisms"],
  "definitions": [
    { "term": "string", "definition": "clear, age-appropriate definition", "example": "optional example" }
  ],
  "keyTerminology": ["essential domain terms"],
  "processesAndMechanisms": [
    { "name": "process name", "steps": ["step 1", "step 2"], "significance": "why this matters" }
  ],
  "causeAndEffect": [
    { "cause": "factor or event", "effect": "direct outcome" }
  ],
  "sequencesAndStages": [
    { "sequenceName": "name of cycle or order", "orderedStages": ["stage 1", "stage 2", "stage 3"] }
  ],
  "comparisons": [
    { "itemA": "concept A", "itemB": "concept B", "differenceOrRelation": "how they compare" }
  ],
  "realWorldApplications": ["how this operates in daily life or technology"],
  "importantFacts": ["vital foundational facts"],
  "misconceptions": [
    { "misconception": "common flawed belief students hold", "correction": "scientific correction" }
  ],
  "learningObjectives": ["Specific measurable mastery targets"],
  "recommendedDiagrams": ["visual representations that clarify the concept"],
  "prerequisiteKnowledge": ["prior grade knowledge or foundational concepts required"],
  "sourceReferences": ["references to textbook sections/pages extracted from"]
}`;
  },

  /**
   * Concept Explanation Prompt:
   * Generates a structured academic explanation adapted to grade.
   */
  conceptExplanation(params: {
    className: string;
    subject: string;
    chapter: string;
    topic: string;
    conceptMap: Record<string, unknown>;
  }): string {
    return `You are a Master Teacher and Learning Experience Designer.
Generate a structured, academically rigorous, yet engaging conceptual explanation for ${params.className} (${params.subject}) students on the topic "${params.topic}".

CONCEPT MAP DATA:
${JSON.stringify(params.conceptMap, null, 2)}

REQUIREMENTS:
- Intellectually sound and scientifically accurate for ${params.className}.
- Modern, mature tone: avoid babyish or condescending language.
- Structured into progressive logical sections with real-world connections.
- Output ONLY valid JSON:
{
  "title": "${params.topic} — Conceptual Masterclass",
  "gradeLevel": "${params.className}",
  "targetAudience": "Students in ${params.className}",
  "summary": "Clear, concise high-level synthesis of the topic.",
  "sections": [
    {
      "heading": "Section Title",
      "content": "Deep conceptual explanation breaking down how and why things work.",
      "realWorldConnection": "Practical application in everyday life or engineering/nature.",
      "keyTakeaway": "Single sentence core principle."
    }
  ],
  "vocabularyHighlights": [
    { "term": "key term", "meaning": "precise conceptual definition" }
  ],
  "reviewCheckpoints": [
    "Reflective inquiry question or thought prompt"
  ]
}`;
  },

  /**
   * 4-Modality Generation Prompt:
   * Generates the four independent representations grounded in the Concept Map.
   */
  fourModalities(params: {
    className: string;
    subject: string;
    chapter: string;
    topic: string;
    conceptMap: Record<string, unknown>;
  }): string {
    return `You are a Multimodal Learning Experience Designer.
Based on the Concept Map provided below for ${params.className} ${params.subject} on "${params.topic}", create FOUR DISTINCT, high-quality multimodal learning representations: Visual, Auditory, Read/Write, and Kinesthetic.

CONCEPT MAP:
${JSON.stringify(params.conceptMap, null, 2)}

CRITICAL CONCEPTUAL CONSISTENCY MANDATE:
All four modalities MUST teach the exact same underlying concept and learning objectives: "${params.topic}".
- Visual: An illustrative diagram/flowchart detailing the core structures or stages.
- Auditory: Spoken narrative clearly explaining the same mechanism using conversational tone and everyday analogies.
- Read/Write: Analytical passage reinforcing the exact same definitions and terminology in writing.
- Kinesthetic: Active simulation/manipulation or sequencing of the exact same processes.
Never introduce contradictory facts or unrelated side-topics across modalities.

MODALITY RULES:
1. VISUAL: The Visual modality MUST teach the concept through an educational diagram. Do NOT treat visual learning as merely displaying pictures or decorative icons.
   - Select the most appropriate conceptual diagram format:
     * "annotated_diagram": structural parts and anatomical/functional labels.
     * "process_flow": step-by-step sequence of transformations, stages, or production.
     * "concept_map": relational network of interconnected concepts.
     * "comparison_chart": contrast between categories (e.g. daily staples vs. festival foods).
     * "cycle_diagram": continuous recurring cycles.
   - Provide 3-6 distinct elements with clear labels, scientific/educational roles, 2-3 sentence functional descriptions, and non-overlapping coordinates (x, y between 10..90).
   - Provide directional connections with explicit relationship verbs (e.g. "supplies", "yields", "prepared on", "transforms into").
   - Include a comprehensive "visualExplanation" explaining what students learn from this visual structure.
   - Provide an "imagePrompt" for a high-clarity textbook illustration representing the concept.

2. AUDITORY: Provide a COMPLETE, immersive spoken teaching narration. Do NOT write a single introductory sentence or brief summary.
   - The narration must teach the full topic in simple, natural spoken language suitable for ${params.className}.
   - The narration script must include:
     1) Engaging opening hook connecting the concept to daily life.
     2) Detailed explanation of core principles, definitions, and terminology grounded in the textbook.
     3) Concrete textbook examples and comparisons between related concepts.
     4) Step-by-step walkthrough of how components interact.
     5) A structured learning recap summarizing the main takeaways.
   - Provide 3 to 5 structured "audioSegments" that sequentially teach the learning objectives. Each segment must have a descriptive title, full spoken text paragraph (transcriptSnippet), a keyListenFor guide, and an audio cue.
   - Include 2-3 listening comprehension questions with options and evidence explanations.

3. READ/WRITE: Provide an intellectually engaging analytical reading passage (multi-paragraph, complete textbook-grounded text with definitions, examples, and structured explanation), deep evidence-based comprehension questions, sentence reconstruction, and fill-in-the-gap reasoning exercises.

4. KINESTHETIC: Provide an interactive physical/digital simulation or model assembly design with movable components, target placement zones/slots, simulation variables (e.g. rate, amount, temperature, force), and cause-and-effect challenges. NOT multiple choice disguised as games.

Output ONLY valid JSON:
{
  "topicTitle": "${params.topic}",
  "gradeLevel": "${params.className}",
  "visual": {
    "title": "Visual Conceptual Diagram Title",
    "diagramType": "annotated_diagram",
    "description": "Visual overview of the structural, comparative, or process relationships.",
    "visualExplanation": "Comprehensive visual explanation detailing how the diagram teaches the concept and what the connections signify.",
    "imagePrompt": "Detailed prompt for generating a textbook educational illustration of this concept.",
    "elements": [
      { "id": "part_1", "label": "Label", "description": "Educational function and textbook significance.", "x": 50, "y": 20, "role": "Primary role" }
    ],
    "connections": [
      { "from": "part_1", "to": "part_2", "label": "relationship verb" }
    ],
    "svgSpecification": {
      "viewBox": "0 0 100 100",
      "themeColor": "#7041C6",
      "instructions": "Tap components to inspect their structural roles."
    }
  },
  "auditory": {
    "title": "Auditory Guided Lesson Title",
    "narrationScript": "Full spoken lesson script (at least 3-4 structured paragraphs) thoroughly teaching the concept from start to finish.",
    "speakerInstructions": "Engaging, conversational tone with clear pacing and pauses at key terminology.",
    "audioSegments": [
      { "index": 1, "title": "Segment Heading", "transcriptSnippet": "Complete spoken paragraph for this segment...", "soundCue": "chime", "keyListenFor": "Listen for...", "learningObjective": "Core objective" }
    ],
    "listeningQuestions": [
      { "prompt": "Question based on what was heard", "options": ["Option A", "Option B", "Option C"], "correctIndex": 0, "hint": "Recall segment", "explanation": "Detailed evidence from the narration." }
    ]
  },
  "readWrite": {
    "title": "Analytical Reading & Synthesis",
    "readingPassage": "Rich, informative passage requiring close reading and textual reasoning.",
    "analysisFocus": "Core analytical theme",
    "evidenceQuestions": [
      { "prompt": "Analytical question", "evidenceSentenceInPassage": "Quoted sentence from passage", "options": ["Option A", "Option B", "Option C"], "correctIndex": 0, "explanation": "Why this evidence proves the answer." }
    ],
    "sentenceBuilderTarget": ["Word1", "Word2", "Word3", "Word4"],
    "sentenceBuilderScrambled": ["Word3", "Word1", "Word4", "Word2"],
    "fillInTheBlanks": [
      { "sentenceWithBlank": "The primary role is ____.", "blankAnswer": "answer", "options": ["wrong1", "answer", "wrong2"], "explanation": "Explanation..." }
    ]
  },
  "kinesthetic": {
    "title": "Interactive Model & Simulation",
    "activityFormat": "model_assembly",
    "scenario": "Interactive scenario where student manipulates components or variables.",
    "interactiveComponents": [
      { "id": "comp_1", "name": "Component Name", "categoryOrSlot": "slot_1", "description": "What this does in the system", "behaviorOnInteract": "Snaps into position" }
    ],
    "slotsOrZones": [
      { "id": "slot_1", "label": "Target Zone", "expectedComponentId": "comp_1", "feedbackOnMatch": "Correctly anchored!" }
    ],
    "simulationVariables": [
      { "name": "variableA", "label": "Control Variable", "min": 1, "max": 3, "initial": 1, "optimalValue": 2, "unit": "units", "explanation": "Effect of adjusting this variable" }
    ],
    "challengeTasks": [
      { "taskPrompt": "Assemble the mechanism in functional order or balance the system.", "targetState": "Balanced", "successMessage": "System successfully harmonized!" }
    ]
  }
}`;
  },

  /**
   * Modality Activity Prompt with Age & Difficulty Adaptation.
   */
  modalityActivity(params: {
    className: string;
    subject: string;
    chapter: string;
    topic: string;
    subtopic?: string;
    modality: ModalityKey;
    category: ActivityCategory;
    difficulty: DifficultyLevel;
    excerptOrConcept: string;
  }): string {
    const modalityDetails: Record<ModalityKey, string> = {
      visual:
        'VISUAL (Picture Explorer). gameType must be one of: "Diagram Detective", "Picture Memory Match", "Pattern Recognition", "Jigsaw Puzzle", "Visual Maze", "Picture Sequence Challenge", or "Question Set".\n' +
        '- learningInput.diagramTitle plus learningInput.diagramParts: 4-6 real parts or stages from the lesson. Each part: {id, label (1-3 words), description (one short sentence saying what it does), emoji (ONE fitting emoji)}. Do NOT include x/y coordinates, the app lays the diagram out itself.\n' +
        '- learningInput.connections: how the parts relate, as [{from, to, label}] using the part ids (label 1-3 words, e.g. "carries water to").\n' +
        '- learningInput.visualItems: 4-6 picture cards [{label, emoji, caption}] (caption: 8 words or fewer). If the topic is a process, life cycle or timeline, list them in the TRUE order and set learningInput.isSequence to true. Otherwise set isSequence to false.\n' +
        '- For "Picture Sequence Challenge" isSequence MUST be true. For "Picture Memory Match" each visualItems card is one matching pair (picture + name).',
      auditory:
        'AUDITORY (Sound Explorer). gameType must be one of: "Audio Quiz", "Sound Detective", "Listen and Recall", "Story Explorer" (listening quizzes), "Sound Sequence", "Rhythm Detective" (tap-back games), or "Question Set".\n' +
        '- Listening quizzes and Question Sets: learningInput.audioTranscript is a 90-140 word spoken script a narrator reads aloud: vivid, conversational, built from the lesson. Every question must be answerable from what is said.\n' +
        '- "Sound Sequence" / "Rhythm Detective": learningInput.soundSequence = {transcript (one sentence the narrator says describing the sounds in order), cues (3-4 short button labels, e.g. ["Low","Mid","High"]), target (3-5 labels from cues, in the order heard)}.',
      read_write:
        'READ/WRITE (Word Explorer). gameType must be one of: "Sentence Builder", "Word Connect", "Crossword Challenge", "Missing Word", "Reading Detective", "Word Search", or "Question Set".\n' +
        '- Always include learningInput.readingPassage: 70-110 words in the lesson\'s own terms.\n' +
        '- "Sentence Builder": sentenceBuilderTarget = a true sentence from the lesson as 4-8 words; sentenceBuilderScrambled = the same words in a different order.\n' +
        '- "Word Connect": termPairs = 4 items [{term, definition (max 9 words)}].\n' +
        '- "Crossword Challenge": crossword = 4 items [{clue, answer}] where answer is ONE word of 3-10 letters from the lesson.\n' +
        '- "Missing Word": fillInBlanks = 3 items [{sentenceWithBlank (contains ____), blankAnswer, options (3 believable words including the answer)}].\n' +
        '- "Word Search": wordSearch = {words: 4-6 single lesson words of 3-9 letters}.\n' +
        '- "Reading Detective": the readingPassage plus at least 3 questions answerable from it.',
      kinesthetic:
        'KINESTHETIC (Action Explorer). gameType must be one of: "Model Builder", "Drag-and-Drop Challenge", "Virtual Experiment", "Object Sorting", "Mechanism Challenge", "Build in Order", or "Question Set".\n' +
        '- "Model Builder": interactiveComponents = 4 parts [{name (1-2 words), description (the job it does, max 10 words)}].\n' +
        '- "Object Sorting" / "Drag-and-Drop Challenge": sorting = {buckets: 2-3 group names, items: 6 items [{text (an emoji then a short name), bucket}] where bucket is one of buckets}.\n' +
        '- "Virtual Experiment" / "Mechanism Challenge": experimentGoal (one sentence) and simulationVariables = 2 items [{name, label, min, max, initial, optimalValue, unit, explanation (why too low or too high fails)}] with whole numbers, max-min at most 5, optimalValue inside the range and initial different from it.\n' +
        '- "Build in Order": visualItems = 4-6 steps [{label, emoji, caption (8 words or fewer)}] in the TRUE order, with isSequence true.\n' +
        '- Questions should ask "what would happen if you changed X?" so they feel like experiments.',
    };

    const difficultyGuidelines: Record<DifficultyLevel, string> = {
      Easy: 'EASY: foundational ideas, one step of thinking, 3 options, a generous hint, answers supported by clear clues in the material.',
      Medium: 'MEDIUM: connect 2-3 ideas, interpret and apply, 4 options, a moderate hint.',
      Hard: 'HARD: new but grounded situations, cause-and-effect and inference, 4 close options, a subtle hint.',
    };

    const count = params.category === 'question_sets' ? 6 : 3;
    const categoryDetails =
      params.category === 'question_sets'
        ? `Write ${count} questions as a polished mini-quiz that builds from easier to harder. gameType MUST be "Question Set".`
        : `Pick the best-fitting gameType for this topic, then write ${count} short in-game questions that reinforce it.`;

    return `You are an expert teacher and educational game designer who writes questions that students enjoy answering.
Create ONE ${params.modality.replace('_', '/').toUpperCase()} activity for ${audienceLine(params.className)} (${params.subject}) at ${params.difficulty} difficulty.

TOPIC: ${params.topic}${params.subtopic ? ` (Subtopic: ${params.subtopic})` : ''}
CHAPTER: ${params.chapter}

SOURCE MATERIAL:
"""
${params.excerptOrConcept}
"""

${SOURCE_RULES}

MODALITY
${modalityDetails[params.modality]}

DIFFICULTY
${difficultyGuidelines[params.difficulty]}

TASK
${categoryDetails}

${QUESTION_CRAFT}

${VOICE}

Return ONLY this JSON. Fill ONLY the learningInput fields your chosen gameType needs (omit the rest). The activity is rejected if its game type's required content is missing:
{
  "name": "Short, inviting title (max 6 words) that names the topic",
  "gameType": "one allowed gameType",
  "targetAbility": "the skill practised, in plain words",
  "customization": {
    "gameTheme": "theme name",
    "backgroundStyle": "visual style",
    "objects": ["3-5 topic objects"],
    "visualsDescription": "one sentence describing what the student sees",
    "mission": "one friendly sentence stating the goal (max 14 words)",
    "instructions": "one or two short sentences: exactly what to tap or do",
    "vocabulary": ["3-5 key terms from the lesson"],
    "scenario": "one sentence of real-world context",
    "rewardSteps": ["Step 1", "Step 2"],
    "progressStages": ["Explore", "Practice", "Mastered"],
    "learningInput": {
      "diagramTitle": "",
      "diagramParts": [{ "id": "part1", "label": "Roots", "description": "Soak up water from the soil.", "emoji": "🌱" }],
      "connections": [{ "from": "part1", "to": "part2", "label": "carries water to" }],
      "visualItems": [{ "label": "Seed", "emoji": "🌰", "caption": "A tiny plant waits inside." }],
      "isSequence": false,
      "audioTranscript": "",
      "soundSequence": { "transcript": "", "cues": [], "target": [] },
      "readingPassage": "",
      "sentenceBuilderTarget": [],
      "sentenceBuilderScrambled": [],
      "termPairs": [{ "term": "", "definition": "" }],
      "crossword": [{ "clue": "", "answer": "" }],
      "fillInBlanks": [{ "sentenceWithBlank": "", "blankAnswer": "", "options": [] }],
      "wordSearch": { "words": [] },
      "interactiveComponents": [{ "name": "", "description": "" }],
      "sorting": { "buckets": [], "items": [{ "text": "", "bucket": "" }] },
      "experimentGoal": "",
      "simulationVariables": []
    }
  },
  "questions": [
    {
      "type": "academic",
      "prompt": "question stem",
      "options": ["...", "...", "...", "..."],
      "correctIndex": 2,
      "hint": "gentle nudge",
      "explanation": "why it is right"
    }
  ]
}`;
  },

  /**
   * Assessment Generation Prompt:
   * Generates a balanced 4-modality quiz made only of single-answer questions the student app can play faithfully.
   */
  assessmentGeneration(params: {
    className: string;
    subject: string;
    chapter: string;
    topic: string;
    conceptMap: Record<string, unknown>;
    questionCount?: number;
    difficulty?: DifficultyLevel;
    targetsOverride?: { visual: number; auditory: number; read_write: number; kinesthetic: number };
    avoidPrompts?: string[];
  }): string {
    const diff: DifficultyLevel = params.difficulty || 'Medium';
    const rawCount = Math.max(4, Math.min(params.questionCount || 8, 16));
    const base = Math.floor(rawCount / 4);
    const rem = rawCount % 4;
    const targets = params.targetsOverride || {
      visual: base + (rem > 0 ? 1 : 0),
      auditory: base + (rem > 1 ? 1 : 0),
      read_write: base + (rem > 2 ? 1 : 0),
      kinesthetic: base,
    };
    const qCount = targets.visual + targets.auditory + targets.read_write + targets.kinesthetic;

    const difficultyRules =
      diff === 'Easy'
        ? `DIFFICULTY LEVEL: EASY (MANDATORY FOR EVERY QUESTION)
- Focus on direct recall, identification, and simple 1-step understanding.
- Use short, friendly sentences, familiar everyday examples, and simple numbers.
- Set "difficulty": "Easy" on EVERY question.`
        : diff === 'Hard'
          ? `DIFFICULTY LEVEL: HARD (MANDATORY FOR EVERY QUESTION)
- Focus on multi-step reasoning, analysis, comparison, cause-and-effect, and "what would happen if..." questions.
- Include assertion-reasoning or challenging application scenarios with closely matched, plausible distractors.
- Set "difficulty": "Hard" on EVERY question (NO trivial recall questions!).`
          : `DIFFICULTY LEVEL: MEDIUM (MANDATORY FOR EVERY QUESTION)
- Focus on conceptual understanding and 1–2 step real-life application scenarios.
- Use believable misconception-based distractors.
- Set "difficulty": "Medium" on EVERY question.`;

    const avoidBlock =
      params.avoidPrompts && params.avoidPrompts.length > 0
        ? `\nDO NOT REPEAT OR PARAPHRASE ANY OF THESE ALREADY-GENERATED QUESTIONS:\n${params.avoidPrompts
            .map((p, i) => `${i + 1}. ${p}`)
            .join('\n')}\n`
        : '';

    return `You are an expert teacher and assessment designer. Write a diagnostic quiz that students find fair, clear and interesting.
Audience: ${audienceLine(params.className)} (${params.subject}). Topic: "${params.topic}" (Chapter: ${params.chapter}). Difficulty: ${diff}.

${difficultyRules}

LESSON KNOWLEDGE (the ONLY source of facts):
${JSON.stringify(params.conceptMap)}

${SOURCE_RULES}
${avoidBlock}
STRUCTURE
- You MUST return EXACTLY ${qCount} playable questions (NEVER fewer than ${qCount}, NEVER more than ${qCount}) with EXACT per-modality counts:
  ${targets.visual} visual, ${targets.auditory} auditory, ${targets.read_write} read_write, and ${targets.kinesthetic} kinesthetic.
  Tag every question with its modality:
  * visual: the question MUST include a COMPLETE, NON-EMPTY structured "visualDiagram" object adapted to ${params.className} so the student sees an impressive, textbook-grade picture/diagram right inside the question! (For Classes 1-5: prefer rich concrete visuals like dot_groups, fraction_bar, array_grid, place_value with equation/hidePlace, geometry_shape, or omit visualDiagram when a bespoke custom SVG illustration is best so our dedicated Illustrator generates a colorful 2×2 or hero SVG! Never return plain text-only flow_options for topics like borrowing, subtraction, geometry, animals, or cycles unless each step is a true input→process→output gas/energy flow like photosynthesis. For Classes 6-8: structured schematics, geometry_shape with measurements, fraction_compare, and flow_options.) NEVER return an empty object like { "kind": "labeled_diagram" } without nodes! NEVER use a single answer-revealing process_flow when asking "Which step/flow/order is correct?"! Choose the best kind for the topic:
    - "flow_options": MANDATORY for "which option shows the correct flow/order/step?" questions (example for photosynthesis: prompt "Which option represents the correct flow during photosynthesis?", options ["Option A: CO₂ → Plant → O₂", "Option B: O₂ → Plant → CO₂", "Option C: CO₂ → Plant → CO₂", "Option D: O₂ → Plant → O₂"], visualDiagram: { "kind": "flow_options", "optionDiagrams": [{ "label": "A", "steps": ["CO₂ (Carbon Dioxide)", "Plant", "O₂ (Oxygen)"], "iconHint": "plant" }, { "label": "B", "steps": ["O₂ (Oxygen)", "Plant", "CO₂ (Carbon Dioxide)"], "iconHint": "plant" }, { "label": "C", "steps": ["CO₂ (Carbon Dioxide)", "Plant", "CO₂ (Carbon Dioxide)"], "iconHint": "plant" }, { "label": "D", "steps": ["O₂ (Oxygen)", "Plant", "O₂ (Oxygen)"], "iconHint": "plant" }] }). Note: optionDiagrams[i] MUST match options[i] in exact order!
    - "dot_groups": BEST for division, equal sharing, equal piles/groups (example for 12 ÷ 4: { "kind": "dot_groups", "dotGroups": { "groups": 4, "perGroup": 3, "itemLabel": "dots", "hideCount": true } }). Set hideCount: true when the question asks how many are in each group!
    - "fraction_bar": BEST for a single shaded fraction picture (example for 1/4 shaded rectangle: { "kind": "fraction_bar", "fractionBar": { "totalParts": 4, "shadedParts": 1, "shape": "rectangle", "hideLabel": true } }). Set hideLabel: true when the question asks what fraction is shaded!
    - "fraction_compare": BEST for comparing fractions (use visualDiagram: { "kind": "fraction_compare", "fractions": [{ "label": "2/3", "numerator": 2, "denominator": 3, "highlight": true }, { "label": "4/6", "numerator": 4, "denominator": 6 }] } or optionDiagrams with { "fraction": { "numerator": 2, "denominator": 3 } }).
    - "array_grid": BEST for multiplication / area arrays (example for 3 × 4: { "kind": "array_grid", "arrayGrid": { "rows": 3, "cols": 4 } }).
    - "place_value": BEST for Base-10 blocks (example for 234: { "kind": "place_value", "placeValue": { "hundreds": 2, "tens": 3, "ones": 4 } }).
    - "geometry_shape": BEST for circles, perimeter, area, triangles (use visualDiagram: { "kind": "geometry_shape", "shape": { "type": "circle"|"rectangle"|"square"|"triangle", "labels": { "radius": "5 cm" } } }).
    - "labeled_diagram" / "process_flow": MUST include at least 2 nodes ({ "kind": "process_flow", "nodes": [{ "id": "n1", "label": "..." }, { "id": "n2", "label": "..." }], "connections": [{ "from": "n1", "to": "n2", "label": "..." }] }). Never leak the exact answer text inside a node when asking what happens in a step!
    Put a concise one-sentence description in contextSnippet too.
  * auditory: the question follows a short spoken snippet. Put the 2-3 sentences the narrator says in contextSnippet.
  * read_write: the question follows a short passage. Put 2-3 sentences of it in contextSnippet.
  * kinesthetic: a hands-on "what happens if you change..." scenario, written in the prompt.
- questionType must be one of: "multiple_choice", "true_false_justification" (options exactly ["True","False"]), "fill_in_the_blank" (prompt contains ____), "assertion_reasoning" (options exactly: "Both A and R are true and R explains A", "Both A and R are true but R does not explain A", "A is true but R is false", "A is false but R is true").
- Put the easiest questions first.
- marks is 1 for every question.

${QUESTION_CRAFT}

${VOICE}

Return ONLY this JSON:
{
  "name": "Inviting quiz title (max 8 words)",
  "description": "one friendly sentence on what this quiz checks",
  "className": "${params.className}",
  "subject": "${params.subject}",
  "chapter": "${params.chapter}",
  "topic": "${params.topic}",
  "totalQuestions": ${qCount},
  "totalMarks": ${qCount},
  "estimatedMinutes": ${Math.max(5, Math.round(qCount * 1.5))},
  "modalityCoverage": { "visual": ${targets.visual}, "auditory": ${targets.auditory}, "read_write": ${targets.read_write}, "kinesthetic": ${targets.kinesthetic} },
  "questions": [
    {
      "questionType": "multiple_choice",
      "modality": "visual",
      "difficulty": "${diff}",
      "marks": 1,
      "prompt": "question stem",
      "contextSnippet": "picture / narration / passage the question refers to",
      "options": ["...", "...", "...", "..."],
      "correctIndex": 1,
      "correctAnswer": "the exact text of the correct option",
      "hint": "gentle nudge",
      "explanation": "why it is right",
      "conceptTested": "core idea",
      "learningObjective": "what the student can now do"
    }
  ]
}`;
  },
};
