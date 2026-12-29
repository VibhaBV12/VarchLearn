import { SemanticDiagramSpec } from '../../../../shared/types';

function escapeXml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function drawLeaderCallout(params: {
  anchorX: number;
  anchorY: number;
  labelX: number;
  labelY: number;
  text: string;
  isBadgeOnly?: boolean;
}): string {
  const { anchorX, anchorY, labelX, labelY, text, isBadgeOnly } = params;
  const line = `<line x1="${anchorX}" y1="${anchorY}" x2="${labelX}" y2="${labelY}" stroke="#4C1D95" stroke-width="2" stroke-dasharray="4,2"/>` +
    `<circle cx="${anchorX}" cy="${anchorY}" r="4.5" fill="#7041C6" stroke="#FFFFFF" stroke-width="1.5"/>`;

  if (isBadgeOnly) {
    return (
      line +
      `<circle cx="${labelX}" cy="${labelY}" r="14" fill="#5B21B6" stroke="#FFFFFF" stroke-width="2.5"/>` +
      `<text x="${labelX}" y="${labelY + 5}" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="800" font-size="13" fill="#FFFFFF">${escapeXml(text)}</text>`
    );
  }

  const w = Math.max(76, Math.min(168, text.length * 7.8 + 20));
  const rx = labelX - w / 2;
  const ry = labelY - 13;
  return (
    line +
    `<rect x="${rx.toFixed(1)}" y="${ry.toFixed(1)}" width="${w.toFixed(1)}" height="26" rx="13" fill="#FFFFFF" stroke="#7041C6" stroke-width="2"/>` +
    `<text x="${labelX}" y="${labelY + 4}" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="700" font-size="11.5" fill="#24163D">${escapeXml(text)}</text>`
  );
}

