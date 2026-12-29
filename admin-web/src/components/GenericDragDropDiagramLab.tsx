import React, { useMemo, useState } from 'react';
import { CheckCircle2, RotateCcw, XCircle } from 'lucide-react';
import { DragDropDiagramSpec, SemanticDiagramSpec } from '../../../shared/types';

export interface GenericDragDropDiagramLabProps {
  spec: DragDropDiagramSpec;
  onComplete?: (isCorrect: boolean) => void;
}

function deterministicShuffle<T extends { id: string }>(items: T[]): T[] {
  const copy = [...items];
  if (copy.length >= 2) [copy[0], copy[copy.length - 1]] = [copy[copy.length - 1], copy[0]];
  if (copy.length >= 4) [copy[1], copy[2]] = [copy[2], copy[1]];
  return copy;
}

function getTargetPosition(
  diagram: SemanticDiagramSpec,
  partId: string,
  index: number
): { x: number; y: number } {
  const key = partId.toLowerCase();
  const rootsAbove =
    diagram.anomaly?.placement === 'above_boundary' && /root/i.test(diagram.anomaly.partId);

  if (diagram.sceneTheme === 'plant_soil') {
    const map: Record<string, { x: number; y: number }> = {
      flower: { x: 50, y: 20 },
      leaf: { x: 25, y: 42 },
      leaves: { x: 25, y: 42 },
      stem: { x: 64, y: 47 },
      roots: rootsAbove ? { x: 70, y: 55 } : { x: 50, y: 80 },
      root_system: rootsAbove ? { x: 70, y: 55 } : { x: 50, y: 80 },
      soil: { x: 22, y: 78 },
    };
    if (map[key]) return map[key];
  }

  if (diagram.sceneTheme === 'water_cycle') {
    const map: Record<string, { x: number; y: number }> = {
      evaporation: { x: 22, y: 52 },
      condensation: { x: 50, y: 22 },
      clouds: { x: 50, y: 22 },
      precipitation: { x: 78, y: 52 },
      rain: { x: 78, y: 52 },
      collection: { x: 50, y: 84 },
    };
    if (map[key]) return map[key];
  }

  // Generic balanced left/right layout
  const isLeft = index % 2 === 0;
  const row = Math.floor(index / 2);
  return { x: isLeft ? 24 : 76, y: Math.min(82, 24 + row * 28) };
}

