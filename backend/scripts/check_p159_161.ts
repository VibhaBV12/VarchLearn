import { parsePdfToPages } from '../src/services/pdfService';
import path from 'path';

async function checkP159_161() {
  const p = path.resolve('uploads/1795621580940_4th_English_Maths_Part_1_2026-27_compressed.pdf');
  const res = await parsePdfToPages(p);
  const p159 = res.pages.find(x => x.pageNumber === 159);
  const p160 = res.pages.find(x => x.pageNumber === 160);
  const p161 = res.pages.find(x => x.pageNumber === 161);
  console.log('--- Page 159 ---\n', p159?.text);
  console.log('--- Page 160 ---\n', p160?.text);
  console.log('--- Page 161 ---\n', p161?.text);
}
checkP159_161().catch(console.error);
