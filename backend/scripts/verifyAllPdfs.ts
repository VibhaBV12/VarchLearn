import fs from 'fs';
import path from 'path';
import { extractTextbookContent } from '../src/services/pdfService.js';

async function verifyAll() {
  const textbooks = [
    {
      name: 'Karnataka Class 3 EVS (State Board)',
      path: 'uploads/1795525505697_Compressed_S_DOC-20261121-WA0003.pdf',
      subject: 'EVS',
      className: 'Class 3',
    },
    {
      name: 'Inspired Science Class 3 (CISCE Excerpt)',
      path: 'uploads/1795525012090_Inspired_Science_Class_3_OBS.pdf',
      subject: 'Science',
      className: 'Class 3',
    },
    {
      name: 'Class 5 Science Concepts (Modular Curriculum)',
      path: 'uploads/1795131194193_Class_5_Science_Concepts.pdf',
      subject: 'Science',
      className: 'Class 5',
    },
    {
      name: '4th Class EVS (State Board Part 1)',
      path: 'uploads/1795537498888_4th_Eng_EVS_Part-1_2025-26-compressed_compressed.pdf',
      subject: 'EVS',
      className: 'Class 4',
    },
  ];

  console.log('========================================================================');
  console.log('VARCHLEARN PDF EXTRACTION ENGINE — 4-TEXTBOOK VERIFICATION AUDIT');
  console.log('========================================================================\n');

  for (const tb of textbooks) {
    if (!fs.existsSync(tb.path)) {
      console.log(`[SKIP] File not found: ${tb.path}`);
      continue;
    }

    console.log(`\n------------------------------------------------------------------------`);
    console.log(`TEXTBOOK: ${tb.name}`);
    console.log(`Path: ${tb.path} | Subject: ${tb.subject} | Grade: ${tb.className}`);
    console.log(`------------------------------------------------------------------------`);

    const result = await extractTextbookContent(tb.path, tb.subject, tb.className);

    console.log(`Page Count: ${result.pageCount} pages | Quality: ${result.qualityMetrics.isScanned ? 'SCANNED' : 'DIGITAL TEXT'} (${result.qualityMetrics.avgCharsPerPage} chars/page)`);
    console.log(`Total Lessons Extracted: ${result.chapters.length}`);

    // Boundary Contamination & Overlap Check
    let overlaps = 0;
    for (let i = 0; i < result.chapters.length - 1; i++) {
      const cur = result.chapters[i];
      const next = result.chapters[i + 1];
      if (cur.endPage && next.startPage && cur.endPage >= next.startPage) {
        overlaps++;
        console.error(`  [OVERLAP DETECTED] Lesson ${cur.number} (${cur.startPage}-${cur.endPage}) overlaps with Lesson ${next.number} (${next.startPage}-${next.endPage})`);
      }
    }
    if (overlaps === 0) {
      console.log(`  ✔ Cross-Lesson Contamination: 0% LEAKAGE (Strict Non-Overlapping Boundaries Verified)`);
    }

    // Inspect each lesson's topics
    result.chapters.forEach((ch) => {
      console.log(`\n  Lesson ${ch.number}: "${ch.title}" (Pages ${ch.startPage || 1}–${ch.endPage || ch.startPage || 1}, Total: ${(ch.endPage || 1) - (ch.startPage || 1) + 1} pages) [${ch.uncertainBoundary ? '⚠ UNCERTAIN' : '✔ VERIFIED'}]`);
      console.log(`    Subtopics (${ch.topics.length}):`);
      ch.topics.forEach((t) => {
        const defCount = t.definitions?.length || 0;
        const exCount = t.examples?.length || 0;
        const actCount = t.activities?.length || 0;
        const qCount = t.questions?.length || 0;
        const diagCount = t.extractedDiagrams?.length || 0;
        const sampleRef = t.definitions?.[0] || t.examples?.[0] || t.questions?.[0] || 'N/A';
        console.log(`      * "${t.title}" (pp. ${t.startPage}–${t.endPage}) [Defs: ${defCount}, Ex: ${exCount}, Act: ${actCount}, Qs: ${qCount}, Diags: ${diagCount}]`);
        if (sampleRef !== 'N/A') {
          console.log(`        Ref Sample: "${sampleRef.slice(0, 80)}"`);
        }
      });
    });
  }
}

verifyAll();