function buildPlantSoilSvg(spec: SemanticDiagramSpec): string {
  const SOIL_Y = 198;
  const cx = 280;
  const rootsAboveSoil =
    spec.anomaly?.placement === 'above_boundary' && /root/i.test(spec.anomaly.partId);

  const skyBg = `<defs>
    <linearGradient id="skyG" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#DBEAFE"/>
      <stop offset="100%" stop-color="#F0F9FF"/>
    </linearGradient>
    <linearGradient id="soilG" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#92400E"/>
      <stop offset="100%" stop-color="#5C2808"/>
    </linearGradient>
  </defs>
  <rect x="0" y="0" width="560" height="320" rx="18" fill="url(#skyG)"/>
  <circle cx="82" cy="54" r="24" fill="#FBBF24" stroke="#F59E0B" stroke-width="2"/>
  <ellipse cx="470" cy="52" rx="34" ry="15" fill="#FFFFFF" opacity="0.9"/>
  <ellipse cx="492" cy="48" rx="22" ry="13" fill="#FFFFFF" opacity="0.9"/>
  <rect x="0" y="${SOIL_Y}" width="560" height="${320 - SOIL_Y}" fill="url(#soilG)"/>
  <path d="M0,${SOIL_Y} Q140,${SOIL_Y - 5} 280,${SOIL_Y} T560,${SOIL_Y}" fill="none" stroke="#15803D" stroke-width="6"/>
  <circle cx="104" cy="240" r="5" fill="#78350F"/><circle cx="445" cy="262" r="6" fill="#78350F"/>
  <circle cx="180" cy="278" r="4" fill="#B45309"/><circle cx="388" cy="232" r="4.5" fill="#B45309"/>
  <text x="16" y="${SOIL_Y + 20}" font-family="system-ui,sans-serif" font-weight="700" font-size="11" fill="#FDE68A">${escapeXml(spec.boundaryLabel || 'Soil Surface')}</text>`;

  // Normal anatomy: roots strictly BELOW soil line (y = 198 -> 296)
  // Anomaly anatomy ("roots growing above soil"): roots clearly rendered ABOVE soil line (y = 152 -> 196)!
  const rootYTop = rootsAboveSoil ? 148 : SOIL_Y;
  const stemBaseY = rootsAboveSoil ? 148 : SOIL_Y;
  const stemTopY = rootsAboveSoil ? 66 : 82;

  const rootsSvg = rootsAboveSoil
    ? `<g stroke="#B45309" stroke-linecap="round" fill="none">
        <path d="M${cx},${rootYTop} C${cx - 24},${rootYTop + 18} ${cx - 56},${rootYTop + 26} ${cx - 72},${SOIL_Y - 4}" stroke-width="4.5"/>
        <path d="M${cx},${rootYTop} C${cx - 10},${rootYTop + 20} ${cx - 24},${rootYTop + 34} ${cx - 32},${SOIL_Y - 3}" stroke-width="4"/>
        <path d="M${cx},${rootYTop} C${cx + 12},${rootYTop + 20} ${cx + 26},${rootYTop + 34} ${cx + 36},${SOIL_Y - 3}" stroke-width="4"/>
        <path d="M${cx},${rootYTop} C${cx + 26},${rootYTop + 16} ${cx + 58},${rootYTop + 28} ${cx + 76},${SOIL_Y - 4}" stroke-width="4.5"/>
        <path d="M${cx - 42},${rootYTop + 26} L${cx - 52},${SOIL_Y - 6}" stroke-width="2.2"/>
        <path d="M${cx + 42},${rootYTop + 26} L${cx + 54},${SOIL_Y - 6}" stroke-width="2.2"/>
      </g>`
    : `<g stroke="#FDE68A" stroke-linecap="round" fill="none">
        <path d="M${cx},${rootYTop} Q${cx - 2},${rootYTop + 48} ${cx},${rootYTop + 92}" stroke-width="5.5"/>
        <path d="M${cx},${rootYTop + 18} Q${cx - 34},${rootYTop + 34} ${cx - 72},${rootYTop + 62}" stroke-width="3.8"/>
        <path d="M${cx},${rootYTop + 22} Q${cx + 36},${rootYTop + 38} ${cx + 74},${rootYTop + 64}" stroke-width="3.8"/>
        <path d="M${cx - 2},${rootYTop + 46} Q${cx - 38},${rootYTop + 64} ${cx - 56},${rootYTop + 88}" stroke-width="3"/>
        <path d="M${cx + 2},${rootYTop + 48} Q${cx + 36},${rootYTop + 66} ${cx + 54},${rootYTop + 90}" stroke-width="3"/>
        <path d="M${cx - 38},${rootYTop + 42} L${cx - 52},${rootYTop + 56}" stroke-width="1.8"/>
        <path d="M${cx + 38},${rootYTop + 44} L${cx + 52},${rootYTop + 58}" stroke-width="1.8"/>
        <path d="M${cx},${rootYTop + 68} L${cx - 22},${rootYTop + 86}" stroke-width="1.8"/>
        <path d="M${cx},${rootYTop + 68} L${cx + 24},${rootYTop + 86}" stroke-width="1.8"/>
      </g>`;

  const leafY = rootsAboveSoil ? 116 : 146;
  const flowerY = rootsAboveSoil ? 56 : 70;
  let petals = '';
  for (let i = 0; i < 6; i++) {
    petals += `<g transform="translate(${cx},${flowerY}) rotate(${i * 60})"><ellipse cx="0" cy="-20" rx="10" ry="15" fill="#F472B6" stroke="#BE185D" stroke-width="1.5"/></g>`;
  }
  const plantBody =
    rootsSvg +
    `<line x1="${cx}" y1="${stemBaseY}" x2="${cx}" y2="${stemTopY}" stroke="#15803D" stroke-width="7" stroke-linecap="round"/>` +
    `<path d="M${cx - 2},${leafY} Q${cx - 46},${leafY - 26} ${cx - 64},${leafY + 4} Q${cx - 32},${leafY + 22} ${cx - 2},${leafY} Z" fill="#22C55E" stroke="#15803D" stroke-width="2"/>` +
    `<path d="M${cx + 2},${leafY - 12} Q${cx + 46},${leafY - 38} ${cx + 64},${leafY - 8} Q${cx + 32},${leafY + 10} ${cx + 2},${leafY - 12} Z" fill="#4ADE80" stroke="#15803D" stroke-width="2"/>` +
    petals +
    `<circle cx="${cx}" cy="${flowerY}" r="11" fill="#FBBF24" stroke="#B45309" stroke-width="2"/>`;

  // Fixed, collision-free anchor & margin-separated callout slots
  const anchors: Record<string, { ax: number; ay: number; lx: number; ly: number }> = {
    flower: { ax: cx + 18, ay: flowerY, lx: 432, ly: 70 },
    leaf: { ax: cx - 44, ay: leafY - 4, lx: 112, ly: 120 },
    leaves: { ax: cx - 44, ay: leafY - 4, lx: 112, ly: 120 },
    stem: { ax: cx + 4, ay: Math.round((stemBaseY + stemTopY) / 2) + 8, lx: 432, ly: 148 },
    roots: rootsAboveSoil
      ? { ax: cx + 46, ay: 172, lx: 432, ly: 184 }
      : { ax: cx + 48, ay: SOIL_Y + 48, lx: 432, ly: 256 },
    root_system: rootsAboveSoil
      ? { ax: cx + 46, ay: 172, lx: 432, ly: 184 }
      : { ax: cx + 48, ay: SOIL_Y + 48, lx: 432, ly: 256 },
    soil: { ax: 162, ay: SOIL_Y + 52, lx: 112, ly: 264 },
  };

  let callouts = '';
  if (spec.archetype === 'callout_identify') {
    spec.parts.slice(0, 4).forEach((part, idx) => {
      const key = part.id.toLowerCase();
      const slot = anchors[key] || (part.zone === 'below' ? anchors.roots : idx === 0 ? anchors.flower : idx === 1 ? anchors.leaf : anchors.stem);
      const letter = part.calloutLetter || String.fromCharCode(65 + idx);
      callouts += drawLeaderCallout({
        anchorX: slot.ax,
        anchorY: slot.ay,
        labelX: slot.lx,
        labelY: slot.ly,
        text: letter,
        isBadgeOnly: true,
      });
    });
  } else if (spec.showPartLabels) {
    spec.parts.slice(0, 5).forEach((part) => {
      const key = part.id.toLowerCase();
      const slot = anchors[key] || (part.zone === 'below' ? anchors.roots : anchors.stem);
      callouts += drawLeaderCallout({
        anchorX: slot.ax,
        anchorY: slot.ay,
        labelX: slot.lx,
        labelY: slot.ly,
        text: part.label,
      });
    });
  }

  return `<svg viewBox="0 0 560 320" xmlns="http://www.w3.org/2000/svg" role="img" preserveAspectRatio="xMidYMid meet">${skyBg}${plantBody}${callouts}</svg>`;
}

