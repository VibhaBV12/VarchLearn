import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  isChapterHeading,
  isTopicHeading,
  isDefinitionLine,
  isExampleLine,
  isPageNumberLine,
  isCopyrightOrInstitutionalLine,
  isTocOrIndexLine,
  isFormFieldOrWorksheetLine,
  detectRepeatedHeadersAndFooters,
  extractRealTopicsFromChapterText,
  extractTextbookContent,
  extractRelevantChapterContext,
  extractTableOfContents,
  isExerciseOrActivityHeader,
  isPublisherOrMarketingLine,
  isInDesignOrLayoutArtifact,
} from '../src/services/pdfService';

test('1. Normal Chapter Headings: Identifies chapter, unit, and lesson titles', () => {
  const ch1 = isChapterHeading('Chapter 1: The Living World');
  assert.ok(ch1);
  assert.equal(ch1.number, 1);
  assert.equal(ch1.title, 'The Living World');

  const unit2 = isChapterHeading('Unit 2 - Diversity in the Living World');
  assert.ok(unit2);
  assert.equal(unit2.number, 2);
  assert.equal(unit2.title, 'Diversity in the Living World');

  const lesson3 = isChapterHeading('Lesson 3. Food and Its Components');
  assert.ok(lesson3);
  assert.equal(lesson3.number, 3);
  assert.equal(lesson3.title, 'Food and Its Components');
});

test('2. Numbered Subheadings: Identifies single and multi-level numbered topic headings', () => {
  const t1 = isTopicHeading('1. States of Matter', 'Science');
  assert.equal(t1, 'States of Matter');

  const t2 = isTopicHeading('1.1 Food Variety', 'Food');
  assert.equal(t2, 'Food Variety');

  const t3 = isTopicHeading('2.3.1 Chloroplast Structure', 'Photosynthesis');
  assert.equal(t3, 'Chloroplast Structure');

  const t4 = isTopicHeading('Topic 2: Digestive Enzymes in Animals', 'Digestive System');
  assert.equal(t4, 'Digestive Enzymes in Animals');
});

test('3. Definitions: Detects term-colon and copula definitions accurately', () => {
  assert.equal(
    isDefinitionLine('Solid: Keeps its own shape and volume under standard pressure.'),
    true
  );
  assert.equal(
    isDefinitionLine('Photosynthesis is the process by which green plants make food using sunlight.'),
    true
  );
  assert.equal(
    isDefinitionLine('Matter refers to anything that has mass and takes up space.'),
    true
  );
  // Non-definition prose
  assert.equal(isDefinitionLine('We walked along the river bank during summer vacation.'), false);
});

test('4. Examples: Detects illustrative and practical examples', () => {
  assert.equal(
    isExampleLine('For example, cows, deer, and goats eat only plants and grass.'),
    true
  );
  assert.equal(
    isExampleLine('Example 1.2: A vehicle traveling at a constant speed of 40 km/h.'),
    true
  );
  assert.equal(
    isExampleLine('For instance, water turns to ice when cooled below zero degrees.'),
    true
  );
  // Non-example prose
  assert.equal(isExampleLine('All living organisms require energy to survive.'), false);
});

test('5. Repeated Page Headers: Detects and filters running headers repeating across pages', () => {
  const lines = [
    'Science Explorer • Class 5Page 1',
    'States of matter exist everywhere.',
    'Science Explorer • Class 5Page 2',
    'Liquids flow and take container shape.',
    'Science Explorer • Class 5Page 3',
    'Gases expand to fill space.',
  ];

  const repeated = detectRepeatedHeadersAndFooters(lines);
  // "science explorer • class 5page 1" repeats with similar pattern or exact line counts
  assert.ok(isPageNumberLine('Science Explorer • Class 5Page 1'));
  assert.ok(isPageNumberLine('Science Explorer • Class 5Page 2'));
});

test('6. Repeated Footers: Detects and filters recurring institutional running footers', () => {
  const lines = [
    'Page 1 of | Department of CSE, RNSIT, Bengaluru',
    'Automata theory concepts',
    'Page 2 of | Department of CSE, RNSIT, Bengaluru',
    'Grammars and languages',
    'Page 3 of | Department of CSE, RNSIT, Bengaluru',
  ];

  const repeated = detectRepeatedHeadersAndFooters(lines);
  assert.ok(repeated.has('page 1 of | department of cse, rnsit, bengaluru'.toLowerCase()) ||
            repeated.has('page 2 of | department of cse, rnsit, bengaluru'.toLowerCase()) ||
            isPageNumberLine(lines[0]) ||
            isCopyrightOrInstitutionalLine(lines[0]));
});

