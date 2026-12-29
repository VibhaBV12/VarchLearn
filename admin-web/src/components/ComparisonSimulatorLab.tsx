import React, { useMemo, useState } from 'react';
import { CheckCircle2, RotateCcw, SlidersHorizontal, XCircle } from 'lucide-react';
import { ComparisonSimSpec } from '../../../shared/types';

export interface ComparisonSimulatorLabProps {
  spec: ComparisonSimSpec;
  onComplete?: (isCorrect: boolean) => void;
}

function computeOutcome(val: number, curve: ComparisonSimSpec['outcomeCurve']): number {
  const { optimalValue, maxOutcome, minOutcome, spread } = curve;
  const safeSpread = Math.max(0.25, spread);
  const diff = val - optimalValue;
  const ratio = Math.exp(-(diff * diff) / (2 * safeSpread * safeSpread));
  return Math.round((minOutcome + (maxOutcome - minOutcome) * ratio) * 10) / 10;
}

const EntitySceneSvg: React.FC<{
  scene: ComparisonSimSpec['visualScene'];
  value: number;
  min: number;
  max: number;
  outcome: number;
  maxOutcome: number;
  minOutcome: number;
  accent: string;
  label: string;
}> = ({ scene, value, min, max, outcome, maxOutcome, minOutcome, accent, label }) => {
  const valRatio = Math.max(0, Math.min(1, (value - min) / Math.max(0.01, max - min)));
  const outRatio = Math.max(0, Math.min(1, (outcome - minOutcome) / Math.max(0.01, maxOutcome - minOutcome)));

  if (scene === 'seed_depth') {
    const soilY = 92;
    const seedY = soilY + 12 + valRatio * 56;
    const stemTop = Math.max(18, soilY - 6 - outRatio * 68);
    const hasSprout = outcome > minOutcome + (maxOutcome - minOutcome) * 0.12;
    return (
      <svg viewBox="0 0 200 176" className="w-full max-w-[220px] h-auto mx-auto rounded-xl border border-[#E2D6F8] bg-[#F0F9FF]">
        <rect x="0" y="0" width="200" height={soilY} fill="#E0F2FE" />
        <circle cx="170" cy="24" r="13" fill="#FBBF24" />
        <rect x="0" y={soilY} width="200" height={176 - soilY} fill="#92400E" />
        <line x1="0" y1={soilY} x2="200" y2={soilY} stroke="#15803D" strokeWidth="5" />
        <circle cx="40" cy="126" r="3" fill="#78350F" />
        <circle cx="152" cy="148" r="3.5" fill="#78350F" />
        {/* Depth guide line */}
        <line x1="34" y1={soilY} x2="34" y2={seedY} stroke="#FDE68A" strokeWidth="2" strokeDasharray="3,2" />
        <text x="39" y={Math.min(168, (soilY + seedY) / 2 + 4)} fontSize="9.5" fontWeight="bold" fill="#FDE68A">
          {value}
        </text>
        {/* Stem / Shoot */}
        <line
          x1="100"
          y1={seedY - 4}
          x2="100"
          y2={hasSprout ? stemTop : Math.max(soilY + 6, seedY - 14 - outRatio * 18)}
          stroke="#16A34A"
          strokeWidth="4.5"
          strokeLinecap="round"
        />
        {hasSprout && (
          <>
            <path
              d={`M100,${stemTop + 14} Q78,${stemTop + 2} 76,${stemTop + 18} Q90,${stemTop + 26} 100,${stemTop + 14} Z`}
              fill="#4ADE80"
              stroke="#15803D"
              strokeWidth="1.5"
            />
            {outRatio > 0.35 && (
              <path
                d={`M100,${stemTop + 6} Q122,${stemTop - 6} 124,${stemTop + 10} Q110,${stemTop + 18} 100,${stemTop + 6} Z`}
                fill="#22C55E"
                stroke="#15803D"
                strokeWidth="1.5"
              />
            )}
          </>
        )}
        {/* Seed */}
        <ellipse cx="100" cy={seedY} rx="9" ry="6" fill="#FDE68A" stroke="#B45309" strokeWidth="1.8" />
        <text x="100" y="168" textAnchor="middle" fontSize="10" fontWeight="bold" fill="#FEF3C7">
          {label}
        </text>
      </svg>
    );
  }

  if (scene === 'plant_sunlight') {
    const soilY = 128;
    const stemTop = Math.max(24, soilY - 18 - outRatio * 84);
    const sunRadius = 11 + valRatio * 14;
    return (
      <svg viewBox="0 0 200 170" className="w-full max-w-[220px] h-auto mx-auto rounded-xl border border-[#E2D6F8] bg-[#F0F9FF]">
        <circle cx="164" cy="30" r={sunRadius} fill="#FBBF24" opacity={0.45 + valRatio * 0.55} />
        <circle cx="164" cy="30" r={Math.max(8, sunRadius * 0.65)} fill="#F59E0B" />
        <rect x="0" y={soilY} width="200" height={170 - soilY} fill="#8A5A31" />
        <line x1="0" y1={soilY} x2="200" y2={soilY} stroke="#15803D" strokeWidth="5" />
        <line x1="100" y1={soilY} x2="100" y2={stemTop} stroke="#16A34A" strokeWidth="5" strokeLinecap="round" />
        <path
          d={`M100,${stemTop + 20} Q74,${stemTop + 6} 72,${stemTop + 24} Q88,${stemTop + 32} 100,${stemTop + 20} Z`}
          fill="#4ADE80"
          stroke="#15803D"
          strokeWidth="1.5"
        />
        <path
          d={`M100,${stemTop + 12} Q126,${stemTop - 2} 128,${stemTop + 16} Q112,${stemTop + 24} 100,${stemTop + 12} Z`}
          fill="#22C55E"
          stroke="#15803D"
          strokeWidth="1.5"
        />
        <circle cx="100" cy={stemTop} r={5 + outRatio * 7} fill="#F472B6" stroke="#BE185D" strokeWidth="1.5" />
        <text x="100" y="156" textAnchor="middle" fontSize="10" fontWeight="bold" fill="#FEF3C7">
          {label}
        </text>
      </svg>
    );
  }

  if (scene === 'ramp_speed') {
    const startY = Math.round(118 - valRatio * 86);
    const ballX = Math.round(48 + outRatio * 120);
    const ballY = Math.round(startY + ((ballX - 24) / 146) * (126 - startY)) - 10;
    return (
      <svg viewBox="0 0 200 160" className="w-full max-w-[220px] h-auto mx-auto rounded-xl border border-[#E2D6F8] bg-[#FAF8FF]">
        <polygon points={`24,${startY} 24,126 170,126`} fill="#E2E8F0" stroke="#64748B" strokeWidth="2.5" />
        <circle cx={Math.min(176, ballX)} cy={Math.min(116, Math.max(22, ballY))} r="11" fill={accent} stroke="#FFFFFF" strokeWidth="2" />
        <text x="100" y="148" textAnchor="middle" fontSize="10" fontWeight="bold" fill="#39245F">
          {label}
        </text>
      </svg>
    );
  }

  if (scene === 'thermal_compare') {
    const fillH = Math.max(12, Math.round(valRatio * 86));
    const hot = valRatio > 0.55;
    return (
      <svg viewBox="0 0 200 160" className="w-full max-w-[220px] h-auto mx-auto rounded-xl border border-[#E2D6F8] bg-[#FAF8FF]">
        <rect x="78" y="20" width="24" height="94" rx="12" fill="#E2E8F0" stroke="#475569" strokeWidth="2.5" />
        <rect x="82" y={108 - fillH} width="16" height={fillH} rx="8" fill={hot ? '#EF4444' : '#0EA5E9'} />
        <circle cx="90" cy="116" r="18" fill={hot ? '#EF4444' : '#0EA5E9'} stroke="#475569" strokeWidth="2.5" />
        {/* Outcome gauge bar */}
        <rect x="132" y="34" width="20" height="86" rx="8" fill="#EDE9FE" />
        <rect
          x="132"
          y={120 - Math.max(8, Math.round(outRatio * 86))}
          width="20"
          height={Math.max(8, Math.round(outRatio * 86))}
          rx="8"
          fill={accent}
        />
        <text x="100" y="150" textAnchor="middle" fontSize="10" fontWeight="bold" fill="#39245F">
          {label}
        </text>
      </svg>
    );
  }

  // Generic side-by-side comparison bar chart
  const barH = Math.max(10, Math.round(outRatio * 94));
  return (
    <svg viewBox="0 0 200 160" className="w-full max-w-[220px] h-auto mx-auto rounded-xl border border-[#E2D6F8] bg-[#FAF8FF]">
      <line x1="28" y1="126" x2="172" y2="126" stroke="#94A3B8" strokeWidth="2.5" />
      <rect x="64" y={126 - barH} width="72" height={barH} rx="10" fill={accent} />
      <text x="100" y={Math.max(20, 118 - barH)} textAnchor="middle" fontSize="12" fontWeight="bold" fill="#24163D">
        {outcome}
      </text>
      <text x="100" y="148" textAnchor="middle" fontSize="10" fontWeight="bold" fill="#39245F">
        {label}
      </text>
    </svg>
  );
};

