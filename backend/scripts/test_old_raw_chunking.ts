import { TextbookChunkingService } from '../src/services/rag/chunking.service';
import fs from 'fs';

const snap = JSON.parse(fs.readFileSync('backups/maths_evs_snapshot_pre_phase5d2_2026-11-28T05-00-52-498Z.json', 'utf8'));
const res = TextbookChunkingService.chunkTextbook({
  id: snap.data.maths.id,
  className: snap.data.maths.className,
  subject: snap.data.maths.subject,
  pageCount: snap.data.maths.pageCount,
  extractedRawText: snap.data.maths.extractedRawText,
  chapters: snap.data.maths.chapters
});

console.log('Comparing chunk count by chapter:');
for (let ch = 1; ch <= 9; ch++) {
  const oldC = snap.data.maths.chunks.filter((x: any) => x.chapterNumber === ch).length;
  const newC = res.chunks.filter((x: any) => x.chapterNumber === ch).length;
  console.log(`Ch ${ch} -> Old: ${oldC}, Re-chunked Old Text: ${newC}`);
}