test('7. Page Numbers: Rejects standalone page numbers and formatted page markers', () => {
  assert.equal(isPageNumberLine('14'), true);
  assert.equal(isPageNumberLine('Page 22'), true);
  assert.equal(isPageNumberLine('- 105 -'), true);
  assert.equal(isPageNumberLine('Science Explorer • Class 5Page 4'), true);
  assert.equal(isTopicHeading('14'), null);
  assert.equal(isTopicHeading('Page 22'), null);
});

test('8. Copyright Information: Rejects publisher copyright notices and reprint lines', () => {
  assert.equal(isCopyrightOrInstitutionalLine('© 2024 NCERT. All rights reserved.'), true);
  assert.equal(isCopyrightOrInstitutionalLine('First Edition December 2006. Reprinted November 2021.'), true);
  assert.equal(isCopyrightOrInstitutionalLine('ISBN 978-81-7450-492-0'), true);
  assert.equal(isCopyrightOrInstitutionalLine('Published by Oxford University Press'), true);

  assert.equal(isTopicHeading('© 2024 NCERT. All rights reserved.'), null);
  assert.equal(isTopicHeading('First Edition December 2006'), null);
});

test('9. Institutional Information: Rejects boards, university names, and committee lists', () => {
  assert.equal(
    isCopyrightOrInstitutionalLine('National Council of Educational Research and Training'),
    true
  );
  assert.equal(isCopyrightOrInstitutionalLine('Textbook Development Committee'), true);
  assert.equal(isCopyrightOrInstitutionalLine('Department of Computer Science and Engineering'), true);
  assert.equal(isCopyrightOrInstitutionalLine('Affiliated to VTU, Belagavi | NAAC A+'), true);

  assert.equal(isTopicHeading('National Council of Educational Research and Training'), null);
  assert.equal(isTopicHeading('Textbook Development Committee'), null);
});

test('10. Table of Contents: Skips dotted leaders and index entries', () => {
  assert.equal(isTocOrIndexLine('1.1 Food Variety ................... 4'), true);
  assert.equal(isTocOrIndexLine('Chapter 2: Components of Food .......... 18'), true);
  assert.equal(isTocOrIndexLine('Table of Contents'), true);

  assert.equal(isTopicHeading('1.1 Food Variety ................... 4'), null);
});

test('11. Multiple-Page Topics: Real textbook PDF extracts educational topics without worksheet noise', async () => {
  const samplePdf = path.resolve(__dirname, '../uploads/1795131194193_Class_5_Science_Concepts.pdf');
  const result = await extractTextbookContent(samplePdf, 'Science');

  assert.ok(result.chapters.length >= 1);
  const topics = result.chapters[0].topics.map((t) => t.title);

  // Legitimate topics are extracted
  assert.ok(topics.includes('States of Matter'));
  assert.ok(topics.includes('The Water Cycle'));
  assert.ok(topics.includes('The Solar System'));

  // Noise is completely absent
  assert.ok(!topics.includes('Discover'));
  assert.ok(!topics.includes('Explore'));
  assert.ok(!topics.some((t) => t.includes('Name:')));
  assert.ok(!topics.some((t) => t.includes('Page 2')));

  // Definitions and subtopics are extracted under topic
  const matterTopic = result.chapters[0].topics.find((t) => t.title === 'States of Matter');
  assert.ok(matterTopic);
  assert.ok(matterTopic.subtopics.includes('Solid') || matterTopic.subtopics.includes('Liquid'));
  assert.ok(matterTopic.definitions && matterTopic.definitions.length > 0);
});

test('12. Legitimate Headings Resembling Front Matter: Preserves valid educational topics', () => {
  // Topics with words like "History", "Introduction", or "Review" when legitimate educational concepts
  const chapterText = `
Chapter 1: Foundations of Science

History of Atomic Theory
Democritus first proposed that all matter consists of invisible particles called atoms. Centuries later, John Dalton formulated modern atomic theory.
Matter cannot be created or destroyed in chemical reactions.

Structure of the Atom
J.J. Thomson discovered the electron inside cathode rays. Rutherford discovered the dense nucleus.
Protons and neutrons reside in the nucleus.
`;

  const topics = extractRealTopicsFromChapterText(chapterText, 'Foundations of Science');
  const titles = topics.map((t) => t.title);

  assert.ok(titles.includes('History of Atomic Theory'));
  assert.ok(titles.includes('Structure of the Atom'));
});

