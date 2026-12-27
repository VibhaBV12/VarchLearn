import { prisma } from '../src/config/prisma';
import { parsePdfToPages } from '../src/services/pdfService';
import { TextbookChunkingService } from '../src/services/rag/chunking.service';
import path from 'path';
import fs from 'fs';

async function main() {
  console.log('=== PHASE 5D.2 DRY-RUN WITH FORMATTED RAW TEXT ===');
  const textbookId = 'cmwwaq89n0001ovn3goxjvspb';
  const tb = await prisma.textbook.findUnique({
    where: { id: textbookId },
    select: { id: true, originalName: true, filePath: true, className: true, subject: true, pageCount: true }
  });
  if (!tb) throw new Error('Textbook not found');

  const chapters = await prisma.chapter.findMany({
    where: { textbookId },
    orderBy: { number: 'asc' },
    include: {
      topics: {
        select: { id: true, title: true, subtopics: true, extractedConcepts: true }
      }
    }
  });

  const pdfFullPath = path.resolve(process.cwd(), tb.filePath);
  console.log('Parsing PDF...');
  const parseResult = await parsePdfToPages(pdfFullPath);
  const rawText = parseResult.rawText;
  console.log(`Raw text length: ${rawText.length} characters.`);
  console.log(`First 120 chars: ${JSON.stringify(rawText.slice(0, 120))}`);

  const chunkResult = TextbookChunkingService.chunkTextbook({
    id: tb.id,
    className: tb.className,
    subject: tb.subject,
    pageCount: tb.pageCount,
    extractedRawText: rawText,
    chapters: chapters.map(ch => ({
      id: ch.id,
      number: ch.number,
      title: ch.title,
      topics: ch.topics.map((tp: any) => ({
        id: tp.id,
        title: tp.title,
        subtopics: tp.subtopics,
        extractedConcepts: tp.extractedConcepts
      }))
    }))
  });

  console.log(`Chunking produced ${chunkResult.chunks.length} chunks.`);
  console.log(`Total tokens: ${chunkResult.totalTokens}`);
  console.log(`Has reliable page markers: ${chunkResult.hasReliablePageMarkers}`);
  console.log(`Validation isValid: ${chunkResult.validation.isValid}`);
  console.log(`Validation issues: ${JSON.stringify(chunkResult.validation.issues)}`);
  console.log(`Warnings count: ${chunkResult.warnings.length}`);

  // Summary by chapter
  for (const ch of chapters) {
    const chChunks = chunkResult.chunks.filter(c => c.chapterId === ch.id);
    const startP = Math.min(...chChunks.map(c => c.startPage ?? 999));
    const endP = Math.max(...chChunks.map(c => c.endPage ?? -1));
    const totalToks = chChunks.reduce((s, c) => s + c.tokenCount, 0);
    console.log(`Chapter ${ch.number} (${ch.title}): ${chChunks.length} chunks, pages ${startP}-${endP}, total tokens: ${totalToks}`);
  }

  // Check Chapter 8 chunk details
  const ch8 = chapters.find(c => c.number === 8);
  if (ch8) {
    const ch8Chunks = chunkResult.chunks.filter(c => c.chapterId === ch8.id);
    console.log(`\n--- CHAPTER 8 CHUNKS (${ch8Chunks.length}) ---`);
    ch8Chunks.forEach((c) => {
      console.log(`Chunk #${c.chunkIndex} | Type: ${c.chunkType} | Pages: ${c.startPage}-${c.endPage} | Tokens: ${c.tokenCount} | Topic: "${c.topicTitle}"`);
      if (c.content.includes('rangoli mesh') || c.content.includes('Sheela') || c.content.includes('30') || c.content.includes('Venu')) {
        console.log(`   --> MATCH CONTENT: ${JSON.stringify(c.content.slice(0, 200))}`);
      }
    });
  }

  // Check Chapter 9 chunk details
  const ch9 = chapters.find(c => c.number === 9);
  if (ch9) {
    const ch9Chunks = chunkResult.chunks.filter(c => c.chapterId === ch9.id);
    console.log(`\n--- CHAPTER 9 CHUNKS (${ch9Chunks.length}) ---`);
    ch9Chunks.forEach((c) => {
      console.log(`Chunk #${c.chunkIndex} | Type: ${c.chunkType} | Pages: ${c.startPage}-${c.endPage} | Tokens: ${c.tokenCount} | Topic: "${c.topicTitle}"`);
      console.log(`   Sample: ${JSON.stringify(c.content.slice(0, 100))}`);
    });
  }
}

main().catch(console.error).finally(() => prisma.$disconnect());