export const ComparisonSimulatorLab: React.FC<ComparisonSimulatorLabProps> = ({ spec, onComplete }) => {
  const [valA, setValA] = useState(spec.entityA.initialValue);
  const [valB, setValB] = useState(spec.entityB.initialValue);
  const [exploredA, setExploredA] = useState(Boolean(spec.entityA.locked));
  const [exploredB, setExploredB] = useState(Boolean(spec.entityB.locked));
  const [prediction, setPrediction] = useState<'A' | 'B' | 'equal' | null>(null);
  const [checked, setChecked] = useState(false);

  const outcomeA = useMemo(() => computeOutcome(valA, spec.outcomeCurve), [valA, spec.outcomeCurve]);
  const outcomeB = useMemo(() => computeOutcome(valB, spec.outcomeCurve), [valB, spec.outcomeCurve]);
  const readyToCheck = Boolean(prediction && exploredA && exploredB);
  const isCorrect = checked && prediction === spec.correctEntityId;

  const handleCheck = () => {
    if (!readyToCheck) return;
    setChecked(true);
    onComplete?.(prediction === spec.correctEntityId);
  };

  const handleReset = () => {
    setValA(spec.entityA.initialValue);
    setValB(spec.entityB.initialValue);
    setExploredA(Boolean(spec.entityA.locked));
    setExploredB(Boolean(spec.entityB.locked));
    setPrediction(null);
    setChecked(false);
    onComplete?.(false);
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {/* Entity A */}
        <div
          className={`p-3.5 rounded-2xl border-2 space-y-2.5 transition-all ${
            exploredA ? 'bg-[#F5F2FF] border-[#7041C6]' : 'bg-[#FAF8FF] border-[#D8C7F7]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="px-2.5 py-0.5 rounded-full bg-[#7041C6] text-white text-[10px] font-extrabold">
              {spec.entityA.label}
            </span>
            <span className="text-[11px] font-extrabold text-[#39245F]">
              {spec.outcomeLabel}: {outcomeA}{spec.outcomeUnit ? ` ${spec.outcomeUnit}` : ''}
            </span>
          </div>
          <EntitySceneSvg
            scene={spec.visualScene}
            value={valA}
            min={spec.min}
            max={spec.max}
            outcome={outcomeA}
            maxOutcome={spec.outcomeCurve.maxOutcome}
            minOutcome={spec.outcomeCurve.minOutcome}
            accent="#7041C6"
            label={`${spec.variableLabel}: ${valA}${spec.unit}`}
          />
          <div className="space-y-1">
            <div className="flex justify-between text-[11px] font-bold text-[#39245F]">
              <span>{spec.variableLabel}</span>
              <span className="text-[#7041C6]">
                {valA}{spec.unit}
              </span>
            </div>
            <input
              type="range"
              min={spec.min}
              max={spec.max}
              step={spec.max - spec.min <= 20 ? 0.5 : 1}
              disabled={spec.entityA.locked}
              value={valA}
              onChange={(e) => {
                setValA(Number(e.target.value));
                setExploredA(true);
                setChecked(false);
              }}
              className="w-full accent-[#7041C6] cursor-pointer disabled:opacity-60"
            />
          </div>
        </div>

        {/* Entity B */}
        <div
          className={`p-3.5 rounded-2xl border-2 space-y-2.5 transition-all ${
            exploredB ? 'bg-amber-50/70 border-amber-500' : 'bg-[#FAF8FF] border-[#D8C7F7]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="px-2.5 py-0.5 rounded-full bg-amber-500 text-white text-[10px] font-extrabold">
              {spec.entityB.label}
            </span>
            <span className="text-[11px] font-extrabold text-[#39245F]">
              {spec.outcomeLabel}: {outcomeB}{spec.outcomeUnit ? ` ${spec.outcomeUnit}` : ''}
            </span>
          </div>
          <EntitySceneSvg
            scene={spec.visualScene}
            value={valB}
            min={spec.min}
            max={spec.max}
            outcome={outcomeB}
            maxOutcome={spec.outcomeCurve.maxOutcome}
            minOutcome={spec.outcomeCurve.minOutcome}
            accent="#F59E0B"
            label={`${spec.variableLabel}: ${valB}${spec.unit}`}
          />
          <div className="space-y-1">
            <div className="flex justify-between text-[11px] font-bold text-[#39245F]">
              <span>{spec.variableLabel}</span>
              <span className="text-amber-700">
                {valB}{spec.unit}
              </span>
            </div>
            <input
              type="range"
              min={spec.min}
              max={spec.max}
              step={spec.max - spec.min <= 20 ? 0.5 : 1}
              disabled={spec.entityB.locked}
              value={valB}
              onChange={(e) => {
                setValB(Number(e.target.value));
                setExploredB(true);
                setChecked(false);
              }}
              className="w-full accent-amber-500 cursor-pointer disabled:opacity-60"
            />
          </div>
        </div>
      </div>

      {/* Exploration nudge */}
      {(!exploredA || !exploredB) && (
        <div className="flex items-center gap-2 text-[11px] font-bold text-[#5B21B6] bg-[#F3EEFC] px-3 py-2 rounded-xl border border-[#D8C7F7]">
          <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
          <span>
            Move {!exploredA && !exploredB ? 'both sliders' : !exploredA ? `the ${spec.entityA.label} slider` : `the ${spec.entityB.label} slider`} to compare both conditions before checking your answer.
          </span>
        </div>
      )}

      {/* Prediction Selection */}
      <div className="space-y-2 p-3.5 rounded-2xl bg-white border border-[#E2D6F8]">
        <p className="text-xs font-extrabold text-[#24163D]">{spec.question}</p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {[
            { id: 'A' as const, label: spec.entityA.label },
            { id: 'B' as const, label: spec.entityB.label },
            { id: 'equal' as const, label: 'Both are Equal' },
          ].map((opt) => {
            const picked = prediction === opt.id;
            const correctChoice = checked && opt.id === spec.correctEntityId;
            const wrongChoice = checked && picked && opt.id !== spec.correctEntityId;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setPrediction(opt.id);
                  setChecked(false);
                }}
                className={`px-3 py-2.5 rounded-xl border-2 text-xs font-extrabold transition-all ${
                  correctChoice
                    ? 'bg-emerald-50 border-emerald-500 text-emerald-900'
                    : wrongChoice
                      ? 'bg-rose-50 border-rose-400 text-rose-900'
                      : picked
                        ? 'bg-[#7041C6] border-[#7041C6] text-white'
                        : 'bg-[#FAF8FF] border-[#D8C7F7] text-[#39245F] hover:border-[#7041C6]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Actions & Feedback */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={!readyToCheck}
          onClick={handleCheck}
          className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold disabled:opacity-40"
        >
          Check Answer
        </button>
        <button
          type="button"
          onClick={handleReset}
          className="px-3 py-2 rounded-xl bg-white border border-[#E2D6F8] text-xs font-bold text-[#64587A] flex items-center gap-1"
        >
          <RotateCcw className="w-3.5 h-3.5" /> Reset
        </button>
        {checked && (
          <div
            className={`w-full p-3 rounded-xl border text-xs font-bold flex items-start gap-2 ${
              isCorrect
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border-rose-200 text-rose-900'
            }`}
          >
            {isCorrect ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <XCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
            )}
            <div>
              <div className="font-extrabold">
                {isCorrect ? 'Great comparison! +1 point earned!' : 'Not quite — compare the outcomes again and try once more!'}
              </div>
              <p className="font-semibold mt-0.5 opacity-90">{spec.explanation}</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
