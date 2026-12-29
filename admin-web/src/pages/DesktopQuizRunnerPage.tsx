import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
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
import {
  AssessmentTaskKind,
  KinestheticActivitySpec,
  ModalityKey,
  QuestionTelemetry,
  QuestionVisualDiagram,
  ReadWriteTaskSpec,
  VarkDiagnosticReport,
  VisualCardJumbleSpec,
  VisualPairChoiceSpec,
  AudioAssessmentSpec,
} from '../../../shared/types';
import { MODALITY_META } from '../../../shared/constants/theme';
import { calculateExpectedTimeSeconds, formatCountdownMMSS } from '../../../shared/utils/performanceScoring';
import { ModalityBarChart } from '../components/Charts';
import { VisualDiagramViewer } from '../components/VisualDiagramViewer';
import { VisualQuestionCard, isPictureIdentifyQuestion, needsVisualUpgradeForDisplay, resolveVisualDiagram } from '../components/VisualQuestionCard';
import { KinestheticActivityWidget, hasInteractiveKinestheticSpec, shouldHideMcqOptions } from '../components/KinestheticActivityWidget';
import { VisualCardJumbleWidget } from '../components/VisualCardJumbleWidget';
import { VisualPairMatchWidget } from '../components/VisualPairMatchWidget';
import { ReadWriteTaskWidget } from '../components/ReadWriteTaskWidget';
import { AudioPlayerWeb } from '../components/AudioPlayerWeb';

