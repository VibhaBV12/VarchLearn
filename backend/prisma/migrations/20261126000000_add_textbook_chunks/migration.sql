-- VarchLearn Phase 2: TextbookChunk Table & Hybrid RAG Indexes
-- Prepared migration (NOT YET APPLIED). Preserves all existing tables and data.

-- Ensure pgvector extension is enabled (no-op if already installed)
CREATE EXTENSION IF NOT EXISTS vector;

-- CreateTable
CREATE TABLE "TextbookChunk" (
    "id" TEXT NOT NULL,
    "textbookId" TEXT NOT NULL,
    "chapterId" TEXT,
    "topicId" TEXT,
    "chapterNumber" INTEGER,
    "chapterTitle" TEXT,
    "topicTitle" TEXT,
    "chunkType" TEXT NOT NULL DEFAULT 'prose',
    "startPage" INTEGER,
    "endPage" INTEGER,
    "chunkIndex" INTEGER NOT NULL,
    "content" TEXT NOT NULL,
    "contentHash" TEXT NOT NULL,
    "tokenCount" INTEGER NOT NULL,
    "embedding" vector(768),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TextbookChunk_pkey" PRIMARY KEY ("id")
);

-- CreateIndex (Relational & uniqueness)
CREATE UNIQUE INDEX "TextbookChunk_textbookId_chunkIndex_key" ON "TextbookChunk"("textbookId", "chunkIndex");
CREATE INDEX "TextbookChunk_textbookId_chapterId_idx" ON "TextbookChunk"("textbookId", "chapterId");
CREATE INDEX "TextbookChunk_textbookId_topicTitle_idx" ON "TextbookChunk"("textbookId", "topicTitle");

-- CreateIndex (Hybrid RAG: pgvector cosine HNSW + expression-based PostgreSQL FTS GIN)
CREATE INDEX "TextbookChunk_embedding_hnsw_idx"
    ON "TextbookChunk" USING hnsw ("embedding" vector_cosine_ops)
    WITH (m = 16, ef_construction = 64);

CREATE INDEX "TextbookChunk_fts_gin_idx"
    ON "TextbookChunk" USING gin (
        to_tsvector(
            'english',
            coalesce("chapterTitle", '') || ' ' || coalesce("topicTitle", '') || ' ' || "content"
        )
    );

-- AddForeignKey
ALTER TABLE "TextbookChunk"
    ADD CONSTRAINT "TextbookChunk_textbookId_fkey"
    FOREIGN KEY ("textbookId") REFERENCES "Textbook"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "TextbookChunk"
    ADD CONSTRAINT "TextbookChunk_chapterId_fkey"
    FOREIGN KEY ("chapterId") REFERENCES "Chapter"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "TextbookChunk"
    ADD CONSTRAINT "TextbookChunk_topicId_fkey"
    FOREIGN KEY ("topicId") REFERENCES "Topic"("id") ON DELETE SET NULL ON UPDATE CASCADE;