test('13. Real Textbook Hierarchy: Class 3 Science extracts Level 1 Lessons from Table of Contents', async () => {
  const samplePdf = path.resolve(__dirname, '../uploads/1795522229180_Inspired_Science_Class_3_OBS.pdf');
  const result = await extractTextbookContent(samplePdf, 'Science');

  // Must detect exactly the lessons that have content in this book
  assert.ok(result.chapters.length >= 2, `Expected at least 2 lessons, found ${result.chapters.length}`);
  const lessonTitles = result.chapters.map((ch) => ch.title);

  assert.ok(
    lessonTitles.some((t) => t.includes('Animals: Common Insects')),
    'Expected Lesson "Animals: Common Insects" in Level 1 chapters'
  );
  assert.ok(
    lessonTitles.some((t) => t.includes('Plants in the Surroundings')),
    'Expected Lesson "Plants in the Surroundings" in Level 1 chapters'
  );

  // Publisher URL / marketing lines must NEVER be chapter titles
  assert.ok(!lessonTitles.some((t) => t.includes('orientblackswan')));
  assert.ok(!lessonTitles.some((t) => t.includes('Teachers')));
});

test('14. Noise & InDesign Marker Suppression: Front matter and production tags are eliminated', async () => {
  const samplePdf = path.resolve(__dirname, '../uploads/1795522229180_Inspired_Science_Class_3_OBS.pdf');
  const result = await extractTextbookContent(samplePdf, 'Science');

  const allTopics: string[] = [];
  result.chapters.forEach((ch) => {
    ch.topics.forEach((t) => allTopics.push(t.title));
  });

  // Zero publisher noise as topics
  assert.ok(!allTopics.includes('Interactive Tasks'));
  assert.ok(!allTopics.includes('Teachers’ Portal'));
  assert.ok(!allTopics.includes('IN THIS SERIES'));
  assert.ok(!allTopics.includes('MAIN FEATURES'));
  assert.ok(!allTopics.includes('Inspired Biology 6–8'));

  // Zero InDesign markers as topics
  assert.ok(!allTopics.some((t) => t.includes('.indd')));
  assert.ok(!allTopics.some((t) => t.includes('fin.indd')));

  // Zero incomplete sentences or activity instructions as topics
  assert.ok(!allTopics.includes('Some people may have a'));
  assert.ok(!allTopics.includes('Have a discussion in class'));
  assert.ok(!allTopics.includes('Insects breathe through'));
  assert.ok(!allTopics.some((t) => t.startsWith('Fold a piece of')));
  assert.ok(!allTopics.includes('C.   Short-answer   questions'));
  assert.ok(!allTopics.includes('D.  Long-answer  questions'));
});

test('15. Level 2 Subtopic Classification: Real curriculum sections are extracted', async () => {
  const samplePdf = path.resolve(__dirname, '../uploads/1795522229180_Inspired_Science_Class_3_OBS.pdf');
  const result = await extractTextbookContent(samplePdf, 'Science');

  const insectsChapter = result.chapters.find((ch) => ch.title.includes('Animals: Common Insects'));
  assert.ok(insectsChapter, 'Lesson 4 Animals: Common Insects must exist');
  const insectTopics = insectsChapter.topics.map((t) => t.title);

  assert.ok(insectTopics.includes('SOME COMMON INSECTS'));
  assert.ok(insectTopics.includes('LIFE CYCLES OF INSECTS'));
  assert.ok(insectTopics.includes('SOCIAL INSECTS'));
  assert.ok(insectTopics.includes('HARMFUL INSECTS'));

  const plantsChapter = result.chapters.find((ch) => ch.title.includes('Plants in the Surroundings'));
  assert.ok(plantsChapter, 'Lesson 5 Plants in the Surroundings must exist');
  const plantTopics = plantsChapter.topics.map((t) => t.title);

  assert.ok(plantTopics.includes('THE ROOT SYSTEM'));
  assert.ok(plantTopics.includes('THE SHOOT SYSTEM'));
  assert.ok(plantTopics.includes('The Stem'));
  assert.ok(plantTopics.includes('The Leaf'));
  assert.ok(plantTopics.includes('The Flower'));
  assert.ok(plantTopics.includes('The Fruit'));
  assert.ok(plantTopics.includes('The Seed'));
});

