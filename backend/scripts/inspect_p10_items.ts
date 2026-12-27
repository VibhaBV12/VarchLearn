import pdfParse from 'pdf-parse';
import fs from 'fs';
import path from 'path';

async function inspectP10Items() {
  const p = path.resolve('uploads/1795621580940_4th_English_Maths_Part_1_2026-27_compressed.pdf');
  const buf = fs.readFileSync(p);
  let p10Items: any[] = [];
  await pdfParse(buf, {
    pagerender: (pageData: any) => {
      if (pageData.pageIndex === 9) { // page 10
        return pageData.getTextContent().then((tc: any) => {
          p10Items = tc.items.map((it: any) => ({
            str: it.str,
            x: Math.round(it.transform[4]),
            y: Math.round(it.transform[5]),
          }));
          return '';
        });
      }
      return Promise.resolve('');
    }
  });

  p10Items.sort((a, b) => {
    if (Math.abs(b.y - a.y) > 3) return b.y - a.y;
    return a.x - b.x;
  });

  console.log('Page 10 raw items:');
  p10Items.forEach(it => console.log(`[y=${it.y}, x=${it.x}]: "${it.str}"`));
}
inspectP10Items().catch(console.error);