function buildWaterCycleSvg(spec: SemanticDiagramSpec): string {
  const reversed = spec.anomaly?.placement === 'reversed_flow';
  const upArrow = reversed
    ? `<line x1="120" y1="112" x2="120" y2="210" stroke="#F59E0B" stroke-width="5"/><polygon points="111,202 120,218 129,202" fill="#F59E0B"/>`
    : `<line x1="120" y1="210" x2="120" y2="112" stroke="#F59E0B" stroke-width="5"/><polygon points="111,120 120,104 129,120" fill="#F59E0B"/>`;
  const downArrow = reversed
    ? `<line x1="420" y1="210" x2="420" y2="112" stroke="#0EA5E9" stroke-width="5"/><polygon points="411,120 420,104 429,120" fill="#0EA5E9"/>`
    : `<line x1="420" y1="112" x2="420" y2="210" stroke="#0EA5E9" stroke-width="5"/><polygon points="411,202 420,218 429,202" fill="#0EA5E9"/>`;
  return `<svg viewBox="0 0 560 320" xmlns="http://www.w3.org/2000/svg" role="img" preserveAspectRatio="xMidYMid meet">
    <rect x="0" y="0" width="560" height="320" rx="18" fill="#F0F9FF"/>
    <circle cx="80" cy="60" r="28" fill="#FBBF24" stroke="#D97706" stroke-width="2"/>
    <ellipse cx="275" cy="70" rx="78" ry="28" fill="#E2E8F0" stroke="#475569" stroke-width="2"/>
    <text x="275" y="75" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="800" font-size="13" fill="#1E293B">Clouds (Condensation)</text>
    <rect x="0" y="232" width="560" height="88" rx="14" fill="#38BDF8"/>
    <text x="280" y="280" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="800" font-size="15" fill="#FFFFFF">Ocean / Lake Water (Collection)</text>
    ${upArrow}
    ${spec.showPartLabels ? `<text x="120" y="200" dx="12" dy="-38" font-family="system-ui,sans-serif" font-weight="700" font-size="12" fill="#B45309">Evaporation</text>` : ''}
    ${downArrow}
    ${spec.showPartLabels ? `<text x="420" y="200" text-anchor="end" dx="-12" dy="-38" font-family="system-ui,sans-serif" font-weight="700" font-size="12" fill="#0369A1">Precipitation (Rain)</text>` : ''}
  </svg>`;
}

