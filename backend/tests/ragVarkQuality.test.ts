import test from 'node:test';
import assert from 'node:assert/strict';
import { ragVarkOutputSchema, RagVarkOutput } from '../src/services/rag/ragVarkGeneration.service';
import { RagVarkPrompts } from '../src/services/rag/ragVarkPrompts';

// Helper to validate conceptual consistency across the 4 modalities
function checkConceptConsistency(output: RagVarkOutput, coreConcept: string, keyFact: string): boolean {
  const v = output.modalities.visual;
  const a = output.modalities.auditory;
  const rw = output.modalities.readWrite;
  const k = output.modalities.kinesthetic;

  const visualText = `${v.title} ${v.description} ${v.visualExplanation} ${v.elements.map(e => e.label).join(' ')}`.toLowerCase();
  const auditoryText = `${a.title} ${a.narrationScript}`.toLowerCase();
  const rwText = `${rw.title} ${rw.readingPassage} ${rw.vocabulary.map(voc => voc.term).join(' ')}`.toLowerCase();
  const kText = `${k.title} ${k.activeChallenge} ${k.expectedOutcome}`.toLowerCase();

  const conceptLower = coreConcept.toLowerCase();
  const factLower = keyFact.toLowerCase();

  const allHaveConcept =
    visualText.includes(conceptLower) &&
    auditoryText.includes(conceptLower) &&
    rwText.includes(conceptLower) &&
    kText.includes(conceptLower);

  const allHaveFact =
    visualText.includes(factLower) &&
    auditoryText.includes(factLower) &&
    rwText.includes(factLower) &&
    kText.includes(factLower);

  return allHaveConcept && allHaveFact;
}

test('1. VARK Quality — Concept 1: Equivalent Fractions (All 4 modalities consistent on 2/3 = 4/6)', () => {
  const fractionLesson: RagVarkOutput = {
    conceptTitle: 'Equivalent Fractions',
    gradeLevel: 'Class 4',
    subject: 'Mathematics',
    conceptExplanation: 'Equivalent fractions represent the exact same part of a whole.',
    pedagogicalSequence: ['Intro', 'Visual', 'Auditory', 'Kinesthetic'],
    modalities: {
      visual: {
        modality: 'visual',
        title: 'Equivalent Fractions Sector Model',
        diagramType: 'sector_model',
        description: 'Circular diagrams showing equivalent fractions 2/3 and 4/6.',
        visualExplanation: 'Two circles where 2/3 of circle 1 matches the shaded area of 4/6 of circle 2.',
        elements: [
          { id: 'c1', label: 'Fraction 2/3', description: '2 out of 3 parts shaded', x: 30, y: 50 },
          { id: 'c2', label: 'Fraction 4/6', description: '4 out of 6 parts shaded', x: 70, y: 50 },
        ],
        connections: [{ from: 'c1', to: 'c2', label: 'equivalent fractions' }],
      },
      auditory: {
        modality: 'auditory',
        title: 'Spoken Lesson: Finding Equivalent Fractions',
        narrationScript:
          'Welcome to mathematics! Today we discover equivalent fractions. Notice that when we multiply 2/3 numerator and denominator by 2, we get 4/6. They are equivalent fractions because both describe the exact same portion.',
        soundCues: ['chime'],
        audioSegments: [{ title: 'Multiplication Rule', snippet: '2/3 multiplied by 2 gives 4/6.', listenFor: 'equivalent fractions' }],
      },
      readWrite: {
        modality: 'read_write',
        title: 'Textbook Reading: Equivalent Fractions',
        readingPassage:
          'Fractions that have equal value are called equivalent fractions. For example, 2/3 and 4/6 are equivalent fractions because (2 × 2) / (3 × 2) = 4/6.',
        vocabulary: [{ term: 'Equivalent Fractions', definition: 'Fractions having the same value' }],
        fillInTheBlank: { sentence: '2/3 and 4/6 are ____ fractions.', answer: 'equivalent' },
      },
      kinesthetic: {
        modality: 'kinesthetic',
        title: 'Tactile Strip Alignment: Equivalent Fractions',
        activityFormat: 'manipulative_task',
        materialsNeeded: ['Two equal length paper strips'],
        stepByStepInstructions: ['Divide strip 1 into 3 parts, shade 2.', 'Divide strip 2 into 6 parts, shade 4.', 'Align strips side-by-side.'],
        activeChallenge: 'Verify physically that 2/3 and 4/6 represent equal lengths of equivalent fractions.',
        expectedOutcome: 'Tactile proof that equivalent fractions 2/3 and 4/6 align evenly.',
      },
    },
    practiceQuestions: [
      {
        prompt: 'Which fraction is equivalent to 2/3?',
        options: ['4/6', '3/6', '2/5', '1/3'],
        correctIndex: 0,
        hint: 'Multiply numerator and denominator by 2.',
        explanation: '(2 × 2)/(3 × 2) = 4/6.',
      },
    ],
  };

  const parsed = ragVarkOutputSchema.safeParse(fractionLesson);
  assert.equal(parsed.success, true);
  assert.equal(checkConceptConsistency(fractionLesson, 'equivalent fractions', '2/3'), true);
  // Verify practice questions correspond to the lesson
  assert.equal(fractionLesson.practiceQuestions[0].options[fractionLesson.practiceQuestions[0].correctIndex], '4/6');
});

