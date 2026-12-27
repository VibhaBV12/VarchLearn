/**
 * Strict allowlist sanitizer & validator for AI-generated educational inline SVGs.
 * Ensures zero XSS, zero external fetches, valid viewBox, and clean responsive sizing.
 */

const ALLOWED_TAGS = new Set([
  'svg',
  'g',
  'rect',
  'circle',
  'ellipse',
  'line',
  'polyline',
  'polygon',
  'path',
  'text',
  'tspan',
  'defs',
  'lineargradient',
  'radialgradient',
  'stop',
  'marker',
  'clippath',
  'title',
  'desc',
]);

const FORBIDDEN_TAG_RE =
  /<\s*\/?\s*(script|foreignobject|iframe|object|embed|image|style|link|meta|audio|video|canvas|form|input|button|a|use)\b[^>]*>/gi;

const MAX_SVG_LENGTH = 28000;

export function sanitizeSvgMarkup(raw: string | undefined | null): string | null {
  if (!raw || typeof raw !== 'string') return null;

  let svg = raw.trim();
  // Strip optional markdown code fences
  svg = svg.replace(/^```(?:svg|xml|html)?\s*/i, '').replace(/\s*```$/i, '').trim();
  // Strip XML declarations, DOCTYPE, and comments
  svg = svg
    .replace(/<\?xml[^>]*\?>/gi, '')
    .replace(/<!DOCTYPE[^>]*>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .trim();

  // Extract outermost <svg ...>...</svg> if surrounded by stray text
  const startIdx = svg.search(/<svg\b/i);
  const endIdx = svg.toLowerCase().lastIndexOf('</svg>');
  if (startIdx < 0 || endIdx < startIdx) return null;
  svg = svg.slice(startIdx, endIdx + 6).trim();

  // Fix occasional LLM double-escaped quotes (e.g. viewBox=\"0 0 560 320\") so browsers parse valid SVG XML
  if (/\\"/.test(svg)) {
    svg = svg.replace(/\\"/g, '"').replace(/\\'/g, "'").replace(/\\n/g, ' ').replace(/\\t/g, ' ');
  }

  if (svg.length < 40 || svg.length > MAX_SVG_LENGTH) return null;

  // Reject outright if forbidden/executable tags appear
  if (FORBIDDEN_TAG_RE.test(svg)) {
    FORBIDDEN_TAG_RE.lastIndex = 0;
    return null;
  }
  FORBIDDEN_TAG_RE.lastIndex = 0;

  // Reject any inline event handlers (onclick=, onload=, etc.) or dangerous protocols
  if (/\son[a-z]+\s*=/i.test(svg)) return null;
  if (/javascript\s*:|vbscript\s*:|expression\s*\(/i.test(svg)) return null;
  if (/data\s*:/i.test(svg)) return null;
  // Reject external url(...) or external href/xlink:href
  if (/url\s*\(\s*['"]?\s*(?!#)/i.test(svg)) return null;
  if (/(?:xlink:)?href\s*=\s*['"]\s*(?!#)/i.test(svg)) return null;

  // Verify every opening tag is in the strict allowlist
  const tagRe = /<\s*\/?\s*([a-zA-Z][a-zA-Z0-9:-]*)\b[^>]*>/g;
  let match: RegExpExecArray | null;
  let graphicPrimitiveCount = 0;
  while ((match = tagRe.exec(svg)) !== null) {
    const tag = match[1].toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) return null;
    if (['rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'path', 'text'].includes(tag)) {
      graphicPrimitiveCount++;
    }
  }

  // Must draw at least 2 real vector elements (no empty <svg></svg>)
  if (graphicPrimitiveCount < 2) return null;

  // Ensure root <svg> has a viewBox and responsive xmlns
  const openTagMatch = svg.match(/^<svg\b([^>]*)>/i);
  if (!openTagMatch) return null;
  let attrs = openTagMatch[1];

  if (!/\bxmlns\s*=/i.test(attrs)) {
    attrs += ' xmlns="http://www.w3.org/2000/svg"';
  }
  if (!/\bviewBox\s*=/i.test(attrs)) {
    // Infer viewBox from width/height if present, otherwise default textbook canvas
    const wMatch = attrs.match(/\bwidth\s*=\s*['"](\d+(?:\.\d+)?)/i);
    const hMatch = attrs.match(/\bheight\s*=\s*['"](\d+(?:\.\d+)?)/i);
    const w = wMatch ? Math.max(120, Number(wMatch[1])) : 460;
    const h = hMatch ? Math.max(80, Number(hMatch[1])) : 240;
    attrs += ` viewBox="0 0 ${w} ${h}"`;
  }

  // Strip hard width/height so CSS scales the SVG responsively on desktop & mobile
  attrs = attrs.replace(/\s+(?:width|height)\s*=\s*['"][^'"]*['"]/gi, '');
  if (!/\brole\s*=/i.test(attrs)) {
    attrs += ' role="img"';
  }
  if (!/\bpreserveAspectRatio\s*=/i.test(attrs)) {
    attrs += ' preserveAspectRatio="xMidYMid meet"';
  }

  svg = `<svg${attrs}>${svg.slice(openTagMatch[0].length)}`;
  return svg;
}
