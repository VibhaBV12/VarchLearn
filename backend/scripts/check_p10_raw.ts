import { parsePdfToPages } from '../src/services/pdfService';
import path from 'path';

async function checkP10Raw() {
  const p = path.resolve('uploads/1795621580940_4th_English_Maths_Part_1_2026-27_compressed.pdf');
  const res = await parsePdfToPages(p);
  const p10Idx = res.rawText.indexOf('--- [PAGE 10] ---');
  const p11Idx = res.rawText.indexOf('--- [PAGE 11] ---');
  console.log('--- RAW TEXT P10-P11 ---');
  console.log(res.rawText.slice(p10Idx, p11Idx));
}
checkP10Raw().catch(console.error);