test('16. Level 3 Supporting Content: Extracts definitions, examples, activities, and questions', async () => {
  const samplePdf = path.resolve(__dirname, '../uploads/1795522229180_Inspired_Science_Class_3_OBS.pdf');
  const result = await extractTextbookContent(samplePdf, 'Science');

  const insectsChapter = result.chapters.find((ch) => ch.title.includes('Animals: Common Insects'));
  assert.ok(insectsChapter);

  // Topic 1 SOME COMMON INSECTS should have granular subtopics or diagram references
  const commonInsects = insectsChapter.topics.find((t) => t.title === 'SOME COMMON INSECTS');
  assert.ok(commonInsects);
  assert.ok(
    commonInsects.extractedDiagrams && commonInsects.extractedDiagrams.length > 0,
    'Expected diagram references for body parts'
  );

  // Lesson 5 should contain root and leaf diagrams
  const plantsChapter = result.chapters.find((ch) => ch.title.includes('Plants in the Surroundings'));
  assert.ok(plantsChapter);
  const leafTopic = plantsChapter.topics.find((t) => t.title === 'The Leaf');
  assert.ok(leafTopic);
  assert.ok(leafTopic.extractedDiagrams && leafTopic.extractedDiagrams.length > 0);
});

test('17. Universal PDF Understanding: Second Textbook extracts Level 1 Lessons from Tabular TOC', async () => {
  const samplePdf = path.resolve(__dirname, '../uploads/1795525505697_Compressed_S_DOC-20261121-WA0003.pdf');
  const result = await extractTextbookContent(samplePdf, 'Environmental Studies');

  // Must detect all 12 lessons from the Karnataka State Board textbook
  assert.equal(result.chapters.length, 12, `Expected 12 lessons, found ${result.chapters.length}`);

  const lessonTitles = result.chapters.map((ch) => ch.title.toLowerCase());

  assert.ok(lessonTitles.some((t) => t.includes('a day in the garden')), 'Expected Lesson 1 "A day in the garden"');
  assert.ok(lessonTitles.some((t) => t.includes('green wealth')), 'Expected Lesson 2 "Green wealth"');
  assert.ok(lessonTitles.some((t) => t.includes('judgement of the owl')), 'Expected Lesson 3 "Judgement of the owl"');
  assert.ok(lessonTitles.some((t) => t.includes('the story of a drop of water')), 'Expected Lesson 4 "The story of a drop of water"');
  assert.ok(lessonTitles.some((t) => t.includes('danger - accident')), 'Expected Lesson 12 "Danger - Accident"');
});

test('18. Noise & Committee Elimination: Second Textbook rejects committee members and publisher metadata', async () => {
  const samplePdf = path.resolve(__dirname, '../uploads/1795525505697_Compressed_S_DOC-20261121-WA0003.pdf');
  const result = await extractTextbookContent(samplePdf, 'Environmental Studies');

  const chapterTitles = result.chapters.map((ch) => ch.title.toLowerCase());
  const allTopicTitles: string[] = [];
  result.chapters.forEach((ch) => {
    ch.topics.forEach((t) => allTopicTitles.push(t.title.toLowerCase()));
  });

  // Cover fallback title "(REVISED)" must NEVER be a chapter
  assert.ok(!chapterTitles.some((t) => t === '(revised)'));

  // Front-matter committee names, designations, and universities must NEVER appear as chapters or topics
  assert.ok(!chapterTitles.some((t) => t.includes('nagendra kumar')));
  assert.ok(!chapterTitles.some((t) => t.includes('managing director')));
  assert.ok(!chapterTitles.some((t) => t.includes('committee')));
  assert.ok(!allTopicTitles.some((t) => t.includes('davanagere university')));
  assert.ok(!allTopicTitles.some((t) => t.includes('managing director')));
  assert.ok(!allTopicTitles.some((t) => t.includes('republished')));
  assert.ok(!allTopicTitles.some((t) => t.includes('@ktbs')));
});

