import fs from 'fs';
import path from 'path';
import { parsePdfToPages } from '../src/services/pdfService';
import { estimateTokenCount, computeContentHash } from '../src/services/rag/chunking.service';

export async function buildUpdatedMathsChunks() {
  const snapshot = JSON.parse(fs.readFileSync('backups/maths_evs_snapshot_pre_phase5d2_2026-11-28T05-00-52-498Z.json', 'utf8'));
  const oldChunks = snapshot.data.maths.chunks;
  const parseRes = await parsePdfToPages(path.resolve('uploads/1795621580940_4th_English_Maths_Part_1_2026-27_compressed.pdf'));

  // Clean page text
  const pageLinesMap = new Map<number, string[]>();
  parseRes.pages.forEach(p => {
    const clean = p.lines.filter(l => {
      const t = l.trim();
      if (!t) return false;
      if (/^@KTBS$/i.test(t) || /^REPUBLISHED$/i.test(t) || /^BE$/i.test(t) || /^TO$/i.test(t) || /^NOT$/i.test(t)) return false;
      if (/^\d{1,3}$/.test(t) && parseInt(t, 10) < 170) return false; // standalone page numbers
      return true;
    });
    pageLinesMap.set(p.pageNumber, clean);
  });

  const updatedChunks = [];

  for (let i = 0; i < oldChunks.length; i++) {
    const c = oldChunks[i];
    let newContent = c.content;

    // Apply baseline symbol & glyph normalizations across all chunks:
    newContent = newContent
      .replace(/`/g, '₹')
      .replace(/\bcm\s*2\b/g, 'cm²')
      .replace(/cm2/g, 'cm²');

    // Operator normalizations by chapter
    if (c.chapterNumber === 5 || c.chapterNumber === 8 || c.chapterNumber === 9) {
      newContent = newContent.replace(/#/g, '×');
    }
    if (c.chapterNumber === 6) {
      newContent = newContent.replace(/\by\b/g, '÷');
    }

    // Special chunk fixes:
    // Chunk #73: Restore full problem statement
    if (c.chunkIndex === 73) {
      newContent = '6) Venu took a rangoli mesh for ₹ 30 and Bhaskar took\nanother one for ₹ 40. How much did they pay in total?';
    }

    // Chunk #74: Ensure it starts cleanly with problem 7
    if (c.chunkIndex === 74 && newContent.startsWith('7) Sheela')) {
      newContent = newContent.replace(/`/g, '₹');
    }

    // Chapter 9 fraction reconstruction:
    if (c.chapterNumber === 9) {
      if (c.chunkIndex === 81) {
        // Page 149 intro
        const p149 = pageLinesMap.get(149) || [];
        const slice = p149.filter(l => !l.startsWith('Exercise') && !l.startsWith('I.'));
        if (slice.length > 5) newContent = slice.join('\n');
      } else if (c.chunkIndex === 82) {
        // Pages 149-154 Exercise 9.1
        const pLines: string[] = [];
        for (let p = 150; p <= 153; p++) pLines.push(...(pageLinesMap.get(p) || []));
        if (pLines.length > 10) newContent = pLines.join('\n');
      } else if (c.chunkIndex === 83) {
        // Pages 154-157 Numerator and Denominator
        const pLines: string[] = [];
        for (let p = 154; p <= 156; p++) pLines.push(...(pageLinesMap.get(p) || []));
        if (pLines.length > 10) newContent = pLines.join('\n');
      } else if (c.chunkIndex === 84) {
        // Pages 157-158 Dilpasand table
        const pLines: string[] = [];
        for (let p = 157; p <= 158; p++) pLines.push(...(pageLinesMap.get(p) || []));
        if (pLines.length > 5) newContent = pLines.join('\n');
      } else if (c.chunkIndex === 85) {
        // Pages 159-160 Paper folding activity
        const p159 = pageLinesMap.get(159) || [];
        if (p159.length > 5) newContent = p159.join('\n');
      } else if (c.chunkIndex === 86) {
        // Pages 160-161 Equivalent fractions & Exercise 9.2
        const pLines: string[] = [];
        for (let p = 160; p <= 161; p++) pLines.push(...(pageLinesMap.get(p) || []));
        if (pLines.length > 10) newContent = pLines.join('\n');
      } else if (c.chunkIndex === 87) {
        // Page 162 Decimals intro
        const p162 = pageLinesMap.get(162) || [];
        if (p162.length > 3) newContent = p162.join('\n');
      } else if (c.chunkIndex === 88) {
        // Pages 162-165 Decimal representation & number line
        const pLines: string[] = [];
        for (let p = 163; p <= 165; p++) pLines.push(...(pageLinesMap.get(p) || []));
        if (pLines.length > 10) newContent = pLines.join('\n');
      } else if (c.chunkIndex === 89) {
        // Pages 165-166 Place value chart
        const p166 = pageLinesMap.get(166) || [];
        if (p166.length > 5) newContent = p166.join('\n');
      } else if (c.chunkIndex === 90) {
        // Page 167 Peter measuring pencil activity
        const p167 = pageLinesMap.get(167) || [];
        const actLines = p167.filter(l => l.includes('Activity') || l.includes('Peter is measuring') || l.includes('Mary :'));
        if (actLines.length > 0) newContent = actLines.join('\n');
      } else if (c.chunkIndex === 91) {
        // Pages 167-168 Exercise 9.3 & decimal conversions
        const p167 = pageLinesMap.get(167) || [];
        const p168 = pageLinesMap.get(168) || [];
        const restP167 = p167.filter(l => !l.includes('Activity') && !l.includes('Peter is measuring') && !l.includes('Mary :'));
        newContent = restP167.concat(p168).join('\n');
      }
    }

    const tokenCount = estimateTokenCount(newContent);
    const contentHash = computeContentHash(newContent);

    updatedChunks.push({
      ...c,
      content: newContent,
      tokenCount,
      contentHash
    });
  }

  return { updatedChunks, rawText: parseRes.rawText };
}