function buildSeedDepthSvg(spec: SemanticDiagramSpec): string {
  return `<svg viewBox="0 0 560 320" xmlns="http://www.w3.org/2000/svg" role="img" preserveAspectRatio="xMidYMid meet">
    <rect x="0" y="0" width="560" height="320" rx="18" fill="#F0F9FF"/>
    <rect x="24" y="138" width="236" height="158" rx="12" fill="#92400E"/>
    <rect x="300" y="138" width="236" height="158" rx="12" fill="#92400E"/>
    <line x1="24" y1="138" x2="260" y2="138" stroke="#15803D" stroke-width="6"/>
    <line x1="300" y1="138" x2="536" y2="138" stroke="#15803D" stroke-width="6"/>
    <text x="142" y="36" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="800" font-size="14" fill="#1E3A8A">Seed A (Shallow: 2 cm)</text>
    <text x="418" y="36" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="800" font-size="14" fill="#1E3A8A">Seed B (Deep: 8 cm)</text>
    <ellipse cx="142" cy="176" rx="12" ry="8" fill="#FDE68A" stroke="#B45309" stroke-width="2"/>
    <line x1="142" y1="168" x2="142" y2="66" stroke="#16A34A" stroke-width="5" stroke-linecap="round"/>
    <path d="M142,88 Q112,72 108,92 Q126,104 142,88 Z" fill="#4ADE80" stroke="#15803D" stroke-width="1.8"/>
    <path d="M142,76 Q172,60 176,80 Q158,92 142,76 Z" fill="#22C55E" stroke="#15803D" stroke-width="1.8"/>
    <ellipse cx="418" cy="252" rx="12" ry="8" fill="#FDE68A" stroke="#B45309" stroke-width="2"/>
    <line x1="418" y1="244" x2="418" y2="112" stroke="#16A34A" stroke-width="5" stroke-linecap="round"/>
    <path d="M418,120 Q398,108 396,124 Q408,132 418,120 Z" fill="#4ADE80" stroke="#15803D" stroke-width="1.6"/>
    ${spec.caption ? `<text x="280" y="310" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="700" font-size="11" fill="#4A3B69">${escapeXml(spec.caption)}</text>` : ''}
  </svg>`;
}

function buildGenericLayeredSvg(spec: SemanticDiagramSpec): string {
  const parts = spec.parts.slice(0, 6);
  const items = parts.map((p, i) => {
    const isLeft = i % 2 === 0;
    const row = Math.floor(i / 2);
    const y = 76 + row * 78;
    const x = isLeft ? 120 : 440;
    const text = spec.archetype === 'callout_identify'
      ? p.calloutLetter || String.fromCharCode(65 + i)
      : spec.showPartLabels
        ? p.label
        : '?';
    return drawLeaderCallout({
      anchorX: 280,
      anchorY: y,
      labelX: x,
      labelY: y,
      text,
      isBadgeOnly: spec.archetype === 'callout_identify',
    });
  });

  return `<svg viewBox="0 0 560 320" xmlns="http://www.w3.org/2000/svg" role="img" preserveAspectRatio="xMidYMid meet">
    <rect x="0" y="0" width="560" height="320" rx="18" fill="#FAF8FF" stroke="#D8C7F7" stroke-width="2.5"/>
    <line x1="20" y1="168" x2="540" y2="168" stroke="#7041C6" stroke-width="3" stroke-dasharray="6,4"/>
    <circle cx="280" cy="168" r="36" fill="#EDE9FE" stroke="#6D28D9" stroke-width="3"/>
    <text x="280" y="172" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="800" font-size="11" fill="#39245F">${escapeXml((spec.title || 'Model').slice(0, 12))}</text>
    ${items.join('')}
  </svg>`;
}

