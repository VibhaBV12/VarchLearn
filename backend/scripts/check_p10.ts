import { parsePdfToPages } from '../src/services/pdfService';
import path from 'path';

async function checkP10() {
  const p = path.resolve('uploads/1795621580940_4th_English_Maths_Part_1_2026-27_compressed.pdf');
  const res = await parsePdfToPages(p);
  const p10 = res.pages.find(x => x.pageNumber === 10);
  console.log('Page 10 lines:');
  console.log(p10 ? p10.lines : 'null');
}
checkP10().catch(console.error);