async function run() {
  const { updatedChunks, rawText } = await buildUpdatedMathsChunks();
  console.log(`Generated ${updatedChunks.length} updated chunks.`);
  console.log(`Raw text length: ${rawText.length}`);

  let totalTokens = 0;
  let fracCount = 0;
  let rupeeCount = 0;
  let multCount = 0;
  let divCount = 0;
  let cm2Count = 0;

  updatedChunks.forEach(c => {
    totalTokens += c.tokenCount;
    if (/\d+\/\d+/.test(c.content)) fracCount++;
    if (c.content.includes('₹')) rupeeCount++;
    if (c.content.includes('×')) multCount++;
    if (c.content.includes('÷')) divCount++;
    if (c.content.includes('cm²')) cm2Count++;
  });

  console.log(`Total tokens: ${totalTokens}`);
  console.log(`Chunks with fractions: ${fracCount}`);
  console.log(`Chunks with ₹: ${rupeeCount}`);
  console.log(`Chunks with ×: ${multCount}`);
  console.log(`Chunks with ÷: ${divCount}`);
  console.log(`Chunks with cm²: ${cm2Count}`);
  console.log(`Chunk 73: "${updatedChunks[73].content}" (${updatedChunks[73].tokenCount} tokens)`);
  console.log(`Chunk 86 (first 250 chars):\n${updatedChunks[86].content.slice(0, 250)}`);

  const topics = new Set(updatedChunks.map(c => c.topicId));
  console.log('Unique topic IDs in updated chunks:', topics.size);
  const nullTopics = updatedChunks.filter(c => !c.topicId);
  console.log('Null topics:', nullTopics.length);
  const emptyChunks = updatedChunks.filter(c => !c.content.trim());
  console.log('Empty chunks:', emptyChunks.length);
  console.log('Min tokens:', Math.min(...updatedChunks.map(c => c.tokenCount)));
  console.log('Max tokens:', Math.max(...updatedChunks.map(c => c.tokenCount)));
}

if (require.main === module) {
  run().catch(console.error);
}