export class SemanticDiagramBuilderService {
  /**
   * Renders any SemanticDiagramSpec deterministically into clean, readable, zero-overlap inline SVG.
   */
  public static buildSvg(spec: SemanticDiagramSpec): string {
    switch (spec.sceneTheme) {
      case 'plant_soil':
        return buildPlantSoilSvg(spec);
      case 'water_cycle':
        return buildWaterCycleSvg(spec);
      case 'seed_depth':
        return buildSeedDepthSvg(spec);
      default:
        return buildGenericLayeredSvg(spec);
    }
  }

  /**
   * Infers a structured SemanticDiagramSpec dynamically from natural question phrasing
   * when an existing quiz lacks one or carried a broken freehand SVG.
   */
  public static detectFromQuestion(
    prompt: string,
    contextSnippet?: string | null,
    options: string[] = []
  ): SemanticDiagramSpec | null {
    const combined = `${contextSnippet || ''} ${prompt}`.toLowerCase();

    // Case 1: Intentional soil/root anomaly (e.g. "roots growing above the soil")
    if (/\broots?\b.{0,30}\babove\b.{0,20}\bsoil\b/i.test(combined)) {
      return {
        archetype: 'layered_cross_section',
        sceneTheme: 'plant_soil',
        title: 'Plant & Soil Position',
        boundaryLabel: 'Soil Surface',
        anomaly: {
          partId: 'roots',
          placement: 'above_boundary',
          description: 'Roots drawn above the soil line as described in the question.',
        },
        parts: [
          { id: 'flower', label: 'Flower', zone: 'above' },
          { id: 'leaf', label: 'Leaves', zone: 'above' },
          { id: 'stem', label: 'Stem', zone: 'above' },
          { id: 'roots', label: 'Roots', zone: 'above' },
        ],
        showPartLabels: true,
      };
    }

    // Case 2: Identify a plant/root part from neutral callouts A/B/C/D
    if (
      /\bwhich\s+(?:part|letter|label|arrow)\b/i.test(prompt) &&
      /\b(root|roots|root system|stem|leaf|leaves|flower)\b/i.test(combined) &&
      !/\b(depth|two seeds|shallow|deep)\b/i.test(combined)
    ) {
      return {
        archetype: 'callout_identify',
        sceneTheme: 'plant_soil',
        title: 'Plant Parts Identification',
        boundaryLabel: 'Soil Surface',
        parts: [
          { id: 'flower', label: 'Flower', zone: 'above', calloutLetter: 'A' },
          { id: 'leaf', label: 'Leaf', zone: 'above', calloutLetter: 'B' },
          { id: 'stem', label: 'Stem', zone: 'above', calloutLetter: 'C' },
          { id: 'roots', label: 'Root System', zone: 'below', calloutLetter: 'D' },
        ],
        showPartLabels: false,
      };
    }

    // Case 3: Comparing two planting depths
    if (/\btwo\s+seeds?\b|\bplanting\s+depth\b|\bshallow\b.*\bdeep\b|\bdeep\b.*\bshallow\b/i.test(combined)) {
      return {
        archetype: 'dual_comparison',
        sceneTheme: 'seed_depth',
        title: 'Planting Depth Comparison',
        parts: [
          { id: 'seed_a', label: 'Seed A (Shallow)', zone: 'below' },
          { id: 'seed_b', label: 'Seed B (Deep)', zone: 'below' },
        ],
        showPartLabels: true,
      };
    }

    // Preserve unused parameter signature compatibility
    void options;
    return null;
  }
}
