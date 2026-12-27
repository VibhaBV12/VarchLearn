import { extractTextbookContent } from '../src/services/pdfService';
import path from 'path';

async function main() {
  console.log('--- TESTING CLASS 4 MATHEMATICS ---');
  const mathPath = path.resolve(__dirname, '../uploads/4th_English_Maths_Part_1_2026-27_compressed.pdf');
  const mathRes = await extractTextbookContent(mathPath, 'Mathematics', 'Class 4');
  console.log(`Page count: ${mathRes.pageCount}, Chapters: ${mathRes.chapters.length}`);
  mathRes.chapters.forEach((c) => {
    console.log(`  Ch ${c.number}: "${c.title}" (pp. ${c.startPage}-${c.endPage}) | uncertainBoundary=${c.uncertainBoundary} | warning=${c.reviewWarning || 'none'} | topics=${c.topics.length}`);
    if (c.topics.length > 0) {
      console.log(`     First topic: "${c.topics[0].title}" (pp. ${c.topics[0].startPage}-${c.topics[0].endPage})`);
    }
  });

  console.log('\n--- TESTING CLASS 4 ENGLISH READER ---');
  const engPath = path.resolve(__dirname, '../uploads/1795617702915_2023-24-Class4-English-Reader_FL-compressed_compressed.pdf');
  const engRes = await extractTextbookContent(engPath, 'English', 'Class 4');
  console.log(`Page count: ${engRes.pageCount}, Chapters/Units: ${engRes.chapters.length}`);
  engRes.chapters.forEach((c) => {
    console.log(`  Unit ${c.number}: "${c.title}" (pp. ${c.startPage}-${c.endPage}) | uncertainBoundary=${c.uncertainBoundary} | warning=${c.reviewWarning || 'none'} | topics=${c.topics.length}`);
    c.topics.forEach((t) => {
      console.log(`     - Topic: "${t.title}" (pp. ${t.startPage}-${t.endPage})`);
    });
  });
}

main().catch(console.error);