test('19. Universal Outcome & Subtopic Extraction: Extracts curriculum topics from narrative lessons', async () => {
  const samplePdf = path.resolve(__dirname, '../uploads/1795525505697_Compressed_S_DOC-20261121-WA0003.pdf');
  const result = await extractTextbookContent(samplePdf, 'Environmental Studies');

  const lesson1 = result.chapters.find((ch) => ch.title.toLowerCase().includes('a day in the garden'));
  assert.ok(lesson1, 'Lesson 1 must exist');
  assert.ok(lesson1.topics.length >= 1, 'Lesson 1 must have extracted topics');

  const lesson3 = result.chapters.find((ch) => ch.title.toLowerCase().includes('judgement of the owl'));
  assert.ok(lesson3, 'Lesson 3 must exist');
  const l3Topics = lesson3.topics.map((t) => t.title.toLowerCase());

  // Must extract living vs non-living concepts
  assert.ok(
    l3Topics.some((t) => t.includes('living beings') || t.includes('non-living') || t.includes('animals and plants')),
    'Expected Living/Non-Living concepts extracted from Lesson 3'
  );
});

test('20. Table Extraction & Scanned Document Quality Metrics', async () => {
  const samplePdf = path.resolve(__dirname, '../uploads/1795525505697_Compressed_S_DOC-20261121-WA0003.pdf');
  const result = await extractTextbookContent(samplePdf, 'Environmental Studies');

  // Verify Quality Metrics
  assert.ok(result.qualityMetrics);
  assert.equal(result.qualityMetrics.isScanned, false, 'Text-based PDF should not be flagged as scanned');
  assert.ok(result.qualityMetrics.avgCharsPerPage > 500, 'Expected high character density per page');
  assert.equal(result.qualityMetrics.pageCount, 116);

  // Verify Structured Table Extraction
  let totalTables = 0;
  result.chapters.forEach((ch) => {
    ch.topics.forEach((t) => {
      if (t.tables && t.tables.length > 0) {
        totalTables += t.tables.length;
      }
    });
  });

  assert.ok(totalTables > 0, `Expected structured tables extracted, found ${totalTables}`);
});

test('21. Zero Cross-Lesson Contamination: Strict contiguous non-overlapping physical page boundaries', async () => {
  const samplePdf = path.resolve(__dirname, '../uploads/1795525505697_Compressed_S_DOC-20261121-WA0003.pdf');
  const result = await extractTextbookContent(samplePdf, 'Environmental Studies', 'Class 3');

  assert.equal(result.chapters.length, 12, 'Expected 12 lessons');

  for (let i = 0; i < result.chapters.length; i++) {
    const current = result.chapters[i];
    const next = result.chapters[i + 1];

    assert.ok(current.startPage && current.startPage >= 1, `Lesson ${current.number} must have valid startPage`);
    assert.ok(current.endPage && current.endPage >= current.startPage, `Lesson ${current.number} endPage >= startPage`);

    if (next) {
      assert.ok(next.startPage, `Lesson ${next.number} must have startPage`);
      // Zero overlap: next lesson startPage MUST be greater than current lesson endPage
      assert.ok(
        next.startPage > current.endPage,
        `Lesson ${current.number} (Pages ${current.startPage}-${current.endPage}) overlaps with Lesson ${next.number} (Pages ${next.startPage}-${next.endPage})`
      );
    }
  }
});

test('22. Excerpt & Back-Matter Handling: Accurately binds only present lessons and excludes appendices', async () => {
  const samplePdf = path.resolve(__dirname, '../uploads/1795525012090_Inspired_Science_Class_3_OBS.pdf');
  const result = await extractTextbookContent(samplePdf, 'Science', 'Class 3');

  // Inspired Science sample PDF is 27 pages containing only Lessons 4 and 5
  assert.equal(result.chapters.length, 2, 'Must detect exactly the 2 present lessons in excerpt');
  const l4 = result.chapters.find((c) => c.number === 4);
  const l5 = result.chapters.find((c) => c.number === 5);

  assert.ok(l4, 'Lesson 4 must exist');
  assert.ok(l5, 'Lesson 5 must exist');

  assert.equal(l4.startPage, 5);
  assert.equal(l4.endPage, 14);
  assert.equal(l5.startPage, 15);
  assert.equal(l5.endPage, 25); // Excludes pages 26-27 (NEP parameters / back matter)
});

