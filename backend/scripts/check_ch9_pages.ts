import { parsePdfToPages } from '../src/services/pdfService';
import path from 'path';

async function checkCh9Pages() {
  const p = path.resolve('uploads/1795621580940_4th_English_Maths_Part_1_2026-27_compressed.pdf');
  const res = await parsePdfToPages(p);
  const p149 = res.pages.find(x => x.pageNumber === 149);
  console.log('Page 149 text snippet:\n', p149?.text.slice(0, 300));
  const p157 = res.pages.find(x => x.pageNumber === 157);
  console.log('Page 157 text snippet:\n', p157?.text.slice(0, 300));
  const p162 = res.pages.find(x => x.pageNumber === 162);
  console.log('Page 162 text snippet:\n', p162?.text.slice(0, 300));
  const p167 = res.pages.find(x => x.pageNumber === 167);
  console.log('Page 167 text snippet:\n', p167?.text.slice(0, 300));
}
checkCh9Pages().catch(console.error);
