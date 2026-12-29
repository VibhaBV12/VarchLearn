import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { PlayCircle, Sparkles, X, CheckCircle2, Volume2, Eye, BookOpen, Move } from 'lucide-react';
import { useAdmin } from '../context/AdminContext';
import { aiContentService } from '../services/aiContentService';
import { ADMIN_API_CONFIG } from '../services/apiClient';
import { TextbookMock } from '../../../shared/types';
import { VisualCardJumbleWidget } from './VisualCardJumbleWidget';
import { VisualPairMatchWidget } from './VisualPairMatchWidget';
import { AudioPlayerWeb } from './AudioPlayerWeb';
import { ReadWriteTaskWidget } from './ReadWriteTaskWidget';
import { KinestheticActivityWidget } from './KinestheticActivityWidget';

export const MultimodalStudioModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { classes } = useAdmin();
  const navigate = useNavigate();

  const [textbooks, setTextbooks] = useState<TextbookMock[]>([]);
  const [classId, setClassId] = useState(classes[0]?.id || '');
  const [textbookId, setTextbookId] = useState('');

  useEffect(() => {
    aiContentService
      .listTextbooks()
      .then((list) => setTextbooks(list || []))
      .catch(() => {});
  }, []);
  const [subject, setSubject] = useState(classes[0]?.subjects?.[0] || 'Science');
  const [topic, setTopic] = useState('Photosynthesis');
  const [difficulty, setDifficulty] = useState<'Easy' | 'Medium' | 'Hard'>('Easy');
  const [cardLevel, setCardLevel] = useState<1 | 2 | 3>(1);
  const [quizTitle, setQuizTitle] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [blueprint, setBlueprint] = useState<any>(null);
  const [previewCardDeck, setPreviewCardDeck] = useState<any>(null);
  const [previewPairId, setPreviewPairId] = useState<string>('');
  const [previewSpotId, setPreviewSpotId] = useState<string>('');
  const [imgQuery, setImgQuery] = useState('White jasmine flower');
  const [imgMode, setImgMode] = useState<'auto' | 'real_photo' | 'ai_only'>('auto');
  const [imgLoading, setImgLoading] = useState(false);
  const [imgResult, setImgResult] = useState<{ imageUrl: string; provider: string; model: string; sourceTitle: string; cached: boolean } | null>(null);
  const [imgError, setImgError] = useState('');

  const handleTestTopicImage = async () => {
    if (!imgQuery.trim()) return;
    setImgLoading(true);
    setImgError('');
    try {
      const res = await aiContentService.generateTopicImage({
        query: imgQuery.trim(),
        subject,
        className,
        mode: imgMode,
      });
      setImgResult(res.image);
    } catch (err: any) {
      setImgError(err?.message || 'Could not generate image.');
    } finally {
      setImgLoading(false);
    }
  };

  const selectedClass = classes.find((c) => c.id === classId) || classes[0];
  const className = selectedClass?.name || 'Class 4';

  const handleGenerate = async () => {
    if (!topic.trim()) {
      setError('Please enter a topic (e.g., Photosynthesis, Fractions, Water Cycle).');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await aiContentService.generateMultimodalAssessment({
        textbookId: textbookId || undefined,
        classId: classId || undefined,
        className,
        subject,
        chapter: topic.trim(),
        topic: topic.trim(),
        difficulty,
        cardLevel,
        saveAsPendingAssessment: true,
        quizTitle: quizTitle.trim() || `${topic.trim()} — Multimodal VARK Assessment`,
      });
      setBlueprint(res.blueprint);
      setPreviewCardDeck(res.blueprint.visualCardJumble);
    } catch (err: any) {
      setError(err?.message || 'Failed to generate multimodal assessment.');
    } finally {
      setLoading(false);
    }
  };

  const handleSwitchCardLevel = async (lv: 1 | 2 | 3) => {
    setCardLevel(lv);
    if (!blueprint) return;
    try {
      const res = await aiContentService.generateVisualCardDeck({
        className,
        subject,
        topic: blueprint.topic,
        level: lv,
        difficulty: lv === 3 ? 'Hard' : lv === 2 ? 'Medium' : 'Easy',
      });
      setPreviewCardDeck(res.deck);
    } catch {}
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-3xl shadow-2xl border border-[#E2D6F8] max-w-5xl w-full max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-[#7041C6] to-[#532B9E] text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Sparkles className="w-5 h-5" />
            <div>
              <h2 className="text-lg font-extrabold">Multimodal VARK Assessment Studio</h2>
              <p className="text-[11px] opacity-90">
                Visual Card-Jumble (4/8/12) · Neural Audio→MCQ · Audio→Visual 2-Image Match · Read/Write · Kinesthetic
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl hover:bg-white/20 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5 flex-1">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold">
              {error}
            </div>
          )}

          {/* Instant Universal Topic Image Engine Tester */}
          <div className="p-4 rounded-2xl bg-indigo-50/70 border border-indigo-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-extrabold text-indigo-950 flex items-center gap-1.5">
                <Eye className="w-4 h-4 text-indigo-600" /> Universal Topic Image Engine (Any Topic → Real Cached Image)
              </div>
              <span className="text-[10px] font-bold text-indigo-700 bg-white px-2 py-0.5 rounded-full border border-indigo-200">
                Gemini/OpenAI → Wikimedia → Pollinations AI
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              <input
                value={imgQuery}
                onChange={(e) => setImgQuery(e.target.value)}
                placeholder="Type any topic (e.g. Volcano eruption, White jasmine, Solar System, Tiger)..."
                className="flex-1 min-w-[220px] px-3 py-2 rounded-xl border border-indigo-200 bg-white text-xs font-semibold"
              />
              <select
                value={imgMode}
                onChange={(e) => setImgMode(e.target.value as 'auto' | 'real_photo' | 'ai_only')}
                className="px-2.5 py-2 rounded-xl border border-indigo-200 bg-white text-xs font-bold"
              >
                <option value="auto">Auto (Best Match)</option>
                <option value="real_photo">Real Photo / Diagram</option>
                <option value="ai_only">AI Generated</option>
              </select>
              <button
                type="button"
                disabled={imgLoading}
                onClick={handleTestTopicImage}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold disabled:opacity-50"
              >
                {imgLoading ? 'Generating...' : 'Generate Picture'}
              </button>
            </div>
            {imgError && <p className="text-[11px] font-bold text-rose-700">{imgError}</p>}
            {imgResult && (
              <div className="flex flex-wrap items-center gap-4 bg-white p-3 rounded-xl border border-indigo-100">
                <img
                  src={`${ADMIN_API_CONFIG.baseUrl.replace(/\/api\/v1\/?$/, '')}${imgResult.imageUrl}`}
                  alt={imgResult.sourceTitle}
                  className="w-40 h-28 object-cover rounded-lg border border-indigo-100"
                />
                <div className="text-[11px] text-[#39245F] space-y-0.5">
                  <div className="font-extrabold">{imgResult.sourceTitle}</div>
                  <div>Provider: <strong>{imgResult.provider}</strong> ({imgResult.model})</div>
                  <div>Cache: <strong>{imgResult.cached ? 'Instant Disk Hit' : 'Newly Downloaded & Cached'}</strong></div>
                </div>
              </div>
            )}
          </div>

          {/* Setup Controls */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 bg-[#FAF8FF] p-4 rounded-2xl border border-[#E2D6F8]">
            <div>
              <label className="text-[11px] font-bold text-[#39245F]">Class / Section</label>
              <select
                value={classId}
                onChange={(e) => setClassId(e.target.value)}
                className="w-full mt-1 p-2.5 rounded-xl border border-[#E2D6F8] text-xs font-semibold bg-white"
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} (Sec {c.section})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-[11px] font-bold text-[#39245F]">Source PDF Textbook (Optional)</label>
              <select
                value={textbookId}
                onChange={(e) => setTextbookId(e.target.value)}
                className="w-full mt-1 p-2.5 rounded-xl border border-[#E2D6F8] text-xs font-semibold bg-white"
              >
                <option value="">Topic-curated (no PDF lock)</option>
                {textbooks.map((tb) => (
                  <option key={tb.id} value={tb.id}>
                    {tb.fileName} ({tb.className})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-[11px] font-bold text-[#39245F]">Subject</label>
              <input
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Science / Mathematics"
                className="w-full mt-1 p-2.5 rounded-xl border border-[#E2D6F8] text-xs font-semibold bg-white"
              />
            </div>
            <div>
              <label className="text-[11px] font-bold text-[#39245F]">Topic</label>
              <input
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="e.g. Photosynthesis, Fractions, Water Cycle"
                className="w-full mt-1 p-2.5 rounded-xl border border-[#E2D6F8] text-xs font-semibold bg-white"
              />
            </div>
            <div>
              <label className="text-[11px] font-bold text-[#39245F]">Starting Difficulty & Card Count</label>
              <select
                value={String(cardLevel)}
                onChange={(e) => {
                  const lv = Number(e.target.value) as 1 | 2 | 3;
                  setCardLevel(lv);
                  setDifficulty(lv === 3 ? 'Hard' : lv === 2 ? 'Medium' : 'Easy');
                }}
                className="w-full mt-1 p-2.5 rounded-xl border border-[#E2D6F8] text-xs font-semibold bg-white"
              >
                <option value="1">Easy · 4 Cards (2×2)</option>
                <option value="2">Medium · 8 Cards (4×2)</option>
                <option value="3">Hard · 12 Cards (4×3)</option>
              </select>
            </div>
            <div>
              <label className="text-[11px] font-bold text-[#39245F]">Quiz Title (Optional)</label>
              <input
                value={quizTitle}
                onChange={(e) => setQuizTitle(e.target.value)}
                placeholder={`${topic || 'Topic'} — Multimodal Quiz`}
                className="w-full mt-1 p-2.5 rounded-xl border border-[#E2D6F8] text-xs font-semibold bg-white"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-[11px] text-[#64587A]">
              All generated activities start in <strong>Pending_Review</strong> until a teacher approves them.
            </div>
            <button
              type="button"
              disabled={loading}
              onClick={handleGenerate}
              className="px-5 py-2.5 rounded-xl bg-[#7041C6] hover:bg-[#532B9E] text-white text-xs font-extrabold flex items-center gap-2 disabled:opacity-50"
            >
              <Sparkles className="w-4 h-4" />
              {loading ? 'Building All 4 Modalities...' : 'Generate Multimodal Assessment'}
            </button>
          </div>

          {/* LIVE TEACHER PREVIEW OF ALL 4 ENGINES */}
          {blueprint && (
            <div className="space-y-5 pt-3 border-t border-[#E2D6F8]">
              {blueprint.savedAssessmentId && (
                <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs font-bold text-emerald-900">
                    <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                    Saved as Draft (Activities: Pending_Review) — ready to test!
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      navigate(`/take-quiz/${blueprint.savedAssessmentId}`);
                    }}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold flex items-center gap-1.5"
                  >
                    <PlayCircle className="w-4 h-4" /> Launch Quiz on Desktop
                  </button>
                </div>
              )}

              {/* 1. VISUAL CARD-JUMBLE (4 / 8 / 12) */}
              {previewCardDeck && (
                <div className="space-y-2">
                  <h3 className="text-xs font-extrabold uppercase text-amber-700 flex items-center gap-1.5">
                    <Eye className="w-4 h-4" /> 1. Visual Memory Card-Jumble (Preview 4 / 8 / 12 Cards)
                  </h3>
                  <VisualCardJumbleWidget
                    spec={previewCardDeck}
                    showLevelPreview
                    onRequestLevelChange={handleSwitchCardLevel}
                  />
                </div>
              )}

              {/* 2. SPOT-THE-CORRECT DIAGRAM */}
              {blueprint.visualSpotCorrect && (
                <div className="space-y-2">
                  <h3 className="text-xs font-extrabold uppercase text-amber-700 flex items-center gap-1.5">
                    <Eye className="w-4 h-4" /> 2. Visual Diagram Accuracy Check (Teacher Audit View)
                  </h3>
                  <VisualPairMatchWidget
                    spec={blueprint.visualSpotCorrect}
                    selectedOptionId={previewSpotId}
                    onSelectOption={setPreviewSpotId}
                    showAuditNotes
                  />
                </div>
              )}

              {/* 3. AUDITORY + CROSS-MODAL AUDIO -> VISUAL */}
              {blueprint.audioToVisualMatch && (
                <div className="space-y-3">
                  <h3 className="text-xs font-extrabold uppercase text-blue-700 flex items-center gap-1.5">
                    <Volume2 className="w-4 h-4" /> 3. Audio Narration + Cross-Modal Audio→Visual Match
                  </h3>
                  {blueprint.audioToVisualMatch.audioMeta?.fallbackReason && (
                    <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
                      <strong>Audio Engine Note:</strong> {blueprint.audioToVisualMatch.audioMeta.fallbackReason}
                    </div>
                  )}
                  <AudioPlayerWeb
                    audioTitle={blueprint.audioToVisualMatch.title}
                    narrationScript={blueprint.narrationScript}
                    audioMeta={blueprint.audioToVisualMatch.audioMeta}
                    audioBaseUrl={ADMIN_API_CONFIG.baseUrl.replace(/\/api\/v1\/?$/, '')}
                  />
                  <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-xs space-y-1">
                    <div className="font-extrabold text-blue-900">Audio→MCQ Question:</div>
                    <p>{blueprint.audioMcq.prompt}</p>
                    <p className="text-blue-700 font-semibold">
                      Correct: {blueprint.audioMcq.options[blueprint.audioMcq.correctIndex]}
                    </p>
                  </div>
                  {blueprint.audioToVisualMatch.visualMatch && (
                    <VisualPairMatchWidget
                      spec={blueprint.audioToVisualMatch.visualMatch}
                      label="Cross-Modal Audio→Visual Question (Teacher sees mutation note; students do NOT):"
                      selectedOptionId={previewPairId}
                      onSelectOption={setPreviewPairId}
                      showAuditNotes
                    />
                  )}
                </div>
              )}

              {/* 4. READ/WRITE SUITE */}
              {blueprint.readWriteTask && (
                <div className="space-y-2">
                  <h3 className="text-xs font-extrabold uppercase text-purple-700 flex items-center gap-1.5">
                    <BookOpen className="w-4 h-4" /> 4. Read/Write Lab ({blueprint.readWriteTask.mode})
                  </h3>
                  <ReadWriteTaskWidget spec={blueprint.readWriteTask} />
                </div>
              )}

              {/* 5. KINESTHETIC */}
              <div className="space-y-2">
                <h3 className="text-xs font-extrabold uppercase text-emerald-700 flex items-center gap-1.5">
                  <Move className="w-4 h-4" /> 5. Kinesthetic Interactive Activity
                </h3>
                <KinestheticActivityWidget
                  spec={blueprint.kinestheticTask}
                  topic={blueprint.topic}
                  subject={blueprint.subject}
                  className={blueprint.className}
                />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