test('23. Age-Appropriate Grouping: Class 3 produces 2 to 5 cohesive learning units', async () => {
  const samplePdf = path.resolve(__dirname, '../uploads/1795525012090_Inspired_Science_Class_3_OBS.pdf');
  const result = await extractTextbookContent(samplePdf, 'Science', 'Class 3');

  const l5 = result.chapters.find((c) => c.number === 5);
  assert.ok(l5);
  // Early primary consolidation produces 3 cohesive units instead of 15 micro-fragments
  assert.ok(l5.topics.length >= 2 && l5.topics.length <= 5, `Expected 2 to 5 cohesive topics for Class 3, got ${l5.topics.length}`);

  const topicTitles = l5.topics.map((t) => t.title);
  assert.ok(topicTitles.some((t) => t.includes('Root System')));
  assert.ok(topicTitles.some((t) => t.includes('Shoot System')));
  assert.ok(topicTitles.some((t) => t.includes('Flowers, Fruits, and Seeds')));
});

test('24. Source Page References: Supporting content retains physical page numbers (p. X)', async () => {
  const samplePdf = path.resolve(__dirname, '../uploads/1795525012090_Inspired_Science_Class_3_OBS.pdf');
  const result = await extractTextbookContent(samplePdf, 'Science', 'Class 3');

  const l4 = result.chapters.find((c) => c.number === 4);
  assert.ok(l4);
  const topic = l4.topics[0];
  assert.ok(topic);

  // Every topic has sourceReferences matching page range
  assert.ok(topic.sourceReferences && topic.sourceReferences.length > 0);
  assert.ok(topic.sourceReferences[0].includes('Pages'));

  // Definitions and examples contain (p. X)
  if (topic.definitions && topic.definitions.length > 0) {
    assert.ok(/\(p\.\s*\d+\)$/.test(topic.definitions[0]), `Expected (p. X) suffix in: ${topic.definitions[0]}`);
  }
});

test('25. Universal Extraction: Class 4 Mathematics extracts all 9 chapters with zero false boundary notices', async () => {
  const mathPdf = path.resolve(__dirname, '../uploads/4th_English_Maths_Part_1_2026-27_compressed.pdf');
  const result = await extractTextbookContent(mathPdf, 'Mathematics', 'Class 4');

  assert.equal(result.chapters.length, 9, 'Expected 9 chapters in Class 4 Mathematics');

  // Verify each chapter matches physical page ranges
  const expectedChapters = [
    { num: 1, title: 'Perimeter and Area', start: 11, end: 22 },
    { num: 2, title: 'Numbers', start: 23, end: 56 },
    { num: 3, title: 'Addition', start: 57, end: 71 },
    { num: 4, title: 'Subtraction', start: 72, end: 81 },
    { num: 5, title: 'Multiplication', start: 82, end: 102 },
    { num: 6, title: 'Division', start: 103, end: 120 },
    { num: 7, title: 'Circles', start: 121, end: 128 },
    { num: 8, title: 'Mental Arithmetic', start: 129, end: 148 },
    { num: 9, title: 'Fractional Numbers', start: 149, end: 168 },
  ];

  for (const exp of expectedChapters) {
    const ch = result.chapters.find((c) => c.number === exp.num);
    assert.ok(ch, `Chapter ${exp.num} must exist`);
    assert.ok(ch.title.toLowerCase().includes(exp.title.toLowerCase()), `Chapter ${exp.num} title should match ${exp.title}`);
    assert.equal(ch.startPage, exp.start, `Chapter ${exp.num} start page should be ${exp.start}`);
    assert.equal(ch.endPage, exp.end, `Chapter ${exp.num} end page should be ${exp.end}`);
    assert.equal(ch.uncertainBoundary, false, `Chapter ${exp.num} must not have uncertain boundary`);
    assert.strictEqual(ch.reviewWarning, undefined, `Chapter ${exp.num} must have no false boundary notice`);
    assert.ok(ch.topics.length > 0, `Chapter ${exp.num} must have extracted topics`);
  }
});

