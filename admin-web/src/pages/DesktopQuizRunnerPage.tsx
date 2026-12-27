import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  Move,
  PenTool,
  Play,
  RotateCcw,
  Square,
  UserCheck,
  Volume2,
} from 'lucide-react';
import { aiContentService } from '../services/aiContentService';
import { ADMIN_API_CONFIG, ADMIN_TOKEN_KEY } from '../services/apiClient';
import { KinestheticActivitySpec, ModalityKey, QuestionTelemetry, QuestionVisualDiagram, VarkDiagnosticReport } from '../../../shared/types';
import { MODALITY_META } from '../../../shared/constants/theme';
import { ModalityBarChart } from '../components/Charts';
import { VisualDiagramViewer } from '../components/VisualDiagramViewer';
import { VisualQuestionCard, needsVisualUpgradeForDisplay, resolveVisualDiagram } from '../components/VisualQuestionCard';
import { KinestheticActivityWidget } from '../components/KinestheticActivityWidget';

interface FlattenedQuestion {
  activityId: string;
  activityName: string;
  modality: ModalityKey;
  questionId: string;
  contextText: string | null;
  prompt: string;
  options: string[];
  hint?: string;
  visualDiagram?: QuestionVisualDiagram;
  kinestheticActivity?: KinestheticActivitySpec;
  customization: any;
}

interface ClassOption {
  id: string;
  name: string;
  section: string;
  gradeLevel: number;
}

