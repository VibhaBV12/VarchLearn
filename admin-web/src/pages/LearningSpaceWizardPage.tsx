import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Eye,
  Loader2,
  Move,
  PenTool,
  PlayCircle,
  Share2,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
} from 'lucide-react';
import { useAdmin } from '../context/AdminContext';
import {
  aiContentService,
  GeneratedAssessmentData,
  RagSourceReference,
} from '../services/aiContentService';
import { DifficultyLevel, ModalityKey, TextbookMock } from '../../../shared/types';
import { VisualDiagramViewer } from '../components/VisualDiagramViewer';
import { AudioPlayerWeb } from '../components/AudioPlayerWeb';
import { VisualQuestionCard, resolveVisualDiagram } from '../components/VisualQuestionCard';
import { KinestheticActivityWidget } from '../components/KinestheticActivityWidget';
import { MODALITY_META } from '../../../shared/constants/theme';

const STEPS = [
  { id: 1, label: 'Materials & Class' },
  { id: 2, label: 'VARK Learning Pack' },
  { id: 3, label: 'Questionnaire' },
  { id: 4, label: 'Ready & Share' },
];

export const LearningSpaceWizardPage: React.FC = () => {
  const { classes, refreshAssessments, refreshActivities } = useAdmin();
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);

  // Step 1: Class / Section / Subject / Material
  const [selectedClassIds, setSelectedClassIds] = useState<string[]>([]);
  const [subject, setSubject] = useState('Mathematics');
  const [difficulty, setDifficulty] = useState<DifficultyLevel>('Medium');
  const [questionCount, setQuestionCount] = useState(8);

  const [sourceMode, setSourceMode] = useState<'existing' | 'upload'>('existing');
  const [textbooks, setTextbooks] = useState<TextbookMock[]>([]);
  const [loadingBooks, setLoadingBooks] = useState(false);
  const [selectedTextbookId, setSelectedTextbookId] = useState('');
  const [selectedChapterId, setSelectedChapterId] = useState('');
  const [selectedTopicId, setSelectedTopicId] = useState('');
  const [customTopic, setCustomTopic] = useState('');

  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);

  // Generation state
  const [generating, setGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  // Step 2: Generated VARK Pack
  const [spaceResult, setSpaceResult] = useState<{
    usedRag: boolean;
    totalDurationMs: number;
    conceptTitle: string;
    conceptExplanation: string;
    modalities: any;
    sourceReferences: RagSourceReference[];
    retrievalDiagnostics: any;
    source: string;
  } | null>(null);

  // Step 3: Draft Questionnaire
  const [draftAssessment, setDraftAssessment] = useState<GeneratedAssessmentData | null>(null);
  const [saving, setSaving] = useState(false);
  const [regenVisualIdx, setRegenVisualIdx] = useState<number | null>(null);
  const [regenKinIdx, setRegenKinIdx] = useState<number | null>(null);
  const [step2Svg, setStep2Svg] = useState<string | null>(null);
  const [generatingStep2Svg, setGeneratingStep2Svg] = useState(false);

  const handleRegenerateKinesthetic = async (idx: number) => {
    if (!draftAssessment) return;
    const q: any = draftAssessment.questions[idx];
    if (!q) return;
    setRegenKinIdx(idx);
    setErrorMsg('');
    try {
      const kinQs = draftAssessment.questions.filter((item) => item.modality === 'kinesthetic');
      const portionIndex = Math.max(0, kinQs.indexOf(q));
      const anchorSpec: any = portionIndex > 0 ? (kinQs[0] as any)?.kinestheticActivity : null;

      const res = await aiContentService.generateKinestheticActivity({
        className: draftAssessment.className || derivedClassName,
        subject: draftAssessment.subject || subject,
        topic: draftAssessment.topic || activeTopicTitle,
        contextSnippet: q.contextSnippet || null,
        prompt: q.prompt,
        options: q.options,
        correctAnswer: typeof q.correctIndex === 'number' && q.options?.[q.correctIndex] ? q.options[q.correctIndex] : undefined,
        forceRefresh: true,
        portionIndex,
        ...(anchorSpec
          ? {
              lockedKind: anchorSpec.kind,
              lockedLabType: anchorSpec.mathLab?.labType,
              previousActivity: { title: anchorSpec.title },
            }
          : {}),
      });
      if (res?.activity) {
        const nextQs = draftAssessment.questions.map((item, i) =>
          i === idx ? { ...item, kinestheticActivity: res.activity } : item
        );
        setDraftAssessment({ ...draftAssessment, questions: nextQs });
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not regenerate kinesthetic activity.');
    } finally {
      setRegenKinIdx(null);
    }
  };

  const handleGenerateStep2Diagram = async () => {
    if (!spaceResult) return;
    setGeneratingStep2Svg(true);
    setErrorMsg('');
    try {
      const res = await aiContentService.generateVisualDiagram({
        className: derivedClassName,
        subject,
        topic: spaceResult.conceptTitle || activeTopicTitle,
        contextSnippet: spaceResult.conceptExplanation,
        prompt: `Create an impressive, clear educational diagram explaining "${spaceResult.conceptTitle || activeTopicTitle}" for ${derivedClassName} ${subject} students.`,
        forceAi: true,
      });
      if (res?.diagram?.svgMarkup) {
        setStep2Svg(res.diagram.svgMarkup);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not generate diagram.');
    } finally {
      setGeneratingStep2Svg(false);
    }
  };

  const handleRegenerateQuestionVisual = async (idx: number) => {
    if (!draftAssessment) return;
    const q = draftAssessment.questions[idx];
    if (!q) return;
    setRegenVisualIdx(idx);
    setErrorMsg('');
    try {
      const res = await aiContentService.generateVisualDiagram({
        className: draftAssessment.className || derivedClassName,
        subject: draftAssessment.subject || subject,
        topic: draftAssessment.topic || activeTopicTitle,
        contextSnippet: q.contextSnippet || null,
        prompt: q.prompt,
        options: q.options,
        correctAnswer: typeof q.correctIndex === 'number' && q.options?.[q.correctIndex] ? q.options[q.correctIndex] : undefined,
        forceAi: true,
      });
      if (res?.diagram) {
        const nextQs = draftAssessment.questions.map((item, i) =>
          i === idx ? { ...item, visualDiagram: res.diagram } : item
        );
        setDraftAssessment({ ...draftAssessment, questions: nextQs });
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not regenerate diagram for this question.');
    } finally {
      setRegenVisualIdx(null);
    }
  };

  // Step 4: Quiz Ready
  const [createdAssessmentId, setCreatedAssessmentId] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (selectedClassIds.length === 0 && classes.length > 0) {
      const cls4 = classes.find((c) => c.gradeLevel === 4) || classes[0];
      setSelectedClassIds([cls4.id]);
    }
  }, [classes, selectedClassIds.length]);

  useEffect(() => {
    let active = true;
    setLoadingBooks(true);
    aiContentService
      .listTextbooks()
      .then((list) => {
        if (!active) return;
        const PILOT_IDS = ['cmwwaq89n0001ovn3goxjvspb', 'cmwwe9l0h00015yd80c4w7qei'];
        const sorted = [...list].sort((a, b) => {
          const ap = PILOT_IDS.includes(a.id) ? 0 : 1;
          const bp = PILOT_IDS.includes(b.id) ? 0 : 1;
          if (ap !== bp) return ap - bp;
          return (b.chapters?.length || 0) - (a.chapters?.length || 0);
        });
        setTextbooks(sorted);
        const defaultTb = sorted.find((t) => t.id === 'cmwwaq89n0001ovn3goxjvspb') || sorted[0];
        if (defaultTb) {
          setSelectedTextbookId(defaultTb.id);
          setSubject(defaultTb.subject || 'Mathematics');
          const ch9 = defaultTb.chapters.find((c) => c.number === 9) || defaultTb.chapters[0];
          if (ch9) {
            setSelectedChapterId(ch9.id);
            setSelectedTopicId(ch9.topics[0]?.id || '');
          }
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingBooks(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const currentTextbook = textbooks.find((t) => t.id === selectedTextbookId) || null;
  const currentChapter = currentTextbook?.chapters.find((c) => c.id === selectedChapterId) || null;
  const currentTopic = currentChapter?.topics.find((t) => t.id === selectedTopicId) || null;

  const primaryClass = classes.find((c) => c.id === selectedClassIds[0]);
  const derivedClassName = currentTextbook?.className || primaryClass?.name || 'Class 4';
  const activeChapterTitle = currentChapter ? `Chapter ${currentChapter.number}: ${currentChapter.title}` : 'Learning Unit';
  const activeTopicTitle = customTopic.trim() || currentTopic?.title || currentChapter?.title || 'Core Concept';

  const toggleClassId = (id: string) => {
    setSelectedClassIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleUploadPdf = async () => {
    if (!uploadFile) {
      setErrorMsg('Please select a PDF document from your computer.');
      return;
    }
    setUploading(true);
    setErrorMsg('');
    try {
      const book = await aiContentService.simulatePdfExtraction({
        file: uploadFile,
        fileName: uploadFile.name,
        className: primaryClass?.name || 'Class 4',
        subject,
      });
      setTextbooks((prev) => [book, ...prev]);
      setSelectedTextbookId(book.id);
      const firstCh = book.chapters[0];
      setSelectedChapterId(firstCh?.id || '');
      setSelectedTopicId(firstCh?.topics[0]?.id || '');
      setSourceMode('existing');
      setStatusMsg(`Uploaded & read "${book.fileName}" (${book.chapters.length} chapters detected).`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to upload document.');
    } finally {
      setUploading(false);
    }
  };

  const handleGenerateFlow = async () => {
    setErrorMsg('');
    setStatusMsg('');
    if (selectedClassIds.length === 0) {
      setErrorMsg('Please choose at least one Class / Section.');
      return;
    }
    if (!activeTopicTitle) {
      setErrorMsg('Please select or enter a topic.');
      return;
    }

    setGenerating(true);
    try {
      const res = await aiContentService.generateLearningSpace({
        textbookId: selectedTextbookId || undefined,
        className: derivedClassName,
        subject,
        chapter: activeChapterTitle,
        topic: activeTopicTitle,
        questionCount,
        difficulty,
      });

      setSpaceResult({
        usedRag: res.usedRag,
        totalDurationMs: res.totalDurationMs,
        conceptTitle: res.learningSpace.conceptTitle,
        conceptExplanation: res.learningSpace.conceptExplanation,
        modalities: res.learningSpace.modalities,
        sourceReferences: res.learningSpace.sourceReferences || [],
        retrievalDiagnostics: res.learningSpace.retrievalDiagnostics,
        source: res.learningSpace.source,
      });
      setDraftAssessment(res.assessmentDraft);
      setStep2Svg(null);
      setStep(2);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to generate learning space & quiz.');
    } finally {
      setGenerating(false);
    }
  };

  const handleRemoveQuestion = (idx: number) => {
    if (!draftAssessment) return;
    const nextQs = draftAssessment.questions.filter((_, i) => i !== idx);
    const cov = { visual: 0, auditory: 0, read_write: 0, kinesthetic: 0 };
    for (const q of nextQs) {
      cov[q.modality] = (cov[q.modality] || 0) + 1;
    }
    setDraftAssessment({
      ...draftAssessment,
      questions: nextQs,
      totalQuestions: nextQs.length,
      totalMarks: nextQs.reduce((s, q) => s + (q.marks || 1), 0),
      modalityCoverage: cov,
    });
  };

  const handleFinalizeQuiz = async () => {
    if (!draftAssessment || selectedClassIds.length === 0) return;
    setSaving(true);
    setErrorMsg('');
    try {
      const res = await aiContentService.saveGeneratedAssessment({
        assessment: draftAssessment,
        classIds: selectedClassIds,
        publishNow: true,
      });
      setCreatedAssessmentId(res.assessmentId);
      await Promise.all([refreshAssessments(), refreshActivities()]);
      setStep(4);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not finalize quiz.');
    } finally {
      setSaving(false);
    }
  };

  const shareUrl = createdAssessmentId
    ? `${window.location.origin}/quiz/${createdAssessmentId}`
    : '';

  const copyShareUrl = () => {
    if (!shareUrl) return;
    navigator.clipboard?.writeText(shareUrl).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const modalities = spaceResult?.modalities;
  const visualMod = modalities?.visual;
  const auditoryMod = modalities?.auditory;
  const readWriteMod = modalities?.readWrite;
  const kinestheticMod = modalities?.kinesthetic;

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* Header & Stepper */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold text-[#39245F]">
              Create a Learning Space & Quiz
            </h1>
            <p className="text-sm text-[#64587A]">
              One simple guided flow: upload material, generate VARK content, review questions, and share or run on desktop.
            </p>
          </div>
          <Link to="/" className="text-xs font-bold text-[#7041C6] hover:underline flex items-center gap-1">
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Dashboard
          </Link>
        </div>

        <div className="bg-white rounded-2xl p-3 border border-[#E2D6F8] grid grid-cols-4 gap-2">
          {STEPS.map((s) => {
            const active = step === s.id;
            const done = step > s.id;
            return (
              <div
                key={s.id}
                className={`flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold transition-all ${
                  active
                    ? 'bg-[#7041C6] text-white shadow-sm'
                    : done
                      ? 'bg-emerald-50 text-emerald-700'
                      : 'bg-[#FAF8FF] text-[#8F84A6]'
                }`}
              >
                <span className="w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-extrabold bg-white/20 border border-current shrink-0">
                  {done ? <Check className="w-3 h-3" /> : s.id}
                </span>
                <span className="truncate">{s.label}</span>
              </div>
            );
          })}
        </div>
      </div>

      {errorMsg ? (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm font-bold flex justify-between">
          <span>{errorMsg}</span>
          <button onClick={() => setErrorMsg('')}>✕</button>
        </div>
      ) : null}
      {statusMsg ? (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-sm font-bold flex justify-between">
          <span>{statusMsg}</span>
          <button onClick={() => setStatusMsg('')}>✕</button>
        </div>
      ) : null}

      {/* STEP 1: MATERIALS & CLASS */}
      {step === 1 && (
        <div className="bg-white rounded-3xl p-6 sm:p-8 border border-[#E2D6F8] shadow-sm space-y-6">
          {/* Class & Section Multi-Select */}
          <div className="space-y-2">
            <label className="text-sm font-extrabold text-[#39245F]">
              1. Which class & section(s) are you assessing?
            </label>
            <div className="flex flex-wrap gap-2">
              {classes.map((cls) => {
                const selected = selectedClassIds.includes(cls.id);
                return (
                  <button
                    key={cls.id}
                    type="button"
                    onClick={() => toggleClassId(cls.id)}
                    className={`px-4 py-2 rounded-xl text-xs font-bold border transition-all ${
                      selected
                        ? 'bg-[#7041C6] text-white border-[#7041C6] shadow-sm'
                        : 'bg-[#FAF8FF] text-[#39245F] border-[#E2D6F8] hover:border-[#7041C6]'
                    }`}
                  >
                    {cls.name} (Sec {cls.section})
                  </button>
                );
              })}
            </div>
          </div>

          {/* Subject, Difficulty, Question Count */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="text-xs font-bold text-[#39245F]">Subject</label>
              <input
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                className="w-full mt-1 p-2.5 rounded-xl border border-[#E2D6F8] text-sm font-semibold"
                placeholder="e.g. Mathematics"
              />
            </div>
            <div>
              <label className="text-xs font-bold text-[#39245F]">Difficulty</label>
              <select
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as DifficultyLevel)}
                className="w-full mt-1 p-2.5 rounded-xl border border-[#E2D6F8] text-sm font-semibold bg-white"
              >
                <option value="Easy">Easy</option>
                <option value="Medium">Medium</option>
                <option value="Hard">Hard</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-bold text-[#39245F]">Quiz Length</label>
              <select
                value={questionCount}
                onChange={(e) => setQuestionCount(Number(e.target.value))}
                className="w-full mt-1 p-2.5 rounded-xl border border-[#E2D6F8] text-sm font-semibold bg-white"
              >
                <option value={8}>8 Questions (2 per modality)</option>
                <option value={10}>10 Questions (balanced)</option>
                <option value={12}>12 Questions (3 per modality)</option>
              </select>
            </div>
          </div>

          {/* Material Selection or Upload */}
          <div className="space-y-4 p-5 rounded-2xl bg-[#FAF8FF] border border-[#E2D6F8]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-extrabold text-[#39245F] flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-[#7041C6]" /> 2. Choose or Upload Learning Material
              </span>
              <div className="flex gap-1.5 bg-white p-1 rounded-xl border border-[#E2D6F8]">
                <button
                  type="button"
                  onClick={() => setSourceMode('existing')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold ${
                    sourceMode === 'existing' ? 'bg-[#7041C6] text-white' : 'text-[#64587A]'
                  }`}
                >
                  Existing Textbook
                </button>
                <button
                  type="button"
                  onClick={() => setSourceMode('upload')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold ${
                    sourceMode === 'upload' ? 'bg-[#7041C6] text-white' : 'text-[#64587A]'
                  }`}
                >
                  Upload New PDF
                </button>
              </div>
            </div>

            {sourceMode === 'existing' ? (
              <div className="space-y-3">
                <div>
                  <label className="text-xs font-bold text-[#64587A]">
                    Textbook {loadingBooks ? '(loading...)' : `(${textbooks.length} available)`}
                  </label>
                  <select
                    value={selectedTextbookId}
                    onChange={(e) => {
                      const tb = textbooks.find((t) => t.id === e.target.value);
                      setSelectedTextbookId(e.target.value);
                      if (tb) {
                        setSubject(tb.subject || subject);
                        const ch = tb.chapters[0];
                        setSelectedChapterId(ch?.id || '');
                        setSelectedTopicId(ch?.topics[0]?.id || '');
                      }
                    }}
                    className="w-full mt-1 p-2.5 rounded-xl border border-[#E2D6F8] text-sm font-semibold bg-white"
                  >
                    <option value="">-- Select textbook --</option>
                    {textbooks.map((tb) => (
                      <option key={tb.id} value={tb.id}>
                        {tb.className} · {tb.subject} — {tb.fileName} ({tb.chapters.length} ch)
                      </option>
                    ))}
                  </select>
                </div>

                {currentTextbook && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs font-bold text-[#64587A]">Chapter / Unit</label>
                      <select
                        value={selectedChapterId}
                        onChange={(e) => {
                          setSelectedChapterId(e.target.value);
                          const ch = currentTextbook.chapters.find((c) => c.id === e.target.value);
                          setSelectedTopicId(ch?.topics[0]?.id || '');
                        }}
                        className="w-full mt-1 p-2.5 rounded-xl border border-[#E2D6F8] text-xs font-semibold bg-white"
                      >
                        {currentTextbook.chapters.map((ch) => (
                          <option key={ch.id} value={ch.id}>
                            Ch. {ch.number}: {ch.title}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="text-xs font-bold text-[#64587A]">Topic</label>
                      <select
                        value={selectedTopicId}
                        onChange={(e) => {
                          setSelectedTopicId(e.target.value);
                          setCustomTopic('');
                        }}
                        className="w-full mt-1 p-2.5 rounded-xl border border-[#E2D6F8] text-xs font-semibold bg-white"
                      >
                        {(currentChapter?.topics || []).map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.title}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}

                <div>
                  <label className="text-xs font-bold text-[#64587A]">Optional custom topic focus</label>
                  <input
                    value={customTopic}
                    onChange={(e) => setCustomTopic(e.target.value)}
                    placeholder="Leave blank to use selected topic above"
                    className="w-full mt-1 p-2.5 rounded-xl border border-[#E2D6F8] text-xs bg-white"
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <input
                  type="file"
                  accept=".pdf"
                  onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                  className="text-xs w-full bg-white p-3 rounded-xl border border-dashed border-[#7041C6]"
                />
                <button
                  type="button"
                  onClick={handleUploadPdf}
                  disabled={uploading || !uploadFile}
                  className="px-4 py-2 rounded-xl bg-[#7041C6] text-white text-xs font-bold flex items-center gap-2 disabled:opacity-50"
                >
                  <Upload className="w-3.5 h-3.5" />
                  {uploading ? 'Reading Document...' : 'Upload & Extract Chapters'}
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleGenerateFlow}
            disabled={generating}
            className="w-full py-4 rounded-2xl bg-gradient-to-r from-[#39245F] via-[#7041C6] to-[#9333EA] text-white font-extrabold text-sm flex items-center justify-center gap-2.5 shadow-lg hover:opacity-95 disabled:opacity-60"
          >
            {generating ? (
              <>
                <Loader2 className="w-5 h-5 animate-spin" />
                Reading document & building VARK materials + quiz...
              </>
            ) : (
              <>
                <Sparkles className="w-5 h-5 text-[#FFB800]" />
                Understand Material & Build VARK Quiz
              </>
            )}
          </button>
        </div>
      )}

      {/* STEP 2: GENERATED VARK LEARNING PACK */}
      {step === 2 && spaceResult && (
        <div className="space-y-5">
          <div className="bg-white rounded-2xl p-5 border border-[#E2D6F8] flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800">
                  {spaceResult.usedRag ? 'RAG Grounded (pgvector + FTS)' : 'Textbook Grounded'}
                </span>
                <span className="text-[11px] text-[#8F84A6] font-semibold">
                  {spaceResult.sourceReferences.length} source chunks · {Math.round(spaceResult.totalDurationMs / 100) / 10}s
                </span>
              </div>
              <h2 className="text-xl font-extrabold text-[#39245F]">{spaceResult.conceptTitle}</h2>
              <p className="text-xs text-[#64587A] max-w-2xl">{spaceResult.conceptExplanation}</p>
            </div>
            <button
              type="button"
              onClick={() => setStep(3)}
              className="px-5 py-3 rounded-xl bg-[#7041C6] text-white text-sm font-extrabold flex items-center gap-2 hover:bg-[#532B9E] shrink-0"
            >
              Review Questionnaire <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4">
            {/* Visual */}
            {visualMod && (
              <div className="bg-white rounded-2xl p-5 border border-amber-200 space-y-3">
                <div className="flex items-center gap-2 text-xs font-extrabold text-amber-800 uppercase">
                  <Eye className="w-4 h-4" /> Visual Material — {visualMod.title}
                </div>
                <VisualDiagramViewer
                  title={visualMod.title}
                  description={visualMod.visualExplanation || visualMod.description}
                  visualType={(visualMod.diagramType as any) || 'annotated_diagram'}
                  nodes={visualMod.elements}
                  connections={visualMod.connections}
                  instructions={visualMod.practiceTask}
                  svgMarkup={step2Svg || undefined}
                  onGenerateSvg={handleGenerateStep2Diagram}
                  generatingSvg={generatingStep2Svg}
                />
              </div>
            )}

            {/* Auditory */}
            {auditoryMod && (
              <div className="bg-white rounded-2xl p-5 border border-blue-200 space-y-3">
                <div className="flex items-center gap-2 text-xs font-extrabold text-blue-800 uppercase">
                  <Volume2 className="w-4 h-4" /> Auditory Material — {auditoryMod.title}
                </div>
                <AudioPlayerWeb
                  audioTitle={auditoryMod.title}
                  narrationScript={auditoryMod.narrationScript}
                  segments={(auditoryMod.audioSegments || []).map((seg: any, idx: number) => ({
                    index: idx + 1,
                    title: seg.title,
                    snippet: seg.snippet || seg.transcriptSnippet,
                    listenTarget: seg.listenFor || seg.listenTarget,
                  }))}
                />
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Read/Write */}
              {readWriteMod && (
                <div className="bg-white rounded-2xl p-5 border border-purple-200 space-y-3 text-xs">
                  <div className="flex items-center gap-2 font-extrabold text-purple-800 uppercase">
                    <PenTool className="w-4 h-4" /> Read / Write — {readWriteMod.title}
                  </div>
                  <p className="text-[#39245F] leading-relaxed">{readWriteMod.readingPassage}</p>
                  {Array.isArray(readWriteMod.vocabulary) && readWriteMod.vocabulary.length > 0 && (
                    <div className="space-y-1.5">
                      {readWriteMod.vocabulary.map((v: any, idx: number) => (
                        <div key={idx} className="p-2 rounded-lg bg-[#FAF8FF] border border-purple-100">
                          <strong>{v.term}:</strong> {v.definition}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Kinesthetic — REAL Interactive Hands-On Lab */}
              {kinestheticMod && (
                <div className="md:col-span-2">
                  <KinestheticActivityWidget
                    key={spaceResult.conceptTitle || activeTopicTitle}
                    topic={spaceResult.conceptTitle || activeTopicTitle}
                    subject={subject}
                    className={derivedClassName}
                    title={kinestheticMod.title}
                    instructions={kinestheticMod.activeChallenge || kinestheticMod.scenario}
                    steps={Array.isArray(kinestheticMod.stepByStepInstructions) ? kinestheticMod.stepByStepInstructions : []}
                    vocabulary={Array.isArray(readWriteMod?.vocabulary) ? readWriteMod.vocabulary : []}
                  />
                </div>
              )}
            </div>
          </div>

          <div className="flex justify-between">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="px-4 py-2.5 rounded-xl bg-white border border-[#E2D6F8] text-xs font-bold text-[#39245F]"
            >
              ← Back to Materials
            </button>
            <button
              type="button"
              onClick={() => setStep(3)}
              className="px-6 py-3 rounded-xl bg-[#7041C6] text-white text-sm font-extrabold flex items-center gap-2"
            >
              Review Questionnaire <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* STEP 3: QUESTIONNAIRE REVIEW */}
      {step === 3 && draftAssessment && (
        <div className="bg-white rounded-3xl p-6 sm:p-8 border border-[#E2D6F8] shadow-sm space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2D6F8] pb-4">
            <div className="flex-1 min-w-[240px]">
              <label className="text-[10px] font-bold uppercase text-[#8F84A6]">Quiz Title</label>
              <input
                value={draftAssessment.name}
                onChange={(e) => setDraftAssessment({ ...draftAssessment, name: e.target.value })}
                className="w-full text-xl font-extrabold text-[#39245F] border-b border-transparent hover:border-[#E2D6F8] focus:border-[#7041C6] outline-none pb-0.5"
              />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(['visual', 'auditory', 'read_write', 'kinesthetic'] as ModalityKey[]).map((m) => (
                <span
                  key={m}
                  className="px-2.5 py-1 rounded-full text-[11px] font-bold"
                  style={{ backgroundColor: MODALITY_META[m].bgColor, color: MODALITY_META[m].color }}
                >
                  {MODALITY_META[m].technicalName}: {draftAssessment.modalityCoverage?.[m] || 0}
                </span>
              ))}
            </div>
          </div>

          <div className="space-y-3 max-h-[520px] overflow-y-auto pr-1">
            {draftAssessment.questions.map((q, idx) => {
              const meta = MODALITY_META[q.modality];
              return (
                <div key={idx} className="p-4 rounded-2xl bg-[#FAF8FF] border border-[#E2D6F8] space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className="px-2 py-0.5 rounded-full font-bold text-[10px]"
                        style={{ backgroundColor: meta.bgColor, color: meta.color }}
                      >
                        {meta.technicalName}
                      </span>
                      <span className="font-bold text-[#8F84A6]">Q{idx + 1} · {q.difficulty}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveQuestion(idx)}
                      className="text-rose-500 hover:text-rose-700 p-1"
                      title="Remove question"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {q.contextSnippet && !(q.modality === 'visual' && resolveVisualDiagram(q.visualDiagram, q.prompt, q.options, q.contextSnippet).diagram) && (
                    <p className="text-[11px] italic text-[#64587A] bg-white p-2 rounded-lg border border-[#E2D6F8]">
                      {q.contextSnippet}
                    </p>
                  )}
                  <p className="text-sm font-bold text-[#24163D]">{q.prompt}</p>
                  {q.modality === 'visual' && (
                    <div className="space-y-2">
                      <VisualQuestionCard
                        diagram={q.visualDiagram}
                        contextText={q.contextSnippet}
                        prompt={q.prompt}
                        options={q.options}
                        selectedOptionIndex={q.correctIndex}
                        showSourceBadge={true}
                        gradeLevel={primaryClass?.gradeLevel || 4}
                      />
                      <div className="flex justify-end">
                        <button
                          type="button"
                          disabled={regenVisualIdx === idx}
                          onClick={() => handleRegenerateQuestionVisual(idx)}
                          className="px-2.5 py-1 rounded-lg bg-[#F3EEFC] hover:bg-[#E2D6F8] text-[#5B21B6] text-[10px] font-bold flex items-center gap-1 disabled:opacity-50"
                        >
                          <Sparkles className="w-3 h-3" />
                          {regenVisualIdx === idx
                            ? 'Drawing Diagram...'
                            : resolveVisualDiagram(q.visualDiagram, q.prompt, q.options, q.contextSnippet).diagram
                              ? 'Regenerate Picture'
                              : 'Generate Picture'}
                        </button>
                      </div>
                    </div>
                  )}
                  {q.modality === 'kinesthetic' && (
                    <KinestheticActivityWidget
                      key={`wiz-kin-${idx}`}
                      spec={(q as any).kinestheticActivity || null}
                      topic={`${draftAssessment.topic || activeTopicTitle} ${q.prompt}`}
                      subject={draftAssessment.subject || subject}
                      className={draftAssessment.className || derivedClassName}
                      portionIndex={Math.max(
                        0,
                        draftAssessment.questions.filter((item) => item.modality === 'kinesthetic').indexOf(q)
                      )}
                      loading={regenKinIdx === idx}
                      showRegenerate={true}
                      onRegenerate={() => handleRegenerateKinesthetic(idx)}
                    />
                  )}
                  {q.options && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                      {q.options.map((opt, oi) => (
                        <div
                          key={oi}
                          className={`p-2 rounded-lg border text-[11px] ${
                            oi === q.correctIndex
                              ? 'bg-emerald-50 border-emerald-200 font-bold text-emerald-800'
                              : 'bg-white border-[#E2D6F8] text-[#4A3B69]'
                          }`}
                        >
                          {String.fromCharCode(65 + oi)}. {opt} {oi === q.correctIndex ? '✓' : ''}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#E2D6F8]">
            <button
              type="button"
              onClick={() => setStep(2)}
              className="px-4 py-2.5 rounded-xl bg-white border border-[#E2D6F8] text-xs font-bold text-[#39245F]"
            >
              ← Back to VARK Pack
            </button>
            <button
              type="button"
              onClick={handleFinalizeQuiz}
              disabled={saving || draftAssessment.questions.length < 4}
              className="px-6 py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-extrabold flex items-center gap-2 shadow-md disabled:opacity-50"
            >
              <ClipboardCheck className="w-5 h-5" />
              {saving ? 'Saving Quiz...' : 'Finalize & Make Quiz Ready'}
            </button>
          </div>
        </div>
      )}

      {/* STEP 4: QUIZ READY — SHARE OR TAKE ON DESKTOP */}
      {step === 4 && createdAssessmentId && (
        <div className="bg-white rounded-3xl p-8 border border-[#E2D6F8] shadow-lg text-center space-y-6">
          <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-9 h-9" />
          </div>
          <div className="space-y-1">
            <h2 className="text-2xl font-extrabold text-[#39245F]">Your Quiz Is Ready!</h2>
            <p className="text-sm text-[#64587A]">
              Share this link with students (they'll be classified automatically by class, section & subject) or run it right on your desktop.
            </p>
          </div>

          {/* Share Link */}
          <div className="max-w-xl mx-auto p-4 rounded-2xl bg-[#FAF8FF] border border-[#E2D6F8] space-y-2 text-left">
            <label className="text-xs font-bold text-[#39245F] flex items-center gap-1.5">
              <Share2 className="w-3.5 h-3.5 text-[#7041C6]" /> Shareable Quiz Link
            </label>
            <div className="flex gap-2">
              <input
                readOnly
                value={shareUrl}
                className="flex-1 px-3 py-2 rounded-xl bg-white border border-[#E2D6F8] text-xs font-mono text-[#39245F]"
              />
              <button
                type="button"
                onClick={copyShareUrl}
                className="px-4 py-2 rounded-xl bg-[#7041C6] text-white text-xs font-bold flex items-center gap-1.5 shrink-0"
              >
                <Copy className="w-3.5 h-3.5" /> {copied ? 'Copied!' : 'Copy'}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <Link
              to={`/take-quiz/${createdAssessmentId}`}
              className="px-6 py-3.5 rounded-2xl bg-[#7041C6] hover:bg-[#532B9E] text-white text-sm font-extrabold flex items-center gap-2 shadow-md"
            >
              <PlayCircle className="w-5 h-5" /> Take Quiz on This Desktop Now
            </Link>
            <Link
              to="/insights"
              className="px-6 py-3.5 rounded-2xl bg-[#F3EEFC] hover:bg-[#E6D9FA] text-[#39245F] text-sm font-extrabold"
            >
              Go to Overview & Insights
            </Link>
          </div>
        </div>
      )}
    </div>
  );
};
