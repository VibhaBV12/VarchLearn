import fs from 'fs';
import { extractTableOfContents } from '../src/services/pdfService';

const snap = JSON.parse(fs.readFileSync('backups/maths_evs_snapshot_pre_phase5d2_2026-11-28T05-00-52-498Z.json', 'utf8'));
const oldRaw = snap.data.maths.extractedRawText;
const entries = extractTableOfContents(oldRaw);
console.log('TOC entries from old raw text:', entries.length);
entries.forEach(e => console.log(`Ch ${e.number}: "${e.title}" (Pages ${e.startPage}-${e.endPage})`));
