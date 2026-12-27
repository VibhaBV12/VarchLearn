import { VISUAL_METADATA_CATALOG, VisualMetadataRecord, VisualType } from '../data/visualMetadata';

export class VisualMetadataService {
  /**
   * Retrieves all visual metadata records for a given textbook.
   */
  public static getByTextbook(textbookId: string): VisualMetadataRecord[] {
    return VISUAL_METADATA_CATALOG.filter((item) => item.textbookId === textbookId);
  }

  /**
   * Retrieves visual metadata records for a specific chapter.
   */
  public static getByChapter(chapterId: string): VisualMetadataRecord[] {
    return VISUAL_METADATA_CATALOG.filter((item) => item.chapterId === chapterId);
  }

  /**
   * Retrieves visual metadata records by exact textbook and page number.
   */
  public static getByPage(textbookId: string, pageNumber: number): VisualMetadataRecord[] {
    return VISUAL_METADATA_CATALOG.filter(
      (item) => item.textbookId === textbookId && item.pageNumber === pageNumber
    );
  }

  /**
   * Retrieves a visual metadata record by its unique ID.
   */
  public static getById(id: string): VisualMetadataRecord | undefined {
    return VISUAL_METADATA_CATALOG.find((item) => item.id === id);
  }

  /**
   * Filters visual metadata by visual type (e.g. 'magic_square', 'base10_blocks').
   */
  public static getByType(visualType: VisualType): VisualMetadataRecord[] {
    return VISUAL_METADATA_CATALOG.filter((item) => item.visualType === visualType);
  }

  /**
   * Returns a concise textual summary of visual metadata for a page
   * suitable for RAG activity guidance (isolated from chunk content).
   */
  public static formatVisualContextPrompt(textbookId: string, pageNumber: number): string | null {
    const records = this.getByPage(textbookId, pageNumber);
    if (records.length === 0) return null;

    const sections = records.map((r) => {
      let text = `[Visual Diagram: ${r.title} | Type: ${r.visualType} | Ref: ${r.activityRef}]\n`;
      text += `Description: ${r.structuredVisualDescription}\n`;
      if (r.spatialRelationships && Object.keys(r.spatialRelationships).length > 0) {
        text += `Spatial Structure: ${JSON.stringify(r.spatialRelationships)}\n`;
      }
      if (r.numericalLabels && Object.keys(r.numericalLabels).length > 0) {
        text += `Visible Values: ${JSON.stringify(r.numericalLabels)}\n`;
      }
      return text.trim();
    });

    return sections.join('\n\n');
  }
}