interface FlattenedQuestion {
  activityId: string;
  activityName: string;
  modality: ModalityKey;
  questionId: string;
  contextText: string | null;
  prompt: string;
  options: string[];
  hint?: string;
  taskKind?: AssessmentTaskKind;
  visualDiagram?: QuestionVisualDiagram;
  kinestheticActivity?: KinestheticActivitySpec;
  cardRecallSpec?: VisualCardJumbleSpec;
  visualPairSpec?: VisualPairChoiceSpec;
  audioAssessmentSpec?: AudioAssessmentSpec;
  readWriteTaskSpec?: ReadWriteTaskSpec & { sequence?: { prompt: string; shuffledSentences?: string[]; orderedSentences?: string[] } };
  choiceImages?: Array<{ label: string; imageUrl: string; altText: string; provider?: string }>;
  generatedImageUrl?: string;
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
  const [answers, setAnswers] = useState<Record<string, any>>({});
  const [telemetry, setTelemetry] = useState<Record<string, QuestionTelemetry>>({});
  const [speakingQId, setSpeakingQId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // On-demand universal AI visual diagrams, real photo grids & kinesthetic activities
  const [autoVisuals, setAutoVisuals] = useState<Record<string, QuestionVisualDiagram>>({});
  const [autoChoiceImages, setAutoChoiceImages] = useState<Record<string, Array<{ label: string; imageUrl: string; altText: string; provider?: string }>>>({});
  const [generatingVisualId, setGeneratingVisualId] = useState<string | null>(null);
  const attemptedAutoIdsRef = useRef<Set<string>>(new Set());
  const attemptedChoiceIdsRef = useRef<Set<string>>(new Set());

  const [autoKinesthetics, setAutoKinesthetics] = useState<Record<string, KinestheticActivitySpec>>({});
  const [generatingKinestheticId, setGeneratingKinestheticId] = useState<string | null>(null);
  const attemptedKinIdsRef = useRef<Set<string>>(new Set());

  const questionStartRef = useRef<number>(Date.now());
  const quizStartRef = useRef<number>(Date.now());
  const autoSubmittedRef = useRef<boolean>(false);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(0);

  const [submissionResult, setSubmissionResult] = useState<{
    student: { name: string; className: string; section: string; gradeLevel: number; subject: string };
    diagnostics: VarkDiagnosticReport;
    totalTimeSeconds: number;
    expectedTimeSeconds?: number;
    timedOut?: boolean;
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
          taskKind: q.taskKind,
          visualDiagram: q.visualDiagram,
          kinestheticActivity: q.kinestheticActivity,
          cardRecallSpec: q.cardRecallSpec,
          visualPairSpec: q.visualPairSpec,
          audioAssessmentSpec: q.audioAssessmentSpec,
          readWriteTaskSpec: q.readWriteTaskSpec,
          choiceImages: q.choiceImages,
          generatedImageUrl: q.generatedImageUrl,
          customization: act.customization,
        });
      }
    }
    return out;
  }, [quiz]);

  const currentQuestion = questions[currentIndex];
  const expectedTimeSeconds = useMemo(
    () => calculateExpectedTimeSeconds(questions.length),
    [questions.length]
  );

  // Visible countdown timer: ticks every second while taking the quiz and auto-submits at 00:00
  useEffect(() => {
    if (phase !== 'taking') return;
    if (remainingSeconds <= 0) {
      if (!autoSubmittedRef.current && !submitting) {
        autoSubmittedRef.current = true;
        handleSubmit(true);
      }
      return;
    }
    const timer = window.setInterval(() => {
      setRemainingSeconds((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, remainingSeconds, submitting]);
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
      const existingPhotos = autoChoiceImages[currentQuestion.questionId] || currentQuestion.choiceImages;
      if (
        isPictureIdentifyQuestion(currentQuestion.prompt, currentQuestion.options) &&
        (!existingPhotos || existingPhotos.length < 2) &&
        !attemptedChoiceIdsRef.current.has(currentQuestion.questionId)
      ) {
        attemptedChoiceIdsRef.current.add(currentQuestion.questionId);
        aiContentService
          .generateChoiceImageGrid({
            options: currentQuestion.options,
            subject: quiz?.subject,
            className: `Class ${activeGradeLevel}`,
            topic: currentQuestion.activityName,
            activityId: currentQuestion.activityId,
            questionId: currentQuestion.questionId,
          })
          .then((res) => {
            if (res?.images?.length >= 2) {
              setAutoChoiceImages((prev) => ({ ...prev, [currentQuestion.questionId]: res.images }));
            }
          })
          .catch(() => {});
      }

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
        !isPictureIdentifyQuestion(currentQuestion.prompt, currentQuestion.options) &&
        (!resolved.diagram && !hasFallbackNodes || needsUpgrade) &&
        !attemptedAutoIdsRef.current.has(currentQuestion.questionId)
      ) {
        attemptedAutoIdsRef.current.add(currentQuestion.questionId);
        triggerVisualGeneration(currentQuestion, Boolean(resolved.diagram && needsUpgrade));
      }
    }

    if (currentQuestion.modality === 'kinesthetic') {
      const savedOrAutoKin = autoKinesthetics[currentQuestion.questionId] || currentQuestion.kinestheticActivity;
      const qTopic = `${quiz?.name || ''} ${currentQuestion.activityName || ''} ${currentQuestion.contextText || ''} ${currentQuestion.prompt}`;
      const kinQs = questions.filter((item) => item.modality === 'kinesthetic');
      const pIdx = Math.max(0, kinQs.findIndex((item) => item.questionId === currentQuestion.questionId));
      const hasInstantLocalLab = hasInteractiveKinestheticSpec(null, qTopic, quiz?.subject || '', [], [], pIdx);
      if (!savedOrAutoKin && !hasInstantLocalLab && !attemptedKinIdsRef.current.has(currentQuestion.questionId)) {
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
    const cleanContext = (q.contextText || '')
      .replace(/^(?:narrator\s+says|the\s+speaker\s+(?:says|warns|explains)|speaker\s+says|audio\s+clip)\s*:\s*/i, '')
      .replace(/^["“]|["”]$/g, '')
      .trim();
    const spokenText = cleanContext ? `${cleanContext}. ${q.prompt}` : q.prompt;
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
    autoSubmittedRef.current = false;
    setRemainingSeconds(calculateExpectedTimeSeconds(questions.length));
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

  const handleKinestheticComplete = (questionId: string, completed: boolean) => {
    setTelemetry((prev) => {
      const existing = prev[questionId] || {
        questionId,
        timeSpentSec: 0,
        audioPlayed: false,
        replayCount: 0,
      };
      if (existing.kinestheticCompleted === completed) return prev;
      return {
        ...prev,
        [questionId]: {
          ...existing,
          kinestheticCompleted: completed,
        },
      };
    });
  };

  const handleSubmit = async (isTimeout = false) => {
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

    const activityResults: Record<string, { activityId: string; questionAnswers: Record<string, any> }> = {};
    for (const q of questions) {
      if (!activityResults[q.activityId]) {
        activityResults[q.activityId] = { activityId: q.activityId, questionAnswers: {} };
      }
      if (answers[q.questionId] !== undefined) {
        activityResults[q.activityId].questionAnswers[q.questionId] = answers[q.questionId];
      }
      if (q.modality === 'kinesthetic') {
        const qSpec = autoKinesthetics[q.questionId] || q.kinestheticActivity || null;
        const kinQs = questions.filter((item) => item.modality === 'kinesthetic');
        const pIdx = Math.max(0, kinQs.findIndex((item) => item.questionId === q.questionId));
        const qTopic = `${quiz?.name || ''} ${q.activityName || ''} ${q.contextText || ''} ${q.prompt}`;
        const hasInteractive = hasInteractiveKinestheticSpec(qSpec, qTopic, quiz?.subject || '', [], [], pIdx);
        if (hasInteractive) {
          mergedTelemetry[q.questionId] = {
            ...(mergedTelemetry[q.questionId] || { questionId: q.questionId, timeSpentSec: 0 }),
            kinestheticAttempted: true,
            kinestheticCompleted: Boolean(mergedTelemetry[q.questionId]?.kinestheticCompleted),
          };
        }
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
        expectedTimeSeconds,
        timedOut: isTimeout,
      });
      setSubmissionResult({
        student: res.student,
        diagnostics: res.diagnostics,
        totalTimeSeconds: res.result.totalTimeSeconds,
        expectedTimeSeconds: (res.result as any).expectedTimeSeconds ?? expectedTimeSeconds,
        timedOut: Boolean((res.result as any).timedOut ?? isTimeout),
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
            {/* Progress + Visible Countdown Timer */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
              <span className="text-[#64587A]">
                Question {currentIndex + 1} of {questions.length}
              </span>
              <div className="flex items-center gap-2">
                <span
                  data-testid="quiz-countdown-timer"
                  className={`px-3 py-1 rounded-full flex items-center gap-1.5 font-mono font-extrabold border ${
                    remainingSeconds <= 30
                      ? 'bg-rose-100 text-rose-700 border-rose-300 animate-pulse'
                      : remainingSeconds <= expectedTimeSeconds * 0.25
                        ? 'bg-amber-100 text-amber-800 border-amber-300'
                        : 'bg-[#F3EEFC] text-[#5B21B6] border-[#D8C7F7]'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5" />
                  {formatCountdownMMSS(remainingSeconds)}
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
            </div>
            <div className="w-full h-2 bg-[#F3EEFC] rounded-full overflow-hidden">
              <div
                className="h-full bg-[#7041C6] transition-all"
                style={{ width: `${((currentIndex + 1) / questions.length) * 100}%` }}
              />
            </div>

            {/* Modality-Specific Stimulus */}
            {currentQuestion.modality === 'auditory' && currentQuestion.audioAssessmentSpec && (
              <div className="space-y-4">
                <AudioPlayerWeb
                  audioTitle={currentQuestion.audioAssessmentSpec.title}
                  narrationScript={currentQuestion.audioAssessmentSpec.narrationScript}
                  audioMeta={currentQuestion.audioAssessmentSpec.audioMeta}
                  audioBaseUrl={ADMIN_API_CONFIG.baseUrl.replace(/\/api\/v1\/?$/, '')}
                  hideTranscript={currentQuestion.audioAssessmentSpec.hideTranscriptDuringTest}
                  onAudioTelemetry={(audioTel) => {
                    setTelemetry((prev) => ({
                      ...prev,
                      [currentQuestion.questionId]: {
                        ...(prev[currentQuestion.questionId] || { questionId: currentQuestion.questionId, timeSpentSec: 0 }),
                        audioPlayed: audioTel.audioPlayed,
                        audioListenPercent: audioTel.audioListenPercent,
                        replayCount: audioTel.replayCount,
                        audioPausedCount: audioTel.audioPausedCount,
                      },
                    }));
                  }}
                />
                {currentQuestion.taskKind === 'audio_to_visual_match' &&
                  currentQuestion.audioAssessmentSpec.visualMatch && (
                    <VisualPairMatchWidget
                      spec={currentQuestion.audioAssessmentSpec.visualMatch}
                      label="After listening, choose the picture that matches what you heard:"
                      selectedOptionId={telemetry[currentQuestion.questionId]?.selectedOptionId}
                      onSelectOption={(optionId) => {
                        setTelemetry((prev) => ({
                          ...prev,
                          [currentQuestion.questionId]: {
                            ...(prev[currentQuestion.questionId] || { questionId: currentQuestion.questionId, timeSpentSec: 0 }),
                            taskKind: 'audio_to_visual_match',
                            crossModalPair: 'auditory->visual',
                            selectedOptionId: optionId,
                            answeredBeforeAudioEnd: Number(prev[currentQuestion.questionId]?.audioListenPercent || 0) < 75,
                          },
                        }));
                        setAnswers((prev) => ({ ...prev, [currentQuestion.questionId]: optionId }));
                      }}
                    />
                  )}
              </div>
            )}

            {currentQuestion.modality === 'auditory' && !currentQuestion.audioAssessmentSpec && (
              <div className="p-4 rounded-2xl bg-blue-50 border border-blue-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-extrabold text-blue-900 flex items-center gap-1.5">
                    <Volume2 className="w-4 h-4" /> Listen Carefully — Audio Only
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
                <div className="flex items-center gap-2 text-[11px] font-semibold text-blue-800/80 bg-white/70 border border-blue-100 rounded-xl px-3 py-2">
                  {speakingQId === currentQuestion.questionId ? (
                    <>
                      <span className="inline-flex items-end gap-0.5 h-3">
                        <span className="w-1 h-2 bg-blue-600 rounded-full animate-pulse" />
                        <span className="w-1 h-3 bg-blue-500 rounded-full animate-pulse" />
                        <span className="w-1 h-1.5 bg-blue-600 rounded-full animate-pulse" />
                      </span>
                      <span>Playing audio... listen closely!</span>
                    </>
                  ) : telemetry[currentQuestion.questionId]?.audioPlayed ? (
                    <span>
                      Audio played ({telemetry[currentQuestion.questionId]?.replayCount || 1}x). Replay anytime before answering.
                    </span>
                  ) : (
                    <span>Tap Play Audio to hear the clip. The spoken text is hidden to test your listening.</span>
                  )}
                </div>
              </div>
            )}

            {currentQuestion.modality === 'visual' && currentQuestion.cardRecallSpec && (
              <VisualCardJumbleWidget
                spec={currentQuestion.cardRecallSpec}
                onSelectResult={(res) => {
                  setTelemetry((prev) => ({
                    ...prev,
                    [currentQuestion.questionId]: {
                      ...(prev[currentQuestion.questionId] || { questionId: currentQuestion.questionId, timeSpentSec: 0 }),
                      taskKind: 'visual_card_jumble',
                      crossModalPair: 'visual->recall',
                      selectedCardId: res.selectedCardId,
                      gridSize: res.gridSize,
                      peekDurationSec: res.peekDurationSec,
                      shuffleCompleted: res.shuffleCompleted,
                      timeSpentSec: res.timeSpentSec,
                    },
                  }));
                  setAnswers((prev) => ({ ...prev, [currentQuestion.questionId]: res.selectedCardId }));
                }}
              />
            )}

            {currentQuestion.modality === 'visual' && !currentQuestion.cardRecallSpec && currentQuestion.visualPairSpec && (
              <VisualPairMatchWidget
                spec={currentQuestion.visualPairSpec}
                selectedOptionId={telemetry[currentQuestion.questionId]?.selectedOptionId}
                onSelectOption={(optionId) => {
                  setTelemetry((prev) => ({
                    ...prev,
                    [currentQuestion.questionId]: {
                      ...(prev[currentQuestion.questionId] || { questionId: currentQuestion.questionId, timeSpentSec: 0 }),
                      taskKind: 'visual_spot_correct',
                      selectedOptionId: optionId,
                    },
                  }));
                  setAnswers((prev) => ({ ...prev, [currentQuestion.questionId]: optionId }));
                }}
              />
            )}

            {currentQuestion.modality === 'visual' &&
              !currentQuestion.cardRecallSpec &&
              !currentQuestion.visualPairSpec &&
              (() => {
                const apiOrigin = ADMIN_API_CONFIG.baseUrl.replace(/\/api\/v1\/?$/, '');
                const choicePhotos = autoChoiceImages[currentQuestion.questionId] || currentQuestion.choiceImages;
                if (choicePhotos && choicePhotos.length >= 2) {
                  return (
                    <div className="p-3 sm:p-4 rounded-2xl bg-[#FAF8FF] border border-[#E2D6F8] space-y-3">
                      <div className="grid grid-cols-2 gap-3 max-w-[580px] mx-auto">
                        {choicePhotos.map((img, idx) => {
                          const picked = answers[currentQuestion.questionId] === idx;
                          const src = /^https?:/i.test(img.imageUrl) ? img.imageUrl : `${apiOrigin}${img.imageUrl}`;
                          return (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => setAnswers((prev) => ({ ...prev, [currentQuestion.questionId]: idx }))}
                              className={`relative rounded-2xl overflow-hidden border-3 bg-white aspect-[4/3] transition-all ${
                                picked
                                  ? 'border-[#7041C6] ring-4 ring-purple-200 shadow-lg'
                                  : 'border-[#D8C7F7] hover:border-[#7041C6] shadow-sm'
                              }`}
                            >
                              <span className="absolute top-2 left-2 z-10 w-7 h-7 rounded-lg bg-[#5B21B6] text-white text-xs font-extrabold flex items-center justify-center shadow">
                                {img.label}
                              </span>
                              <img
                                src={src}
                                alt={`Picture ${img.label}`}
                                className="w-full h-full object-cover"
                              />
                            </button>
                          );
                        })}
                      </div>
                      <p className="text-[11px] font-bold text-[#64587A] text-center">
                        Look closely at each picture and tap A, B, C, or D.
                      </p>
                    </div>
                  );
                }

                if (currentQuestion.generatedImageUrl) {
                  const singleSrc = /^https?:/i.test(currentQuestion.generatedImageUrl)
                    ? currentQuestion.generatedImageUrl
                    : `${apiOrigin}${currentQuestion.generatedImageUrl}`;
                  return (
                    <div className="p-3 sm:p-4 rounded-2xl bg-[#FAF8FF] border border-[#E2D6F8] flex justify-center">
                      <img
                        src={singleSrc}
                        alt="Question visual"
                        className="max-h-72 rounded-xl object-contain shadow-sm bg-white"
                      />
                    </div>
                  );
                }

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

            {currentQuestion.modality === 'read_write' && currentQuestion.readWriteTaskSpec && (
              <ReadWriteTaskWidget
                spec={currentQuestion.readWriteTaskSpec}
                selectedCloze={typeof answers[currentQuestion.questionId] === 'string' ? answers[currentQuestion.questionId] : undefined}
                onSelectCloze={(word) => {
                  setAnswers((prev) => ({ ...prev, [currentQuestion.questionId]: word }));
                  setTelemetry((prev) => ({
                    ...prev,
                    [currentQuestion.questionId]: {
                      ...(prev[currentQuestion.questionId] || { questionId: currentQuestion.questionId, timeSpentSec: 0 }),
                      taskKind: 'read_write_cloze',
                    },
                  }));
                }}
                orderedItems={Array.isArray(answers[currentQuestion.questionId]) ? answers[currentQuestion.questionId] : undefined}
                onOrderChange={(items) => {
                  setAnswers((prev) => ({ ...prev, [currentQuestion.questionId]: items }));
                  setTelemetry((prev) => ({
                    ...prev,
                    [currentQuestion.questionId]: {
                      ...(prev[currentQuestion.questionId] || { questionId: currentQuestion.questionId, timeSpentSec: 0 }),
                      taskKind: 'read_write_sequence',
                    },
                  }));
                }}
                writtenText={telemetry[currentQuestion.questionId]?.writtenAnswer || ''}
                onWrittenChange={(text, count) => {
                  setAnswers((prev) => ({ ...prev, [currentQuestion.questionId]: text }));
                  setTelemetry((prev) => ({
                    ...prev,
                    [currentQuestion.questionId]: {
                      ...(prev[currentQuestion.questionId] || { questionId: currentQuestion.questionId, timeSpentSec: 0 }),
                      taskKind: 'read_write_short_answer',
                      crossModalPair: 'read->write',
                      writtenAnswer: text,
                      writtenWordCount: count,
                    },
                  }));
                }}
              />
            )}

            {((currentQuestion.modality === 'read_write' && !currentQuestion.readWriteTaskSpec) ||
              currentQuestion.modality === 'kinesthetic') &&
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

            {currentQuestion.modality === 'kinesthetic' && (() => {
              const kinQs = questions.filter((item) => item.modality === 'kinesthetic');
              const pIdx = Math.max(0, kinQs.findIndex((item) => item.questionId === currentQuestion.questionId));
              const qSpec = autoKinesthetics[currentQuestion.questionId] || currentQuestion.kinestheticActivity || null;
              const qTopic = `${quiz?.name || ''} ${currentQuestion.activityName || ''} ${currentQuestion.contextText || ''} ${currentQuestion.prompt}`;
              return (
                <div className="space-y-2">
                  <KinestheticActivityWidget
                    key={currentQuestion.questionId}
                    spec={qSpec}
                    topic={qTopic}
                    subject={quiz?.subject || ''}
                    className={`Class ${activeGradeLevel}`}
                    portionIndex={pIdx}
                    loading={generatingKinestheticId === currentQuestion.questionId}
                    showRegenerate={isAdminLoggedIn}
                    onRegenerate={() => triggerKinestheticGeneration(currentQuestion, true)}
                    onComplete={(done) => handleKinestheticComplete(currentQuestion.questionId, done)}
                  />
                  {telemetry[currentQuestion.questionId]?.kinestheticCompleted && (
                    <div className="px-3.5 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-extrabold flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      Activity completed — +1 point earned! Click Next to continue.
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Prompt & Options — hidden on standalone interactive widgets (Card Jumble, Diagram Pair, Audio->Visual, Read/Write Suite, Kinesthetic Lab)! */}
            {!(
              currentQuestion.cardRecallSpec ||
              currentQuestion.visualPairSpec ||
              currentQuestion.taskKind === 'audio_to_visual_match' ||
              currentQuestion.readWriteTaskSpec ||
              (currentQuestion.modality === 'kinesthetic' &&
                shouldHideMcqOptions(
                  autoKinesthetics[currentQuestion.questionId] || currentQuestion.kinestheticActivity || null,
                  `${quiz?.name || ''} ${currentQuestion.activityName || ''} ${currentQuestion.contextText || ''} ${currentQuestion.prompt}`,
                  quiz?.subject || '',
                  [],
                  [],
                  Math.max(
                    0,
                    questions.filter((item) => item.modality === 'kinesthetic').findIndex((item) => item.questionId === currentQuestion.questionId)
                  )
                ))
            ) && (
              <>
                <h2 className="text-lg font-extrabold text-[#24163D]">{currentQuestion.prompt}</h2>
                <div className="space-y-2.5">
                  {currentQuestion.options.map((opt, oi) => {
                    const picked = answers[currentQuestion.questionId] === oi;
                    const maskLabel =
                      currentQuestion.modality === 'visual' &&
                      isPictureIdentifyQuestion(currentQuestion.prompt, currentQuestion.options);
                    const letter = String.fromCharCode(65 + oi);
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
                          {letter}
                        </span>
                        <span>{maskLabel ? `Picture ${letter}` : opt}</span>
                      </button>
                    );
                  })}
                </div>
              </>
            )}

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
                  onClick={() => handleSubmit(false)}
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
              {submissionResult.timedOut && (
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-100 text-amber-900 border border-amber-300 text-xs font-extrabold">
                  <Clock className="w-3.5 h-3.5" /> Time expired — quiz was automatically submitted
                </div>
              )}
              <h2 className="text-2xl font-extrabold text-[#39245F]">
                VARK Combined Performance — {submissionResult.student.name}
              </h2>
              <p className="text-xs font-bold text-[#7041C6]">
                {submissionResult.student.className} (Sec {submissionResult.student.section}) ·{' '}
                {submissionResult.student.subject} · Time: {formatCountdownMMSS(submissionResult.totalTimeSeconds)} /{' '}
                {formatCountdownMMSS(submissionResult.expectedTimeSeconds || expectedTimeSeconds)}
              </p>
              <p className="text-sm text-[#4A3B69] max-w-xl mx-auto">
                {submissionResult.diagnostics.overallSummary}
              </p>
            </div>

            {/* Overall Answer Evaluation Summary */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
              <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-200">
                <div className="text-xl font-extrabold text-emerald-700">{submissionResult.diagnostics.totalCorrect}</div>
                <div className="text-[11px] font-bold text-emerald-900">Correct</div>
              </div>
              <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200">
                <div className="text-xl font-extrabold text-rose-700">{submissionResult.diagnostics.totalWrong}</div>
                <div className="text-[11px] font-bold text-rose-900">Incorrect</div>
              </div>
              <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200">
                <div className="text-xl font-extrabold text-amber-700">{submissionResult.diagnostics.totalUnanswered ?? 0}</div>
                <div className="text-[11px] font-bold text-amber-900">Unanswered</div>
              </div>
              <div className="p-3 rounded-2xl bg-[#FAF8FF] border border-[#E2D6F8]">
                <div className="text-xl font-extrabold text-[#39245F]">{submissionResult.diagnostics.totalQuestions}</div>
                <div className="text-[11px] font-bold text-[#64587A]">Total Questions</div>
              </div>
            </div>

            <div className="space-y-1">
              <ModalityBarChart
                items={(['visual', 'auditory', 'read_write', 'kinesthetic'] as ModalityKey[]).map((m) => {
                  const md = submissionResult.diagnostics.modalities[m];
                  const combined = md.combinedScorePercent ?? md.scorePercent;
                  return {
                    label: `${MODALITY_META[m].technicalName}`,
                    value: combined,
                    color: MODALITY_META[m].color,
                  };
                })}
              />
              <p className="text-[11px] text-center text-[#64587A] font-semibold">
                Combined Performance (0–100) = (Accuracy × 70%) + (Time Efficiency × 30%)
              </p>
            </div>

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
                const combined = d.combinedScorePercent ?? d.scorePercent;
                const acc = d.accuracyPercent ?? d.scorePercent;
                const eff = d.timeEfficiencyPercent ?? 0;
                return (
                  <div key={m} className="p-4 rounded-2xl bg-[#FAF8FF] border border-[#E2D6F8] space-y-2 text-xs">
                    <div className="flex items-center justify-between font-extrabold">
                      <span style={{ color: MODALITY_META[m].color }}>{MODALITY_META[m].technicalName}</span>
                      <span className="px-2 py-0.5 rounded-full text-[11px] bg-white border border-[#E2D6F8] text-[#39245F]">
                        Combined: {combined}%
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[#4A3B69] font-semibold">
                      <span>✓ {d.correctCount} correct</span>
                      <span>✗ {d.wrongCount} wrong</span>
                      <span>○ {d.unansweredCount ?? 0} unanswered</span>
                      <span>Total: {d.totalCount}</span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-[11px] bg-white rounded-xl p-2 border border-[#F0E9FC]">
                      <div>Accuracy (70%): <strong>{acc}%</strong></div>
                      <div>Time Eff. (30%): <strong>{eff}%</strong></div>
                      {typeof d.actualTimeSec === 'number' && typeof d.expectedTimeSec === 'number' && (
                        <div className="col-span-2 text-[#64587A]">
                          Actual: {Math.round(d.actualTimeSec)}s · Expected: {Math.round(d.expectedTimeSec)}s
                        </div>
                      )}
                    </div>
                    <p className="text-[#4A3B69] leading-relaxed">{d.coachingRecommendation}</p>
                  </div>
                );
              })}
            </div>

            {/* Cross-Modal Transfer & Differential Insights */}
            {submissionResult.diagnostics.crossModal && (
              <div className="p-4 rounded-2xl bg-indigo-50/70 border border-indigo-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-extrabold text-indigo-950 uppercase">
                    Cross-Modal Transfer & Correlation Insights
                  </h3>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-white border border-indigo-200 text-indigo-700">
                    Next Card Level: {submissionResult.diagnostics.crossModal.adaptiveNextLevels.visualCardGrid} Cards
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  {submissionResult.diagnostics.crossModal.differentialFindings.map((f, idx) => (
                    <div
                      key={idx}
                      className={`p-3 rounded-xl border space-y-1 ${
                        f.severity === 'strength'
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                          : f.severity === 'priority'
                            ? 'bg-rose-50 border-rose-200 text-rose-950'
                            : 'bg-amber-50 border-amber-200 text-amber-950'
                      }`}
                    >
                      <div className="font-extrabold">{f.headline}</div>
                      <p className="opacity-90">{f.detail}</p>
                      <p className="font-semibold">Practice: {f.practiceAction}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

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
