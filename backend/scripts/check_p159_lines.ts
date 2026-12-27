import { parsePdfToPages } from '../src/services/pdfService';
import path from 'path';

async function checkP159_160() {
  const p = path.resolve('uploads/1795621580940_4th_English_Maths_Part_1_2026-27_compressed.pdf');
  const res = await parsePdfToPages(p);
  const p159 = res.pages.find(x => x.pageNumber === 159);
  const p160 = res.pages.find(x => x.pageNumber === 160);
  console.log('P159 lines:\n', p159?.lines);
  console.log('P160 lines:\n', p160?.lines);
}
checkP159_160().catch(console.error);