const UnlabeledDiagramScene: React.FC<{ diagram: SemanticDiagramSpec }> = ({ diagram }) => {
  if (diagram.sceneTheme === 'plant_soil') {
    const rootsAbove =
      diagram.anomaly?.placement === 'above_boundary' && /root/i.test(diagram.anomaly.partId);
    const SOIL_Y = 198;
    const cx = 280;
    const rootYTop = rootsAbove ? 148 : SOIL_Y;
    const stemBaseY = rootsAbove ? 148 : SOIL_Y;
    const stemTopY = rootsAbove ? 66 : 82;
    const leafY = rootsAbove ? 116 : 146;
    const flowerY = rootsAbove ? 56 : 70;

    return (
      <svg viewBox="0 0 560 320" className="w-full h-full block">
        <defs>
          <linearGradient id="ddSky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#DBEAFE" />
            <stop offset="100%" stopColor="#F0F9FF" />
          </linearGradient>
          <linearGradient id="ddSoil" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#92400E" />
            <stop offset="100%" stopColor="#5C2808" />
          </linearGradient>
        </defs>
        <rect x="0" y="0" width="560" height="320" rx="18" fill="url(#ddSky)" />
        <circle cx="82" cy="54" r="24" fill="#FBBF24" />
        <ellipse cx="470" cy="52" rx="34" ry="15" fill="#FFFFFF" opacity="0.9" />
        <rect x="0" y={SOIL_Y} width="560" height={320 - SOIL_Y} fill="url(#ddSoil)" />
        <path d={`M0,${SOIL_Y} Q140,${SOIL_Y - 5} 280,${SOIL_Y} T560,${SOIL_Y}`} fill="none" stroke="#15803D" strokeWidth="6" />
        {/* Roots */}
        {rootsAbove ? (
          <g stroke="#B45309" strokeLinecap="round" fill="none">
            <path d={`M${cx},${rootYTop} C${cx - 24},${rootYTop + 18} ${cx - 56},${rootYTop + 26} ${cx - 72},${SOIL_Y - 4}`} strokeWidth="4.5" />
            <path d={`M${cx},${rootYTop} C${cx + 26},${rootYTop + 16} ${cx + 58},${rootYTop + 28} ${cx + 76},${SOIL_Y - 4}`} strokeWidth="4.5" />
          </g>
        ) : (
          <g stroke="#FDE68A" strokeLinecap="round" fill="none">
            <path d={`M${cx},${rootYTop} Q${cx - 2},${rootYTop + 48} ${cx},${rootYTop + 92}`} strokeWidth="5.5" />
            <path d={`M${cx},${rootYTop + 18} Q${cx - 34},${rootYTop + 34} ${cx - 72},${rootYTop + 62}`} strokeWidth="3.8" />
            <path d={`M${cx},${rootYTop + 22} Q${cx + 36},${rootYTop + 38} ${cx + 74},${rootYTop + 64}`} strokeWidth="3.8" />
            <path d={`M${cx - 2},${rootYTop + 46} Q${cx - 38},${rootYTop + 64} ${cx - 56},${rootYTop + 88}`} strokeWidth="3" />
            <path d={`M${cx + 2},${rootYTop + 48} Q${cx + 36},${rootYTop + 66} ${cx + 54},${rootYTop + 90}`} strokeWidth="3" />
          </g>
        )}
        {/* Stem & Leaves & Flower */}
        <line x1={cx} y1={stemBaseY} x2={cx} y2={stemTopY} stroke="#15803D" strokeWidth="7" strokeLinecap="round" />
        <path
          d={`M${cx - 2},${leafY} Q${cx - 46},${leafY - 26} ${cx - 64},${leafY + 4} Q${cx - 32},${leafY + 22} ${cx - 2},${leafY} Z`}
          fill="#22C55E"
          stroke="#15803D"
          strokeWidth="2"
        />
        <path
          d={`M${cx + 2},${leafY - 12} Q${cx + 46},${leafY - 38} ${cx + 64},${leafY - 8} Q${cx + 32},${leafY + 10} ${cx + 2},${leafY - 12} Z`}
          fill="#4ADE80"
          stroke="#15803D"
          strokeWidth="2"
        />
        {[0, 60, 120, 180, 240, 300].map((deg) => (
          <g key={deg} transform={`translate(${cx},${flowerY}) rotate(${deg})`}>
            <ellipse cx="0" cy="-20" rx="10" ry="15" fill="#F472B6" stroke="#BE185D" strokeWidth="1.5" />
          </g>
        ))}
        <circle cx={cx} cy={flowerY} r="11" fill="#FBBF24" stroke="#B45309" strokeWidth="2" />
      </svg>
    );
  }

  if (diagram.sceneTheme === 'water_cycle') {
    return (
      <svg viewBox="0 0 560 320" className="w-full h-full block">
        <rect x="0" y="0" width="560" height="320" rx="18" fill="#F0F9FF" />
        <circle cx="80" cy="60" r="28" fill="#FBBF24" stroke="#D97706" strokeWidth="2" />
        <ellipse cx="280" cy="70" rx="82" ry="28" fill="#E2E8F0" stroke="#475569" strokeWidth="2" />
        <rect x="0" y="232" width="560" height="88" rx="14" fill="#38BDF8" />
        <line x1="120" y1="210" x2="120" y2="112" stroke="#F59E0B" strokeWidth="5" />
        <polygon points="111,120 120,104 129,120" fill="#F59E0B" />
        <line x1="420" y1="112" x2="420" y2="210" stroke="#0EA5E9" strokeWidth="5" />
        <polygon points="411,202 420,218 429,202" fill="#0EA5E9" />
      </svg>
    );
  }

  // Generic clean unlabeled blueprint diagram
  return (
    <svg viewBox="0 0 560 320" className="w-full h-full block">
      <rect x="0" y="0" width="560" height="320" rx="18" fill="#FAF8FF" stroke="#D8C7F7" strokeWidth="2.5" />
      <line x1="20" y1="168" x2="540" y2="168" stroke="#7041C6" strokeWidth="2.5" strokeDasharray="6,4" />
      <circle cx="280" cy="168" r="34" fill="#EDE9FE" stroke="#6D28D9" strokeWidth="2.5" />
    </svg>
  );
};

