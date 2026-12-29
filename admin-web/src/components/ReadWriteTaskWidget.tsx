import React, { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, BookOpen, PenTool } from 'lucide-react';
import { ReadWriteTaskSpec } from '../../../shared/types';

export interface ReadWriteTaskWidgetProps {
  spec: ReadWriteTaskSpec & {
    sequence?: {
      prompt: string;
      orderedSentences?: string[];
      shuffledSentences?: string[];
    };
  };
  /** For cloze pick */
  selectedCloze?: string;
  onSelectCloze?: (word: string) => void;
  /** For sentence ordering */
  orderedItems?: string[];
  onOrderChange?: (items: string[]) => void;
  /** For short written response */
  writtenText?: string;
  onWrittenChange?: (text: string, wordCount: number) => void;
  className?: string;
}

export const ReadWriteTaskWidget: React.FC<ReadWriteTaskWidgetProps> = ({
  spec,
  selectedCloze,
  onSelectCloze,
  orderedItems,
  onOrderChange,
  writtenText = '',
  onWrittenChange,
  className = '',
}) => {
  const initialSeq =
    orderedItems && orderedItems.length > 0
      ? orderedItems
      : spec.sequence?.shuffledSentences || spec.sequence?.orderedSentences || [];
  const [seqList, setSeqList] = useState<string[]>(initialSeq);

  useEffect(() => {
    setSeqList(
      orderedItems && orderedItems.length > 0
        ? orderedItems
        : spec.sequence?.shuffledSentences || spec.sequence?.orderedSentences || []
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spec.title, spec.mode]);

  const moveItem = (idx: number, delta: -1 | 1) => {
    const nextIdx = idx + delta;
    if (nextIdx < 0 || nextIdx >= seqList.length) return;
    const copy = [...seqList];
    [copy[idx], copy[nextIdx]] = [copy[nextIdx], copy[idx]];
    setSeqList(copy);
    onOrderChange?.(copy);
  };

  const wordsCount = writtenText.trim() ? writtenText.trim().split(/\s+/).length : 0;

  return (
    <div className={`space-y-4 ${className}`}>
      {/* Reading Passage Card */}
      <div className="p-4 rounded-2xl bg-purple-50 border border-purple-200 space-y-2.5">
        <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#39245F]">
          <BookOpen className="w-4 h-4 text-[#7041C6]" />
          <span>{spec.title || 'Read Carefully'}</span>
        </div>
        <p className="text-sm text-[#24163D] leading-relaxed">{spec.passage}</p>
        {spec.vocabularyTerms && spec.vocabularyTerms.length > 0 && (
          <div className="flex flex-wrap gap-2 pt-1">
            {spec.vocabularyTerms.map((v, i) => (
              <span
                key={i}
                className="px-2.5 py-1 rounded-lg bg-white border border-purple-200 text-[11px] text-[#39245F]"
              >
                <strong>{v.term}:</strong> {v.definition}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Mode 1: Cloze Fill-in-the-Blank */}
      {spec.mode === 'cloze' && spec.cloze && (
        <div className="p-4 rounded-2xl bg-white border-2 border-[#E2D6F8] space-y-3">
          <p className="text-sm font-bold text-[#24163D] leading-relaxed">
            {spec.cloze.textBefore}
            <span className="inline-block min-w-[96px] mx-1 px-3 py-0.5 border-b-2 border-[#7041C6] bg-[#F3EEFC] text-[#7041C6] text-center font-extrabold rounded">
              {selectedCloze || '______'}
            </span>
            {spec.cloze.textAfter}
          </p>
          <div className="flex flex-wrap gap-2">
            {spec.cloze.pool.map((word) => {
              const active = selectedCloze === word;
              return (
                <button
                  key={word}
                  type="button"
                  onClick={() => onSelectCloze?.(word)}
                  className={`px-3.5 py-2 rounded-xl border-2 text-xs font-extrabold transition-all ${
                    active
                      ? 'border-[#7041C6] bg-[#7041C6] text-white shadow-sm'
                      : 'border-[#E2D6F8] bg-[#FAF8FF] text-[#39245F] hover:border-[#7041C6]'
                  }`}
                >
                  {word}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Mode 2: Sentence / Process Ordering */}
      {spec.mode === 'sequence' && spec.sequence && (
        <div className="p-4 rounded-2xl bg-white border-2 border-[#E2D6F8] space-y-2.5">
          <p className="text-xs font-extrabold text-[#39245F]">{spec.sequence.prompt}</p>
          {seqList.map((sentence, idx) => (
            <div
              key={`${idx}-${sentence.slice(0, 12)}`}
              className="flex items-center justify-between gap-2 p-3 rounded-xl bg-[#FAF8FF] border border-[#E2D6F8]"
            >
              <div className="flex items-center gap-2.5">
                <span className="w-6 h-6 rounded-full bg-[#7041C6] text-white text-[11px] font-extrabold flex items-center justify-center shrink-0">
                  {idx + 1}
                </span>
                <span className="text-xs font-semibold text-[#24163D]">{sentence}</span>
              </div>
              <div className="flex gap-1 shrink-0">
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => moveItem(idx, -1)}
                  className="p-1.5 rounded-lg bg-white border border-[#E2D6F8] text-[#39245F] disabled:opacity-30"
                  title="Move up"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={idx === seqList.length - 1}
                  onClick={() => moveItem(idx, 1)}
                  className="p-1.5 rounded-lg bg-white border border-[#E2D6F8] text-[#39245F] disabled:opacity-30"
                  title="Move down"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Mode 3: Short Written Explanation */}
      {spec.mode === 'short_answer' && spec.shortAnswer && (
        <div className="p-4 rounded-2xl bg-white border-2 border-[#E2D6F8] space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold text-[#39245F] flex items-center gap-1.5">
              <PenTool className="w-3.5 h-3.5 text-[#7041C6]" /> Write Your Answer
            </span>
            <span
              className={`text-[11px] font-bold ${
                wordsCount >= spec.shortAnswer.minWords ? 'text-emerald-700' : 'text-[#64587A]'
              }`}
            >
              {wordsCount} / {spec.shortAnswer.minWords}+ words
            </span>
          </div>
          <p className="text-sm font-bold text-[#24163D]">{spec.shortAnswer.prompt}</p>
          <textarea
            value={writtenText}
            onChange={(e) => {
              const val = e.target.value;
              const count = val.trim() ? val.trim().split(/\s+/).length : 0;
              onWrittenChange?.(val, count);
            }}
            rows={4}
            placeholder="Write a clear explanation in your own words..."
            className="w-full rounded-xl border-2 border-[#E2D6F8] focus:border-[#7041C6] p-3 text-sm text-[#24163D] outline-none"
          />
          {spec.shortAnswer.rubricCriteria?.length > 0 && (
            <div className="text-[11px] text-[#64587A] space-y-0.5">
              <span className="font-bold text-[#39245F]">Checklist:</span>
              <ul className="list-disc list-inside">
                {spec.shortAnswer.rubricCriteria.map((c, i) => (
                  <li key={i}>{c}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
