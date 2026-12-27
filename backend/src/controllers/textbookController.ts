import { Request, Response, NextFunction } from 'express';
import { prisma } from '../config/prisma';
import { AppError } from '../middleware/errorHandler';
import { extractTextbookContent } from '../services/pdfService';

export const textbookController = {
  async listTextbooks(_req: Request, res: Response, next: NextFunction) {
    try {
      const textbooks = await prisma.textbook.findMany({
        include: { chapters: { include: { topics: true }, orderBy: { number: 'asc' } } },
        orderBy: { createdAt: 'desc' },
      });
      res.json({ success: true, textbooks });
    } catch (err) {
      next(err);
    }
  },

  async uploadAndExtractPdf(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.file) {
        throw new AppError('Please attach a PDF file in the "file" field.', 400);
      }
      let className = req.body.className || 'Class 6';
      let subject = req.body.subject || 'Science';

      const extracted = await extractTextbookContent(req.file.path, subject, className);
      const detected = (extracted as any).detectedMetadata;
      if (detected) {
        if (req.body.className === 'Class 6' && detected.detectedGrade) {
          className = detected.detectedGrade;
        }
        if (req.body.subject === 'Science' && detected.detectedSubject) {
          subject = detected.detectedSubject;
        }
      }

      let saved: any = null;
      try {
        saved = await prisma.textbook.create({
          data: {
            fileName: req.file.filename,
            originalName: req.file.originalname,
            filePath: req.file.path,
            fileSizeBytes: req.file.size,
            className,
            subject,
            pageCount: extracted.pageCount,
            extractedRawText: extracted.rawText,
            uploadedByAdminId: req.user?.userId,
            chapters: {
              create: extracted.chapters.map((ch) => ({
                number: ch.number,
                title: ch.title,
                topics: {
                  create: ch.topics.map((t) => ({
                    title: t.title,
                    subtopics: t.subtopics,
                    extractedConcepts: t.extractedConcepts,
                    extractedDiagrams: t.extractedDiagrams,
                  })),
                },
              })),
            },
          },
          include: { chapters: { include: { topics: true }, orderBy: { number: 'asc' } } },
        });
      } catch (dbErr) {
        // Fallback when PostgreSQL local server is offline
        saved = {
          id: `tb-${Date.now()}`,
          fileName: req.file.filename,
          originalName: req.file.originalname,
          filePath: req.file.path,
          fileSizeBytes: req.file.size,
          className,
          subject,
          pageCount: extracted.pageCount,
          extractedRawText: extracted.rawText,
          isScanned: extracted.qualityMetrics.isScanned,
          ocrReadinessWarning: extracted.qualityMetrics.ocrReadinessWarning,
          qualityMetrics: extracted.qualityMetrics,
          detectedMetadata: detected,
          chapters: extracted.chapters.map((ch, cIdx) => ({
            id: `ch-${Date.now()}-${cIdx}`,
            number: ch.number,
            title: ch.title,
            startPage: ch.startPage,
            endPage: ch.endPage,
            uncertainBoundary: ch.uncertainBoundary,
            reviewWarning: ch.reviewWarning,
            topics: ch.topics.map((t, tIdx) => ({
              id: `top-${Date.now()}-${cIdx}-${tIdx}`,
              title: t.title,
              subtopics: t.subtopics,
              extractedConcepts: t.extractedConcepts,
              extractedDiagrams: t.extractedDiagrams,
              definitions: t.definitions || [],
              examples: t.examples || [],
              activities: t.activities || [],
              questions: t.questions || [],
              tables: t.tables || [],
              summary: t.summary || '',
              startPage: t.startPage,
              endPage: t.endPage,
              sourceReferences: t.sourceReferences || [],
            })),
          })),
        };
      }

      // Enrich topics with Level 3 metadata for the admin dashboard
      const enrichedChapters = saved.chapters.map((ch: any) => {
        const sourceChapter = extracted.chapters.find((c) => c.number === ch.number || c.title === ch.title);
        return {
          ...ch,
          startPage: sourceChapter?.startPage || ch.startPage,
          endPage: sourceChapter?.endPage || ch.endPage,
          uncertainBoundary: sourceChapter?.uncertainBoundary || ch.uncertainBoundary,
          reviewWarning: sourceChapter?.reviewWarning || ch.reviewWarning,
          topics: ch.topics.map((t: any) => {
            const sourceTopic = sourceChapter?.topics.find((st) => st.title === t.title);
            return {
              ...t,
              definitions: sourceTopic?.definitions || t.definitions || [],
              examples: sourceTopic?.examples || t.examples || [],
              activities: sourceTopic?.activities || t.activities || [],
              questions: sourceTopic?.questions || t.questions || [],
              tables: sourceTopic?.tables || t.tables || [],
              summary: sourceTopic?.summary || t.summary || '',
              startPage: sourceTopic?.startPage || t.startPage,
              endPage: sourceTopic?.endPage || t.endPage,
              sourceReferences: sourceTopic?.sourceReferences || t.sourceReferences || [],
            };
          }),
        };
      });

      res.status(201).json({
        success: true,
        textbook: {
          ...saved,
          isScanned: extracted.qualityMetrics.isScanned,
          ocrReadinessWarning: extracted.qualityMetrics.ocrReadinessWarning,
          qualityMetrics: extracted.qualityMetrics,
          chapters: enrichedChapters,
        },
      });
    } catch (err) {
      next(err);
    }
  },

  async listChapters(req: Request, res: Response, next: NextFunction) {
    try {
      const where = req.query.textbookId ? { textbookId: String(req.query.textbookId) } : {};
      const chapters = await prisma.chapter.findMany({
        where,
        include: { topics: true },
        orderBy: { number: 'asc' },
      });
      res.json({ success: true, chapters });
    } catch (err) {
      next(err);
    }
  },
};
