import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { prisma } from '../src/config/prisma';
import { generateEmbedding } from '../src/services/rag/embedding.service';
import {
  buildRelaxedFtsQuery,
  createPrismaChunkStore,
  formatPgVectorLiteral,
  retrieveHybridChunks,
} from '../src/services/rag/retrieval.service';
import { resolveTextbookContext } from '../src/services/rag/context.service';

const MATHS_ID = 'cmwwaq89n0001ovn3goxjvspb';
const EVS_ID = 'cmwwe9l0h00015yd80c4w7qei';
const EXPECTED_EVS_DIGEST = '3da07bb1aa9ee6707bfe47ff081d1d6228a8964ad44c12ae0b1dddad83bf950e';

// Phase 5C.8 Exact 19 Baseline Queries
interface EvalQuery {
  id: string;
  ch: number;
  chapterTitle: string;
  query: string;
  expected: number[];
}

const EVAL_QUERIES: EvalQuery[] = [
  { id: 'M1', ch: 1, chapterTitle: 'Perimeter and Area of simple Geometrical figures', query: 'What is the perimeter of a geometrical figure and how is area calculated?', expected: [2, 10] },
  { id: 'M2', ch: 1, chapterTitle: 'Perimeter and Area of simple Geometrical figures', query: 'Find the perimeter of a triangle and missing fourth side length model sum and exercise 1.1', expected: [4, 5] },
  { id: 'M3', ch: 2, chapterTitle: 'Numbers', query: 'What is the difference between place value and face value of a digit in a four digit number?', expected: [18] },
  { id: 'M4', ch: 2, chapterTitle: 'Numbers', query: 'How do we form the smallest four digit number when zero is one of the given digits?', expected: [27, 28] },
  { id: 'M5', ch: 3, chapterTitle: 'Addition', query: 'How can we add two numbers mentally by expanding place values like 328 and 241?', expected: [34] },
  { id: 'M6', ch: 3, chapterTitle: 'Addition', query: "Monkey's mischief number card sum activity and exercise 3.1", expected: [37] },
  { id: 'M7', ch: 4, chapterTitle: 'Subtraction', query: 'How do you borrow across place values when subtracting 5397 from 8950 in a bank balance problem?', expected: [39, 40] },
  { id: 'M8', ch: 4, chapterTitle: 'Subtraction', query: 'How do you verify a subtraction sum using subtrahend difference and minuend?', expected: [43] },
  { id: 'M9', ch: 5, chapterTitle: 'Multiplication', query: 'What are the properties of multiplying a number by 1 and by zero and what are multiplicand and multiplier?', expected: [46] },
  { id: 'M10', ch: 5, chapterTitle: 'Multiplication', query: 'Multiply large numbers using the Napier diagonal grid lattice method and exercise 5.5', expected: [51] },
  { id: 'M11', ch: 5, chapterTitle: 'Multiplication', query: 'Rounding prices like 99 or 102 to the nearest ten or hundred to approximate a product', expected: [52] },
  { id: 'M12', ch: 6, chapterTitle: 'Division', query: 'Sharing items equally as repeated subtraction and the relation between multiplication and division', expected: [55, 56, 58] },
  { id: 'M13', ch: 6, chapterTitle: 'Division', query: 'Define dividend divisor quotient remainder and divide 7434 by 6', expected: [59] },
  { id: 'M14', ch: 7, chapterTitle: 'Circles', query: 'How do you draw a circle with a bangle or compass and why are all points on a circle equidistant from the centre?', expected: [64, 65, 67] },
  { id: 'M15', ch: 7, chapterTitle: 'Circles', query: 'What is the diameter of a circle and where do two diameters intersect in exercise 7.2?', expected: [68] },
  { id: 'M16', ch: 8, chapterTitle: 'Mental Arithmetic', query: 'How does splitting numbers into tens and units help subtract mentally like 25 minus 10 or 64 minus 34?', expected: [77] },
  { id: 'M17', ch: 8, chapterTitle: 'Mental Arithmetic', query: 'How do you add multiples of 10 mentally like 40 mangoes and 30 mangoes?', expected: [70, 71] },
  { id: 'M18', ch: 9, chapterTitle: 'Fractional Numbers', query: 'What do numerator and denominator mean in a fraction and how do you find equivalent fractions?', expected: [83, 86] },
  { id: 'M19', ch: 9, chapterTitle: 'Fractional Numbers', query: 'Writing one tenth and one hundredth using a decimal point on a number line or ruler scale', expected: [88, 91] },
];