test('2. VARK Quality — Concept 2: Place Value (Thousands, Hundreds, Tens, Units - 3548)', () => {
  const placeValueLesson: RagVarkOutput = {
    conceptTitle: 'Place Value in 4-digit Numbers',
    gradeLevel: 'Class 4',
    subject: 'Mathematics',
    conceptExplanation: 'In a 4-digit number, each digit has a place value: Thousands, Hundreds, Tens, and Units.',
    pedagogicalSequence: ['Intro', 'Visual', 'Auditory', 'Kinesthetic'],
    modalities: {
      visual: {
        modality: 'visual',
        title: 'Dienes Blocks Place Value Model',
        diagramType: 'base10_blocks',
        description: 'Base-10 blocks diagram showing place value for 3548.',
        visualExplanation: '3 thousands blocks, 5 hundreds flats, 4 tens rods, and 8 unit cubes.',
        elements: [
          { id: 'th', label: '3 Thousands', description: 'Value 3000', x: 20, y: 50 },
          { id: 'h', label: '5 Hundreds', description: 'Value 500', x: 40, y: 50 },
          { id: 't', label: '4 Tens', description: 'Value 40', x: 60, y: 50 },
          { id: 'u', label: '8 Units', description: 'Value 8', x: 80, y: 50 },
        ],
        connections: [],
      },
      auditory: {
        modality: 'auditory',
        title: 'Audio Place Value Journey',
        narrationScript:
          'Let us break down 3548 into place value! The digit 3 is in the thousands place with value 3000. The digit 5 is in the hundreds place with value 500. The digit 4 is in the tens place with value 40. And 8 is in the units place with value 8. Add them together: 3000 plus 500 plus 40 plus 8 equals 3548.',
        soundCues: ['number fanfare'],
        audioSegments: [{ title: 'Expanded Notation', snippet: '3000 + 500 + 40 + 8', listenFor: 'place value' }],
      },
      readWrite: {
        modality: 'read_write',
        title: 'Place Value Chart & Word Form',
        readingPassage:
          'Place value determines the value of each digit based on its position. In the number 3548, 3 has place value 3000, 5 has place value 500, 4 has place value 40, and 8 has place value 8.',
        vocabulary: [{ term: 'Place Value', definition: 'The numerical value a digit has by virtue of its position' }],
        fillInTheBlank: { sentence: 'In 3548, the place value of 5 is ____.', answer: '500' },
      },
      kinesthetic: {
        modality: 'kinesthetic',
        title: 'Token Building: Place Value 3548',
        activityFormat: 'manipulative_task',
        materialsNeeded: ['Colored counters (Blue=1000, Green=100, Yellow=10, Red=1)'],
        stepByStepInstructions: [
          'Take 3 blue counters (3000).',
          'Take 5 green counters (500).',
          'Take 4 yellow counters (40).',
          'Take 8 red counters (8).',
        ],
        activeChallenge: 'Construct the number 3548 using physical tokens to demonstrate place value.',
        expectedOutcome: 'Direct kinesthetic understanding of place value columns.',
      },
    },
    practiceQuestions: [
      {
        prompt: 'What is the place value of digit 5 in 3548?',
        options: ['500', '50', '5000', '5'],
        correctIndex: 0,
        hint: '5 is in the hundreds column.',
        explanation: 'In 3548, 5 represents 5 hundreds, which equals 500.',
      },
    ],
  };

  const parsed = ragVarkOutputSchema.safeParse(placeValueLesson);
  assert.equal(parsed.success, true);
  assert.equal(checkConceptConsistency(placeValueLesson, 'place value', '3548'), true);
});

