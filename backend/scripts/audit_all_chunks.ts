import { TextbookChunkingService } from '../src/services/rag/chunking.service';
import { parsePdfToPages } from '../src/services/pdfService';
import { prisma } from '../src/config/prisma';
import path from 'path';

async function auditAllChunks() {
  const textbookId = 'cmwwaq89n0001ovn3goxjvspb';
  const tb = await prisma.textbook.findUnique({
    where: { id: textbookId },
    include: {
      chapters: {
        orderBy: { number: 'asc' },
        include: { topics: true }
      }
    }
  });
  if (!tb) throw new Error('Not found');
  const p = path.resolve(tb.filePath);
  const parseRes = await parsePdfToPages(p);
  const chunkRes = TextbookChunkingService.chunkTextbook({
    id: tb.id,
    className: tb.className,
    subject: tb.subject,
    pageCount: tb.pageCount,
    extractedRawText: parseRes.rawText,
    chapters: tb.chapters
  });

  console.log('Total chunks:', chunkRes.chunks.length);
  const topicsUsed = new Set<string>();
  const nullTopics: number[] = [];
  chunkRes.chunks.forEach(c => {
    if (c.topicTitle) topicsUsed.add(c.topicTitle);
    else nullTopics.push(c.chunkIndex);
  });
  console.log('Unique topic titles used:', topicsUsed.size);
  console.log('Null topics chunks:', nullTopics);

  // Group by chapter
  for (const ch of tb.chapters) {
    const chChunks = chunkRes.chunks.filter(c => c.chapterId === ch.id);
    const chTopics = new Set(chChunks.map(c => c.topicTitle).filter(Boolean));
    console.log(`Ch ${ch.number} (${ch.title}): ${chChunks.length} chunks, topics: ${chTopics.size}/${ch.topics.length}`);
    chChunks.forEach(c => {
      console.log(`   [Chunk ${c.chunkIndex}] Pages ${c.startPage}-${c.endPage} | Type: ${c.chunkType} | Tokens: ${c.tokenCount} | Topic: "${c.topicTitle}"`);
    });
  }
}

auditAllChunks().catch(console.error).finally(() => {
  prisma.$disconnect();
});