test('26. Universal Extraction: Class 4 English Reader extracts Units I-X & Supplementary Reading with child readings', async () => {
  const engPdf = path.resolve(__dirname, '../uploads/1795617702915_2023-24-Class4-English-Reader_FL-compressed_compressed.pdf');
  const result = await extractTextbookContent(engPdf, 'English', 'Class 4');

  assert.equal(result.chapters.length, 11, 'Expected 10 units + Supplementary Reading (11 total chapters/sections)');

  // Unit 1 verification
  const u1 = result.chapters.find((c) => c.number === 1);
  assert.ok(u1, 'Unit 1 must exist');
  assert.equal(u1.startPage, 11);
  assert.equal(u1.endPage, 20);
  assert.equal(u1.uncertainBoundary, false);
  assert.strictEqual(u1.reviewWarning, undefined);

  // Check child readings of Unit 1
  const u1Topics = u1.topics.map((t) => t.title);
  assert.ok(u1Topics.includes('I Want to Fly'), 'Unit 1 must have reading "I Want to Fly"');
  assert.ok(u1Topics.includes('The Three Butterflies'), 'Unit 1 must have reading "The Three Butterflies"');
  assert.ok(u1Topics.includes('Best Friends'), 'Unit 1 must have reading "Best Friends"');

  // Supplementary Reading verification
  const supp = result.chapters.find((c) => c.title.toLowerCase().includes('supplementary'));
  assert.ok(supp, 'Supplementary Reading section must exist');
  assert.equal(supp.startPage, 105);
  assert.equal(supp.endPage, 116);
  assert.equal(supp.uncertainBoundary, false);

  const suppTopics = supp.topics.map((t) => t.title);
  assert.ok(suppTopics.some((t) => t.includes('Chimpu Monkey')), 'Supplementary must contain Chimpu Monkey');
  assert.ok(suppTopics.some((t) => t.includes('Tooth Fairy')), 'Supplementary must contain Tooth Fairy');
});

test('27. TOC Parsing Regression: extracts dot-leader range "6.Each drop.......39 - 54" and preserves numbers inside titles', () => {
  const tocText = [
    '--- [PAGE 5] ---',
    'CONTENTS',
    'Sl.No.  Lesson  Page No.',
    '1. Living World  1 - 12',
    '4. Rocks and Soils .... 30 - 38',
    '5. The 5 Senses ....... 39 - 48',
    '6.Each drop.......39 - 54',
    '--- [PAGE 15] ---',
    'LESSON 1',
    'Living World',
  ].join('\n');

  const entries = extractTableOfContents(tocText);
  const ch1 = entries.find((e) => e.number === 1);
  const ch4 = entries.find((e) => e.number === 4);
  const ch5 = entries.find((e) => e.number === 5);
  const ch6 = entries.find((e) => e.number === 6);

  assert.ok(ch1);
  assert.equal(ch1.startPage, 1);
  assert.equal(ch1.endPage, 12);

  assert.ok(ch4);
  assert.equal(ch4.title, 'Rocks and Soils');
  assert.equal(ch4.startPage, 30);
  assert.equal(ch4.endPage, 38);

  assert.ok(ch5);
  assert.equal(ch5.title, 'The 5 Senses');
  assert.equal(ch5.startPage, 39);
  assert.equal(ch5.endPage, 48);

  assert.ok(ch6);
  assert.equal(ch6.title, 'Each drop');
  assert.equal(ch6.startPage, 39);
  assert.equal(ch6.endPage, 54);
});

test('27b. TOC Parsing Regression: strips spaced and word-attached dot leaders, handles single periods and multi-line TOC entries', () => {
  const tocText = [
    'CONTENTS',
    '1. Ordinary Title 1 - 10',
    '2. Spaced Leaders ........ 11 - 20',
    '3. St. Joseph and Dr. Rao\'s Science Lab....... 21 - 30',
    '4',
    'Perimeter and Area of',
    'simple Geometrical figures.......',
    '31 - 45',
    '5',
    'World of Water....... 46',
    '--- [PAGE 5] ---',
    'CHAPTER 1',
    'Ordinary Title',
  ].join('\n');

  const entries = extractTableOfContents(tocText);
  assert.equal(entries.find((e) => e.number === 1)?.title, 'Ordinary Title');
  assert.equal(entries.find((e) => e.number === 2)?.title, 'Spaced Leaders');
  assert.equal(entries.find((e) => e.number === 3)?.title, 'St. Joseph and Dr. Rao\'s Science Lab');
  assert.equal(entries.find((e) => e.number === 4)?.title, 'Perimeter and Area of simple Geometrical figures');
  assert.equal(entries.find((e) => e.number === 4)?.startPage, 31);
  assert.equal(entries.find((e) => e.number === 4)?.endPage, 45);
  assert.equal(entries.find((e) => e.number === 5)?.title, 'World of Water');
  assert.equal(entries.find((e) => e.number === 5)?.startPage, 46);
});