test('3. VARK Quality — Concept 3: Lattice Multiplication (Exercise 5.5 - 242 × 42 = 10164)', () => {
  const latticeLesson: RagVarkOutput = {
    conceptTitle: 'Lattice Multiplication',
    gradeLevel: 'Class 4',
    subject: 'Mathematics',
    conceptExplanation: 'Lattice multiplication uses a grid with diagonal cells to multiply multi-digit numbers step by step.',
    pedagogicalSequence: ['Grid Intro', 'Cell Multiplications', 'Diagonal Addition'],
    modalities: {
      visual: {
        modality: 'visual',
        title: 'Lattice Multiplication Grid for 242 × 42',
        diagramType: 'annotated_diagram',
        description: 'A 3x2 grid with diagonal splits for lattice multiplication of 242 by 42.',
        visualExplanation: 'Each cell contains tens in the upper triangle and units in the lower triangle, yielding 10164 along diagonals.',
        elements: [{ id: 'grid', label: 'Lattice 242 × 42', description: 'Product 10164', x: 50, y: 50 }],
        connections: [],
      },
      auditory: {
        modality: 'auditory',
        title: 'Lattice Multiplication Spoken Step-by-Step',
        narrationScript:
          'Welcome to lattice multiplication! We write 242 on top and 42 along the right side. We multiply each pair into its box, and then we add along the diagonals from bottom-right to top-left. Adding the diagonal numbers gives us the final product: 10164!',
        soundCues: ['diagonal chime'],
        audioSegments: [{ title: 'Diagonal Adding', snippet: 'Add along diagonals to get 10164...', listenFor: 'lattice multiplication' }],
      },
      readWrite: {
        modality: 'read_write',
        title: 'Reading: How Lattice Multiplication Works',
        readingPassage:
          'Lattice multiplication is an ancient method where digits are multiplied and placed into partitioned cells. In 242 × 42, each product is placed into the lattice. Adding the diagonal strips yields the product 10164.',
        vocabulary: [{ term: 'Lattice Multiplication', definition: 'A grid-based method of multiplication using diagonal lines' }],
        fillInTheBlank: { sentence: 'In lattice multiplication of 242 × 42, the product is ____.', answer: '10164' },
      },
      kinesthetic: {
        modality: 'kinesthetic',
        title: 'Draw & Slide Lattice Multiplication',
        activityFormat: 'step_by_step_experiment',
        materialsNeeded: ['Ruler', 'Grid paper', 'Colored pencils'],
        stepByStepInstructions: [
          'Draw a 3 by 2 box for 242 × 42.',
          'Draw diagonal slashes from top-right to bottom-left in each cell.',
          'Fill in products and slide along diagonals with your finger.',
        ],
        activeChallenge: 'Slide along diagonals to calculate 242 × 42 using lattice multiplication.',
        expectedOutcome: 'Kinesthetic movement along diagonals produces 10164.',
      },
    },
    practiceQuestions: [
      {
        prompt: 'In lattice multiplication, what is the product of 242 × 42?',
        options: ['10164', '10264', '9164', '10064'],
        correctIndex: 0,
        hint: 'Add along the diagonals from right to left.',
        explanation: '242 × 42 = 10164.',
      },
    ],
  };

  const parsed = ragVarkOutputSchema.safeParse(latticeLesson);
  assert.equal(parsed.success, true);
  assert.equal(checkConceptConsistency(latticeLesson, 'lattice multiplication', '10164'), true);
});

