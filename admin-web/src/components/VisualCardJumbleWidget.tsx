import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Eye, RotateCcw, Shuffle, Sparkles, CheckCircle2, XCircle } from 'lucide-react';
import { VisualCardItem, VisualCardJumbleSpec } from '../../../shared/types';
import { sanitizeSvgForBrowser } from './VisualQuestionCard';

export interface VisualCardJumbleWidgetProps {
  spec: VisualCardJumbleSpec;
  showLevelPreview?: boolean;
  onSelectResult?: (result: {
    selectedCardId: string;
    isCorrect: boolean;
    gridSize: 4 | 8 | 12;
    peekDurationSec: number;
    shuffleCompleted: boolean;
    timeSpentSec: number;
  }) => void;
  onRequestLevelChange?: (level: 1 | 2 | 3) => void;
  className?: string;
}

function CardArtwork({ card }: { card: VisualCardItem }) {
  const safeSvg = useMemo(
    () => (card.svgMarkup ? sanitizeSvgForBrowser(card.svgMarkup) : null),
    [card.svgMarkup]
  );

  if (card.imageUrl) {
    return (
      <img
        src={card.imageUrl}
        alt={card.label}
        className="w-full h-full object-contain rounded-xl"
      />
    );
  }
  if (safeSvg) {
    return (
      <div
        className="w-full h-full flex items-center justify-center [&>svg]:w-full [&>svg]:h-full"
        dangerouslySetInnerHTML={{ __html: safeSvg }}
      />
    );
  }
  return (
    <div className="w-full h-full rounded-xl bg-purple-100 flex items-center justify-center text-2xl font-extrabold text-purple-700">
      {card.label.slice(0, 2).toUpperCase()}
    </div>
  );
}