export const DesktopQuizRunnerPage: React.FC<{ isShareMode?: boolean }> = ({ isShareMode = false }) => {
  const { assessmentId } = useParams<{ assessmentId: string }>();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [quiz, setQuiz] = useState<any>(null);
  const [allClasses, setAllClasses] = useState<ClassOption[]>([]);
  const [existingStudents, setExistingStudents] = useState<Array<{ id: string; name: string; classId: string; className: string }>>([]);

  // Student identification (classifies student by class, section, and subject)
  const [studentMode, setStudentMode] = useState<'existing' | 'quick'>('quick');
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [guestName, setGuestName] = useState('');
  const [guestClassId, setGuestClassId] = useState('');

  // Quiz progression state
  const [phase, setPhase] = useState<'intro' | 'taking' | 'results'>('intro');
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [telemetry, setTelemetry] = useState<Record<string, QuestionTelemetry>>({});
  const [speakingQId, setSpeakingQId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // On-demand universal AI visual diagrams & kinesthetic activities (for legacy quizzes)
  const [autoVisuals, setAutoVisuals] = useState<Record<string, QuestionVisualDiagram>>({});
  const [generatingVisualId, setGeneratingVisualId] = useState<string | null>(null);
  const attemptedAutoIdsRef = useRef<Set<string>>(new Set());

  const [autoKinesthetics, setAutoKinesthetics] = useState<Record<string, KinestheticActivitySpec>>({});
  const [generatingKinestheticId, setGeneratingKinestheticId] = useState<string | null>(null);
  const attemptedKinIdsRef = useRef<Set<string>>(new Set());

  const questionStartRef = useRef<number>(Date.now());
  const quizStartRef = useRef<number>(Date.now());

  const [submissionResult, setSubmissionResult] = useState<{
    student: { name: string; className: string; section: string; gradeLevel: number; subject: string };
    diagnostics: VarkDiagnosticReport;
    totalTimeSeconds: number;
  } | null>(null);

  const isAdminLoggedIn = Boolean(localStorage.getItem(ADMIN_TOKEN_KEY));

  useEffect(() => {
    if (!assessmentId) return;
    setLoading(true);
    setError('');
    Promise.all([
      aiContentService.fetchShareableQuiz(assessmentId),
      fetch(`${ADMIN_API_CONFIG.baseUrl}/classes`).then((r) => r.json()).catch(() => ({ classes: [] })),
      isAdminLoggedIn && !isShareMode
        ? fetch(`${ADMIN_API_CONFIG.baseUrl}/students`, {
            headers: { Authorization: `Bearer ${localStorage.getItem(ADMIN_TOKEN_KEY)}` },
          })
            .then((r) => r.json())
            .catch(() => ({ students: [] }))
        : Promise.resolve({ students: [] }),
    ])
      .then(([quizRes, clsRes, stuRes]) => {
        setQuiz(quizRes.quiz);
        const clsList: ClassOption[] =
          quizRes.quiz.classes?.length > 0 ? quizRes.quiz.classes : clsRes.classes || [];
        setAllClasses(clsList);
        if (clsList[0]) {
          setGuestClassId(clsList[0].id);
        }
        const stus = stuRes.students || [];
        setExistingStudents(stus);
        if (stus.length > 0 && !isShareMode) {
          setStudentMode('existing');
          const preferred = stus.find((s: any) => clsList.some((c) => c.id === s.classId)) || stus[0];
          setSelectedStudentId(preferred.id);
        }
      })
      .catch((err: any) => setError(err?.message || 'Could not load quiz.'))
      .finally(() => setLoading(false));
  }, [assessmentId, isAdminLoggedIn, isShareMode]);

  const questions: FlattenedQuestion[] = useMemo(() => {
    if (!quiz?.activities) return [];
    const out: FlattenedQuestion[] = [];
    for (const actCfg of quiz.activities) {
      const act = actCfg.activity;
      for (const q of act.questions || []) {
        const rawPrompt = String(q.prompt || '');
        const splitIdx = rawPrompt.indexOf('\n\n');
        const hasContext = splitIdx > 0;
        out.push({
          activityId: act.id,
          activityName: act.name,
          modality: act.modality,
          questionId: q.id,
          contextText: hasContext ? rawPrompt.slice(0, splitIdx).trim() : null,
          prompt: hasContext ? rawPrompt.slice(splitIdx + 2).trim() : rawPrompt,
          options: q.options || [],
          hint: q.hint,
          visualDiagram: q.visualDiagram,
          kinestheticActivity: q.kinestheticActivity,
          customization: act.customization,
        });
      }
    }
    return out;
  }, [quiz]);

  const currentQuestion = questions[currentIndex];
  const activeGradeLevel =
    allClasses.find((c) => c.id === guestClassId)?.gradeLevel ||
    allClasses[0]?.gradeLevel ||
    4;

  // Automatically generate & persist a real SVG diagram when a logged-in admin/teacher
  // views ANY older visual question that lacks a diagram.
  const triggerVisualGeneration = async (q: FlattenedQuestion, forceAi = false) => {
    if (!isAdminLoggedIn || generatingVisualId === q.questionId) return;
    setGeneratingVisualId(q.questionId);
    try {
      const res = await aiContentService.generateVisualDiagram({
        activityId: q.activityId,
        questionId: q.questionId,
        className: `Class ${activeGradeLevel}`,
        subject: quiz?.subject,
        topic: q.activityName,
        contextSnippet: q.contextText,
        prompt: q.prompt,
        options: q.options,
        forceAi,
      });
      if (res?.diagram) {
        setAutoVisuals((prev) => ({ ...prev, [q.questionId]: res.diagram }));
      }
    } catch {
      // Leave graceful fallback intact
    } finally {
      setGeneratingVisualId(null);
    }
  };

  const triggerKinestheticGeneration = async (q: FlattenedQuestion, forceRefresh = false) => {
    if (!isAdminLoggedIn || generatingKinestheticId === q.questionId) return;
    setGeneratingKinestheticId(q.questionId);
    try {
      const kinQs = questions.filter((item) => item.modality === 'kinesthetic');
      const portionIndex = Math.max(0, kinQs.findIndex((item) => item.questionId === q.questionId));
      const anchorQ = kinQs[0];
      const anchorSpec =
        anchorQ && anchorQ.questionId !== q.questionId
          ? autoKinesthetics[anchorQ.questionId] || anchorQ.kinestheticActivity || null
          : null;

      const res = await aiContentService.generateKinestheticActivity({
        activityId: q.activityId,
        questionId: q.questionId,
        className: `Class ${activeGradeLevel}`,
        subject: quiz?.subject,
        topic: q.activityName,
        contextSnippet: q.contextText,
        prompt: q.prompt,
        options: q.options,
        forceRefresh,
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
        setAutoKinesthetics((prev) => ({ ...prev, [q.questionId]: res.activity }));
      }
    } catch {
      // Keep strict on-topic fallback intact
    } finally {
      setGeneratingKinestheticId(null);
    }
  };

  useEffect(() => {
    if (phase !== 'taking' || !currentQuestion) return;
    if (!isAdminLoggedIn) return;

    if (currentQuestion.modality === 'visual') {
      const savedOrAuto = autoVisuals[currentQuestion.questionId] || currentQuestion.visualDiagram;
      const resolved = resolveVisualDiagram(
        savedOrAuto,
        currentQuestion.prompt,
        currentQuestion.options,
        currentQuestion.contextText
      );
      const needsUpgrade = needsVisualUpgradeForDisplay(savedOrAuto, activeGradeLevel);
      const hasFallbackNodes = Boolean(currentQuestion.customization?.learningExperience?.nodes);
      if (
        (!resolved.diagram && !hasFallbackNodes || needsUpgrade) &&
        !attemptedAutoIdsRef.current.has(currentQuestion.questionId)
      ) {
        attemptedAutoIdsRef.current.add(currentQuestion.questionId);
        triggerVisualGeneration(currentQuestion, Boolean(resolved.diagram && needsUpgrade));
      }
    }

    if (currentQuestion.modality === 'kinesthetic') {
      const savedOrAutoKin = autoKinesthetics[currentQuestion.questionId] || currentQuestion.kinestheticActivity;
      if (!savedOrAutoKin && !attemptedKinIdsRef.current.has(currentQuestion.questionId)) {
        attemptedKinIdsRef.current.add(currentQuestion.questionId);
        triggerKinestheticGeneration(currentQuestion, false);
      }
    }
  }, [phase, currentQuestion?.questionId, isAdminLoggedIn]);

  // Record elapsed time whenever navigating away from a question
  const recordCurrentElapsed = () => {
    if (!currentQuestion) return;
    const elapsedSec = Math.max(0.5, Math.round(((Date.now() - questionStartRef.current) / 1000) * 10) / 10);
    setTelemetry((prev) => {
      const existing = prev[currentQuestion.questionId] || {
        questionId: currentQuestion.questionId,
        timeSpentSec: 0,
        audioPlayed: false,
        replayCount: 0,
      };
      return {
        ...prev,
        [currentQuestion.questionId]: {
          ...existing,
          timeSpentSec: Math.round((existing.timeSpentSec + elapsedSec) * 10) / 10,
        },
      };
    });
  };

  const stopSpeech = () => {
    try {
      window.speechSynthesis?.cancel();
    } catch {}
    setSpeakingQId(null);
  };

  useEffect(() => {
    return () => stopSpeech();
  }, []);

  const playAuditoryClip = (q: FlattenedQuestion) => {
    stopSpeech();
    const spokenText = q.contextText ? `${q.contextText}. ${q.prompt}` : q.prompt;
    setTelemetry((prev) => {
      const existing = prev[q.questionId] || {
        questionId: q.questionId,
        timeSpentSec: 0,
        audioPlayed: false,
        replayCount: 0,
      };
      return {
        ...prev,
        [q.questionId]: {
          ...existing,
          audioPlayed: true,
          audioListenPercent: 100,
          replayCount: (existing.replayCount || 0) + 1,
        },
      };
    });

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      const utter = new SpeechSynthesisUtterance(spokenText);
      utter.rate = 0.92;
      utter.onend = () => setSpeakingQId(null);
      utter.onerror = () => setSpeakingQId(null);
      setSpeakingQId(q.questionId);
      window.speechSynthesis.speak(utter);
    }
  };

  const handleStartQuiz = () => {
    setError('');
    if (studentMode === 'existing' && !selectedStudentId) {
      setError('Please select a student.');
      return;
    }
    if (studentMode === 'quick' && (!guestName.trim() || guestName.trim().length < 2 || !guestClassId)) {
      setError('Please enter your name and choose your Class & Section.');
      return;
    }
    quizStartRef.current = Date.now();
    questionStartRef.current = Date.now();
    setAnswers({});
    setTelemetry({});
    setCurrentIndex(0);
    setPhase('taking');
  };

  const goToIndex = (nextIdx: number) => {
    stopSpeech();
    recordCurrentElapsed();
    questionStartRef.current = Date.now();
    setCurrentIndex(nextIdx);
  };

  const handleSubmit = async () => {
    if (!assessmentId || !currentQuestion) return;
    stopSpeech();

    // Capture elapsed time on final question synchronously for payload
    const finalElapsed = Math.max(0.5, Math.round(((Date.now() - questionStartRef.current) / 1000) * 10) / 10);
    const mergedTelemetry: Record<string, QuestionTelemetry> = { ...telemetry };
    const existingCurr = mergedTelemetry[currentQuestion.questionId] || {
      questionId: currentQuestion.questionId,
      timeSpentSec: 0,
      audioPlayed: false,
      replayCount: 0,
    };
    mergedTelemetry[currentQuestion.questionId] = {
      ...existingCurr,
      timeSpentSec: Math.round((existingCurr.timeSpentSec + finalElapsed) * 10) / 10,
    };

    const activityResults: Record<string, { activityId: string; questionAnswers: Record<string, number> }> = {};
    for (const q of questions) {
      if (!activityResults[q.activityId]) {
        activityResults[q.activityId] = { activityId: q.activityId, questionAnswers: {} };
      }
      if (answers[q.questionId] !== undefined) {
        activityResults[q.activityId].questionAnswers[q.questionId] = answers[q.questionId];
      }
    }

    const totalTimeSeconds = Math.max(1, Math.round((Date.now() - quizStartRef.current) / 1000));
    setSubmitting(true);
    setError('');
    try {
      const res = await aiContentService.submitQuizSession(assessmentId, {
        ...(studentMode === 'existing'
          ? { studentId: selectedStudentId }
          : { guestStudent: { name: guestName.trim(), classId: guestClassId } }),
        activityResults,
        questionTelemetry: mergedTelemetry,
        totalTimeSeconds,
      });
      setSubmissionResult({
        student: res.student,
        diagnostics: res.diagnostics,
        totalTimeSeconds: res.result.totalTimeSeconds,
      });
      setPhase('results');
    } catch (err: any) {
      setError(err?.message || 'Failed to submit quiz.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F8F6FC] flex items-center justify-center p-6 text-[#7041C6] font-bold">
        Loading quiz...
      </div>
    );
  }

  if (!quiz) {
    return (
      <div className="min-h-screen bg-[#F8F6FC] flex items-center justify-center p-6">
        <div className="bg-white rounded-2xl p-8 border border-[#E2D6F8] text-center space-y-3 max-w-md">
          <h1 className="text-xl font-extrabold text-[#39245F]">Quiz Unavailable</h1>
          <p className="text-sm text-[#64587A]">{error || 'This quiz link could not be found.'}</p>
          <Link to="/" className="inline-block px-4 py-2 rounded-xl bg-[#7041C6] text-white text-sm font-bold">
            Return Home
          </Link>
        </div>
      </div>
    );
  }

  const ModalityIcon = (m: ModalityKey) =>
    m === 'visual' ? Eye : m === 'auditory' ? Volume2 : m === 'read_write' ? PenTool : Move;

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#F8F6FC] via-white to-[#F0E9FC] py-8 px-4">
      <div className="max-w-3xl mx-auto space-y-6">
        {/* Top bar */}
        <div className="flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#7041C6]">
              VarchLearn · {quiz.subject}
            </span>
            <h1 className="text-xl font-extrabold text-[#39245F]">{quiz.name}</h1>
          </div>
          {!isShareMode && (
            <Link to="/quizzes" className="text-xs font-bold text-[#64587A] hover:text-[#39245F] flex items-center gap-1">
              <ArrowLeft className="w-3.5 h-3.5" /> Exit
            </Link>
          )}
        </div>

        {error ? (
          <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold">
            {error}
          </div>
        ) : null}

        {/* INTRO — STUDENT IDENTIFICATION (Class, Section & Subject Classification) */}
        {phase === 'intro' && (
          <div className="bg-white rounded-3xl p-6 sm:p-8 border border-[#E2D6F8] shadow-lg space-y-5">
            <div className="space-y-1">
              <h2 className="text-lg font-extrabold text-[#39245F] flex items-center gap-2">
                <UserCheck className="w-5 h-5 text-[#7041C6]" /> Who is taking this quiz?
              </h2>
              <p className="text-xs text-[#64587A]">
                {questions.length} questions across Visual, Auditory, Read/Write & Kinesthetic modalities. Results will be classified under your Class, Section & <strong>{quiz.subject}</strong>.
              </p>
            </div>

            {existingStudents.length > 0 && !isShareMode && (
              <div className="flex gap-2 bg-[#FAF8FF] p-1 rounded-xl border border-[#E2D6F8] w-fit">
                <button
                  type="button"
                  onClick={() => setStudentMode('existing')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold ${studentMode === 'existing' ? 'bg-[#7041C6] text-white' : 'text-[#64587A]'}`}
                >
                  Existing Student
                </button>
                <button
                  type="button"
                  onClick={() => setStudentMode('quick')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold ${studentMode === 'quick' ? 'bg-[#7041C6] text-white' : 'text-[#64587A]'}`}
                >
                  Quick Entry (New Name)
                </button>
              </div>
            )}

            {studentMode === 'existing' && existingStudents.length > 0 ? (
              <div>
                <label className="text-xs font-bold text-[#39245F]">Select Student</label>
                <select
                  value={selectedStudentId}
                  onChange={(e) => setSelectedStudentId(e.target.value)}
                  className="w-full mt-1 p-3 rounded-xl border border-[#E2D6F8] text-sm font-semibold bg-white"
                >
                  {existingStudents.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.className})
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-bold text-[#39245F]">Student Name</label>
                  <input
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                    placeholder="Enter your full name"
                    className="w-full mt-1 p-3 rounded-xl border border-[#E2D6F8] text-sm font-semibold"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-[#39245F]">Class & Section</label>
                  <select
                    value={guestClassId}
                    onChange={(e) => setGuestClassId(e.target.value)}
                    className="w-full mt-1 p-3 rounded-xl border border-[#E2D6F8] text-sm font-semibold bg-white"
                  >
                    {allClasses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} — Section {c.section}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={handleStartQuiz}
              disabled={questions.length === 0}
              className="w-full py-3.5 rounded-2xl bg-[#7041C6] hover:bg-[#532B9E] text-white font-extrabold text-sm shadow-md disabled:opacity-50"
            >
              Start Quiz
            </button>
          </div>
        )}

        {/* TAKING QUIZ */}
        {phase === 'taking' && currentQuestion && (
          <div className="bg-white rounded-3xl p-6 sm:p-8 border border-[#E2D6F8] shadow-lg space-y-5">
            {/* Progress */}
            <div className="flex items-center justify-between text-xs font-bold">
              <span className="text-[#64587A]">
                Question {currentIndex + 1} of {questions.length}
              </span>
              <span
                className="px-2.5 py-1 rounded-full flex items-center gap-1.5"
                style={{
                  backgroundColor: MODALITY_META[currentQuestion.modality].bgColor,
                  color: MODALITY_META[currentQuestion.modality].color,
                }}
              >
                {React.createElement(ModalityIcon(currentQuestion.modality), { className: 'w-3.5 h-3.5' })}
                {MODALITY_META[currentQuestion.modality].technicalName}
              </span>
            </div>
            <div className="w-full h-2 bg-[#F3EEFC] rounded-full overflow-hidden">
              <div
                className="h-full bg-[#7041C6] transition-all"
                style={{ width: `${((currentIndex + 1) / questions.length) * 100}%` }}
              />
            </div>

            {/* Modality-Specific Stimulus */}
            {currentQuestion.modality === 'auditory' && (
              <div className="p-4 rounded-2xl bg-blue-50 border border-blue-200 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-extrabold text-blue-900 flex items-center gap-1.5">
                    <Volume2 className="w-4 h-4" /> Listen Carefully Before Answering
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      speakingQId === currentQuestion.questionId ? stopSpeech() : playAuditoryClip(currentQuestion)
                    }
                    className="px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1.5"
                  >
                    {speakingQId === currentQuestion.questionId ? (
                      <>
                        <Square className="w-3.5 h-3.5 fill-current" /> Stop
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5 fill-current" />{' '}
                        {telemetry[currentQuestion.questionId]?.audioPlayed ? 'Replay Audio' : 'Play Audio'}
                      </>
                    )}
                  </button>
                </div>
                {currentQuestion.contextText && (
                  <p className="text-xs text-blue-900/80 italic">{currentQuestion.contextText}</p>
                )}
              </div>
            )}

            {currentQuestion.modality === 'visual' && (() => {
              const effectiveInputDiagram = autoVisuals[currentQuestion.questionId] || currentQuestion.visualDiagram;
              const resolvedVisual = resolveVisualDiagram(
                effectiveInputDiagram,
                currentQuestion.prompt,
                currentQuestion.options,
                currentQuestion.contextText
              );
              const hasRenderedVisual = Boolean(resolvedVisual.diagram);
              const hasFallbackNodes = !hasRenderedVisual && Boolean(currentQuestion.customization?.learningExperience?.nodes);
              const isLoadingVisual = generatingVisualId === currentQuestion.questionId;
              return (
                <div className="space-y-3">
                  {hasRenderedVisual && (
                    <VisualQuestionCard
                      diagram={effectiveInputDiagram}
                      contextText={currentQuestion.contextText}
                      prompt={currentQuestion.prompt}
                      options={currentQuestion.options}
                      selectedOptionIndex={answers[currentQuestion.questionId]}
                      onSelectOption={(oi) => setAnswers((prev) => ({ ...prev, [currentQuestion.questionId]: oi }))}
                      gradeLevel={activeGradeLevel}
                    />
                  )}
                  {!hasRenderedVisual && isLoadingVisual && (
                    <div className="p-6 rounded-2xl bg-[#FAF8FF] border border-dashed border-[#C8B2F2] text-center text-xs font-bold text-[#7041C6] animate-pulse">
                      Drawing an age-appropriate picture for this question...
                    </div>
                  )}
                  {!hasRenderedVisual && !isLoadingVisual && hasFallbackNodes ? (
                    <VisualDiagramViewer data={currentQuestion.customization.learningExperience} />
                  ) : !hasRenderedVisual && !isLoadingVisual && currentQuestion.contextText ? (
                    <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-950 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="font-extrabold text-amber-800 flex items-center gap-1.5">
                          <Eye className="w-4 h-4" /> Look Closely
                        </div>
                        {isAdminLoggedIn && (
                          <button
                            type="button"
                            onClick={() => triggerVisualGeneration(currentQuestion, true)}
                            className="px-2.5 py-1 rounded-lg bg-[#7041C6] text-white text-[10px] font-bold hover:bg-[#5B21B6]"
                          >
                            Generate Picture
                          </button>
                        )}
                      </div>
                      <p className="leading-relaxed">{currentQuestion.contextText}</p>
                    </div>
                  ) : !hasRenderedVisual && !isLoadingVisual && isAdminLoggedIn ? (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => triggerVisualGeneration(currentQuestion, true)}
                        className="px-3 py-1.5 rounded-xl bg-[#F3EEFC] text-[#5B21B6] text-[11px] font-bold hover:bg-[#E2D6F8]"
                      >
                        + Generate Picture for This Question
                      </button>
                    </div>
                  ) : null}
                </div>
              );
            })()}

            {(currentQuestion.modality === 'read_write' || currentQuestion.modality === 'kinesthetic') &&
              currentQuestion.contextText && (
                <div
                  className={`p-4 rounded-2xl border text-xs leading-relaxed ${
                    currentQuestion.modality === 'read_write'
                      ? 'bg-purple-50 border-purple-200 text-[#39245F]'
                      : 'bg-emerald-50 border-emerald-200 text-emerald-950'
                  }`}
                >
                  {currentQuestion.contextText}
                </div>
              )}

            {currentQuestion.modality === 'kinesthetic' && (
              <KinestheticActivityWidget
                key={currentQuestion.questionId}
                spec={autoKinesthetics[currentQuestion.questionId] || currentQuestion.kinestheticActivity || null}
                topic={`${quiz?.name || ''} ${currentQuestion.activityName || ''} ${currentQuestion.prompt}`}
                subject={quiz?.subject || ''}
                className={`Class ${activeGradeLevel}`}
                portionIndex={Math.max(
                  0,
                  questions.filter((item) => item.modality === 'kinesthetic').findIndex((item) => item.questionId === currentQuestion.questionId)
                )}
                loading={generatingKinestheticId === currentQuestion.questionId}
                showRegenerate={isAdminLoggedIn}
                onRegenerate={() => triggerKinestheticGeneration(currentQuestion, true)}
              />
            )}

            {/* Prompt & Options */}
            <h2 className="text-lg font-extrabold text-[#24163D]">{currentQuestion.prompt}</h2>
            <div className="space-y-2.5">
              {currentQuestion.options.map((opt, oi) => {
                const picked = answers[currentQuestion.questionId] === oi;
                return (
                  <button
                    key={oi}
                    type="button"
                    onClick={() => setAnswers((prev) => ({ ...prev, [currentQuestion.questionId]: oi }))}
                    className={`w-full text-left p-4 rounded-2xl border-2 text-sm font-semibold transition-all flex items-center gap-3 ${
                      picked
                        ? 'border-[#7041C6] bg-[#F3EEFC] text-[#39245F]'
                        : 'border-[#E2D6F8] bg-white hover:border-[#B69AE8] text-[#4A3B69]'
                    }`}
                  >
                    <span
                      className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-extrabold shrink-0 ${
                        picked ? 'bg-[#7041C6] text-white' : 'bg-[#FAF8FF] text-[#7041C6]'
                      }`}
                    >
                      {String.fromCharCode(65 + oi)}
                    </span>
                    <span>{opt}</span>
                  </button>
                );
              })}
            </div>

            {/* Navigation */}
            <div className="flex items-center justify-between pt-3 border-t border-[#F3EEFC]">
              <button
                type="button"
                disabled={currentIndex === 0}
                onClick={() => goToIndex(currentIndex - 1)}
                className="px-4 py-2 rounded-xl border border-[#E2D6F8] text-xs font-bold text-[#39245F] disabled:opacity-40"
              >
                ← Previous
              </button>
              {currentIndex < questions.length - 1 ? (
                <button
                  type="button"
                  onClick={() => goToIndex(currentIndex + 1)}
                  className="px-5 py-2.5 rounded-xl bg-[#7041C6] text-white text-xs font-extrabold flex items-center gap-1.5"
                >
                  Next <ArrowRight className="w-3.5 h-3.5" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleSubmit}
                  disabled={submitting}
                  className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold flex items-center gap-1.5 shadow"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {submitting ? 'Analyzing VARK Profile...' : 'Submit & See VARK Results'}
                </button>
              )}
            </div>
          </div>
        )}

        {/* RESULTS & ACTIONABLE VARK DIAGNOSIS */}
        {phase === 'results' && submissionResult && (
          <div className="bg-white rounded-3xl p-6 sm:p-8 border border-[#E2D6F8] shadow-lg space-y-6">
            <div className="text-center space-y-2 border-b border-[#F3EEFC] pb-5">
              <div className="w-14 h-14 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <h2 className="text-2xl font-extrabold text-[#39245F]">
                VARK Learning Profile — {submissionResult.student.name}
              </h2>
              <p className="text-xs font-bold text-[#7041C6]">
                {submissionResult.student.className} (Sec {submissionResult.student.section}) ·{' '}
                {submissionResult.student.subject} · {submissionResult.totalTimeSeconds}s
              </p>
              <p className="text-sm text-[#4A3B69] max-w-xl mx-auto">
                {submissionResult.diagnostics.overallSummary}
              </p>
            </div>

            <ModalityBarChart
              items={(['visual', 'auditory', 'read_write', 'kinesthetic'] as ModalityKey[]).map((m) => ({
                label: `${MODALITY_META[m].technicalName} (${submissionResult.diagnostics.modalities[m].correctCount}/${submissionResult.diagnostics.modalities[m].totalCount})`,
                value: submissionResult.diagnostics.modalities[m].scorePercent,
                color: MODALITY_META[m].color,
              }))}
            />

            {submissionResult.diagnostics.attentionAlerts.length > 0 && (
              <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 space-y-2">
                <h3 className="text-xs font-extrabold text-amber-900 uppercase flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-amber-600" /> Key Attention & Focus Signals
                </h3>
                <ul className="list-disc list-inside text-xs text-amber-950 space-y-1">
                  {submissionResult.diagnostics.attentionAlerts.map((a, i) => (
                    <li key={i}>{a}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {(['visual', 'auditory', 'read_write', 'kinesthetic'] as ModalityKey[]).map((m) => {
                const d = submissionResult.diagnostics.modalities[m];
                return (
                  <div key={m} className="p-4 rounded-2xl bg-[#FAF8FF] border border-[#E2D6F8] space-y-1.5 text-xs">
                    <div className="flex items-center justify-between font-extrabold">
                      <span style={{ color: MODALITY_META[m].color }}>{MODALITY_META[m].technicalName}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] uppercase ${
                          d.status === 'strong'
                            ? 'bg-emerald-100 text-emerald-700'
                            : d.status === 'weak'
                              ? 'bg-rose-100 text-rose-700'
                              : 'bg-amber-100 text-amber-700'
                        }`}
                      >
                        {d.wrongCount} wrong · {d.status}
                      </span>
                    </div>
                    <p className="text-[#4A3B69] leading-relaxed">{d.coachingRecommendation}</p>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  setSubmissionResult(null);
                  setPhase('intro');
                  setGuestName('');
                }}
                className="px-5 py-2.5 rounded-xl bg-[#7041C6] text-white text-xs font-extrabold flex items-center gap-1.5"
              >
                <RotateCcw className="w-4 h-4" /> Take With Another Student
              </button>
              {!isShareMode && (
                <Link
                  to="/insights"
                  className="px-5 py-2.5 rounded-xl bg-[#F3EEFC] text-[#39245F] text-xs font-extrabold"
                >
                  Open Overview & Insights
                </Link>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
