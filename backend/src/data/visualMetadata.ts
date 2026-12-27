/**
 * VarchLearn — Visual Content Metadata
 *
 * Dedicated, structured representation for pictorial diagrams, vector puzzles,
 * and base-10 visual exercises that cannot be represented in linear text extraction.
 *
 * This metadata is strictly isolated from raw text chunks and embedding inputs
 * to prevent corpus contamination.
 */

export type VisualType =
  | 'base10_blocks'
  | 'arithmetic_flow_diagram'
  | 'magic_square'
  | 'geometric_fraction_shading'
  | 'fraction_matching_grid';

export type SourceVerificationStatus = 'VERIFIED' | 'PARTIALLY_VERIFIED' | 'UNAVAILABLE';

export interface VisualMetadataRecord {
  id: string;
  textbookId: string;
  chapterId: string;
  pageNumber: number;
  activityRef: string;
  visualType: VisualType;
  title: string;
  structuredVisualDescription: string;
  numericalLabels: Record<string, any>;
  spatialRelationships: Record<string, any>;
  operationSequence?: Array<{
    step: number;
    operation?: string;
    operand?: number | string;
    fromPosition: string;
    toPosition: string;
    isPlaceholder: boolean;
  }>;
  answerPlaceholders?: Array<{
    id: string;
    label: string;
    expectedType: string;
    correctValue?: string | number | null;
    isAvailableFromSource: boolean;
  }>;
  sourceVerificationStatus: SourceVerificationStatus;
}

