import { parsePdfToPages, extractTableOfContents } from '../src/services/pdfService';
import path from 'path';

async function testNewToc() {
  const p = path.resolve('uploads/1795621580940_4th_English_Maths_Part_1_2026-27_compressed.pdf');
  const res = await parsePdfToPages(p);
  const entries = extractTableOfContents(res.rawText);
  console.log('TOC entries from NEW raw text:', entries.length);
  entries.forEach(e => console.log(`Ch ${e.number}: "${e.title}" (Pages ${e.startPage}-${e.endPage})`));
}
testNewToc().catch(console.error);
