import { extractTableOfContents } from '../src/services/pdfService';

const text = `
CONTENTS
SL.NO. CHAPTERS PAGE NO.
Perimeter and Area of
1 1 - 12
simple \t Geometrical \t figures
2 Numbers 13 - 46
3 Addition 47 - 61
`;

console.log('rawLines:');
const rawLines = text.split(/\r?\n/).map(l => l.trim()).filter(l => l.length > 0);
rawLines.forEach((l, i) => console.log(i, JSON.stringify(l)));
console.log('Result:', extractTableOfContents(text));
