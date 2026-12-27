import fs from 'fs';
import path from 'path';
import { extractTextbookContent } from './src/services/pdfService';

async function testSecondPdf() {
  const filePath = path.resolve(__dirname, 'uploads/1795525505697_Compressed_S_DOC-20261121-WA0003.pdf');
  const result = await extractTextbookContent(filePath, 'Environmental Studies');
  console.log('File:', filePath);
  console.log('Page count:', result.pageCount);
  console.log('Chapters found:', result.chapters.length);
  result.chapters.forEach((c, i) => {
    console.log(`\n=== Chapter ${i + 1} (num: ${c.number}): "${c.title}" ===`);
    console.log(`Topics count: ${c.topics.length}`);
    c.topics.forEach((t, ti) => {
      console.log(`  [Topic ${ti + 1}] "${t.title}"`);
      console.log(`    Subtopics:`, t.subtopics);
      console.log(`    Concepts:`, t.extractedConcepts?.length || 0);
      console.log(`    Definitions:`, t.definitions?.length || 0);
      console.log(`    Examples:`, t.examples?.length || 0);
      console.log(`    Activities:`, t.activities?.length || 0);
      console.log(`    Diagrams:`, t.extractedDiagrams);
      console.log(`    Questions:`, t.questions?.length || 0);
    });
  });
}

testSecondPdf().catch(console.error);