test('4. VARK Quality — Concept 4: Division as Equal Sharing', () => {
  const divisionLesson: RagVarkOutput = {
    conceptTitle: 'Division as Equal Sharing',
    gradeLevel: 'Class 4',
    subject: 'Mathematics',
    conceptExplanation: 'Division is the process of sharing or grouping a collection into equal parts.',
    pedagogicalSequence: ['Concept', 'Visual Sharing', 'Audio Story', 'Physical Distribution'],
    modalities: {
      visual: {
        modality: 'visual',
        title: 'Sharing 12 Marbles Among 3 Friends',
        diagramType: 'process_flow',
        description: 'Visual diagram showing 12 marbles divided into 3 equal groups of 4.',
        visualExplanation: 'Equal distribution shows that division 12 ÷ 3 = 4.',
        elements: [
          { id: 'group1', label: 'Friend 1: 4 marbles', description: 'Group of 4', x: 25, y: 50 },
          { id: 'group2', label: 'Friend 2: 4 marbles', description: 'Group of 4', x: 50, y: 50 },
          { id: 'group3', label: 'Friend 3: 4 marbles', description: 'Group of 4', x: 75, y: 50 },
        ],
        connections: [],
      },
      auditory: {
        modality: 'auditory',
        title: 'Audio Tale: Sharing Fairly',
        narrationScript:
          'Imagine you have 12 delicious apples and 3 friends. You give one apple to each friend, then another, until all 12 apples are shared equally. Each friend receives 4 apples! In division, 12 divided by 3 equals 4.',
        soundCues: ['fair chime'],
        audioSegments: [{ title: 'Equal Sharing', snippet: '12 divided by 3 equals 4...', listenFor: 'division' }],
      },
      readWrite: {
        modality: 'read_write',
        title: 'Written Division Rules',
        readingPassage:
          'Division means sharing equally. When 12 items are shared among 3 groups, each group receives 4 items. The equation is written 12 ÷ 3 = 4.',
        vocabulary: [{ term: 'Division', definition: 'Splitting into equal parts or groups' }],
        fillInTheBlank: { sentence: '12 divided by 3 equals ____.', answer: '4' },
      },
      kinesthetic: {
        modality: 'kinesthetic',
        title: 'Bean Sorting Division',
        activityFormat: 'manipulative_task',
        materialsNeeded: ['12 beans or buttons', '3 small paper cups'],
        stepByStepInstructions: [
          'Count out exactly 12 beans.',
          'Distribute beans one by one into the 3 cups.',
          'Count the beans in each cup: exactly 4 in each cup!',
        ],
        activeChallenge: 'Use 12 beans to physically demonstrate division by 3.',
        expectedOutcome: 'Direct tactile verification that 12 ÷ 3 = 4.',
      },
    },
    practiceQuestions: [
      {
        prompt: 'If 12 cookies are shared equally among 3 children, how many does each child get?',
        options: ['4', '3', '5', '6'],
        correctIndex: 0,
        hint: '12 ÷ 3 = ?',
        explanation: '12 ÷ 3 = 4 cookies per child.',
      },
    ],
  };

  const parsed = ragVarkOutputSchema.safeParse(divisionLesson);
  assert.equal(parsed.success, true);
  assert.equal(checkConceptConsistency(divisionLesson, 'division', '12'), true);
});

test('5. VARK Quality — Concept 5: Perimeter of a Rectangle', () => {
  const perimeterLesson: RagVarkOutput = {
    conceptTitle: 'Perimeter of Shapes',
    gradeLevel: 'Class 4',
    subject: 'Mathematics',
    conceptExplanation: 'Perimeter is the total continuous boundary length around a closed two-dimensional shape.',
    pedagogicalSequence: ['Boundary Definition', 'Formula', 'Walking around the Shape'],
    modalities: {
      visual: {
        modality: 'visual',
        title: 'Rectangle Boundary Diagram',
        diagramType: 'annotated_diagram',
        description: 'A rectangle of length 6 cm and breadth 4 cm showing perimeter calculation.',
        visualExplanation: 'Adding the four sides: 6 + 4 + 6 + 4 = 20 cm perimeter.',
        elements: [
          { id: 'side1', label: 'Length: 6 cm', description: 'Top edge', x: 50, y: 20 },
          { id: 'side2', label: 'Breadth: 4 cm', description: 'Right edge', x: 80, y: 50 },
        ],
        connections: [],
      },
      auditory: {
        modality: 'auditory',
        title: 'Audio Walk: Measuring the Perimeter',
        narrationScript:
          'Imagine walking around a rectangular sports field! You walk 6 meters along length, 4 meters along breadth, 6 meters along the other length, and 4 meters back to the start. The total distance you walked is the perimeter: 6 plus 4 plus 6 plus 4 equals 20 meters!',
        soundCues: ['footsteps'],
        audioSegments: [{ title: 'Walking the Edge', snippet: 'Total boundary distance is 20...', listenFor: 'perimeter' }],
      },
      readWrite: {
        modality: 'read_write',
        title: 'Reading: Calculating Perimeter',
        readingPassage:
          'Perimeter is the total boundary distance around a shape. For a rectangle with length 6 cm and breadth 4 cm, perimeter = 2 × (6 + 4) = 20 cm.',
        vocabulary: [{ term: 'Perimeter', definition: 'The distance around the boundary of a shape' }],
        fillInTheBlank: { sentence: 'For a rectangle of 6 cm by 4 cm, the perimeter is ____ cm.', answer: '20' },
      },
      kinesthetic: {
        modality: 'kinesthetic',
        title: 'String Wrapping Perimeter Measurement',
        activityFormat: 'manipulative_task',
        materialsNeeded: ['Piece of string', 'A small rectangular book (6 cm by 4 cm)', 'Ruler'],
        stepByStepInstructions: [
          'Wrap the string tightly around the outer border of the book.',
          'Cut or mark the string where it completes one full loop.',
          'Stretch the string flat against a ruler: it measures exactly 20 cm!',
        ],
        activeChallenge: 'Measure perimeter using physical string border wrapping.',
        expectedOutcome: 'Direct kinesthetic understanding that perimeter is boundary length (20 cm).',
      },
    },
    practiceQuestions: [
      {
        prompt: 'What is the perimeter of a rectangle with length 6 cm and breadth 4 cm?',
        options: ['20 cm', '24 cm', '10 cm', '16 cm'],
        correctIndex: 0,
        hint: 'Perimeter = 6 + 4 + 6 + 4.',
        explanation: '2 × (6 + 4) = 20 cm.',
      },
    ],
  };

  const parsed = ragVarkOutputSchema.safeParse(perimeterLesson);
  assert.equal(parsed.success, true);
  assert.equal(checkConceptConsistency(perimeterLesson, 'perimeter', '20'), true);
});