export const VISUAL_METADATA_CATALOG: VisualMetadataRecord[] = [
  // -------------------------------------------------------------------------
  // B1. Page 32 — Place Value Blocks (Dienes Blocks)
  // Chapter 2: Numbers (ID: cmwwaq89o000eovn3goxjvspb)
  // -------------------------------------------------------------------------
  {
    id: 'vis_math4_p032_place_value_blocks_example',
    textbookId: 'cmwwaq89n0001ovn3goxjvspb',
    chapterId: 'cmwwaq89o000eovn3u8sg6iys',
    pageNumber: 32,
    activityRef: 'Exercise IV (Model Example)',
    visualType: 'base10_blocks',
    title: 'Place Value Blocks Representation (Thousands, Hundreds, Tens, Units)',
    structuredVisualDescription:
      'Dienes base-10 blocks diagram showing 3 large Thousands cubes (1000 each), 5 flat Hundreds squares (100 each), 4 vertical Tens rods (10 each), and 8 small Units cubes (1 each), aligned directly above a 4-column Place Value Chart (Th, H, T, U).',
    numericalLabels: {
      thousandsCubes: 3,
      hundredsFlats: 5,
      tensRods: 4,
      unitsCubes: 8,
      resultingNumber: 3548,
      numberInWords: 'Three thousand five hundred forty-eight',
    },
    spatialRelationships: {
      leftToRightGrouping: ['Thousands cubes (left)', 'Hundreds flats (center-left)', 'Tens rods (center-right)', 'Units cubes (right)'],
      chartPlacement: 'Aligned directly below block groups with columns Th, H, T, U',
    },
    answerPlaceholders: [
      { id: 'th_col', label: 'Thousands Column', expectedType: 'digit', correctValue: 3, isAvailableFromSource: true },
      { id: 'h_col', label: 'Hundreds Column', expectedType: 'digit', correctValue: 5, isAvailableFromSource: true },
      { id: 't_col', label: 'Tens Column', expectedType: 'digit', correctValue: 4, isAvailableFromSource: true },
      { id: 'u_col', label: 'Units Column', expectedType: 'digit', correctValue: 8, isAvailableFromSource: true },
    ],
    sourceVerificationStatus: 'VERIFIED',
  },
  {
    id: 'vis_math4_p032_place_value_blocks_exercises',
    textbookId: 'cmwwaq89n0001ovn3goxjvspb',
    chapterId: 'cmwwaq89o000eovn3u8sg6iys',
    pageNumber: 32,
    activityRef: 'Exercise IV (Student Practice Problems 1-4)',
    visualType: 'base10_blocks',
    title: 'Place Value Blocks Student Practice Exercises',
    structuredVisualDescription:
      'Unlabeled pictorial drawings of Dienes base-10 block clusters for student exercises IV.1 through IV.4. Text extraction only captures isolated digit labels (10, 100, 1000) without pictorial block counts.',
    numericalLabels: {
      blockDenominations: [1000, 100, 10, 1],
    },
    spatialRelationships: {
      layout: '4 practice problem rows, each displaying block groupings and an empty Th-H-T-U grid',
    },
    answerPlaceholders: [
      { id: 'prob1_grid', label: 'Problem 1 Place Value Chart', expectedType: '4-digit number', correctValue: null, isAvailableFromSource: false },
      { id: 'prob2_grid', label: 'Problem 2 Place Value Chart', expectedType: '4-digit number', correctValue: null, isAvailableFromSource: false },
      { id: 'prob3_grid', label: 'Problem 3 Place Value Chart', expectedType: '4-digit number', correctValue: null, isAvailableFromSource: false },
      { id: 'prob4_grid', label: 'Problem 4 Place Value Chart', expectedType: '4-digit number', correctValue: null, isAvailableFromSource: false },
    ],
    sourceVerificationStatus: 'PARTIALLY_VERIFIED',
  },

  // -------------------------------------------------------------------------
  // B2. Page 133 — Mental Arithmetic Flow Diagrams & Magic Square
  // Chapter 8: Mental Arithmetic (ID: cmwwaq89r002povn3rlimvyek)
  // -------------------------------------------------------------------------
  {
    id: 'vis_math4_p133_mental_addition_flow_diagrams',
    textbookId: 'cmwwaq89n0001ovn3goxjvspb',
    chapterId: 'cmwwaq89r002povn3rlimvyek',
    pageNumber: 133,
    activityRef: 'Problem 4 (Items a, b, c, d)',
    visualType: 'arithmetic_flow_diagram',
    title: 'Mental Arithmetic Directional Flow Diagrams',
    structuredVisualDescription:
      'Four horizontal sequential arithmetic flow diagrams labeled a, b, c, d. Operations are displayed along directional arrows connecting an initial number box through intermediate operation steps to an empty result placeholder.',
    numericalLabels: {
      exerciseCount: 4,
      subItems: ['a', 'b', 'c', 'd'],
    },
    spatialRelationships: {
      flowDirection: 'Horizontal left-to-right arrow paths',
      shapeStructure: 'Input number box -> Arrow with operator (+/- tens/hundreds) -> Result box',
    },
    operationSequence: [
      { step: 1, fromPosition: 'input_box', toPosition: 'intermediate_or_output', operation: 'add_tens', operand: 'unextracted_vector_val', isPlaceholder: false },
      { step: 2, fromPosition: 'intermediate_or_output', toPosition: 'final_answer_box', operation: 'add_tens', operand: 'unextracted_vector_val', isPlaceholder: true },
    ],
    answerPlaceholders: [
      { id: 'item_a_answer', label: 'Exercise 4a Answer', expectedType: 'integer', correctValue: null, isAvailableFromSource: false },
      { id: 'item_b_answer', label: 'Exercise 4b Answer', expectedType: 'integer', correctValue: null, isAvailableFromSource: false },
      { id: 'item_c_answer', label: 'Exercise 4c Answer', expectedType: 'integer', correctValue: null, isAvailableFromSource: false },
      { id: 'item_d_answer', label: 'Exercise 4d Answer', expectedType: 'integer', correctValue: null, isAvailableFromSource: false },
    ],
    sourceVerificationStatus: 'PARTIALLY_VERIFIED',
  },
  {
    id: 'vis_math4_p133_magic_square',
    textbookId: 'cmwwaq89n0001ovn3goxjvspb',
    chapterId: 'cmwwaq89r002povn3rlimvyek',
    pageNumber: 133,
    activityRef: 'Problem 5',
    visualType: 'magic_square',
    title: '3x3 Magic Square Puzzle Grid',
    structuredVisualDescription:
      'A 3x3 square grid puzzle with 9 total cells. The primary diagonal is pre-filled with numbers 10 (top-left, cell [0,0]), 20 (center, cell [1,1]), and 30 (bottom-right, cell [2,2]). The remaining 6 cells are blank response boxes. Instruction: "Use the given numbers. Fill the blank spaces so that if you add in any direction the answer should be same."',
    numericalLabels: {
      gridDimensions: '3x3',
      prefilledDiagonal: [
        { row: 0, col: 0, value: 10 },
        { row: 1, col: 1, value: 20 },
        { row: 2, col: 2, value: 30 },
      ],
      magicSumInvariant: 60,
    },
    spatialRelationships: {
      matrix: [
        ['10', '__', '__'],
        ['__', '20', '__'],
        ['__', '__', '30'],
      ],
      emptyCellCount: 6,
    },
    answerPlaceholders: [
      { id: 'cell_0_1', label: 'Row 0 Col 1', expectedType: 'integer', correctValue: null, isAvailableFromSource: false },
      { id: 'cell_0_2', label: 'Row 0 Col 2', expectedType: 'integer', correctValue: null, isAvailableFromSource: false },
      { id: 'cell_1_0', label: 'Row 1 Col 0', expectedType: 'integer', correctValue: null, isAvailableFromSource: false },
      { id: 'cell_1_2', label: 'Row 1 Col 2', expectedType: 'integer', correctValue: null, isAvailableFromSource: false },
      { id: 'cell_2_0', label: 'Row 2 Col 0', expectedType: 'integer', correctValue: null, isAvailableFromSource: false },
      { id: 'cell_2_1', label: 'Row 2 Col 1', expectedType: 'integer', correctValue: null, isAvailableFromSource: false },
    ],
    sourceVerificationStatus: 'VERIFIED',
  },

  // -------------------------------------------------------------------------
  // B3. Page 150 — Geometric Fraction Shading
  // Chapter 9: Fractional Numbers (ID: cmwwaq89s0035ovn3ffozxax1)
  // -------------------------------------------------------------------------
  {
    id: 'vis_math4_p150_fraction_shading_exercises',
    textbookId: 'cmwwaq89n0001ovn3goxjvspb',
    chapterId: 'cmwwaq89s0035ovn3ffozxax1',
    pageNumber: 150,
    activityRef: 'Exercise I (Items a, b, c, d)',
    visualType: 'geometric_fraction_shading',
    title: 'Geometric Shapes with Shaded Fractional Sectors',
    structuredVisualDescription:
      'Exercise displaying 4 geometric figures divided into equal parts with shaded portions for fraction identification. Figure (a) is a model circle divided into 2 equal halves with 1 half shaded, representing 1/2 ("One by two"). Figures (b), (c), and (d) present unshaded/shaded partitions for student response.',
    numericalLabels: {
      modelExample: { item: 'a', shape: 'circle', totalParts: 2, shadedParts: 1, fraction: '1/2', verbal: 'One by two' },
      itemB: { item: 'b', shape: 'rectangle', totalParts: 4, shadedParts: 1, fraction: '1/4' },
      itemC: { item: 'c', shape: 'circle', totalParts: 4, shadedParts: 3, fraction: '3/4' },
      itemD: { item: 'd', shape: 'strip', totalParts: 3, shadedParts: 1, fraction: '1/3' },
    },
    spatialRelationships: {
      layout: 'Left side displays geometric line drawing with shaded segments; right side provides written answer underline',
    },
    answerPlaceholders: [
      { id: 'item_a_val', label: 'Model Example a', expectedType: 'fraction', correctValue: '1/2', isAvailableFromSource: true },
      { id: 'item_b_val', label: 'Exercise b Fraction', expectedType: 'fraction', correctValue: '1/4', isAvailableFromSource: true },
      { id: 'item_c_val', label: 'Exercise c Fraction', expectedType: 'fraction', correctValue: '3/4', isAvailableFromSource: true },
      { id: 'item_d_val', label: 'Exercise d Fraction', expectedType: 'fraction', correctValue: '1/3', isAvailableFromSource: true },
    ],
    sourceVerificationStatus: 'VERIFIED',
  },

  // -------------------------------------------------------------------------
  // B4. Page 152 — Fraction Matching & Colouring
  // Chapter 9: Fractional Numbers (ID: cmwwaq89s0035ovn3ffozxax1)
  // -------------------------------------------------------------------------
  {
    id: 'vis_math4_p152_fraction_colouring_and_matching',
    textbookId: 'cmwwaq89n0001ovn3goxjvspb',
    chapterId: 'cmwwaq89s0035ovn3ffozxax1',
    pageNumber: 152,
    activityRef: 'Exercise 9.1 (Sections I & II)',
    visualType: 'fraction_matching_grid',
    title: 'Fraction Grid Colouring and Multiple-Choice Picture Matching',
    structuredVisualDescription:
      'Section I provides four unshaded partition grids with instructions to colour a specific fractional part: a) colour 1/4, b) colour 1/2, c) colour 3/4, d) colour 2/3. Section II presents partitioned pictorial shapes with multiple-choice fraction options to encircle (1/2, 1/3, 1/4).',
    numericalLabels: {
      sectionI_colouring: [
        { item: 'a', targetFraction: '1/4', totalDivisions: 4, requiredShadedCount: 1 },
        { item: 'b', targetFraction: '1/2', totalDivisions: 2, requiredShadedCount: 1 },
        { item: 'c', targetFraction: '3/4', totalDivisions: 4, requiredShadedCount: 3 },
        { item: 'd', targetFraction: '2/3', totalDivisions: 3, requiredShadedCount: 2 },
      ],
      sectionII_encircle: [
        { item: 'a', options: ['1/2', '1/3', '1/4'], correctOption: '1/3' },
        { item: 'b', options: ['1/2', '1/3', '1/4'], correctOption: '1/4' },
      ],
    },
    spatialRelationships: {
      sectionI: '2x2 arrangement of blank grid shapes with fraction instruction below each shape',
      sectionII: 'Horizontal row of shape illustrations followed by multiple-choice numeric fraction options',
    },
    answerPlaceholders: [
      { id: 'colour_a', label: '1/4 Shading', expectedType: 'integer_count', correctValue: 1, isAvailableFromSource: true },
      { id: 'colour_b', label: '1/2 Shading', expectedType: 'integer_count', correctValue: 1, isAvailableFromSource: true },
      { id: 'colour_c', label: '3/4 Shading', expectedType: 'integer_count', correctValue: 3, isAvailableFromSource: true },
      { id: 'colour_d', label: '2/3 Shading', expectedType: 'integer_count', correctValue: 2, isAvailableFromSource: true },
      { id: 'encircle_a', label: 'Section IIa Fraction', expectedType: 'fraction', correctValue: '1/3', isAvailableFromSource: true },
      { id: 'encircle_b', label: 'Section IIb Fraction', expectedType: 'fraction', correctValue: '1/4', isAvailableFromSource: true },
    ],
    sourceVerificationStatus: 'VERIFIED',
  },
];