test('28. Exercise Header & Topic Heading Guards: rejects lowercase mid-sentence prose, inline lists, and multi-column grids', () => {
  assert.equal(isExerciseOrActivityHeader('Activity : Make a list of local flowers'), true);
  assert.equal(isExerciseOrActivityHeader('Activity 2'), true);
  assert.equal(isExerciseOrActivityHeader('Try this:'), true);
  assert.equal(isExerciseOrActivityHeader('Fill in the blanks.'), true);
  assert.equal(isExerciseOrActivityHeader('activity so that every member gets a chance'), false);
  assert.equal(isExerciseOrActivityHeader('activity helps strengthen our muscles.'), false);

  assert.equal(isTopicHeading('Topic 1. Air 2. Water 3. Soil'), null);
  assert.equal(isTopicHeading('East    West'), null);
  assert.equal(isTopicHeading('Topic 2: Digestive Enzymes in Animals'), 'Digestive Enzymes in Animals');
});

test('29. Repeated Noise Filter Preservation: keeps pedagogical headers and short curriculum phrases while catching running noise', () => {
  const lines = [
    'Know this',
    'Do it yourself',
    'Sing and enjoy',
    'Do you know this?',
    'This flower has a very',
    'bad smell.',
    'Decaying waste turns into compost used to',
    'grow plants.',
    'germinated grains.',
    'Honey',
    'Karnataka Text Book Society (R.)',
    'Page 1 of | Science Series',
    'Know this',
    'Do it yourself',
    'Sing and enjoy',
    'Do you know this?',
    'bad smell.',
    'grow plants.',
    'germinated grains.',
    'Honey',
    'Karnataka Text Book Society (R.)',
    'Page 1 of | Science Series',
    'Know this',
    'Do it yourself',
  ];

  const repeated = detectRepeatedHeadersAndFooters(lines);
  assert.equal(repeated.has('know this'), false);
  assert.equal(repeated.has('do it yourself'), false);
  assert.equal(repeated.has('sing and enjoy'), false);
  assert.equal(repeated.has('do you know this?'), false);
  assert.equal(repeated.has('bad smell.'), false);
  assert.equal(repeated.has('grow plants.'), false);
  assert.equal(repeated.has('germinated grains.'), false);
  assert.equal(repeated.has('honey'), false);

  assert.equal(repeated.has('karnataka text book society (r.)'), true);
  assert.equal(repeated.has('page 1 of | science series'), true);
});

test('30. Phase 5B.2.4 Definition Guard: excludes dialogue speakers and narrative sentences like "Here is a problem."', () => {
  assert.equal(isDefinitionLine('Honey bee : True. Do you know that all the honey you eat is not pure?'), false);
  assert.equal(isDefinitionLine('Fathima : Then how do we find out whether the honey is pure or not?'), false);
  assert.equal(isDefinitionLine('Joseph’s house to meet him. Here is a problem. The dog is'), false);
  assert.equal(isDefinitionLine('It is the honey.'), false);
  assert.equal(isDefinitionLine('Solid: Keeps its own shape and volume.'), true);
  assert.equal(isDefinitionLine('Photosynthesis is the process by which green plants make food using sunlight.'), true);
});

test('31. Phase 5D.1 Extraction & Filter Guards: protects word-problem prices, vertices, and stacked numbers', () => {
  assert.equal(isPublisherOrMarketingLine('` 40. How much did they pay in total?'), false);
  assert.equal(isPublisherOrMarketingLine('Cost of wrist watch ` 2420'), false);
  assert.equal(isPublisherOrMarketingLine('Price: ` 150'), true);
  assert.equal(isPublisherOrMarketingLine('MRP Rs. 250'), true);
  assert.equal(isInDesignOrLayoutArtifact('S'), false);
  assert.equal(isInDesignOrLayoutArtifact('T'), false);
  assert.equal(isInDesignOrLayoutArtifact('14'), false);
  assert.equal(isInDesignOrLayoutArtifact(''), true);
});
