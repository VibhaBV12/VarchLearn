import fs from 'fs';
import { extractTableOfContents } from '../src/services/pdfService';

const snap = JSON.parse(fs.readFileSync('backups/maths_evs_snapshot_pre_phase5d2_2026-11-28T05-00-52-498Z.json', 'utf8'));
const evsRaw = snap.data.evs.extractedRawText;
const entries = extractTableOfContents(evsRaw);
console.log('EVS TOC entries count:', entries.length);
entries.forEach(e => console.log(`Ch ${e.number}: "${e.title}" (Pages ${e.startPage}-${e.endPage})`));
