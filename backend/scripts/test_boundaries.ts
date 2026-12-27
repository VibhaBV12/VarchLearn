import { parsePdfToPages } from '../src/services/pdfService';
import { detectLessonBoundaries } from '../src/services/pdfService';
import path from 'path';

async function testBoundaries() {
  const p = path.resolve('uploads/1795621580940_4th_English_Maths_Part_1_2026-27_compressed.pdf');
  const res = await parsePdfToPages(p);
  const b = detectLessonBoundaries(res.pages, 'Mathematics', 'Class 4');
  console.log('Detected boundaries count:', b.length);
  for (const item of b) {
    console.log(`Ch ${item.number}: "${item.title}" (Pages ${item.startPage}-${item.endPage})`);
  }
}
testBoundaries().catch(console.error);