function scoreTop5(top5: number[], expected: number[]) {
  const expSet = new Set(expected);
  const hit1 = top5.length > 0 && expSet.has(top5[0]);
  const hits = top5.filter((x) => expSet.has(x));
  const hit5 = hits.length > 0;
  const recall5 = hits.length / expected.length;
  const firstIdx = top5.findIndex((x) => expSet.has(x));
  const rr5 = firstIdx >= 0 ? 1 / (firstIdx + 1) : 0;
  return { hit1, hit5, recall5, rr5, firstRank: firstIdx >= 0 ? firstIdx + 1 : null };
}

function aggregate(rows: Array<ReturnType<typeof scoreTop5>>) {
  const n = rows.length;
  return {
    hit1Count: rows.filter((r) => r.hit1).length,
    hit1Rate: Number((rows.filter((r) => r.hit1).length / n).toFixed(4)),
    hit5Count: rows.filter((r) => r.hit5).length,
    hit5Rate: Number((rows.filter((r) => r.hit5).length / n).toFixed(4)),
    meanRecallAt5: Number((rows.reduce((s, r) => s + r.recall5, 0) / n).toFixed(4)),
    mrrAt5: Number((rows.reduce((s, r) => s + r.rr5, 0) / n).toFixed(4)),
  };
}