test('6. VARK Quality — Concept 6: EVS Living Things & Life Cycle', () => {
  const evsLesson: RagVarkOutput = {
    conceptTitle: 'Life Cycle of Plants',
    gradeLevel: 'Class 4',
    subject: 'Environmental Studies',
    conceptExplanation: 'Plants grow from seeds, develop roots and shoots, flower, and produce new seeds in a continuous life cycle.',
    pedagogicalSequence: ['Seed Germination', 'Seedling Growth', 'Flowering & Fruiting'],
    modalities: {
      visual: {
        modality: 'visual',
        title: 'Plant Life Cycle Diagram',
        diagramType: 'cycle_diagram',
        description: 'Circular diagram showing seed, sprout, seedling, and adult plant life cycle.',
        visualExplanation: 'Continuous circular flow from seed germination to seed reproduction in the plant life cycle.',
        elements: [
          { id: 'seed', label: 'Seed in soil', description: 'Absorbs water', x: 20, y: 50 },
          { id: 'sprout', label: 'Sprout with roots', description: 'Grows roots downward', x: 50, y: 20 },
          { id: 'adult', label: 'Flowering Plant', description: 'Produces new seeds', x: 80, y: 50 },
        ],
        connections: [{ from: 'seed', to: 'sprout', label: 'germinates into' }],
      },
      auditory: {
        modality: 'auditory',
        title: 'Audio Narration: The Journey of a Tiny Seed',
        narrationScript:
          'Listen closely to the story of a seed in the plant life cycle! Buried deep in warm, moist soil, a tiny seed wakes up. It drinks water, pushes down white roots, and reaches up a green shoot toward the warm sunlight. This is how the plant life cycle begins.',
        soundCues: ['raindrop chime'],
        audioSegments: [{ title: 'Germination Tale', snippet: 'A tiny seed wakes in moist soil...', listenFor: 'life cycle' }],
      },
      readWrite: {
        modality: 'read_write',
        title: 'Passage: Stages in the Plant Life Cycle',
        readingPassage:
          'A life cycle represents the sequence of changes an organism undergoes. In the plant life cycle, a seed absorbs water, germinates into a seedling, matures into a flowering plant, and disperses new seeds.',
        vocabulary: [{ term: 'Life Cycle', definition: 'The series of stages in form and functional activity that an organism passes through' }],
        fillInTheBlank: { sentence: 'A seed absorbing water and sprouting into a seedling is part of the plant ____.', answer: 'life cycle' },
      },
      kinesthetic: {
        modality: 'kinesthetic',
        title: 'Seed Germination in Cotton Experiment',
        activityFormat: 'step_by_step_experiment',
        materialsNeeded: ['Wet cotton wool', '3 gram/bean seeds', 'Clear plastic cup'],
        stepByStepInstructions: [
          'Dampen cotton wool and place it inside the cup.',
          'Tuck 3 seeds against the clear plastic.',
          'Check daily to touch the emerging roots and watch the plant life cycle begin!',
        ],
        activeChallenge: 'Directly observe and record the first stage of the plant life cycle.',
        expectedOutcome: 'Direct physical tactile observation of seed germination.',
      },
    },
    practiceQuestions: [
      {
        prompt: 'What is the first stage in the plant life cycle?',
        options: ['Seed germination', 'Flower blooming', 'Leaf shedding', 'Fruit harvesting'],
        correctIndex: 0,
        hint: 'Growth begins when a seed drinks water and sprouts.',
        explanation: 'The life cycle begins with seed germination.',
      },
    ],
  };

  const parsed = ragVarkOutputSchema.safeParse(evsLesson);
  assert.equal(parsed.success, true);
  assert.equal(checkConceptConsistency(evsLesson, 'life cycle', 'seed'), true);
});
