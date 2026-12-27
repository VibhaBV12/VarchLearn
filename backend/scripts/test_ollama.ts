import { generateEmbeddingsBatch } from '../src/services/rag/embedding.service';

async function testOllama() {
  const res = await generateEmbeddingsBatch(['search_document: test mathematics text'], { batchSize: 1 });
  console.log('Ollama embedding vector length:', res[0].length);
}
testOllama().catch(console.error);