function shuffleWithNewOrder<T>(arr: T[]): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export const VisualCardJumbleWidget: React.FC<VisualCardJumbleWidgetProps> = ({
  spec,
  showLevelPreview = false,
  onSelectResult,
  onRequestLevelChange,
  className = '',
}) => {
  const [phase, setPhase] = useState<'peek' | 'jumble' | 'select' | 'done'>('peek');
  const [remainingMs, setRemainingMs] = useState(spec.peekDurationSec * 1000);
  const [shuffledCards, setShuffledCards] = useState<VisualCardItem[]>(spec.cards);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [jumbleTick, setJumbleTick] = useState(0);
  const selectStartRef = useRef<number>(Date.now());

  const targetCard = useMemo(
    () => spec.cards.find((c) => c.id === spec.targetCardId) || spec.cards[0],
    [spec.cards, spec.targetCardId]
  );

  // Reset cleanly whenever spec or target changes
  useEffect(() => {
    setPhase('peek');
    setSelectedId(null);
    setRemainingMs(spec.peekDurationSec * 1000);
    setShuffledCards(spec.cards);
    setJumbleTick(0);
  }, [spec.targetCardId, spec.gridSize, spec.peekDurationSec, spec.cards]);

  // Countdown during memorize phase
  useEffect(() => {
    if (phase !== 'peek') return;
    const totalMs = spec.peekDurationSec * 1000;
    const start = Date.now();
    const timer = window.setInterval(() => {
      const elapsed = Date.now() - start;
      const left = Math.max(0, totalMs - elapsed);
      setRemainingMs(left);
      if (left <= 0) {
        window.clearInterval(timer);
        setPhase('jumble');
      }
    }, 60);
    return () => window.clearInterval(timer);
  }, [phase, spec.peekDurationSec]);

  // Smooth jumble/shuffle animation phase before unlocking grid
  useEffect(() => {
    if (phase !== 'jumble') return;
    const shuffleInterval = window.setInterval(() => {
      setJumbleTick((t) => t + 1);
      setShuffledCards((prev) => shuffleWithNewOrder(prev));
    }, 280);
    const doneTimer = window.setTimeout(() => {
      window.clearInterval(shuffleInterval);
      setShuffledCards(shuffleWithNewOrder(spec.cards));
      selectStartRef.current = Date.now();
      setPhase('select');
    }, 1250);
    return () => {
      window.clearInterval(shuffleInterval);
      window.clearTimeout(doneTimer);
    };
  }, [phase, spec.cards]);

  const handlePick = (card: VisualCardItem) => {
    if (phase !== 'select') return;
    const elapsedSec = Math.max(0.5, Math.round(((Date.now() - selectStartRef.current) / 1000) * 10) / 10);
    const isCorrect = card.id === targetCard.id;
    setSelectedId(card.id);
    setPhase('done');
    onSelectResult?.({
      selectedCardId: card.id,
      isCorrect,
      gridSize: spec.gridSize,
      peekDurationSec: spec.peekDurationSec,
      shuffleCompleted: true,
      timeSpentSec: elapsedSec,
    });
  };

  const handleReplay = () => {
    setPhase('peek');
    setSelectedId(null);
    setRemainingMs(spec.peekDurationSec * 1000);
  };

  const colsClass =
    spec.gridSize === 4
      ? 'grid-cols-2 max-w-md mx-auto'
      : spec.gridSize === 8
        ? 'grid-cols-2 sm:grid-cols-4'
        : 'grid-cols-3 sm:grid-cols-4';

  const peekPct = Math.max(0, Math.min(100, (remainingMs / (spec.peekDurationSec * 1000)) * 100));

  return (
    <div className={`rounded-2xl border-2 border-[#E2D6F8] bg-gradient-to-br from-[#FAF8FF] via-white to-[#F3EEFC] p-4 sm:p-5 space-y-4 ${className}`}>
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center">
            {phase === 'jumble' ? <Shuffle className="w-4 h-4 animate-spin" /> : <Eye className="w-4 h-4" />}
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h4 className="text-sm font-extrabold text-[#24163D]">Visual Memory Card Challenge</h4>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-purple-100 text-purple-800">
                Level {spec.level} · {spec.gridSize} Cards
              </span>
            </div>
            <p className="text-[11px] text-[#64587A]">
              {phase === 'peek'
                ? 'Memorize this exact card before it hides and shuffles!'
                : phase === 'jumble'
                  ? 'Cards are shuffling... keep your eyes sharp!'
                  : phase === 'select'
                    ? `Tap the exact card you saw among these ${spec.gridSize} cards.`
                    : selectedId === targetCard.id
                      ? 'Great visual memory! You spotted the exact card.'
                      : `Good try! The target card was "${targetCard.label}".`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {showLevelPreview && onRequestLevelChange && (
            <div className="flex items-center gap-1 bg-white border border-[#E2D6F8] rounded-xl p-0.5">
              {([1, 2, 3] as const).map((lv) => (
                <button
                  key={lv}
                  type="button"
                  onClick={() => onRequestLevelChange(lv)}
                  className={`px-2 py-1 rounded-lg text-[10px] font-bold ${
                    spec.level === lv ? 'bg-[#7041C6] text-white' : 'text-[#64587A] hover:bg-purple-50'
                  }`}
                >
                  {lv === 1 ? '4 cards' : lv === 2 ? '8 cards' : '12 cards'}
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            onClick={handleReplay}
            className="px-2.5 py-1.5 rounded-xl bg-white border border-[#E2D6F8] text-[#7041C6] text-[11px] font-bold flex items-center gap-1 hover:bg-purple-50"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Replay
          </button>
        </div>
      </div>

      {/* PHASE 1: PEEK TARGET CARD */}
      {phase === 'peek' && targetCard && (
        <div className="flex flex-col items-center space-y-3 py-2">
          <div className="w-40 h-40 sm:w-48 sm:h-48 rounded-3xl bg-white border-4 border-[#7041C6] shadow-xl p-3 flex flex-col items-center justify-center gap-2 transition-transform">
            <div className="w-28 h-28 sm:w-32 sm:h-32">
              <CardArtwork card={targetCard} />
            </div>
            <span className="text-xs font-extrabold text-[#39245F] text-center">{targetCard.label}</span>
          </div>
          <div className="w-56 space-y-1">
            <div className="w-full h-2.5 rounded-full bg-[#E2D6F8] overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-[#7041C6] to-amber-500 transition-all duration-75"
                style={{ width: `${peekPct}%` }}
              />
            </div>
            <div className="flex justify-between text-[10px] font-bold text-[#64587A]">
              <span>Remember this card!</span>
              <span>{(remainingMs / 1000).toFixed(1)}s</span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setPhase('jumble')}
            className="px-4 py-1.5 rounded-xl bg-[#7041C6] text-white text-xs font-bold flex items-center gap-1.5 hover:bg-[#5B21B6]"
          >
            <Sparkles className="w-3.5 h-3.5" /> I Remember It — Shuffle Now!
          </button>
        </div>
      )}

      {/* PHASE 2: JUMBLE / SHUFFLE ANIMATION */}
      {phase === 'jumble' && (
        <div className={`grid ${colsClass} gap-3 py-2`}>
          {shuffledCards.map((c, idx) => (
            <div
              key={`${c.id}-${idx}`}
              className={`aspect-square rounded-2xl border-2 border-[#7041C6] bg-gradient-to-br from-[#7041C6] to-[#532B9E] text-white flex flex-col items-center justify-center shadow-md transition-transform duration-200 ${
                (idx + jumbleTick) % 2 === 0 ? '-rotate-2 scale-95' : 'rotate-2 scale-100'
              }`}
            >
              <Shuffle className="w-6 h-6 opacity-80" />
              <span className="text-[10px] font-extrabold mt-1 opacity-90">?</span>
            </div>
          ))}
        </div>
      )}

      {/* PHASE 3 & 4: RECALL SELECTION GRID & FEEDBACK */}
      {(phase === 'select' || phase === 'done') && (
        <div className={`grid ${colsClass} gap-3 py-1`}>
          {shuffledCards.map((card) => {
            const isPicked = selectedId === card.id;
            const isTarget = card.id === targetCard.id;
            let borderCls = 'border-[#E2D6F8] bg-white hover:border-[#7041C6] hover:shadow-md';
            if (phase === 'done') {
              if (isTarget) borderCls = 'border-emerald-500 bg-emerald-50 ring-2 ring-emerald-200';
              else if (isPicked) borderCls = 'border-rose-500 bg-rose-50 ring-2 ring-rose-200';
              else borderCls = 'border-[#E2D6F8] bg-white opacity-60';
            }
            return (
              <button
                key={card.id}
                type="button"
                disabled={phase === 'done'}
                onClick={() => handlePick(card)}
                className={`relative rounded-2xl border-2 p-2.5 flex flex-col items-center justify-center gap-1.5 transition-all ${borderCls}`}
              >
                <div className="w-20 h-20 sm:w-24 sm:h-24">
                  <CardArtwork card={card} />
                </div>
                {(spec.showLabelsDuringRecall || phase === 'done') && (
                  <span className="text-[11px] font-bold text-[#39245F] text-center leading-tight">
                    {card.label}
                  </span>
                )}
                {phase === 'done' && isTarget && (
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 absolute top-2 right-2" />
                )}
                {phase === 'done' && isPicked && !isTarget && (
                  <XCircle className="w-5 h-5 text-rose-600 absolute top-2 right-2" />
                )}
              </button>
            );
          })}
        </div>
      )}

      {phase === 'done' && (
        <div
          className={`p-3 rounded-xl text-xs font-semibold border ${
            selectedId === targetCard.id
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-amber-50 border-amber-200 text-amber-950'
          }`}
        >
          {spec.explanation}
        </div>
      )}
    </div>
  );
};