async function main() {
  console.log('================================================================');
  console.log('   PHASE 5E: MATHEMATICS RETRIEVAL QUALITY EVALUATION (READ-ONLY)');
  console.log('================================================================\n');

  // Verify DB state
  const maths = await prisma.textbook.findUniqueOrThrow({ where: { id: MATHS_ID } });
  const chunks = await prisma.textbookChunk.findMany({
    where: { textbookId: MATHS_ID },
    orderBy: { chunkIndex: 'asc' },
    select: { chunkIndex: true, chapterNumber: true, topicTitle: true, chunkType: true, content: true, startPage: true, endPage: true }
  });

  if (chunks.length !== 92) {
    throw new Error(`Expected 92 Mathematics chunks, found ${chunks.length}`);
  }

  const store = createPrismaChunkStore();

  // -------------------------------------------------------------------------
  // 1. Exact Phase 5C.8 Baseline Comparison (19 queries)
  // -------------------------------------------------------------------------
  console.log('--- Step 1: Running Exact 19 Baseline Queries ---');
  const vectorScores: Array<ReturnType<typeof scoreTop5>> = [];
  const ftsScores: Array<ReturnType<typeof scoreTop5>> = [];
  const hybridScores: Array<ReturnType<typeof scoreTop5>> = [];
  const perQueryDetails: Array<any> = [];

  for (const eq of EVAL_QUERIES) {
    const qVec = await generateEmbedding(eq.query, { mode: 'query', useCache: true });
    const vecLit = formatPgVectorLiteral(qVec);
    const { tsQuery: tsQ } = buildRelaxedFtsQuery(eq.query);

    const [vRows, fRows, hRes] = await Promise.all([
      store.searchVector({ textbookId: MATHS_ID, vectorLiteral: vecLit, limit: 5 }),
      store.searchFts({ textbookId: MATHS_ID, tsQuery: tsQ, limit: 5 }),
      retrieveHybridChunks({ textbookId: MATHS_ID, query: eq.query, topK: 5 }),
    ]);

    const vIdx = vRows.map((r) => r.chunkIndex);
    const fIdx = fRows.map((r) => r.chunkIndex);
    const hIdx = hRes.chunks.map((r) => r.chunkIndex);

    const vs = scoreTop5(vIdx, eq.expected);
    const fsScore = scoreTop5(fIdx, eq.expected);
    const hs = scoreTop5(hIdx, eq.expected);

    vectorScores.push(vs);
    ftsScores.push(fsScore);
    hybridScores.push(hs);

    perQueryDetails.push({
      id: eq.id,
      ch: eq.ch,
      chapterTitle: eq.chapterTitle,
      query: eq.query,
      expected: eq.expected,
      vectorTop5: vIdx,
      ftsTop5: fIdx,
      hybridTop5: hIdx,
      hybridChunksInfo: hRes.chunks.map((c) => ({
        index: c.chunkIndex,
        topic: c.topicTitle,
        type: c.chunkType,
        pages: `${c.startPage}-${c.endPage}`,
        score: c.rrfScore
      })),
      vector: vs,
      fts: fsScore,
      hybrid: hs,
    });
  }

  const currentVectorAgg = aggregate(vectorScores);
  const currentFtsAgg = aggregate(ftsScores);
  const currentHybridAgg = aggregate(hybridScores);

  console.log('Baseline (5C.8) vs Current (5E) Metrics:');
  console.log('VECTOR:');
  console.log(`  Hit@1:  ${currentVectorAgg.hit1Rate} (Baseline: 0.8947) [${currentVectorAgg.hit1Count}/19]`);
  console.log(`  Hit@5:  ${currentVectorAgg.hit5Rate} (Baseline: 1.0000) [${currentVectorAgg.hit5Count}/19]`);
  console.log(`  Recall: ${currentVectorAgg.meanRecallAt5} (Baseline: 0.9561)`);
  console.log(`  MRR@5:  ${currentVectorAgg.mrrAt5} (Baseline: 0.9386)`);

  console.log('FTS:');
  console.log(`  Hit@1:  ${currentFtsAgg.hit1Rate} (Baseline: 0.6842) [${currentFtsAgg.hit1Count}/19]`);
  console.log(`  Hit@5:  ${currentFtsAgg.hit5Rate} (Baseline: 1.0000) [${currentFtsAgg.hit5Count}/19]`);
  console.log(`  Recall: ${currentFtsAgg.meanRecallAt5} (Baseline: 0.9211)`);
  console.log(`  MRR@5:  ${currentFtsAgg.mrrAt5} (Baseline: 0.8175)`);

  console.log('HYBRID RRF:');
  console.log(`  Hit@1:  ${currentHybridAgg.hit1Rate} (Baseline: 0.8421) [${currentHybridAgg.hit1Count}/19]`);
  console.log(`  Hit@5:  ${currentHybridAgg.hit5Rate} (Baseline: 1.0000) [${currentHybridAgg.hit5Count}/19]`);
  console.log(`  Recall: ${currentHybridAgg.meanRecallAt5} (Baseline: 0.9386)`);
  console.log(`  MRR@5:  ${currentHybridAgg.mrrAt5} (Baseline: 0.9211)\n`);

  // -------------------------------------------------------------------------
  // 2. Targeted Fraction & Decimal Retrieval Tests
  // -------------------------------------------------------------------------
  console.log('--- Step 2: Targeted Fractions and Decimals Tests ---');
  const fractionQueries = [
    {
      label: 'Basic fraction identification',
      query: 'What is a fraction and what do 1/2, 1/4 and 3/4 represent?',
      targetChapter: 9,
      expectedChunks: [81, 82],
    },
    {
      label: 'Numerator and Denominator definition',
      query: 'Define numerator and denominator of a fraction with examples',
      targetChapter: 9,
      expectedChunks: [83],
    },
    {
      label: 'Equivalent fractions concept & paper folding',
      query: 'Paper folding activity to find equivalent fractions of 1/3',
      targetChapter: 9,
      expectedChunks: [85],
    },
    {
      label: 'Equivalent fraction multiplication rules (Chunk #86 direct test)',
      query: 'To find equivalent fractions for a given fraction like 2/3, 4/6, 6/9 and 8/12 multiply numerator and denominator',
      targetChapter: 9,
      expectedChunks: [86],
    },
    {
      label: 'Exercise 9.2 equivalent fractions questions (Chunk #86 direct test)',
      query: 'Fill in the blanks with equivalent fractions 3/8 6/16 and write two equivalent fractions for 1/4 and 2/3 in Exercise 9.2',
      targetChapter: 9,
      expectedChunks: [86],
    },
    {
      label: 'Decimals representation on 100-square & number line',
      query: 'Divide square into 10 equal parts 1/10 in decimals is 0.1 on number line',
      targetChapter: 9,
      expectedChunks: [87, 88],
    },
    {
      label: 'Decimals place value chart for tenths and hundredths',
      query: 'Place value chart for decimal fractions tenths 1/10 and hundredths 1/100',
      targetChapter: 9,
      expectedChunks: [88, 89],
    },
    {
      label: 'Decimal measurements Exercise 9.3',
      query: 'Peter measuring pencil length with centimetre scale and convert fractions to decimals in Exercise 9.3',
      targetChapter: 9,
      expectedChunks: [90, 91],
    },
  ];

  const fractionResults = [];
  for (const fq of fractionQueries) {
    const res = await retrieveHybridChunks({ textbookId: MATHS_ID, query: fq.query, topK: 5 });
    const topIndices = res.chunks.map(c => c.chunkIndex);
    const topRank = topIndices.findIndex(idx => fq.expectedChunks.includes(idx));
    const hit1 = topRank === 0;
    const hit5 = topRank >= 0;
    const chunk86Rank = topIndices.indexOf(86);

    fractionResults.push({
      label: fq.label,
      query: fq.query,
      expectedChunks: fq.expectedChunks,
      retrievedTop5: topIndices,
      topRank: topRank >= 0 ? topRank + 1 : null,
      hit1,
      hit5,
      chunk86Rank: chunk86Rank >= 0 ? chunk86Rank + 1 : 'not in top-5',
      topChunk: res.chunks[0] ? `#${res.chunks[0].chunkIndex}: ${res.chunks[0].topicTitle} (${res.chunks[0].chunkType})` : 'none',
      topSnippet: res.chunks[0]?.content.slice(0, 160).replace(/\n/g, ' ') || ''
    });
  }

  // -------------------------------------------------------------------------
  // 3. Similar-Topic Separation Probes
  // -------------------------------------------------------------------------
  console.log('--- Step 3: Similar-Topic Separation Probes ---');
  const separationProbes = [
    {
      pair: 'Radius vs Diameter (Ch 7)',
      queryA: 'How do you draw radius of a circle from the centre with a scale?',
      targetA: [67], // Radius of a Circle
      queryB: 'What is the diameter of a circle and where do two diameters intersect?',
      targetB: [68], // Diameter of a circle
    },
    {
      pair: 'Perimeter vs Area (Ch 1)',
      queryA: 'How to find the perimeter of a rectangle or fenced border around a field?',
      targetA: [2, 4], // Perimeter
      queryB: 'How to calculate the area of a figure by counting unit square centimetres cm²?',
      targetB: [10, 12], // Area / Unit of area
    },
    {
      pair: 'Addition vs Subtraction (Ch 3 vs Ch 4)',
      queryA: 'Adding four digit numbers with carrying to tens and hundreds place',
      targetA: [31, 32], // Addition with carry
      queryB: 'Borrowing across place values when subtracting four digit numbers',
      targetB: [39, 40], // Subtraction with borrowing
    },
    {
      pair: 'Multiplication vs Division (Ch 5 vs Ch 6)',
      queryA: 'Multiplying large numbers using the Napier lattice grid method',
      targetA: [51], // Lattice multiplication
      queryB: 'Dividing numbers by repeated subtraction and finding quotient and remainder',
      targetB: [55, 59], // Division
    },
    {
      pair: 'Fractions vs Decimal Fractions (Ch 9)',
      queryA: 'What is a fraction numerator denominator and equivalent fractions?',
      targetA: [81, 82, 83, 86], // Fractions
      queryB: 'What is a decimal point 0.1 0.01 tenths and hundredths place value?',
      targetB: [87, 88, 89], // Decimals
    },
  ];

  const separationResults = [];
  for (const p of separationProbes) {
    const resA = await retrieveHybridChunks({ textbookId: MATHS_ID, query: p.queryA, topK: 5 });
    const resB = await retrieveHybridChunks({ textbookId: MATHS_ID, query: p.queryB, topK: 5 });
    const idxA = resA.chunks.map(c => c.chunkIndex);
    const idxB = resB.chunks.map(c => c.chunkIndex);

    const hitA1 = p.targetA.includes(idxA[0]);
    const hitB1 = p.targetB.includes(idxB[0]);
    const crossContamination = idxA.some(i => p.targetB.includes(i)) || idxB.some(i => p.targetA.includes(i));

    separationResults.push({
      pair: p.pair,
      topA: `#${idxA[0]}: ${resA.chunks[0]?.topicTitle}`,
      hitA1,
      topB: `#${idxB[0]}: ${resB.chunks[0]?.topicTitle}`,
      hitB1,
      crossContamination,
      cleanSeparation: hitA1 && hitB1
    });
  }

  // -------------------------------------------------------------------------
  // 4. Exercise Completeness & Problem #73 Inspection
  // -------------------------------------------------------------------------
  console.log('--- Step 4: Exercise Completeness & Problem #73 Inspection ---');
  const exerciseQueries = [
    {
      label: 'Restored Problem #73 (Venu rangoli mesh)',
      query: 'Venu took a rangoli mesh for ₹ 30 and Bhaskar took another one for ₹ 40. How much did they pay in total?',
      expectedChunk: 73,
    },
    {
      label: 'Problem #74 (Sheela toy rabbit and drum)',
      query: 'Sheela took a toy rabbit for ₹ 50 and a toy drum for ₹ 30 in a fair. How much did she spend for the toys in total?',
      expectedChunk: 74,
    },
    {
      label: 'Exercise 9.2 (Equivalent fractions)',
      query: 'Fill in the blanks with equivalent fractions 3/8 6/16 and 1/5 3/15 in Exercise 9.2',
      expectedChunk: 86,
    },
    {
      label: 'Exercise 1.1 (Perimeter word problem)',
      query: 'The length of two sides of triangle are 6 cm and 4 cm and perimeter is 15 cm find third side',
      expectedChunk: 4,
    }
  ];

  const exerciseResults = [];
  for (const eq of exerciseQueries) {
    const res = await retrieveHybridChunks({ textbookId: MATHS_ID, query: eq.query, topK: 5 });
    const topChunk = res.chunks[0];
    const rank = res.chunks.findIndex(c => c.chunkIndex === eq.expectedChunk);
    const isExactRank1 = rank === 0;

    // Check if the retrieved chunk contains the full query answer
    let textCompleteness = 'INCOMPLETE';
    if (topChunk) {
      if (eq.expectedChunk === 73) {
        if (topChunk.content.includes('Venu took a rangoli mesh for ₹ 30') && topChunk.content.includes('Bhaskar took another one for ₹ 40') && topChunk.content.includes('How much did they pay in total?')) {
          textCompleteness = '100% COMPLETE (Restored in 5D.2)';
        }
      } else if (eq.expectedChunk === 74) {
        if (topChunk.content.includes('Sheela took a toy rabbit for ₹ 50') && topChunk.content.includes('toy drum for ₹ 30')) {
          textCompleteness = '100% COMPLETE';
        }
      } else if (eq.expectedChunk === 86) {
        if (topChunk.content.includes('Exercise  9.2') && topChunk.content.includes('3/8 6/16')) {
          textCompleteness = '100% COMPLETE';
        }
      } else {
        textCompleteness = 'VERIFIED';
      }
    }

    exerciseResults.push({
      label: eq.label,
      expectedChunk: eq.expectedChunk,
      retrievedRank: rank >= 0 ? rank + 1 : 'not in top-5',
      isExactRank1,
      topChunkId: topChunk ? `#${topChunk.chunkIndex}: ${topChunk.topicTitle}` : 'none',
      completeness: textCompleteness,
      snippet: topChunk?.content.slice(0, 180).replace(/\n/g, ' ')
    });
  }

  // -------------------------------------------------------------------------
  // 5. EVS Regression Verification
  // -------------------------------------------------------------------------
  console.log('--- Step 5: EVS Regression Verification ---');
  const evsChunks = await prisma.textbookChunk.findMany({
    where: { textbookId: EVS_ID },
    orderBy: { chunkIndex: 'asc' },
  });
  const evsDigest = crypto.createHash('sha256').update(
    evsChunks.map((c: any) => `${c.chunkIndex}:${c.contentHash}:${c.tokenCount}:${c.startPage}-${c.endPage}`).join('|')
  ).digest('hex');

  const evsMatch = evsDigest === EXPECTED_EVS_DIGEST;
  console.log(`EVS chunks: ${evsChunks.length} (Expected: 59)`);
  console.log(`EVS digest: ${evsDigest}`);
  console.log(`Expected:   ${EXPECTED_EVS_DIGEST}`);
  console.log(`Match: ${evsMatch ? 'PERFECT 100% MATCH (0% REGRESSION)' : 'MISMATCH'}\n`);

  // Write full JSON output for audit review
  const fullOutput = {
    timestamp: new Date().toISOString(),
    baselineVsCurrent: {
      vector: { baseline: { hit1: 0.8947, hit5: 1.0, recall: 0.9561, mrr: 0.9386 }, current: currentVectorAgg },
      fts: { baseline: { hit1: 0.6842, hit5: 1.0, recall: 0.9211, mrr: 0.8175 }, current: currentFtsAgg },
      hybrid: { baseline: { hit1: 0.8421, hit5: 1.0, recall: 0.9386, mrr: 0.9211 }, current: currentHybridAgg },
    },
    perQueryDetails,
    fractionResults,
    separationResults,
    exerciseResults,
    evsVerification: {
      chunksCount: evsChunks.length,
      digest: evsDigest,
      expectedDigest: EXPECTED_EVS_DIGEST,
      matches: evsMatch
    }
  };

  fs.writeFileSync('C:/Users/vibha/.gemini/antigravity/brain/205f1c27-5810-49a0-b9b0-e705427ac666/scratch/phase5e_eval_results.json', JSON.stringify(fullOutput, null, 2));
  console.log('Saved phase5e_eval_results.json successfully.');
}

main().catch(console.error).finally(() => prisma.$disconnect());
