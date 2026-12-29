import React from 'react';
import { CheckCircle2, Eye, AlertTriangle } from 'lucide-react';
import { VisualPairChoiceSpec } from '../../../shared/types';
import { sanitizeSvgForBrowser } from './VisualQuestionCard';

export interface VisualPairMatchWidgetProps {
  spec: VisualPairChoiceSpec;
  selectedOptionId?: string;
  onSelectOption: (optionId: string) => void;
  /** Only set true inside Teacher Review / Preview! Never true in student quiz runner. */
  showAuditNotes?: boolean;
  disabled?: boolean;
  label?: string;
  className?: string;
}

export const VisualPairMatchWidget: React.FC<VisualPairMatchWidgetProps> = ({
  spec,
  selectedOptionId,
  onSelectOption,
  showAuditNotes = false,
  disabled = false,
  label = 'Compare Diagrams & Choose the Correct One',
  className = '',
}) => {
  return (
    <div className={`space-y-3 ${className}`}>
      <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#39245F]">
        <Eye className="w-4 h-4 text-[#7041C6]" />
        <span>{label}</span>
      </div>

      <div className={`grid grid-cols-1 ${spec.options.length === 2 ? 'sm:grid-cols-2' : 'sm:grid-cols-2'} gap-4`}>
        {spec.options.map((opt) => {
          const picked = selectedOptionId === opt.id;
          const isTeacherCorrect = showAuditNotes && spec.correctOptionId === opt.id;
          const safeSvg = opt.svgMarkup ? sanitizeSvgForBrowser(opt.svgMarkup) : null;

          return (
            <button
              key={opt.id}
              type="button"
              disabled={disabled}
              onClick={() => onSelectOption(opt.id)}
              className={`text-left rounded-2xl border-2 p-3 transition-all space-y-2 relative ${
                picked
                  ? 'border-[#7041C6] bg-[#F3EEFC] shadow-md ring-2 ring-purple-200'
                  : isTeacherCorrect
                    ? 'border-emerald-500 bg-emerald-50/40'
                    : 'border-[#E2D6F8] bg-white hover:border-[#B69AE8]'
              }`}
            >
              <div className="flex items-center justify-between">
                <span
                  className={`px-2.5 py-0.5 rounded-full text-xs font-extrabold ${
                    picked
                      ? 'bg-[#7041C6] text-white'
                      : isTeacherCorrect
                        ? 'bg-emerald-600 text-white'
                        : 'bg-[#FAF8FF] text-[#39245F] border border-[#E2D6F8]'
                  }`}
                >
                  {opt.label}
                </span>
                {picked && <CheckCircle2 className="w-4 h-4 text-[#7041C6]" />}
                {isTeacherCorrect && !picked && (
                  <span className="text-[10px] font-bold text-emerald-700">✓ Correct Diagram</span>
                )}
              </div>

              <div className="rounded-xl bg-white border border-[#F0E9FC] p-1 overflow-hidden">
                {opt.imageUrl ? (
                  <img src={opt.imageUrl} alt={opt.altText} className="w-full h-auto rounded-lg" />
                ) : safeSvg ? (
                  <div
                    className="w-full [&>svg]:w-full [&>svg]:h-auto"
                    dangerouslySetInnerHTML={{ __html: safeSvg }}
                  />
                ) : (
                  <div className="h-32 flex items-center justify-center text-xs text-[#64587A]">
                    {opt.altText}
                  </div>
                )}
              </div>

              {showAuditNotes && opt.factualMutation && (
                <div className="p-2 rounded-lg bg-amber-50 border border-amber-200 text-[10px] text-amber-900 flex items-start gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                  <span>
                    <strong>Teacher note (distractor mutation):</strong> {opt.factualMutation}
                  </span>
                </div>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
};
