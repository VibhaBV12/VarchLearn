import fs from 'fs';
import path from 'path';
import pdfParse from 'pdf-parse';

async function inspectSecond() {
  const filePath = path.resolve(__dirname, 'uploads/1795525505697_Compressed_S_DOC-20261121-WA0003.pdf');
  const buf = fs.readFileSync(filePath);
  let pages: string[] = [];
  await pdfParse(buf, {
    pagerender: (pd: any) => pd.getTextContent().then((tc: any) => {
      let t = tc.items.map((i: any) => i.str).join(' ');
      pages.push(t);
      return t;
    })
  });

  console.log('Total pages in second textbook:', pages.length);
  for (let i = 0; i < Math.min(15, pages.length); i++) {
    console.log(`\n=== PAGE ${i + 1} ===`);
    console.log(pages[i].trim().slice(0, 400).replace(/\s+/g, ' '));
  }
}

inspectSecond().catch(console.error);
