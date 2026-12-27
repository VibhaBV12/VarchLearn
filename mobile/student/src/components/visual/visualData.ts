import { ActivityItem } from '../../../../../shared/types';
import { DiagramEdgeInput, DiagramNodeInput, pickEmoji } from '../../../../../shared/utils/visualEngine';

export interface VisualItem {
  id: string;
  label: string;
  emoji: string;
  caption?: string;
}

export interface VisualData {
  title: string;
  /** parts with descriptions, for diagrams */
  parts: DiagramNodeInput[];
  edges: DiagramEdgeInput[];
  /** picture cards for memory / sequence / maze / jigsaw */
  items: VisualItem[];
  isSequence: boolean;
}

const clean = (s: unknown) => String(s ?? '').replace(/\(.*?\)/g, '').replace(/\s+/g, ' ').trim();

/**
 * Normalises whatever an activity provides (AI visualItems, diagram parts, learning-experience nodes, or the
 * seed activities' objects / vocabulary) into one consistent shape, so every Visual game is driven by the
 * activity's real content rather than hard-coded pictures.
 */
export function getVisualData(activity: ActivityItem): VisualData {
  const c = activity.customization;
  const li: any = c?.learningInput || {};
  const exp: any = c?.learningExperience || {};

  const parts: DiagramNodeInput[] = (li.diagramParts?.length ? li.diagramParts : exp.nodes) || [];
  const edges: DiagramEdgeInput[] = li.connections?.length ? li.connections : exp.connections || [];

  const seen = new Set<string>();
  const items: VisualItem[] = [];
  const push = (label: unknown, emoji?: unknown, caption?: unknown) => {
    const l = clean(label);
    const key = l.toLowerCase();
    if (!l || l.length > 32 || /\d\s*[x×]\s*\d/.test(l) || seen.has(key)) return;
    seen.add(key);
    items.push({ id: `item_${items.length + 1}`, label: l, emoji: pickEmoji(l, emoji as string, items.length), caption: caption ? String(caption) : undefined });
  };

  (li.visualItems || []).forEach((v: any) => push(v.label, v.emoji, v.caption));
  if (items.length < 3) parts.forEach((p: any) => push(p.label, p.emoji ?? p.icon, p.description));
  if (items.length < 3 && activity.gameType !== 'Question Set') (c?.objects || []).forEach((o) => push(o));
  if (items.length < 3) (c?.vocabulary || []).forEach((o) => push(o));

  const isSequence =
    typeof li.isSequence === 'boolean' ? li.isSequence : activity.gameType === 'Picture Sequence Challenge';

  return {
    title: clean(li.diagramTitle || exp.title) || activity.topic || activity.name,
    parts,
    edges,
    items: items.slice(0, 8),
    isSequence,
  };
}

/** Reads "6x6", "3 x 3" etc. from a description so the game matches what the activity advertises. */
export function parseGrid(text: string | undefined): { a: number; b: number } | null {
  const m = (text || '').match(/(\d)\s*[x×]\s*(\d)/i);
  return m ? { a: parseInt(m[1], 10), b: parseInt(m[2], 10) } : null;
}