export const GenericDragDropDiagramLab: React.FC<GenericDragDropDiagramLabProps> = ({ spec, onComplete }) => {
  const shuffledLabels = useMemo(() => deterministicShuffle(spec.labels), [spec.labels]);
  const [selectedLabelId, setSelectedLabelId] = useState<string | null>(null);
  const [placed, setPlaced] = useState<Record<string, string>>({}); // targetId -> labelId
  const [checked, setChecked] = useState(false);

  const usedLabelIds = new Set(Object.values(placed));
  const unplacedLabels = shuffledLabels.filter((l) => !usedLabelIds.has(l.id));
  const allPlaced = spec.targets.every((t) => Boolean(placed[t.id]));
  const allCorrect = allPlaced && spec.targets.every((t) => placed[t.id] === t.expectedLabelId);

  const assign = (targetId: string, labelId: string) => {
    setPlaced((prev) => {
      const next: Record<string, string> = {};
      for (const [k, v] of Object.entries(prev)) {
        if (v !== labelId) next[k] = v;
      }
      next[targetId] = labelId;
      return next;
    });
    setSelectedLabelId(null);
    setChecked(false);
    onComplete?.(false);
  };

  const removeFromTarget = (targetId: string) => {
    setPlaced((prev) => {
      const next = { ...prev };
      delete next[targetId];
      return next;
    });
    setChecked(false);
    onComplete?.(false);
  };

  const handleCheck = () => {
    if (!allPlaced) return;
    setChecked(true);
    onComplete?.(allCorrect);
  };

  const handleReset = () => {
    setPlaced({});
    setSelectedLabelId(null);
    setChecked(false);
    onComplete?.(false);
  };

  return (
    <div className="space-y-3">
      {/* Unplaced Shuffled Label Bank */}
      <div className="p-3 rounded-2xl bg-[#FAF8FF] border border-[#E2D6F8] space-y-1.5">
        <div className="text-[11px] font-bold text-[#64587A]">
          {unplacedLabels.length > 0
            ? 'Drag (or tap) a label below onto its matching spot on the diagram:'
            : 'All labels placed! Click Check Placement below.'}
        </div>
        <div className="flex flex-wrap gap-2 min-h-[34px]">
          {unplacedLabels.map((lbl) => (
            <button
              key={lbl.id}
              type="button"
              draggable
              onDragStart={(e) => e.dataTransfer.setData('text/plain', lbl.id)}
              onClick={() => setSelectedLabelId(selectedLabelId === lbl.id ? null : lbl.id)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-extrabold border-2 cursor-grab transition-all ${
                selectedLabelId === lbl.id
                  ? 'bg-[#7041C6] text-white border-[#7041C6] scale-105 shadow'
                  : 'bg-white text-[#39245F] border-[#D9C7F7] hover:border-[#7041C6]'
              }`}
            >
              {lbl.text}
            </button>
          ))}
        </div>
      </div>

      {/* Unlabeled Diagram Canvas with Neutral Drop Targets */}
      <div className="relative w-full max-w-[540px] mx-auto aspect-[560/320] rounded-2xl overflow-hidden border-2 border-[#E2D6F8] bg-white shadow-xs">
        <UnlabeledDiagramScene diagram={spec.diagram} />
        {spec.targets.map((target, idx) => {
          const pos = getTargetPosition(spec.diagram, target.partId, idx);
          const placedLabelId = placed[target.id];
          const placedLabel = spec.labels.find((l) => l.id === placedLabelId);
          const ok = checked && placedLabelId === target.expectedLabelId;
          const bad = checked && placedLabelId !== target.expectedLabelId;

          return (
            <button
              key={target.id}
              type="button"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const droppedId = e.dataTransfer.getData('text/plain');
                if (droppedId) assign(target.id, droppedId);
              }}
              onClick={() => {
                if (selectedLabelId) {
                  assign(target.id, selectedLabelId);
                } else if (placedLabelId) {
                  removeFromTarget(target.id);
                }
              }}
              style={{ left: `${pos.x}%`, top: `${pos.y}%` }}
              title={placedLabel ? 'Tap to move back to bank' : 'Drop label here'}
              className={`absolute -translate-x-1/2 -translate-y-1/2 px-3 py-1 rounded-full text-[11px] font-extrabold border-2 shadow-md transition-all whitespace-nowrap ${
                ok
                  ? 'bg-emerald-600 text-white border-white'
                  : bad
                    ? 'bg-rose-500 text-white border-white'
                    : placedLabel
                      ? 'bg-[#7041C6] text-white border-white'
                      : selectedLabelId
                        ? 'bg-amber-50 text-amber-800 border-amber-500 border-dashed scale-105'
                        : 'bg-white/95 text-[#7041C6] border-[#7041C6] border-dashed'
              }`}
            >
              {placedLabel ? `${placedLabel.text}${checked ? '' : ' ×'}` : '? Drop'}
            </button>
          );
        })}
      </div>

      {/* Neutral Check Placement & Reset */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={!allPlaced}
          onClick={handleCheck}
          className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold disabled:opacity-40"
        >
          Check Placement
        </button>
        <button
          type="button"
          onClick={handleReset}
          className="px-3 py-2 rounded-xl bg-white border border-[#E2D6F8] text-xs font-bold text-[#64587A] flex items-center gap-1"
        >
          <RotateCcw className="w-3.5 h-3.5" /> Reset
        </button>
        {checked && allCorrect && (
          <span className="text-xs font-extrabold text-emerald-700 flex items-center gap-1">
            <CheckCircle2 className="w-4 h-4" /> Every label is in the right spot! +1 point earned!
          </span>
        )}
        {checked && !allCorrect && (
          <span className="text-xs font-bold text-rose-600 flex items-center gap-1">
            <XCircle className="w-4 h-4" /> Some labels need moving — tap the red ones to try again.
          </span>
        )}
      </div>
    </div>
  );
};
