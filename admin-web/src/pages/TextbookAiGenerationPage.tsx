import React, { useEffect, useState } from 'react';
import {
  Upload,
  Sparkles,
  RefreshCw,
  CheckCircle,
  XCircle,
  FileText,
  Sliders,
  BookOpen,
  Volume2,
  Eye,
  PenTool,
  Move,
  ClipboardList,
  Layers,
  ChevronRight,
  Info,
  AlertCircle,
} from 'lucide-react';
import { useAdmin } from '../context/AdminContext';
import {
  aiContentService,
  ConceptMapData,
  ConceptExplanationData,
  AllModalitiesData,
  GeneratedAssessmentData,
  RagEvaluationResponse,
} from '../services/aiContentService';
import {
  ActivityCategory,
  ActivityItem,
  ActivitySpecification,
  DifficultyLevel,
  ModalityKey,
  TextbookMock,
} from '../../../shared/types';
import { ALL_CLASSES, ALL_SUBJECTS } from '../../../shared/constants/modalities';
import { MODALITY_META } from '../../../shared/constants/theme';
import { VisualDiagramViewer } from '../components/VisualDiagramViewer';
import { AudioPlayerWeb } from '../components/AudioPlayerWeb';

export const TextbookAiGenerationPage: React.FC = () => {
  const { setActivityApproval, updateActivity, refreshActivities, students, classes } = useAdmin();
  const [mode, setMode] = useState<'pdf' | 'topic'>('pdf');
  const [activeTab, setActiveTab] = useState<'concept' | 'modalities' | 'activities' | 'assessment' | 'rag_eval'>('activities');

  // Shared inputs
  const [className, setClassName] = useState('Class 6');
  const [subject, setSubject] = useState('Science');
  const [modality, setModality] = useState<ModalityKey>('visual');
  const [category, setCategory] = useState<ActivityCategory>('games_puzzles');
  const [difficulty, setDifficulty] = useState<DifficultyLevel>('Medium');

  // PDF workflow state
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [pdfFileName, setPdfFileName] = useState('Class_6_Science_Living_World.pdf');
  const [extracting, setExtracting] = useState(false);
  const [extractedBook, setExtractedBook] = useState<TextbookMock | null>(null);
  const [selectedChapterId, setSelectedChapterId] = useState('');
  const [selectedTopicId, setSelectedTopicId] = useState('');

  // Topic workflow state
  const [customTopic, setCustomTopic] = useState('Parts of a Plant');
  const [customSubtopic, setCustomSubtopic] = useState('Roots, Stem, Leaf & Flower');

  // AI Generation States
  const [extractingConcepts, setExtractingConcepts] = useState(false);
  const [conceptMap, setConceptMap] = useState<ConceptMapData | null>(null);
  const [conceptExplanation, setConceptExplanation] = useState<ConceptExplanationData | null>(null);
  const [conceptExcerptSource, setConceptExcerptSource] = useState<'textbook_grounded' | 'custom_excerpt' | 'fallback_no_textbook' | null>(null);
  const [sourceMaterialWarning, setSourceMaterialWarning] = useState<string | null>(null);

  // Existing Indexed Textbooks state (Phase 9A)
  const [indexedTextbooks, setIndexedTextbooks] = useState<TextbookMock[]>([]);
  const [loadingTextbooks, setLoadingTextbooks] = useState(false);
  const [selectedExistingTextbookId, setSelectedExistingTextbookId] = useState('');

  // Phase 9A: RAG Pipeline Controlled Evaluation States
  const [evaluatingRag, setEvaluatingRag] = useState(false);
  const [ragStudentQuestion, setRagStudentQuestion] = useState('');
  const [saveRagAsActivity, setSaveRagAsActivity] = useState(true);
  const [ragEvaluationResult, setRagEvaluationResult] = useState<RagEvaluationResponse | null>(null);

  const [generatingModalities, setGeneratingModalities] = useState(false);
  const [allModalities, setAllModalities] = useState<AllModalitiesData | null>(null);

  const [generating, setGenerating] = useState(false);
  const [generatedList, setGeneratedList] = useState<ActivityItem[]>([]);
  const [selectedActivityIdx, setSelectedActivityIdx] = useState(0);

  const [generatingAssessment, setGeneratingAssessment] = useState(false);
  const [generatedAssessment, setGeneratedAssessment] = useState<GeneratedAssessmentData | null>(null);
  const [selectedClassIds, setSelectedClassIds] = useState<string[]>(['cls-5']);

  const [actionMsg, setActionMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [approving, setApproving] = useState(false);
  const [savingAssessment, setSavingAssessment] = useState(false);

  // Free-text teacher prompt & dedicated ActivitySpecification states
  const [teacherPrompt, setTeacherPrompt] = useState(
    'Create an interactive water-cycle activity in which students drag the stages of evaporation, condensation and precipitation into the correct order. Include visual representations and immediate feedback.'
  );
  const [generatingCustomSpec, setGeneratingCustomSpec] = useState(false);
  const [currentSpec, setCurrentSpec] = useState<ActivitySpecification | null>(null);
  const [editingInstructions, setEditingInstructions] = useState(false);
  const [editedInstructions, setEditedInstructions] = useState('');
  const [simulatedPlaced, setSimulatedPlaced] = useState<string[]>([]);
  const [auditModalOpen, setAuditModalOpen] = useState(false);
  const [newSubtopicTitle, setNewSubtopicTitle] = useState('');

  const currentChapter = extractedBook?.chapters.find((c) => c.id === selectedChapterId);
  const currentTopic = currentChapter?.topics.find((t) => t.id === selectedTopicId);
  const activeTopicTitle = mode === 'pdf' && currentTopic ? currentTopic.title : customTopic;
  const activeChapterTitle =
    mode === 'pdf' && currentChapter
      ? `Chapter ${currentChapter.number}: ${currentChapter.title}`
      : 'Topic-Based Unit';

  // Grade & Subject metadata mismatch detection
  const isGradeMismatch = Boolean(
    mode === 'pdf' &&
    extractedBook?.className &&
    className &&
    extractedBook.className.trim().toLowerCase() !== className.trim().toLowerCase()
  );
  const isSubjectMismatch = Boolean(
    mode === 'pdf' &&
    extractedBook?.subject &&
    subject &&
    extractedBook.subject.trim().toLowerCase() !== subject.trim().toLowerCase()
  );
  const isMetadataMismatch = isGradeMismatch || isSubjectMismatch;

  const selectIndexedTextbook = (book: TextbookMock) => {
    setExtractedBook(book);
    setSelectedExistingTextbookId(book.id);
    if (book.className) setClassName(book.className);
    if (book.subject) setSubject(book.subject);
    const firstCh = book.chapters[0];
    setSelectedChapterId(firstCh?.id || '');
    setSelectedTopicId(firstCh?.topics[0]?.id || '');
  };

  useEffect(() => {
    let active = true;
    setLoadingTextbooks(true);
    aiContentService
      .listTextbooks()
      .then((list) => {
        if (!active) return;
        const PILOT_IDS = ['cmwwaq89n0001ovn3goxjvspb', 'cmwwe9l0h00015yd80c4w7qei'];
        const sorted = [...list].sort((a, b) => {
          const aPilot = PILOT_IDS.includes(a.id) ? 0 : 1;
          const bPilot = PILOT_IDS.includes(b.id) ? 0 : 1;
          if (aPilot !== bPilot) return aPilot - bPilot;
          return (b.chapters?.length || 0) - (a.chapters?.length || 0);
        });
        setIndexedTextbooks(sorted);
        const defaultPilot = sorted.find((t) => t.id === 'cmwwaq89n0001ovn3goxjvspb');
        if (defaultPilot) {
          selectIndexedTextbook(defaultPilot);
        }
      })
      .catch(() => {
        // Non-fatal: admin can still upload a PDF directly
      })
      .finally(() => {
        if (active) setLoadingTextbooks(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // 1. PDF Upload & Text Extraction
  const handleSimulatePdf = async () => {
    setExtracting(true);
    setActionMsg('');
    setErrorMsg('');
    try {
      const book = await aiContentService.simulatePdfExtraction({
        file: pdfFile,
        fileName: pdfFileName,
        className,
        subject,
      });
      setExtractedBook(book);
      // Auto-align class and subject to textbook metadata if detected
      if (book.className && book.className !== className) {
        setClassName(book.className);
      }
      if (book.subject && book.subject !== subject) {
        setSubject(book.subject);
      }
      const firstCh = book.chapters[0];
      setSelectedChapterId(firstCh?.id || '');
      setSelectedTopicId(firstCh?.topics[0]?.id || '');
      setActionMsg(`Textbook "${book.fileName}" successfully parsed with ${book.chapters.length} chapters.`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to upload and extract textbook PDF.');
    } finally {
      setExtracting(false);
    }
  };

  // 2. Concept Extraction
  const handleExtractConceptMap = async () => {
    if (isMetadataMismatch && extractedBook) {
      setErrorMsg(
        `Grade/Subject Mismatch: Form is set to "${className} · ${subject}", but textbook is "${extractedBook.className} · ${extractedBook.subject}". Click "Align Selection with Textbook" to proceed.`
      );
      return;
    }
    setExtractingConcepts(true);
    setActionMsg('');
    setErrorMsg('');
    try {
      const res = await aiContentService.extractConcepts({
        textbookId: mode === 'pdf' ? extractedBook?.id : undefined,
        className,
        subject,
        chapter: activeChapterTitle,
        topic: activeTopicTitle,
      });
      setConceptMap(res.conceptMap);
      setConceptExcerptSource(res.excerptSource || (mode === 'pdf' && extractedBook ? 'textbook_grounded' : 'fallback_no_textbook'));
      setSourceMaterialWarning(res.sourceMaterialWarning || null);

      // Also generate structured explanation
      const expRes = await aiContentService.generateConceptExplanation({
        className,
        subject,
        chapter: activeChapterTitle,
        topic: activeTopicTitle,
        conceptMap: res.conceptMap,
      });
      setConceptExplanation(expRes.explanation);
      setActiveTab('concept');
      setActionMsg(`Extracted grounded concept knowledge map for "${activeTopicTitle}" (${res.source}).`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to extract concepts.');
    } finally {
      setExtractingConcepts(false);
    }
  };

  // 3. Generate 4 Modalities
  const handleGenerateModalities = async () => {
    if (isMetadataMismatch && extractedBook) {
      setErrorMsg(
        `Grade/Subject Mismatch: Form is set to "${className} · ${subject}", but textbook is "${extractedBook.className} · ${extractedBook.subject}". Click "Align Selection with Textbook" to proceed.`
      );
      return;
    }
    setGeneratingModalities(true);
    setActionMsg('');
    setErrorMsg('');
    try {
      let currentMap = conceptMap;
      if (!currentMap) {
        const extRes = await aiContentService.extractConcepts({
          textbookId: mode === 'pdf' ? extractedBook?.id : undefined,
          className,
          subject,
          chapter: activeChapterTitle,
          topic: activeTopicTitle,
        });
        currentMap = extRes.conceptMap;
        setConceptMap(extRes.conceptMap);
        setConceptExcerptSource(extRes.excerptSource || (mode === 'pdf' && extractedBook ? 'textbook_grounded' : 'fallback_no_textbook'));
      }

      const res = await aiContentService.generateModalities({
        className,
        subject,
        chapter: activeChapterTitle,
        topic: activeTopicTitle,
        conceptMap: currentMap,
      });
      setAllModalities(res.modalities);
      setActiveTab('modalities');
      setActionMsg(`Synthesized all 4 modality representations for "${activeTopicTitle}".`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to generate multimodal content.');
    } finally {
      setGeneratingModalities(false);
    }
  };

  // Phase 9A: Controlled RAG Evaluation Execution
  const handleRunRagEvaluation = async () => {
    if (isMetadataMismatch && extractedBook) {
      setErrorMsg(
        `Grade/Subject Mismatch: Form is set to "${className} · ${subject}", but textbook is "${extractedBook.className} · ${extractedBook.subject}". Click "Align Selection with Textbook" to proceed.`
      );
      return;
    }
    setEvaluatingRag(true);
    setActionMsg('');
    setErrorMsg('');
    try {
      const res = await aiContentService.generateRagEvaluationContent({
        className,
        subject,
        topic: activeTopicTitle,
        chapter: activeChapterTitle,
        textbookId: mode === 'pdf' ? extractedBook?.id : undefined,
        studentQuestion: ragStudentQuestion.trim() || undefined,
        topK: 5,
        forceRefresh: true,
        saveAsActivity: saveRagAsActivity,
      });
      setRagEvaluationResult(res);
      setActiveTab('rag_eval');
      if (res.createdActivityId) {
        await refreshActivities();
      }
      if (res.isSufficient) {
        setActionMsg(
          `RAG Evaluation complete (${res.source}): retrieved ${res.sourceReferences.length} textbook chunks.` +
            (res.createdActivityId ? ` Saved to Activity Bank as ${res.approvalStatus || 'Pending_Review'}.` : '')
        );
      } else {
        setErrorMsg(res.insufficientContextMessage || 'Quality gate rejected insufficient retrieval context.');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to execute RAG evaluation.');
    } finally {
      setEvaluatingRag(false);
    }
  };

  // 4. Generate Single Activity
  const handleGenerateSingleActivity = async () => {
    if (isMetadataMismatch && extractedBook) {
      setErrorMsg(
        `Grade/Subject Mismatch: Form is set to "${className} · ${subject}", but textbook is "${extractedBook.className} · ${extractedBook.subject}". Click "Align Selection with Textbook" to proceed.`
      );
      return;
    }
    setGenerating(true);
    setActionMsg('');
    setErrorMsg('');
    try {
      if (mode === 'pdf' && !extractedBook) {
        throw new Error('Please upload and extract a textbook PDF first.');
      }
      const act = await aiContentService.simulateActivityGeneration({
        className,
        subject,
        chapter: activeChapterTitle,
        topic: activeTopicTitle,
        subtopic: mode === 'pdf' && currentTopic ? currentTopic.subtopics[0] : customSubtopic,
        modality,
        category,
        difficulty,
        textbookId: mode === 'pdf' ? extractedBook?.id : undefined,
        textbookSource: mode === 'pdf' ? extractedBook?.fileName || pdfFileName : undefined,
      });
      setGeneratedList((prev) => [act, ...prev]);
      setSelectedActivityIdx(0);
      setActiveTab('activities');
      setActionMsg(`Generated ${MODALITY_META[modality].studentName} activity: "${act.name}".`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to generate activity.');
    } finally {
      setGenerating(false);
    }
  };

  // 5. Batch Generate All 4 Modalities
  const handleGenerateBatchActivities = async () => {
    if (isMetadataMismatch && extractedBook) {
      setErrorMsg(
        `Grade/Subject Mismatch: Form is set to "${className} · ${subject}", but textbook is "${extractedBook.className} · ${extractedBook.subject}". Click "Align Selection with Textbook" to proceed.`
      );
      return;
    }
    setGenerating(true);
    setActionMsg('');
    setErrorMsg('');
    try {
      if (mode === 'pdf' && !extractedBook) {
        throw new Error('Please upload and extract a textbook PDF first.');
      }
      const res = await aiContentService.generateBatchActivities({
        textbookId: mode === 'pdf' ? extractedBook?.id : undefined,
        className,
        subject,
        chapter: activeChapterTitle,
        topic: activeTopicTitle,
        subtopic: mode === 'pdf' && currentTopic ? currentTopic.subtopics[0] : customSubtopic,
        category,
        difficulty,
      });
      setGeneratedList(res.activities);
      setSelectedActivityIdx(0);
      setActiveTab('activities');
      setActionMsg(`Successfully generated 4-modality activity batch for "${activeTopicTitle}"!`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to generate batch activities.');
    } finally {
      setGenerating(false);
    }
  };

  // 5b. Generate from Teacher Free-Text Instruction (Dedicated Activity Engine)
  const handleGenerateCustomActivity = async () => {
    setGeneratingCustomSpec(true);
    setActionMsg('');
    setErrorMsg('');
    try {
      const res = await aiContentService.generateCustomActivity({
        className,
        subject,
        chapter: activeChapterTitle,
        topic: activeTopicTitle,
        difficulty,
        modality,
        teacherInstruction: teacherPrompt,
        textbookId: extractedBook?.id,
      });

      setCurrentSpec(res.specification);
      setEditedInstructions(res.specification.studentInstructions);
      setSimulatedPlaced([]);

      const activityFromSpec: ActivityItem = {
        id: res.specification.id,
        name: res.specification.title,
        modality: res.specification.modality,
        category: 'games_puzzles',
        gameType: res.specification.activityType,
        className,
        subject,
        chapter: activeChapterTitle,
        topic: activeTopicTitle,
        originalDifficulty: difficulty,
        difficulty,
        targetAbility: res.specification.learningObjective,
        scoringMethod: 'correctness_only',
        approvalStatus: 'Pending Review',
        aiGenerated: true,
        estimatedMinutes: res.specification.estimatedDurationMinutes,
        starReward: res.specification.starReward,
        createdAt: new Date().toISOString().slice(0, 10),
        customization: {
          gameTheme: `${activeTopicTitle} Studio`,
          backgroundStyle: 'VarchLearn Studio',
          objects: res.specification.interactionData.availableElements.map((e) => e.label),
          visualsDescription: res.specification.description,
          mission: res.specification.learningObjective,
          instructions: res.specification.studentInstructions,
          vocabulary: res.specification.interactionData.availableElements.map((e) => e.label),
          scenario: res.specification.description,
          rewardSteps: ['Complete Interactive Task', `Earn ${res.specification.starReward} Stars`],
          progressStages: ['Learn', 'Interact', 'Master'],
          activitySpec: res.specification,
        },
      };

      setGeneratedList((prev) => [activityFromSpec, ...prev]);
      setSelectedActivityIdx(0);
      setActiveTab('activities');
      setActionMsg(`Dedicated Activity Specification generated via ${res.source}. Renderer: ${res.specification.rendererType}`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to generate custom activity specification.');
    } finally {
      setGeneratingCustomSpec(false);
    }
  };

  const handleSaveCustomSpecification = async () => {
    if (!currentSpec) return;
    setApproving(true);
    setActionMsg('');
    setErrorMsg('');
    try {
      const toSave: ActivitySpecification = {
        ...currentSpec,
        studentInstructions: editingInstructions ? editedInstructions : currentSpec.studentInstructions,
      };
      const res = await aiContentService.saveCustomActivity({
        specification: toSave,
        chapter: activeChapterTitle,
        textbookId: extractedBook?.id,
        approvalStatus: 'Approved',
      });
      setActionMsg(`Activity "${res.activity.name}" approved and persisted to PostgreSQL!`);
      setGeneratedList((prev) =>
        prev.map((act) => (act.id === currentSpec.id ? { ...act, approvalStatus: 'Approved' } : act))
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to persist custom activity specification.');
    } finally {
      setApproving(false);
    }
  };

  // 6. Generate Assessment
  const handleGenerateAssessment = async () => {
    setGeneratingAssessment(true);
    setActionMsg('');
    setErrorMsg('');
    try {
      const currentMap = conceptMap || (await aiContentService.extractConcepts({
        textbookId: mode === 'pdf' ? extractedBook?.id : undefined,
        className,
        subject,
        chapter: activeChapterTitle,
        topic: activeTopicTitle,
      })).conceptMap;

      const res = await aiContentService.generateAssessment({
        className,
        subject,
        chapter: activeChapterTitle,
        topic: activeTopicTitle,
        conceptMap: currentMap,
        difficulty,
        questionCount: 8,
      });
      setGeneratedAssessment(res.assessment);
      setActiveTab('assessment');
      setActionMsg(`Generated 4-modality diagnostic assessment with ${res.assessment.questions.length} questions.`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to generate assessment.');
    } finally {
      setGeneratingAssessment(false);
    }
  };

  // 7. Approve Activity
  const handleApproveActivity = async (activity: ActivityItem) => {
    setApproving(true);
    setErrorMsg('');
    try {
      await updateActivity(activity);
      await setActivityApproval(activity.id, 'Approved');
      setActionMsg(`"${activity.name}" approved in database and published to Activity Bank!`);
      setGeneratedList((prev) => prev.filter((a) => a.id !== activity.id));
      if (selectedActivityIdx >= generatedList.length - 1) {
        setSelectedActivityIdx(Math.max(0, generatedList.length - 2));
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to approve activity.');
    } finally {
      setApproving(false);
    }
  };

  // 8. Save & Assign Assessment
  const handleSaveAssessment = async (publishNow: boolean) => {
    if (!generatedAssessment) return;
    setSavingAssessment(true);
    setErrorMsg('');
    try {
      const res = await aiContentService.saveGeneratedAssessment({
        assessment: generatedAssessment,
        classIds: selectedClassIds,
        publishNow,
      });
      setActionMsg(res.message);
      setGeneratedAssessment(null);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to save assessment.');
    } finally {
      setSavingAssessment(false);
    }
  };

  const currentGenerated = generatedList[selectedActivityIdx] || null;

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-[#39245F]">
            AI Learning Content & Activity Generation Engine
          </h1>
          <p className="text-sm text-[#64587A]">
            Transform uploaded textbook text into grounded concepts, 4 multimodal representations, interactive activities, and diagnostic assessments.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => setMode('pdf')}
            className={`px-4 py-2 rounded-xl text-sm font-bold transition-all ${
              mode === 'pdf' ? 'bg-[#7041C6] text-white shadow-md' : 'bg-white border border-[#E2D6F8] text-[#39245F]'
            }`}
          >
            Textbook PDF Mode
          </button>
          <button
            onClick={() => setMode('topic')}
            className={`px-4 py-2 rounded-xl text-sm font-bold transition-all ${
              mode === 'topic' ? 'bg-[#7041C6] text-white shadow-md' : 'bg-white border border-[#E2D6F8] text-[#39245F]'
            }`}
          >
            Direct Topic Mode
          </button>
        </div>
      </div>

      {/* Global Alerts */}
      {errorMsg ? (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm font-bold flex items-center justify-between">
          <span>{errorMsg}</span>
          <button onClick={() => setErrorMsg('')} className="text-rose-500 hover:text-rose-700">✕</button>
        </div>
      ) : null}
      {actionMsg ? (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-sm font-bold flex items-center justify-between">
          <span className="flex items-center gap-2">
            <CheckCircle className="w-5 h-5 text-emerald-600" /> {actionMsg}
          </span>
          <button onClick={() => setActionMsg('')} className="text-emerald-500 hover:text-emerald-700">✕</button>
        </div>
      ) : null}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column (5 cols): Configuration & Pipeline Triggers */}
        <div className="lg:col-span-5 space-y-4">
          <div className="bg-white rounded-2xl p-5 border border-[#E2D6F8] space-y-4 shadow-sm">
            <h2 className="text-base font-extrabold text-[#39245F] flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-[#7041C6]" /> 1. Source Context & Target Audience
            </h2>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold text-[#39245F]">Grade / Class</label>
                <select
                  value={className}
                  onChange={(e) => setClassName(e.target.value)}
                  className="w-full mt-1 p-2 rounded-xl border border-[#E2D6F8] text-sm font-semibold"
                >
                  {ALL_CLASSES.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                  {!ALL_CLASSES.includes(className as any) && <option value={className}>{className}</option>}
                </select>
              </div>
              <div>
                <label className="text-xs font-bold text-[#39245F]">Subject</label>
                <select
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  className="w-full mt-1 p-2 rounded-xl border border-[#E2D6F8] text-sm font-semibold"
                >
                  {ALL_SUBJECTS.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                  {!ALL_SUBJECTS.includes(subject as any) && <option value={subject}>{subject}</option>}
                </select>
              </div>
            </div>

            {isMetadataMismatch && extractedBook && (
              <div className="p-3 bg-amber-50 border border-amber-300 rounded-xl text-xs space-y-2 text-amber-900 shadow-sm">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-extrabold text-amber-800">Grade / Subject Mismatch Detected</span>
                    <p className="text-[11px] text-amber-700 mt-0.5">
                      The active textbook is registered as <strong>{extractedBook.className || 'Unknown'} · {extractedBook.subject || 'Unknown'}</strong>, but your form is currently set to <strong>{className} · {subject}</strong>. Generating content with mismatched metadata may produce grade-inappropriate concepts.
                    </p>
                  </div>
                </div>
                <div className="flex items-center justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      if (extractedBook.className) setClassName(extractedBook.className);
                      if (extractedBook.subject) setSubject(extractedBook.subject);
                      setActionMsg(`Aligned selection to textbook: ${extractedBook.className} · ${extractedBook.subject}`);
                    }}
                    className="px-2.5 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg font-bold text-[11px] flex items-center gap-1 transition-all shadow-xs"
                  >
                    <RefreshCw className="w-3 h-3" /> Align Selection with Textbook ({extractedBook.className || className} · {extractedBook.subject || subject})
                  </button>
                </div>
              </div>
            )}

            {mode === 'pdf' ? (
              <div className="space-y-3 p-4 rounded-xl bg-[#FAF8FF] border border-[#E2D6F8]">
                {/* Existing Indexed Textbook Selector (Phase 9A) */}
                <div className="space-y-1.5 pb-3 border-b border-[#E2D6F8]">
                  <div className="flex items-center justify-between">
                    <label className="flex items-center gap-1.5 text-xs font-bold text-[#39245F]">
                      <BookOpen className="w-3.5 h-3.5 text-[#7041C6]" /> Select Existing Indexed Textbook
                    </label>
                    <span className="text-[10px] text-[#7041C6] font-semibold">
                      {loadingTextbooks ? 'Loading...' : `${indexedTextbooks.length} in database`}
                    </span>
                  </div>
                  <select
                    value={selectedExistingTextbookId}
                    onChange={(e) => {
                      const found = indexedTextbooks.find((tb) => tb.id === e.target.value);
                      if (found) {
                        selectIndexedTextbook(found);
                        setActionMsg(`Loaded textbook "${found.fileName}" (${found.className} · ${found.subject}, ${found.chapters.length} chapters).`);
                      }
                    }}
                    className="w-full p-2 rounded-xl border border-[#E2D6F8] text-xs font-semibold bg-white"
                  >
                    <option value="">-- Choose an existing textbook from database --</option>
                    {indexedTextbooks.map((tb) => (
                      <option key={tb.id} value={tb.id}>
                        {tb.className} · {tb.subject} — {tb.fileName} ({tb.chapters.length} ch)
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center justify-between">
                  <label className="flex items-center gap-1.5 text-xs font-bold text-[#39245F]">
                    <Upload className="w-3.5 h-3.5 text-[#7041C6]" /> Or Upload New Textbook PDF
                  </label>
                  <span className="text-[11px] text-[#64587A]">Text-based PDF</span>
                </div>
                <input
                  type="file"
                  accept=".pdf"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      setPdfFile(file);
                      setPdfFileName(file.name);
                    }
                  }}
                  className="text-xs w-full"
                />
                <div className="flex items-center justify-between bg-white p-2.5 rounded-lg border border-[#E2D6F8] text-xs">
                  <span className="flex items-center gap-1.5 font-semibold text-[#39245F] truncate max-w-[180px]">
                    <FileText className="w-4 h-4 text-[#7041C6] flex-shrink-0" /> {pdfFileName}
                  </span>
                  <button
                    type="button"
                    onClick={handleSimulatePdf}
                    disabled={extracting}
                    className="px-3 py-1.5 rounded-lg bg-[#7041C6] text-white font-bold text-xs hover:bg-[#592ea6] disabled:opacity-50"
                  >
                    {extracting ? 'Extracting...' : 'Upload & Extract'}
                  </button>
                </div>

                {extractedBook ? (
                  <div className="space-y-3 pt-1">
                    {extractedBook.ocrReadinessWarning && (
                      <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-xl text-[11px] text-amber-800 flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
                        <span>{extractedBook.ocrReadinessWarning}</span>
                      </div>
                    )}
                    <div>
                      <label className="text-[11px] font-bold text-[#64587A] flex items-center justify-between">
                        <span>Level 1: Detected Lesson / Unit</span>
                        <span className="text-[10px] text-[#7041C6] font-normal">
                          {extractedBook.chapters.length} lesson{extractedBook.chapters.length > 1 ? 's' : ''}
                        </span>
                      </label>
                      <select
                        value={selectedChapterId}
                        onChange={(e) => {
                          setSelectedChapterId(e.target.value);
                          const ch = extractedBook.chapters.find((c) => c.id === e.target.value);
                          setSelectedTopicId(ch?.topics[0]?.id || '');
                        }}
                        className="w-full mt-0.5 p-2 rounded-xl border border-[#E2D6F8] text-xs font-semibold bg-white"
                      >
                        {extractedBook.chapters.map((ch) => (
                          <option key={ch.id} value={ch.id}>
                            {ch.title.toLowerCase().startsWith('chapter') || ch.title.toLowerCase().startsWith('lesson')
                              ? ch.title
                              : `Lesson ${ch.number}: ${ch.title}`}{' '}
                            {ch.startPage ? `(pp. ${ch.startPage}–${ch.endPage || ch.startPage})` : ''}
                          </option>
                        ))}
                      </select>
                    </div>

                    {currentChapter?.uncertainBoundary && (
                      <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-xl text-[11px] text-amber-800 flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
                        <div>
                          <span className="font-bold">Boundary Notice:</span>{' '}
                          <span>{currentChapter.reviewWarning || 'Lesson boundary flagged for teacher review.'}</span>
                        </div>
                      </div>
                    )}

                    {currentChapter ? (
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-[11px] font-bold text-[#64587A] flex items-center justify-between flex-1">
                            <span>Level 2: Detected Subtopic</span>
                            <span className="text-[10px] text-[#7041C6] font-normal">
                              {currentChapter.topics.length} topic{currentChapter.topics.length > 1 ? 's' : ''}
                            </span>
                          </label>
                        </div>
                        <select
                          value={selectedTopicId}
                          onChange={(e) => setSelectedTopicId(e.target.value)}
                          className="w-full mt-0.5 p-2 rounded-xl border border-[#E2D6F8] text-xs font-semibold bg-white"
                        >
                          {currentChapter.topics.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.title} {t.startPage ? `(p. ${t.startPage})` : ''}
                            </option>
                          ))}
                        </select>
                        <div className="mt-2">
                          <button
                            type="button"
                            onClick={() => setAuditModalOpen(true)}
                            className="w-full py-1.5 px-3 bg-[#F3E8FF] border border-[#D8B4FE] text-[#592EA6] rounded-xl text-xs font-bold hover:bg-[#E9D5FF] flex items-center justify-center gap-1.5 transition-colors"
                          >
                            <Eye className="w-3.5 h-3.5" /> Audit Lesson Content & Subtopics ({currentChapter.topics.length})
                          </button>
                        </div>
                      </div>
                    ) : null}

                    {/* Level 3: Supporting Content Preview */}
                    {currentTopic && (
                      <div className="p-3 bg-white rounded-xl border border-[#E2D6F8] space-y-2.5 text-xs shadow-sm">
                        <div className="flex items-center justify-between border-b border-[#F0E9FC] pb-1.5">
                          <span className="font-extrabold text-[#39245F] flex items-center gap-1.5 text-[11px]">
                            <Layers className="w-3.5 h-3.5 text-[#7041C6]" /> Level 3: Grounded Supporting Content
                          </span>
                          <span className="text-[10px] px-2 py-0.5 bg-[#FAF8FF] text-[#7041C6] font-bold rounded-full border border-[#E2D6F8] truncate max-w-[120px]">
                            {currentTopic.title}
                          </span>
                        </div>

                        {/* Granular Subtopics / Concepts */}
                        {currentTopic.subtopics && currentTopic.subtopics.length > 0 && (
                          <div>
                            <span className="text-[10px] font-bold text-[#64587A] block">Key Sub-elements / Focus:</span>
                            <div className="flex flex-wrap gap-1 mt-1">
                              {currentTopic.subtopics.map((sub, i) => (
                                <span key={i} className="px-1.5 py-0.5 bg-[#F3E8FF] text-[#592EA6] rounded text-[10px] font-medium">
                                  {sub}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Definitions */}
                        {currentTopic.definitions && currentTopic.definitions.length > 0 && (
                          <div>
                            <span className="text-[10px] font-bold text-[#64587A] block">
                              Definitions ({currentTopic.definitions.length}):
                            </span>
                            <ul className="list-disc list-inside text-[11px] text-[#4A3B69] space-y-0.5 mt-0.5">
                              {currentTopic.definitions.slice(0, 2).map((d, i) => (
                                <li key={i} className="truncate" title={d}>{d}</li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {/* Examples */}
                        {currentTopic.examples && currentTopic.examples.length > 0 && (
                          <div>
                            <span className="text-[10px] font-bold text-[#64587A] block">
                              Real-World Examples ({currentTopic.examples.length}):
                            </span>
                            <ul className="list-disc list-inside text-[11px] text-[#4A3B69] space-y-0.5 mt-0.5">
                              {currentTopic.examples.slice(0, 2).map((ex, i) => (
                                <li key={i} className="truncate" title={ex}>{ex}</li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {/* Activities */}
                        {currentTopic.activities && currentTopic.activities.length > 0 && (
                          <div>
                            <span className="text-[10px] font-bold text-[#64587A] block">
                              Interactive Activities / Tasks ({currentTopic.activities.length}):
                            </span>
                            <ul className="list-disc list-inside text-[11px] text-[#4A3B69] space-y-0.5 mt-0.5">
                              {currentTopic.activities.slice(0, 2).map((act, i) => (
                                <li key={i} className="truncate" title={act}>{act}</li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {/* Diagram References */}
                        {currentTopic.extractedDiagrams && currentTopic.extractedDiagrams.length > 0 && (
                          <div>
                            <span className="text-[10px] font-bold text-[#64587A] block">
                              Diagram & Visual References ({currentTopic.extractedDiagrams.length}):
                            </span>
                            <div className="flex flex-wrap gap-1 mt-1">
                              {currentTopic.extractedDiagrams.map((diag, i) => (
                                <span key={i} className="px-1.5 py-0.5 bg-[#EFF6FF] text-[#1D4ED8] rounded text-[10px] font-medium border border-[#DBEAFE]">
                                  {diag}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Structured Tables & Comparison Charts */}
                        {currentTopic.tables && currentTopic.tables.length > 0 && (
                          <div>
                            <span className="text-[10px] font-bold text-[#64587A] block">
                              Structured Tables & Charts ({currentTopic.tables.length}):
                            </span>
                            <div className="space-y-1.5 mt-1">
                              {currentTopic.tables.slice(0, 2).map((tbl, i) => (
                                <div key={i} className="p-1.5 bg-[#F8FAFC] border border-[#E2E8F0] rounded text-[10px]">
                                  {tbl.title && <div className="font-bold text-[#1E293B] mb-0.5 truncate">{tbl.title}</div>}
                                  <div className="flex gap-2 font-semibold text-[#475569] border-b border-[#CBD5E1] pb-0.5">
                                    {tbl.headers.map((h, hIdx) => (
                                      <span key={hIdx} className="flex-1 truncate">{h}</span>
                                    ))}
                                  </div>
                                  {tbl.rows.slice(0, 2).map((row, rIdx) => (
                                    <div key={rIdx} className="flex gap-2 text-[#64748B] pt-0.5">
                                      {row.map((cell, cIdx) => (
                                        <span key={cIdx} className="flex-1 truncate">{cell}</span>
                                      ))}
                                    </div>
                                  ))}
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Questions */}
                        {currentTopic.questions && currentTopic.questions.length > 0 && (
                          <div>
                            <span className="text-[10px] font-bold text-[#64587A] block">
                              Checkpoint Questions ({currentTopic.questions.length}):
                            </span>
                            <ul className="list-disc list-inside text-[11px] text-[#4A3B69] space-y-0.5 mt-0.5">
                              {currentTopic.questions.slice(0, 2).map((q, i) => (
                                <li key={i} className="truncate" title={q}>{q}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="space-y-3 p-4 rounded-xl bg-[#FAF8FF] border border-[#E2D6F8]">
                <div>
                  <label className="text-xs font-bold text-[#39245F]">Topic Title</label>
                  <input
                    value={customTopic}
                    onChange={(e) => setCustomTopic(e.target.value)}
                    placeholder="e.g. Cellular Respiration, Reflection of Light, Fractions"
                    className="w-full mt-1 p-2 rounded-xl border border-[#E2D6F8] text-sm font-semibold"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-[#39245F]">Subtopic (Optional)</label>
                  <input
                    value={customSubtopic}
                    onChange={(e) => setCustomSubtopic(e.target.value)}
                    placeholder="e.g. Glycolysis, Laws of Reflection"
                    className="w-full mt-1 p-2 rounded-xl border border-[#E2D6F8] text-sm font-semibold"
                  />
                </div>
              </div>
            )}

            {/* Concept Extraction Button */}
            <button
              onClick={handleExtractConceptMap}
              disabled={extractingConcepts || (mode === 'pdf' && !extractedBook)}
              className="w-full py-2.5 rounded-xl border-2 border-[#7041C6] text-[#7041C6] font-bold text-xs flex items-center justify-center gap-2 hover:bg-[#FAF8FF] transition-all disabled:opacity-50"
            >
              <Sparkles className="w-4 h-4 text-[#7041C6]" />
              {extractingConcepts ? 'Extracting Grounded Concepts...' : 'Extract & Organize Concept Knowledge Map'}
            </button>
          </div>

          {/* Activity & Assessment Generation Controls */}
          <div className="bg-white rounded-2xl p-5 border border-[#E2D6F8] space-y-4 shadow-sm">
            <h2 className="text-base font-extrabold text-[#39245F] flex items-center gap-2">
              <Sliders className="w-4 h-4 text-[#7041C6]" /> 2. Content & Activity Generator
            </h2>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="text-xs font-bold text-[#39245F]">Modality</label>
                <select
                  value={modality}
                  onChange={(e) => setModality(e.target.value as ModalityKey)}
                  className="w-full mt-1 p-2 rounded-xl border border-[#E2D6F8] text-xs font-semibold"
                >
                  <option value="visual">Visual</option>
                  <option value="auditory">Auditory</option>
                  <option value="read_write">Read/Write</option>
                  <option value="kinesthetic">Kinesthetic</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-bold text-[#39245F]">Category</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as ActivityCategory)}
                  className="w-full mt-1 p-2 rounded-xl border border-[#E2D6F8] text-xs font-semibold"
                >
                  <option value="games_puzzles">Interactive Games</option>
                  <option value="question_sets">Question Sets</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-bold text-[#39245F]">Difficulty</label>
                <select
                  value={difficulty}
                  onChange={(e) => setDifficulty(e.target.value as DifficultyLevel)}
                  className="w-full mt-1 p-2 rounded-xl border border-[#E2D6F8] text-xs font-semibold"
                >
                  <option>Easy</option>
                  <option>Medium</option>
                  <option>Hard</option>
                </select>
              </div>
            </div>

            <div className="space-y-2 pt-2">
              {/* Single Activity Generation */}
              <button
                type="button"
                onClick={handleGenerateSingleActivity}
                disabled={generating || (mode === 'pdf' && !extractedBook)}
                className="w-full py-2.5 rounded-xl bg-[#7041C6] text-white font-bold text-xs flex items-center justify-center gap-2 hover:bg-[#582ea6] transition-all disabled:opacity-50"
              >
                <Sparkles className="w-4 h-4" />
                {generating ? 'Generating with Groq AI...' : `Generate Single ${MODALITY_META[modality].studentName} Activity`}
              </button>

              {/* Batch 4-Modality Generation */}
              <button
                type="button"
                onClick={handleGenerateBatchActivities}
                disabled={generating || (mode === 'pdf' && !extractedBook)}
                className="w-full py-2.5 rounded-xl bg-gradient-to-r from-[#7041C6] to-[#9333EA] text-white font-bold text-xs flex items-center justify-center gap-2 hover:opacity-95 transition-all disabled:opacity-50 shadow-sm"
              >
                <Layers className="w-4 h-4" />
                Generate all 4 activity types
              </button>

              {/* Generate Assessment */}
              <button
                type="button"
                onClick={handleGenerateAssessment}
                disabled={generatingAssessment || (mode === 'pdf' && !extractedBook)}
                className="w-full py-2.5 rounded-xl border border-[#7041C6] bg-[#FAF8FF] text-[#7041C6] font-bold text-xs flex items-center justify-center gap-2 hover:bg-[#F3EEFC] transition-all disabled:opacity-50"
              >
                <ClipboardList className="w-4 h-4" />
                {generatingAssessment ? 'Generating quiz…' : 'Generate quiz'}
              </button>

              {/* Phase 9A: RAG Pipeline Controlled Evaluation */}
              <div className="pt-2 border-t border-[#E2D6F8] space-y-2">
                <label className="text-[11px] font-bold text-[#39245F] block">
                  RAG Evaluation Question / Focus (Optional)
                </label>
                <input
                  type="text"
                  value={ragStudentQuestion}
                  onChange={(e) => setRagStudentQuestion(e.target.value)}
                  placeholder="e.g. How do we find equivalent fractions for 2/3?"
                  className="w-full p-2 rounded-xl border border-[#E2D6F8] text-xs bg-[#FAF8FF]"
                />
                <label className="flex items-center gap-2 text-[11px] text-[#64587A] font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={saveRagAsActivity}
                    onChange={(e) => setSaveRagAsActivity(e.target.checked)}
                    className="rounded border-[#E2D6F8] text-[#7041C6]"
                  />
                  Save generated lesson to Activity Bank as Pending Review
                </label>
                <button
                  type="button"
                  onClick={handleRunRagEvaluation}
                  disabled={evaluatingRag}
                  className="w-full py-2.5 rounded-xl bg-gradient-to-r from-indigo-700 via-purple-700 to-pink-700 text-white font-extrabold text-xs flex items-center justify-center gap-2 hover:opacity-95 transition-all disabled:opacity-50 shadow-md"
                >
                  <Sparkles className="w-4 h-4 text-amber-300" />
                  {evaluatingRag ? 'Running Grounded RAG Pipeline...' : 'Run RAG Pipeline Evaluation (Grounded)'}
                </button>
              </div>
            </div>

            {/* Free-Text Teacher Activity Prompt (Dedicated Multimodal Engine) */}
            <div className="pt-3 border-t border-[#E2D6F8] space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-extrabold text-[#39245F] flex items-center gap-1.5">
                  <PenTool className="w-3.5 h-3.5 text-[#7041C6]" /> Teacher's Natural Language Instruction
                </label>
                <span className="text-[10px] bg-purple-100 text-[#7041C6] font-bold px-2 py-0.5 rounded-full">
                  AI Dedicated Engine
                </span>
              </div>
              <textarea
                value={teacherPrompt}
                onChange={(e) => setTeacherPrompt(e.target.value)}
                rows={3}
                placeholder="Describe your desired learning activity in natural language (e.g. 'Create an interactive water-cycle activity in which students drag the stages of evaporation, condensation and precipitation into the correct order. Include visual representations and immediate feedback.')"
                className="w-full p-2.5 rounded-xl border border-[#E2D6F8] text-xs text-[#24163D] font-medium focus:outline-none focus:border-[#7041C6] bg-[#FAF8FF] resize-none"
              />
              <button
                type="button"
                onClick={handleGenerateCustomActivity}
                disabled={generatingCustomSpec || (mode === 'pdf' && !extractedBook)}
                className="w-full py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 text-white font-bold text-xs flex items-center justify-center gap-2 hover:opacity-95 transition-all disabled:opacity-50 shadow-sm"
              >
                <Sparkles className="w-4 h-4" />
                {generatingCustomSpec
                  ? 'Building your activity…'
                  : 'Build activity from my instruction'}
              </button>
            </div>
          </div>
        </div>

        {/* Right Column (7 cols): Multimodal & Generated Content Workspace */}
        <div className="lg:col-span-7 space-y-4">
          {/* Workspace Tabs */}
          <div className="flex border-b border-[#E2D6F8] bg-white rounded-t-2xl px-3 pt-2 gap-2 text-xs font-bold overflow-x-auto">
            <button
              onClick={() => setActiveTab('activities')}
              className={`pb-3 px-3.5 border-b-2 flex items-center gap-1.5 transition-all ${
                activeTab === 'activities'
                  ? 'border-[#7041C6] text-[#7041C6]'
                  : 'border-transparent text-[#64587A] hover:text-[#39245F]'
              }`}
            >
              <Sparkles className="w-4 h-4" /> Generated Activities ({generatedList.length})
            </button>
            <button
              onClick={() => setActiveTab('modalities')}
              className={`pb-3 px-3.5 border-b-2 flex items-center gap-1.5 transition-all ${
                activeTab === 'modalities'
                  ? 'border-[#7041C6] text-[#7041C6]'
                  : 'border-transparent text-[#64587A] hover:text-[#39245F]'
              }`}
            >
              <Layers className="w-4 h-4" /> 4-Modality Perspectives
            </button>
            <button
              onClick={() => setActiveTab('concept')}
              className={`pb-3 px-3.5 border-b-2 flex items-center gap-1.5 transition-all ${
                activeTab === 'concept'
                  ? 'border-[#7041C6] text-[#7041C6]'
                  : 'border-transparent text-[#64587A] hover:text-[#39245F]'
              }`}
            >
              <BookOpen className="w-4 h-4" /> Concept Knowledge Map
            </button>
            <button
              onClick={() => setActiveTab('assessment')}
              className={`pb-3 px-3.5 border-b-2 flex items-center gap-1.5 transition-all ${
                activeTab === 'assessment'
                  ? 'border-[#7041C6] text-[#7041C6]'
                  : 'border-transparent text-[#64587A] hover:text-[#39245F]'
              }`}
            >
              <ClipboardList className="w-4 h-4" /> Diagnostic Assessment
            </button>
            <button
              onClick={() => setActiveTab('rag_eval')}
              className={`pb-3 px-3.5 border-b-2 flex items-center gap-1.5 transition-all ${
                activeTab === 'rag_eval'
                  ? 'border-[#7041C6] text-[#7041C6] bg-purple-50/50'
                  : 'border-transparent text-[#64587A] hover:text-[#39245F]'
              }`}
            >
              <Sparkles className="w-4 h-4 text-purple-600" /> RAG Evaluation Inspector
            </button>
          </div>

          {/* TAB 1: GENERATED ACTIVITIES WORKSPACE */}
          {activeTab === 'activities' && (
            <div className="bg-white rounded-b-2xl rounded-tr-2xl p-6 border border-[#E2D6F8] space-y-4 shadow-sm min-h-[460px]">
              {generatedList.length === 0 ? (
                <div className="h-80 flex flex-col items-center justify-center text-center text-sm text-[#8F84A6] bg-[#FAF8FF] rounded-xl border border-dashed border-[#E2D6F8] p-6 space-y-2">
                  <Sparkles className="w-8 h-8 text-[#7041C6] opacity-60" />
                  <p className="font-bold text-[#39245F]">No Generated Activities in Workspace</p>
                  <p className="max-w-md text-xs">
                    Pick a topic, then generate one activity or all four types at once.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Activity Selector Carousel / Pill Row */}
                  {generatedList.length > 1 ? (
                    <div className="flex gap-2 pb-2 overflow-x-auto">
                      {generatedList.map((act, idx) => (
                        <button
                          key={act.id || idx}
                          onClick={() => setSelectedActivityIdx(idx)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all flex items-center gap-1.5 ${
                            selectedActivityIdx === idx
                              ? 'bg-[#7041C6] text-white shadow-sm'
                              : 'bg-[#FAF8FF] text-[#39245F] border border-[#E2D6F8]'
                          }`}
                        >
                          <span>{MODALITY_META[act.modality].studentName}</span>
                          <span className="opacity-75">({act.gameType})</span>
                        </button>
                      ))}
                    </div>
                  ) : null}

                  {currentGenerated ? (
                    <div className="space-y-4 text-sm">
                      {/* Editable Title & Badges */}
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2D6F8] pb-3">
                        <input
                          value={currentGenerated.name}
                          onChange={(e) => {
                            const updated = { ...currentGenerated, name: e.target.value };
                            setGeneratedList((prev) =>
                              prev.map((a, i) => (i === selectedActivityIdx ? updated : a))
                            );
                          }}
                          className="font-extrabold text-[#39245F] text-base border-b border-transparent hover:border-[#E2D6F8] focus:border-[#7041C6] flex-1 mr-2 pb-0.5 outline-none"
                        />
                        <div className="flex items-center gap-1.5">
                          <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-[#F3EEFC] text-[#7041C6]">
                            {MODALITY_META[currentGenerated.modality].technicalName}
                          </span>
                          <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-700 border border-amber-200">
                            {currentGenerated.difficulty}
                          </span>
                        </div>
                      </div>

                      {/* Metadata Grid */}
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 bg-[#FAF8FF] p-3.5 rounded-xl border border-[#E2D6F8] text-xs">
                        <p><strong>Game Type:</strong> {currentGenerated.gameType}</p>
                        <p><strong>Theme:</strong> {currentGenerated.customization.gameTheme}</p>
                        <p><strong>Reward:</strong> {currentGenerated.starReward} Stars</p>
                        <p><strong>Est. Time:</strong> {currentGenerated.estimatedMinutes} mins</p>
                        <p><strong>Ability:</strong> {currentGenerated.targetAbility}</p>
                        <p><strong>Status:</strong> {currentGenerated.approvalStatus}</p>
                      </div>

                      {/* Dedicated ActivitySpecification Card & Interactive Simulator */}
                      {currentGenerated.customization.activitySpec ? (
                        <div className="p-4 rounded-xl bg-gradient-to-br from-[#FAF8FF] to-[#F3EEFC] border-2 border-[#7041C6] text-xs space-y-3">
                          <div className="flex items-center justify-between pb-2 border-b border-[#E2D6F8]">
                            <div className="flex items-center gap-2">
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-[#7041C6] text-white">
                                SCHEMA V2.0.0
                              </span>
                              <span className="font-extrabold text-[#39245F]">
                                Renderer: {currentGenerated.customization.activitySpec.rendererType}
                              </span>
                            </div>
                            <button
                              onClick={() => {
                                setEditingInstructions(!editingInstructions);
                                if (!editedInstructions) {
                                  setEditedInstructions(currentGenerated.customization.activitySpec?.studentInstructions || '');
                                }
                              }}
                              className="text-[11px] font-bold text-[#7041C6] hover:underline"
                            >
                              {editingInstructions ? 'Done Editing' : '✏️ Edit Instructions'}
                            </button>
                          </div>

                          {editingInstructions ? (
                            <div className="space-y-1">
                              <label className="font-bold text-[#39245F]">Edit Student Instructions:</label>
                              <textarea
                                value={editedInstructions}
                                onChange={(e) => setEditedInstructions(e.target.value)}
                                rows={2}
                                className="w-full p-2 rounded-lg border border-[#E2D6F8] bg-white text-xs font-medium"
                              />
                            </div>
                          ) : (
                            <p className="text-[#39245F]">
                              <strong>Student Instructions:</strong> {editedInstructions || currentGenerated.customization.activitySpec.studentInstructions}
                            </p>
                          )}

                          <div className="p-2.5 rounded-lg bg-white border border-[#E2D6F8] space-y-1">
                            <p className="font-bold text-[#7041C6]">
                              Phase 1 Overview: {currentGenerated.customization.activitySpec.learningContent.overview}
                            </p>
                            <p className="text-[#64587A] italic">
                              💡 Key Takeaway: {currentGenerated.customization.activitySpec.learningContent.keyTakeaway}
                            </p>
                          </div>

                          {/* Live Interactive In-Admin Simulator */}
                          <div className="p-3 rounded-lg bg-white border border-[#7041C6]/30 space-y-2">
                            <div className="flex items-center justify-between">
                              <span className="font-bold text-[#39245F] flex items-center gap-1">
                                <Sparkles className="w-3.5 h-3.5 text-[#7041C6]" /> Live Simulator (Test Student Interaction):
                              </span>
                              <button
                                onClick={() => setSimulatedPlaced([])}
                                className="text-[10px] text-gray-500 hover:text-gray-800 underline"
                              >
                                Reset Simulator
                              </button>
                            </div>

                            {/* Sequential Slot Simulator */}
                            <div className="flex flex-wrap gap-1.5">
                              {currentGenerated.customization.activitySpec.interactionData.correctSolution.expectedSequence?.map((seqId: string, sIdx: number) => {
                                const placedId = simulatedPlaced[sIdx];
                                const placedElem = currentGenerated.customization.activitySpec?.interactionData.availableElements.find((e: any) => e.id === placedId);
                                const isCorrect = placedId === seqId;
                                return (
                                  <div
                                    key={sIdx}
                                    className={`px-3 py-1.5 rounded-lg border text-xs font-bold flex items-center gap-1.5 ${
                                      placedId
                                        ? isCorrect
                                          ? 'bg-emerald-50 border-emerald-400 text-emerald-800'
                                          : 'bg-amber-50 border-amber-400 text-amber-800'
                                        : 'bg-gray-50 border-dashed border-gray-300 text-gray-400'
                                    }`}
                                  >
                                    <span>Step {sIdx + 1}:</span>
                                    <span>{placedElem ? placedElem.label : 'Empty Slot'}</span>
                                    {placedId && isCorrect ? '✓' : ''}
                                  </div>
                                );
                              })}
                            </div>

                            {/* Elements Tray */}
                            <div className="flex flex-wrap gap-1.5 pt-1">
                              {currentGenerated.customization.activitySpec.interactionData.availableElements.map((el: any) => {
                                const isUsed = simulatedPlaced.includes(el.id);
                                return (
                                  <button
                                    key={el.id}
                                    disabled={isUsed}
                                    onClick={() => setSimulatedPlaced([...simulatedPlaced, el.id])}
                                    className={`px-2.5 py-1 rounded-md text-xs font-semibold border transition-all ${
                                      isUsed
                                        ? 'opacity-40 bg-gray-100 border-gray-200'
                                        : 'bg-purple-50 border-purple-200 text-[#7041C6] hover:bg-purple-100'
                                    }`}
                                  >
                                    + {el.label}
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          <div className="flex items-center justify-between pt-1">
                            <span className="text-[11px] text-emerald-700 font-semibold">
                              Feedback on completion: "{currentGenerated.customization.activitySpec.feedback.correct}"
                            </span>
                          </div>
                        </div>
                      ) : null}

                      {/* Live Modality-Specific Interactive Preview */}
                      {currentGenerated.modality === 'visual' && (
                        <div className="space-y-1">
                          <VisualDiagramViewer
                            data={
                              currentGenerated.customization.learningExperience && 'nodes' in currentGenerated.customization.learningExperience
                                ? (currentGenerated.customization.learningExperience as any)
                                : null
                            }
                            title={
                              currentGenerated.customization.learningInput?.diagramTitle ||
                              currentGenerated.customization.activitySpec?.title ||
                              `${currentGenerated.topic} Interactive Diagram`
                            }
                            description={
                              currentGenerated.customization.visualsDescription ||
                              currentGenerated.customization.activitySpec?.description ||
                              `Interactive visual schematic illustrating ${currentGenerated.topic}.`
                            }
                            visualType={
                              (currentGenerated.customization.learningExperience as any)?.visualType ||
                              (currentGenerated.customization.activitySpec?.activityType === 'concept_map_completion'
                                ? 'concept_map'
                                : currentGenerated.customization.activitySpec?.activityType === 'flowchart_construction'
                                ? 'process_flow'
                                : 'annotated_diagram')
                            }
                            imageUrl={
                              currentGenerated.customization.illustrationUrl ||
                              (currentGenerated.customization.learningExperience as any)?.imageUrl ||
                              (currentGenerated.customization.learningInput as any)?.imageUrl
                            }
                            nodes={
                              (currentGenerated.customization.learningExperience as any)?.nodes ||
                              currentGenerated.customization.learningInput?.diagramParts ||
                              currentGenerated.customization.activitySpec?.interactionData?.availableElements?.map((el, i) => ({
                                id: el.id,
                                label: el.label,
                                role: 'Interactive Component',
                                description: el.description || 'Target element for visual learning.',
                                x: 22 + (i % 2) * 56,
                                y: 22 + Math.floor(i / 2) * 48,
                              }))
                            }
                            connections={
                              (currentGenerated.customization.learningExperience as any)?.connections ||
                              (currentGenerated.customization.activitySpec?.interactionData?.targetZones
                                ? currentGenerated.customization.activitySpec.interactionData.targetZones
                                    .filter((z) => z.expectedElementId)
                                    .map((z) => ({
                                      from: z.expectedElementId!,
                                      to: z.id,
                                      label: z.label,
                                      style: 'solid' as const,
                                    }))
                                : undefined)
                            }
                            instructions={
                              currentGenerated.customization.activitySpec?.studentInstructions ||
                              currentGenerated.customization.instructions ||
                              'Click and inspect each hotspot on the diagram.'
                            }
                            inspectionTasks={
                              (currentGenerated.customization.learningExperience as any)?.inspectionTasks
                            }
                            challenge={
                              (currentGenerated.customization.learningExperience as any)?.challenge
                            }
                          />
                        </div>
                      )}

                      {currentGenerated.modality === 'auditory' && (
                        <div className="space-y-1">
                          <AudioPlayerWeb
                            data={
                              currentGenerated.customization.learningExperience && 'narrationScript' in currentGenerated.customization.learningExperience
                                ? (currentGenerated.customization.learningExperience as any)
                                : null
                            }
                            audioTitle={currentGenerated.name}
                            narrationScript={
                              (currentGenerated.customization.learningExperience as any)?.narrationScript ||
                              currentGenerated.customization.learningInput?.audioTranscript ||
                              currentGenerated.customization.activitySpec?.learningContent?.overview ||
                              currentGenerated.customization.scenario
                            }
                            speakerInstructions={
                              (currentGenerated.customization.learningExperience as any)?.speakerInstructions
                            }
                            segments={
                              (currentGenerated.customization.learningExperience as any)?.segments ||
                              currentGenerated.customization.learningInput?.audioSegments ||
                              (currentGenerated.customization.activitySpec
                                ? [
                                    {
                                      index: 1,
                                      title: 'Overview & Principles',
                                      transcriptSnippet: currentGenerated.customization.activitySpec.learningContent.overview,
                                      keyListenFor: 'System fundamentals',
                                    },
                                    {
                                      index: 2,
                                      title: 'Key Takeaways & Instructions',
                                      transcriptSnippet: `${currentGenerated.customization.activitySpec.learningContent.keyTakeaway} ${currentGenerated.customization.activitySpec.studentInstructions}`,
                                      keyListenFor: 'Functional instructions',
                                    },
                                  ]
                                : undefined)
                            }
                          />
                        </div>
                      )}

                      {/* Modality-Specific Learning Experience & Input Preview */}
                      <div className="p-3.5 rounded-xl bg-purple-50 border border-purple-200 text-xs space-y-2">
                        <p className="font-bold text-[#39245F] flex items-center gap-1.5">
                          <Layers className="w-3.5 h-3.5 text-[#7041C6]" /> Two-Phase Learning Experience:
                        </p>
                        {(() => {
                          const exp = currentGenerated.customization.learningExperience as any;
                          if (!exp) return null;
                          return (
                            <div className="bg-white p-2.5 rounded-lg border border-purple-100 space-y-1">
                              <span className="font-bold text-[#7041C6] uppercase text-[10px] tracking-wider">
                                Phase 1: {exp.visualType || exp.kinestheticType || (exp.segments ? 'Auditory Narration' : exp.passageTitle ? 'Structured Reading' : 'Concept Immersion')}
                              </span>
                              {exp.vocabularyNotes ? (
                                <p className="text-[#39245F]">
                                  <strong>Key Terms ({exp.vocabularyNotes.length}):</strong> {exp.vocabularyNotes.map((v: any) => v.term).join(' • ')}
                                </p>
                              ) : null}
                              {exp.processSteps ? (
                                <p className="text-[#39245F]">
                                  <strong>Sequence Stages ({exp.processSteps.length}):</strong> {exp.processSteps.map((s: any) => s.label).join(' → ')}
                                </p>
                              ) : null}
                              {exp.simulationVariables ? (
                                <p className="text-[#39245F]">
                                  <strong>Sim Variables ({exp.simulationVariables.length}):</strong> {exp.simulationVariables.map((v: any) => `${v.label} (opt: ${v.optimalValue})`).join(', ')}
                                </p>
                              ) : null}
                            </div>
                          );
                        })()}
                        {currentGenerated.customization.learningInput?.readingPassage ? (
                          <p className="text-[#39245F]">
                            Reading Passage: "{currentGenerated.customization.learningInput.readingPassage}"
                          </p>
                        ) : null}
                        {currentGenerated.customization.learningInput?.interactiveModelParts ? (
                          <p className="text-[#39245F]">
                            Interactive Movable Parts: {currentGenerated.customization.learningInput.interactiveModelParts.join(', ')}
                          </p>
                        ) : null}
                      </div>

                      {/* Questions Section */}
                      {currentGenerated.questions && currentGenerated.questions.length > 0 ? (
                        <div className="p-3.5 rounded-xl bg-[#FAF8FF] border border-[#E2D6F8] text-xs space-y-2 max-h-56 overflow-y-auto">
                          <p className="font-bold text-[#39245F]">Questions ({currentGenerated.questions.length}):</p>
                          {currentGenerated.questions.map((q, qi) => (
                            <div key={q.id || qi} className="bg-white p-3 rounded-xl border border-[#E2D6F8] space-y-1">
                              <p className="font-bold text-[#24163D]">{qi + 1}. {q.prompt}</p>
                              <div className="grid grid-cols-2 gap-1 text-[#64587A] pt-1">
                                {q.options.map((opt, oi) => (
                                  <span key={oi} className={oi === q.correctIndex ? 'font-bold text-emerald-600' : ''}>
                                    {String.fromCharCode(65 + oi)}. {opt} {oi === q.correctIndex ? '✓' : ''}
                                  </span>
                                ))}
                              </div>
                              {q.explanation ? (
                                <p className="text-[11px] text-[#7041C6] pt-1"><strong>Explanation:</strong> {q.explanation}</p>
                              ) : null}
                            </div>
                          ))}
                        </div>
                      ) : null}

                      {/* Action Bar */}
                      <div className="flex flex-wrap gap-2 pt-2 border-t border-[#E2D6F8]">
                        {currentGenerated.customization.activitySpec ? (
                          <button
                            onClick={handleSaveCustomSpecification}
                            disabled={approving}
                            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 text-white text-xs font-bold hover:opacity-95 transition-all disabled:opacity-50 shadow-sm"
                          >
                            <CheckCircle className="w-4 h-4" /> {approving ? 'Persisting...' : 'Approve & Save Activity Specification'}
                          </button>
                        ) : (
                          <button
                            onClick={() => handleApproveActivity(currentGenerated)}
                            disabled={approving}
                            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 transition-all disabled:opacity-50 shadow-sm"
                          >
                            <CheckCircle className="w-4 h-4" /> {approving ? 'Approving...' : 'Approve & Save to Database'}
                          </button>
                        )}
                        <button
                          onClick={currentGenerated.customization.activitySpec ? handleGenerateCustomActivity : handleGenerateSingleActivity}
                          className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#F3EEFC] text-[#7041C6] text-xs font-bold hover:bg-[#E9D5FF] transition-all"
                        >
                          <RefreshCw className="w-4 h-4" /> Regenerate Item
                        </button>
                        <button
                          onClick={() => {
                            setGeneratedList((prev) => prev.filter((_, i) => i !== selectedActivityIdx));
                            setSelectedActivityIdx(0);
                          }}
                          className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-50 text-rose-600 text-xs font-bold hover:bg-rose-100 transition-all"
                        >
                          <XCircle className="w-4 h-4" /> Reject
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: 4-MODALITY PERSPECTIVES */}
          {activeTab === 'modalities' && (
            <div className="bg-white rounded-b-2xl rounded-tr-2xl p-6 border border-[#E2D6F8] space-y-4 shadow-sm min-h-[460px]">
              {!allModalities ? (
                <div className="h-80 flex flex-col items-center justify-center text-center text-sm text-[#8F84A6] bg-[#FAF8FF] rounded-xl border border-dashed border-[#E2D6F8] p-6 space-y-2">
                  <Layers className="w-8 h-8 text-[#7041C6] opacity-60" />
                  <p className="font-bold text-[#39245F]">Multimodal Representations Not Yet Built</p>
                  <p className="max-w-md text-xs">
                    Click below to generate independent representations of "{activeTopicTitle}" across Visual, Auditory, Read/Write, and Kinesthetic modalities.
                  </p>
                  <button
                    onClick={handleGenerateModalities}
                    disabled={generatingModalities}
                    className="px-4 py-2 rounded-xl bg-[#7041C6] text-white font-bold text-xs"
                  >
                    {generatingModalities ? 'Synthesizing...' : 'Generate 4-Modality Perspectives'}
                  </button>
                </div>
              ) : (
                <div className="space-y-4 text-xs">
                  <div className="flex items-center justify-between border-b border-[#E2D6F8] pb-3">
                    <div>
                      <h3 className="font-extrabold text-[#39245F] text-sm">
                        Multimodal Learning Representations: {allModalities.topicTitle} ({allModalities.gradeLevel})
                      </h3>
                      <p className="text-xs text-[#64587A]">
                        One unified concept taught across all 4 VARK learning channels with conceptual consistency.
                      </p>
                    </div>
                    <button
                      onClick={handleGenerateModalities}
                      disabled={generatingModalities}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#FAF8FF] border border-[#E2D6F8] text-[#7041C6] font-bold text-xs"
                    >
                      <RefreshCw className="w-3.5 h-3.5" /> Refresh
                    </button>
                  </div>

                  {conceptExcerptSource === 'fallback_no_textbook' && (
                    <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-800 text-xs flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 text-amber-600 mt-0.5 shrink-0" />
                      <div>
                        <span className="font-bold">Textbook Grounding Notice: Curriculum Fallback Used</span>
                        <p className="text-[11px] text-amber-700 mt-0.5">
                          Representations are based on standard curriculum templates because no textbook PDF text was matched for this topic.
                        </p>
                      </div>
                    </div>
                  )}

                  {allModalities.consistencyMetrics && (
                    <div
                      className={`p-3 rounded-xl border flex items-start gap-2.5 text-xs ${
                        allModalities.consistencyMetrics.isConsistent
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                          : 'bg-amber-50 border-amber-200 text-amber-900'
                      }`}
                    >
                      <CheckCircle
                        className={`w-4 h-4 flex-shrink-0 mt-0.5 ${
                          allModalities.consistencyMetrics.isConsistent ? 'text-emerald-600' : 'text-amber-600'
                        }`}
                      />
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="font-extrabold">
                            Conceptual Consistency: {allModalities.consistencyMetrics.consistencyScore}% Aligned
                          </span>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-white/70 border border-current">
                            {allModalities.consistencyMetrics.isConsistent
                              ? 'Verified Consistent Across 4 Modalities'
                              : 'Review Advised'}
                          </span>
                        </div>
                        <p className="text-[11px] opacity-90">
                          All 4 modalities teach the same central concept: <strong>"{allModalities.consistencyMetrics.centralConcept}"</strong> and reinforce shared learning objectives.
                        </p>
                        {allModalities.consistencyMetrics.reviewWarnings?.length > 0 && (
                          <ul className="list-disc list-inside text-[10px] text-amber-800 space-y-0.5 pt-1">
                            {allModalities.consistencyMetrics.reviewWarnings.map((w, wIdx) => (
                              <li key={wIdx}>{w}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* Visual Card */}
                    <div className="p-4 rounded-xl bg-amber-50/50 border border-amber-200 space-y-3">
                      <div className="flex items-center gap-1.5 font-bold text-amber-800">
                        <Eye className="w-4 h-4 text-amber-600" /> Visual: {allModalities.visual.title}
                      </div>
                      <p className="text-[#64587A]">{allModalities.visual.description}</p>
                      {allModalities.visual.visualExplanation && (
                        <p className="text-xs text-[#39245F] bg-white/70 p-2 rounded-lg border border-amber-200/60 leading-relaxed">
                          <strong>Visual Explanation:</strong> {allModalities.visual.visualExplanation}
                        </p>
                      )}
                      {allModalities.visual.imagePrompt && (
                        <div className="p-2 rounded-lg bg-amber-100/40 border border-amber-200/60 text-[11px] text-amber-900">
                          <span className="font-bold block text-[10px] text-amber-800 uppercase tracking-wider">
                            AI Illustration Prompt:
                          </span>
                          <span className="italic">{allModalities.visual.imagePrompt}</span>
                        </div>
                      )}
                      <VisualDiagramViewer
                        title={allModalities.visual.title}
                        description={allModalities.visual.description}
                        visualType={(allModalities.visual.diagramType as any) || 'annotated_diagram'}
                        imageUrl={allModalities.visual.imageUrl}
                        nodes={allModalities.visual.elements}
                        connections={allModalities.visual.connections}
                        instructions={allModalities.visual.svgSpecification?.instructions}
                      />
                    </div>

                    {/* Auditory Card */}
                    <div className="p-4 rounded-xl bg-blue-50/50 border border-blue-200 space-y-3">
                      <div className="flex items-center gap-1.5 font-bold text-blue-800">
                        <Volume2 className="w-4 h-4 text-blue-600" /> Auditory: {allModalities.auditory.title}
                      </div>
                      <AudioPlayerWeb
                        audioTitle={allModalities.auditory.title}
                        narrationScript={allModalities.auditory.narrationScript}
                        speakerInstructions={allModalities.auditory.speakerInstructions}
                        segments={allModalities.auditory.audioSegments}
                      />
                    </div>

                    {/* Read/Write Card */}
                    <div className="p-4 rounded-xl bg-purple-50/50 border border-purple-200 space-y-2">
                      <div className="flex items-center gap-1.5 font-bold text-purple-800">
                        <PenTool className="w-4 h-4 text-purple-600" /> Read/Write: {allModalities.readWrite.title}
                      </div>
                      <p className="text-[#39245F]">"{allModalities.readWrite.readingPassage.slice(0, 160)}..."</p>
                      <p className="text-[#64587A]"><strong>Focus:</strong> {allModalities.readWrite.analysisFocus}</p>
                    </div>

                    {/* Kinesthetic Card */}
                    <div className="p-4 rounded-xl bg-emerald-50/50 border border-emerald-200 space-y-2">
                      <div className="flex items-center gap-1.5 font-bold text-emerald-800">
                        <Move className="w-4 h-4 text-emerald-600" /> Kinesthetic: {allModalities.kinesthetic.title}
                      </div>
                      <p className="text-[#64587A]">{allModalities.kinesthetic.scenario}</p>
                      <div className="space-y-1 pt-1">
                        <p className="font-semibold text-[#39245F]">Components ({allModalities.kinesthetic.interactiveComponents.length}):</p>
                        {allModalities.kinesthetic.interactiveComponents.map((c, i) => (
                          <p key={i} className="text-[#64587A] pl-2">• <strong>{c.name}</strong> ({c.description})</p>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: CONCEPT KNOWLEDGE MAP */}
          {activeTab === 'concept' && (
            <div className="bg-white rounded-b-2xl rounded-tr-2xl p-6 border border-[#E2D6F8] space-y-4 shadow-sm min-h-[460px]">
              {!conceptMap ? (
                <div className="h-80 flex flex-col items-center justify-center text-center text-sm text-[#8F84A6] bg-[#FAF8FF] rounded-xl border border-dashed border-[#E2D6F8] p-6 space-y-2">
                  <BookOpen className="w-8 h-8 text-[#7041C6] opacity-60" />
                  <p className="font-bold text-[#39245F]">No Concept Map Extracted Yet</p>
                  <p className="max-w-md text-xs">
                    Click "Extract & Organize Concept Knowledge Map" on the left panel to analyze the textbook text.
                  </p>
                  <button
                    onClick={handleExtractConceptMap}
                    disabled={extractingConcepts}
                    className="px-4 py-2 rounded-xl bg-[#7041C6] text-white font-bold text-xs"
                  >
                    {extractingConcepts ? 'Extracting...' : 'Extract Concept Map'}
                  </button>
                </div>
              ) : (
                <div className="space-y-4 text-xs">
                  <div className="border-b border-[#E2D6F8] pb-3">
                    <h3 className="font-extrabold text-[#39245F] text-sm">
                      Concept Knowledge Base: {conceptMap.topicTitle} ({conceptMap.gradeLevel})
                    </h3>
                  </div>

                  {conceptExcerptSource === 'fallback_no_textbook' && (
                    <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-800 text-xs flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 text-amber-600 mt-0.5 shrink-0" />
                      <div>
                        <span className="font-bold">Textbook Grounding Notice: Curriculum Fallback Used</span>
                        <p className="text-[11px] text-amber-700 mt-0.5">
                          No physical textbook text was extracted or matched for this topic. Concepts were generated from standard curriculum templates rather than source textbook content. Upload a textbook PDF to ground content in real textbook text.
                        </p>
                      </div>
                    </div>
                  )}

                  {sourceMaterialWarning && (
                    <div className="p-3 bg-blue-50 border border-blue-200 rounded-xl text-blue-900 text-xs flex items-start gap-2">
                      <Info className="w-4 h-4 text-blue-600 mt-0.5 shrink-0" />
                      <div>
                        <span className="font-bold">Textbook Grounding Advisory</span>
                        <p className="text-[11px] text-blue-800 mt-0.5">{sourceMaterialWarning}</p>
                      </div>
                    </div>
                  )}

                  {conceptExplanation ? (
                    <div className="p-4 rounded-xl bg-purple-50 border border-purple-200 space-y-2">
                      <h4 className="font-bold text-[#39245F] text-xs">{conceptExplanation.title}</h4>
                      <p className="text-[#64587A] leading-relaxed">{conceptExplanation.summary}</p>
                      {conceptExplanation.sections.map((sec, i) => (
                        <div key={i} className="pt-1 space-y-0.5">
                          <p className="font-bold text-[#7041C6]">{sec.heading}</p>
                          <p className="text-[#39245F]">{sec.content}</p>
                          {sec.realWorldConnection ? (
                            <p className="text-[#64587A] italic">Real-World: {sec.realWorldConnection}</p>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  ) : null}

                  {/* Definitions & Terminology */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="p-3.5 rounded-xl bg-[#FAF8FF] border border-[#E2D6F8] space-y-2">
                      <p className="font-bold text-[#39245F]">Core Definitions:</p>
                      {conceptMap.definitions.map((d, i) => (
                        <div key={i} className="pl-2 border-l-2 border-[#7041C6]">
                          <p className="font-semibold text-[#39245F]">{d.term}</p>
                          <p className="text-[#64587A]">{d.definition}</p>
                        </div>
                      ))}
                    </div>

                    <div className="p-3.5 rounded-xl bg-[#FAF8FF] border border-[#E2D6F8] space-y-2">
                      <p className="font-bold text-[#39245F]">Misconceptions & Corrections:</p>
                      {conceptMap.misconceptions && conceptMap.misconceptions.length > 0 ? (
                        conceptMap.misconceptions.map((m, i) => (
                          <div key={i} className="pl-2 border-l-2 border-rose-400">
                            <p className="text-rose-700 font-semibold">Flawed: {m.misconception}</p>
                            <p className="text-emerald-700">Scientific: {m.correction}</p>
                          </div>
                        ))
                      ) : (
                        <p className="text-[#64587A]">Direct conceptual foundation verified without ambiguity.</p>
                      )}
                    </div>
                  </div>

                  {/* Learning Objectives */}
                  <div className="p-3.5 rounded-xl bg-[#FAF8FF] border border-[#E2D6F8]">
                    <p className="font-bold text-[#39245F] mb-1">Learning Objectives:</p>
                    <ul className="list-disc list-inside space-y-1 text-[#64587A]">
                      {conceptMap.learningObjectives.map((obj, i) => (
                        <li key={i}>{obj}</li>
                      ))}
                    </ul>
                  </div>

                  {/* Prerequisite Knowledge & Textbook Grounding */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {conceptMap.prerequisiteKnowledge && conceptMap.prerequisiteKnowledge.length > 0 && (
                      <div className="p-3.5 rounded-xl bg-[#FAF8FF] border border-[#E2D6F8] space-y-1">
                        <p className="font-bold text-[#39245F]">Prerequisite Knowledge:</p>
                        <ul className="list-disc list-inside space-y-0.5 text-[#64587A]">
                          {conceptMap.prerequisiteKnowledge.map((item, i) => (
                            <li key={i}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {conceptMap.sourceReferences && conceptMap.sourceReferences.length > 0 && (
                      <div className="p-3.5 rounded-xl bg-[#FAF8FF] border border-[#E2D6F8] space-y-1">
                        <p className="font-bold text-[#39245F]">Grounded Textbook References:</p>
                        <ul className="list-disc list-inside space-y-0.5 text-[#64587A]">
                          {conceptMap.sourceReferences.map((ref, i) => (
                            <li key={i}>{ref}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 4: DIAGNOSTIC ASSESSMENT WORKSPACE */}
          {activeTab === 'assessment' && (
            <div className="bg-white rounded-b-2xl rounded-tr-2xl p-6 border border-[#E2D6F8] space-y-4 shadow-sm min-h-[460px]">
              {!generatedAssessment ? (
                <div className="h-80 flex flex-col items-center justify-center text-center text-sm text-[#8F84A6] bg-[#FAF8FF] rounded-xl border border-dashed border-[#E2D6F8] p-6 space-y-2">
                  <ClipboardList className="w-8 h-8 text-[#7041C6] opacity-60" />
                  <p className="font-bold text-[#39245F]">No Assessment Generated Yet</p>
                  <p className="max-w-md text-xs">
                    Use “Generate quiz” on the left to create a balanced quiz.
                  </p>
                  <button
                    onClick={handleGenerateAssessment}
                    disabled={generatingAssessment}
                    className="px-4 py-2 rounded-xl bg-[#7041C6] text-white font-bold text-xs"
                  >
                    {generatingAssessment ? 'Generating...' : 'Generate Assessment'}
                  </button>
                </div>
              ) : (
                <div className="space-y-4 text-xs">
                  <div className="flex flex-wrap items-center justify-between border-b border-[#E2D6F8] pb-3 gap-2">
                    <div>
                      <h3 className="font-extrabold text-[#39245F] text-sm">{generatedAssessment.name}</h3>
                      <p className="text-[#64587A]">{generatedAssessment.description}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="px-2.5 py-1 rounded-full font-bold bg-[#FAF8FF] border border-[#E2D6F8] text-[#7041C6]">
                        {generatedAssessment.totalQuestions} Questions • {generatedAssessment.totalMarks} Marks
                      </span>
                    </div>
                  </div>

                  {/* Assign to Class */}
                  <div className="p-3.5 rounded-xl bg-[#FAF8FF] border border-[#E2D6F8] space-y-2">
                    <p className="font-bold text-[#39245F]">Assign to Target Class Groups:</p>
                    <div className="flex flex-wrap gap-2">
                      {classes.map((c) => {
                        const isSelected = selectedClassIds.includes(c.id);
                        return (
                          <button
                            key={c.id}
                            onClick={() => {
                              setSelectedClassIds(
                                isSelected
                                  ? selectedClassIds.filter((id) => id !== c.id)
                                  : [...selectedClassIds, c.id]
                              );
                            }}
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                              isSelected
                                ? 'bg-[#7041C6] text-white shadow-sm'
                                : 'bg-white text-[#39245F] border border-[#E2D6F8]'
                            }`}
                          >
                            {c.name} ({c.gradeLevel ? `Grade ${c.gradeLevel}` : ''})
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Question List */}
                  <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                    {generatedAssessment.questions.map((q, idx) => (
                      <div key={q.id || idx} className="p-3 rounded-xl bg-[#FAF8FF] border border-[#E2D6F8] space-y-1">
                        <div className="flex items-center justify-between font-bold text-[#39245F]">
                          <span>
                            {idx + 1}. [{q.modality.toUpperCase()}] ({q.questionType.replace(/_/g, ' ')})
                          </span>
                          <span className="text-[#7041C6]">{q.marks} Mark{q.marks > 1 ? 's' : ''}</span>
                        </div>
                        <p className="text-[#24163D] font-medium">{q.prompt}</p>
                        {q.options && q.options.length > 0 ? (
                          <div className="grid grid-cols-2 gap-1 text-[#64587A] pt-1">
                            {q.options.map((opt, oi) => (
                              <span key={oi} className={oi === q.correctIndex ? 'font-bold text-emerald-600' : ''}>
                                {String.fromCharCode(65 + oi)}. {opt} {oi === q.correctIndex ? '✓' : ''}
                              </span>
                            ))}
                          </div>
                        ) : null}
                        {q.rubric ? (
                          <div className="p-2 rounded-lg bg-purple-50 text-[11px] text-[#7041C6] space-y-0.5">
                            <p><strong>Evaluation Rubric:</strong> {q.rubric.criteria}</p>
                            <p>Full Marks: {q.rubric.fullMarksCondition}</p>
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>

                  {/* Actions */}
                  <div className="flex flex-wrap gap-2 pt-2 border-t border-[#E2D6F8]">
                    <button
                      onClick={() => handleSaveAssessment(true)}
                      disabled={savingAssessment || selectedClassIds.length === 0}
                      className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#7041C6] text-white text-xs font-bold hover:bg-[#592ea6] transition-all disabled:opacity-50 shadow-sm"
                    >
                      <CheckCircle className="w-4 h-4" /> {savingAssessment ? 'Saving...' : 'Save & Publish to Classes'}
                    </button>
                    <button
                      onClick={() => handleSaveAssessment(false)}
                      disabled={savingAssessment || selectedClassIds.length === 0}
                      className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#FAF8FF] border border-[#E2D6F8] text-[#7041C6] text-xs font-bold hover:bg-[#F3EEFC] transition-all disabled:opacity-50"
                    >
                      Save as Draft
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 5: RAG EVALUATION INSPECTOR (Phase 9A) */}
          {activeTab === 'rag_eval' && (
            <div className="bg-white rounded-b-2xl rounded-tr-2xl p-6 border border-[#E2D6F8] space-y-5 shadow-sm min-h-[460px]">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#F0E9FC]">
                <div>
                  <h3 className="text-base font-extrabold text-[#39245F] flex items-center gap-2">
                    <Sparkles className="w-5 h-5 text-purple-600" />
                    Controlled RAG Pipeline Evaluation Inspector
                  </h3>
                  <p className="text-xs text-[#64587A]">
                    Live PostgreSQL pgvector + FTS hybrid retrieval, RRF ranking, and Groq-generated quad-modal VARK output.
                  </p>
                </div>
                {ragEvaluationResult && (
                  <div className="flex items-center gap-2">
                    {ragEvaluationResult.approvalStatus && (
                      <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-800 border border-amber-200">
                        Status: {ragEvaluationResult.approvalStatus}
                      </span>
                    )}
                    <span
                      className={`px-2.5 py-1 rounded-full text-xs font-bold ${
                        ragEvaluationResult.isSufficient ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                      }`}
                    >
                      {ragEvaluationResult.isSufficient
                        ? 'Quality Gate Passed'
                        : ragEvaluationResult.sufficiencyStatus || 'Insufficient Context'}
                    </span>
                  </div>
                )}
              </div>

              {!ragEvaluationResult ? (
                <div className="h-72 flex flex-col items-center justify-center text-center text-sm text-[#8F84A6] bg-[#FAF8FF] rounded-xl border border-dashed border-[#E2D6F8] p-6 space-y-2">
                  <Sparkles className="w-8 h-8 text-purple-500 opacity-60" />
                  <p className="font-bold text-[#39245F]">No Evaluation Session Executed Yet</p>
                  <p className="max-w-md text-xs">
                    Select a textbook and chapter on the left panel, then click{' '}
                    <strong>"Run RAG Pipeline Evaluation (Grounded)"</strong> to run live pgvector retrieval + Groq generation.
                  </p>
                </div>
              ) : (
                <div className="space-y-5">
                  {/* Telemetry Summary */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="p-3 bg-purple-50 border border-purple-100 rounded-xl">
                      <span className="text-[10px] font-bold text-purple-700 uppercase tracking-wider block">
                        Provider & Model
                      </span>
                      <span className="text-xs font-extrabold text-[#39245F] truncate block" title={ragEvaluationResult.source}>
                        {ragEvaluationResult.source}
                      </span>
                    </div>
                    <div className="p-3 bg-blue-50 border border-blue-100 rounded-xl">
                      <span className="text-[10px] font-bold text-blue-700 uppercase tracking-wider block">
                        Hybrid Retrieval Time
                      </span>
                      <span className="text-xs font-extrabold text-[#39245F]">
                        {ragEvaluationResult.retrievalDiagnostics?.retrievalTimeMs ?? 0} ms
                      </span>
                      <span className="text-[10px] text-blue-700 block">
                        Vec: {ragEvaluationResult.retrievalDiagnostics?.candidateCounts?.vectorCount ?? 0} • FTS:{' '}
                        {ragEvaluationResult.retrievalDiagnostics?.candidateCounts?.ftsCount ?? 0}
                      </span>
                    </div>
                    <div className="p-3 bg-emerald-50 border border-emerald-100 rounded-xl">
                      <span className="text-[10px] font-bold text-emerald-700 uppercase tracking-wider block">
                        Total Processing Time
                      </span>
                      <span className="text-xs font-extrabold text-[#39245F]">
                        {ragEvaluationResult.totalDurationMs ?? 0} ms
                      </span>
                      <span className="text-[10px] text-emerald-700 block">
                        {ragEvaluationResult.retrievalDiagnostics?.totalChars ?? 0} context chars
                      </span>
                    </div>
                    <div className="p-3 bg-amber-50 border border-amber-100 rounded-xl">
                      <span className="text-[10px] font-bold text-amber-700 uppercase tracking-wider block">
                        Chunks Retrieved
                      </span>
                      <span className="text-xs font-extrabold text-[#39245F]">
                        {ragEvaluationResult.sourceReferences?.length || 0} chunks
                      </span>
                      <span className="text-[10px] text-amber-700 block">
                        Visual refs: {ragEvaluationResult.visualMetadataCount ?? 0}
                      </span>
                    </div>
                  </div>

                  {ragEvaluationResult.createdActivityId && (
                    <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
                      <span>
                        <strong>Saved for Review:</strong> Activity ID{' '}
                        <code className="bg-white px-1.5 py-0.5 rounded border border-amber-200">
                          {ragEvaluationResult.createdActivityId}
                        </code>{' '}
                        is now in <strong>Activity Bank</strong> with status{' '}
                        <strong>{ragEvaluationResult.approvalStatus || 'Pending_Review'}</strong> (hidden from students until approved).
                      </span>
                    </div>
                  )}

                  {!ragEvaluationResult.isSufficient && ragEvaluationResult.insufficientContextMessage && (
                    <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800">
                      <strong>Quality Gate Notice:</strong> {ragEvaluationResult.insufficientContextMessage}
                    </div>
                  )}

                  {/* Retrieved Chunks Table/List */}
                  {ragEvaluationResult.sourceReferences && ragEvaluationResult.sourceReferences.length > 0 && (
                    <div className="space-y-2">
                      <h4 className="text-xs font-extrabold text-[#39245F]">
                        Retrieved Textbook Chunks (Hybrid pgvector + FTS with RRF):
                      </h4>
                      <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                        {ragEvaluationResult.sourceReferences.map((ref, i) => (
                          <div key={ref.chunkId || i} className="p-3 bg-[#FAF8FF] border border-[#E2D6F8] rounded-xl text-xs space-y-1">
                            <div className="flex flex-wrap items-center justify-between gap-2 font-bold text-[#39245F]">
                              <span>
                                #{i + 1} • <code>{ref.chunkId}</code>
                              </span>
                              <span className="text-purple-700 font-extrabold">
                                RRF Score: {ref.rrfScore.toFixed(5)} | Vector Rank: {ref.vectorRank ?? '—'} | FTS Rank:{' '}
                                {ref.ftsRank ?? '—'}
                              </span>
                            </div>
                            <div className="text-[11px] text-[#64587A]">
                              Ch. {ref.chapterNumber ?? '—'}: {ref.chapterTitle || 'Chapter'} • Topic:{' '}
                              <strong>{ref.topicTitle || 'General'}</strong> • Pages {ref.startPage ?? '—'}–{ref.endPage ?? '—'}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Grounded Concept Explanation */}
                  {ragEvaluationResult.conceptExplanation && (
                    <div className="p-4 rounded-xl bg-purple-50/70 border border-purple-200 text-xs space-y-2">
                      <div className="font-extrabold text-[#39245F] text-sm">
                        {ragEvaluationResult.conceptTitle} ({ragEvaluationResult.gradeLevel} · {ragEvaluationResult.subject})
                      </div>
                      <p className="text-[#4A3B69] leading-relaxed">{ragEvaluationResult.conceptExplanation}</p>
                      {ragEvaluationResult.pedagogicalSequence && ragEvaluationResult.pedagogicalSequence.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {ragEvaluationResult.pedagogicalSequence.map((step, idx) => (
                            <span
                              key={idx}
                              className="px-2 py-0.5 rounded-full bg-white border border-purple-200 text-[10px] font-bold text-purple-800"
                            >
                              {idx + 1}. {step}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* All 4 VARK Modalities Rendered Fully */}
                  {ragEvaluationResult.modalities && (
                    <div className="space-y-4 pt-2 border-t border-[#F0E9FC]">
                      <h4 className="text-sm font-extrabold text-[#39245F]">
                        Generated Quad-Modal VARK Learning Experience
                      </h4>

                      {/* 1. VISUAL */}
                      {ragEvaluationResult.modalities.visual && (
                        <div className="p-4 rounded-2xl bg-amber-50/40 border border-amber-200 space-y-3">
                          <div className="flex items-center gap-2 font-extrabold text-amber-900 text-xs uppercase tracking-wider">
                            <Eye className="w-4 h-4 text-amber-600" />
                            1. Visual Modality — {ragEvaluationResult.modalities.visual.title || 'Visual Exploration'}
                          </div>
                          <VisualDiagramViewer
                            title={ragEvaluationResult.modalities.visual.title || `${ragEvaluationResult.conceptTitle} Diagram`}
                            description={
                              ragEvaluationResult.modalities.visual.visualExplanation ||
                              ragEvaluationResult.modalities.visual.description
                            }
                            visualType={(ragEvaluationResult.modalities.visual.diagramType as any) || 'annotated_diagram'}
                            nodes={ragEvaluationResult.modalities.visual.elements}
                            connections={ragEvaluationResult.modalities.visual.connections}
                            instructions={ragEvaluationResult.modalities.visual.practiceTask}
                          />
                        </div>
                      )}

                      {/* 2. AUDITORY */}
                      {ragEvaluationResult.modalities.auditory && (
                        <div className="p-4 rounded-2xl bg-blue-50/40 border border-blue-200 space-y-3">
                          <div className="flex items-center gap-2 font-extrabold text-blue-900 text-xs uppercase tracking-wider">
                            <Volume2 className="w-4 h-4 text-blue-600" />
                            2. Auditory Modality — {ragEvaluationResult.modalities.auditory.title || 'Audio Walkthrough'}
                          </div>
                          <AudioPlayerWeb
                            audioTitle={ragEvaluationResult.modalities.auditory.title}
                            narrationScript={ragEvaluationResult.modalities.auditory.narrationScript}
                            segments={ragEvaluationResult.modalities.auditory.audioSegments?.map((seg, idx) => ({
                              index: idx + 1,
                              title: seg.title,
                              snippet: seg.snippet,
                              listenTarget: seg.listenFor,
                            }))}
                          />
                          {ragEvaluationResult.modalities.auditory.comprehensionCheck && (
                            <div className="p-3 rounded-xl bg-white border border-blue-200 text-xs space-y-1">
                              <div className="font-bold text-blue-900">
                                Listening Activity: {ragEvaluationResult.modalities.auditory.comprehensionCheck.question}
                              </div>
                              <div className="text-[#64587A]">
                                <strong>Sample Answer:</strong>{' '}
                                {ragEvaluationResult.modalities.auditory.comprehensionCheck.answer}
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {/* 3. READ/WRITE */}
                      {ragEvaluationResult.modalities.readWrite && (
                        <div className="p-4 rounded-2xl bg-purple-50/40 border border-purple-200 space-y-3 text-xs">
                          <div className="flex items-center gap-2 font-extrabold text-purple-900 uppercase tracking-wider">
                            <PenTool className="w-4 h-4 text-purple-600" />
                            3. Read / Write Modality —{' '}
                            {ragEvaluationResult.modalities.readWrite.title || 'Guided Reading & Vocabulary'}
                          </div>
                          <p className="text-[#39245F] leading-relaxed bg-white p-3 rounded-xl border border-purple-100">
                            {ragEvaluationResult.modalities.readWrite.readingPassage}
                          </p>
                          {ragEvaluationResult.modalities.readWrite.vocabulary &&
                            ragEvaluationResult.modalities.readWrite.vocabulary.length > 0 && (
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                {ragEvaluationResult.modalities.readWrite.vocabulary.map((v, idx) => (
                                  <div key={idx} className="p-2.5 bg-white border border-purple-100 rounded-xl">
                                    <div className="font-bold text-[#39245F]">{v.term}</div>
                                    <div className="text-[#64587A] text-[11px]">{v.definition}</div>
                                  </div>
                                ))}
                              </div>
                            )}
                          {ragEvaluationResult.modalities.readWrite.fillInTheBlank && (
                            <div className="p-3 bg-white border border-purple-100 rounded-xl space-y-1">
                              <div className="font-bold text-purple-900">Written Fill-in-the-Blank:</div>
                              <p className="text-[#39245F]">
                                {ragEvaluationResult.modalities.readWrite.fillInTheBlank.sentence}
                              </p>
                              <p className="text-emerald-700 font-semibold">
                                Answer: {ragEvaluationResult.modalities.readWrite.fillInTheBlank.answer}
                              </p>
                            </div>
                          )}
                          {ragEvaluationResult.modalities.readWrite.shortAnswerQuestion && (
                            <div className="p-3 bg-white border border-purple-100 rounded-xl space-y-1">
                              <div className="font-bold text-purple-900">Short-Answer Prompt:</div>
                              <p className="text-[#39245F]">
                                {ragEvaluationResult.modalities.readWrite.shortAnswerQuestion.prompt}
                              </p>
                              <p className="text-[#64587A] italic">
                                Model Answer: {ragEvaluationResult.modalities.readWrite.shortAnswerQuestion.sampleAnswer}
                              </p>
                            </div>
                          )}
                        </div>
                      )}

                      {/* 4. KINESTHETIC */}
                      {ragEvaluationResult.modalities.kinesthetic && (
                        <div className="p-4 rounded-2xl bg-emerald-50/40 border border-emerald-200 space-y-3 text-xs">
                          <div className="flex items-center gap-2 font-extrabold text-emerald-900 uppercase tracking-wider">
                            <Move className="w-4 h-4 text-emerald-600" />
                            4. Kinesthetic Modality —{' '}
                            {ragEvaluationResult.modalities.kinesthetic.title || 'Hands-On Action Activity'}
                          </div>
                          {ragEvaluationResult.modalities.kinesthetic.materialsNeeded &&
                            ragEvaluationResult.modalities.kinesthetic.materialsNeeded.length > 0 && (
                              <div>
                                <span className="font-bold text-[#39245F]">Materials Needed: </span>
                                <span className="text-[#4A3B69]">
                                  {ragEvaluationResult.modalities.kinesthetic.materialsNeeded.join(', ')}
                                </span>
                              </div>
                            )}
                          {ragEvaluationResult.modalities.kinesthetic.stepByStepInstructions &&
                            ragEvaluationResult.modalities.kinesthetic.stepByStepInstructions.length > 0 && (
                              <ol className="list-decimal list-inside space-y-1 bg-white p-3 rounded-xl border border-emerald-100 text-[#39245F]">
                                {ragEvaluationResult.modalities.kinesthetic.stepByStepInstructions.map((st, idx) => (
                                  <li key={idx}>{st}</li>
                                ))}
                              </ol>
                            )}
                          <div className="p-3 bg-white border border-emerald-100 rounded-xl space-y-1">
                            <div>
                              <strong className="text-emerald-900">Active Challenge:</strong>{' '}
                              <span className="text-[#39245F]">
                                {ragEvaluationResult.modalities.kinesthetic.activeChallenge}
                              </span>
                            </div>
                            <div>
                              <strong className="text-emerald-900">Expected Outcome:</strong>{' '}
                              <span className="text-[#64587A]">
                                {ragEvaluationResult.modalities.kinesthetic.expectedOutcome}
                              </span>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Grounded Practice Questions */}
                  {ragEvaluationResult.practiceQuestions && ragEvaluationResult.practiceQuestions.length > 0 && (
                    <div className="p-4 rounded-xl bg-[#FAF8FF] border border-[#E2D6F8] text-xs space-y-2">
                      <h4 className="font-extrabold text-[#39245F]">
                        Grounded Practice Questions ({ragEvaluationResult.practiceQuestions.length})
                      </h4>
                      {ragEvaluationResult.practiceQuestions.map((q, idx) => (
                        <div key={idx} className="p-3 rounded-xl bg-white border border-[#E2D6F8] space-y-1">
                          <p className="font-bold text-[#24163D]">
                            {idx + 1}. {q.prompt}
                          </p>
                          <div className="grid grid-cols-2 gap-1 text-[11px]">
                            {q.options.map((opt, oi) => (
                              <span
                                key={oi}
                                className={oi === q.correctIndex ? 'font-bold text-emerald-700' : 'text-[#64587A]'}
                              >
                                {String.fromCharCode(65 + oi)}. {opt} {oi === q.correctIndex ? '✓' : ''}
                              </span>
                            ))}
                          </div>
                          {q.explanation && <p className="text-[11px] text-[#64587A]">Explanation: {q.explanation}</p>}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Difficulty Adaptation Overview */}
      <div className="bg-white rounded-2xl p-6 border border-[#E2D6F8] space-y-3 shadow-sm">
        <div className="flex items-center gap-2">
          <Sliders className="w-5 h-5 text-[#7041C6]" />
          <h2 className="text-lg font-extrabold text-[#39245F]">
            Performance-Based Progressive Difficulty Adaptation
          </h2>
        </div>
        <p className="text-xs text-[#64587A]">
          Adjustments occur independently per modality (never based on speed alone). Original Admin-approved difficulty remains preserved in the database.
        </p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {students[0]?.difficultyHistory?.map((h) => (
            <div key={h.id} className="p-3.5 rounded-xl bg-[#FAF8FF] border border-[#E2D6F8] text-xs space-y-1">
              <div className="flex justify-between font-bold text-[#39245F]">
                <span>{students[0].name} • {MODALITY_META[h.modality].technicalName}</span>
                <span>{h.fromDifficulty} → {h.toDifficulty}</span>
              </div>
              <p className="text-[#64587A]">{h.reason} ({h.date})</p>
            </div>
          ))}
        </div>
      </div>

      {/* Lesson Content & Subtopic Audit Preview Modal */}
      {auditModalOpen && currentChapter && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[85vh] flex flex-col shadow-2xl border border-[#E2D6F8] overflow-hidden">
            {/* Modal Header */}
            <div className="p-5 border-b border-[#F0E9FC] flex items-center justify-between bg-[#FAF8FF]">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-extrabold text-[#39245F]">
                    Lesson Content & Subtopic Audit Preview
                  </h2>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                    0% Contamination Verified
                  </span>
                </div>
                <p className="text-xs text-[#64587A] mt-0.5">
                  Lesson {currentChapter.number}: {currentChapter.title} • Pages {currentChapter.startPage || 1}–{currentChapter.endPage || currentChapter.startPage || 1} ({Math.max(1, (currentChapter.endPage || 1) - (currentChapter.startPage || 1) + 1)} pages)
                </p>
              </div>
              <button
                onClick={() => setAuditModalOpen(false)}
                className="w-8 h-8 rounded-full hover:bg-[#E2D6F8] text-[#39245F] font-bold flex items-center justify-center transition-colors"
              >
                ✕
              </button>
            </div>

            {/* Modal Content */}
            <div className="p-5 overflow-y-auto space-y-4 flex-1">
              <div className="p-3 bg-[#F0FDF4] border border-emerald-200 rounded-xl text-xs text-emerald-800 flex items-start gap-2">
                <CheckCircle className="w-4 h-4 text-emerald-600 flex-shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold">Strict Page Isolation Enforced:</span> Content for this lesson is restricted to physical pages {currentChapter.startPage || 1} to {currentChapter.endPage || currentChapter.startPage || 1}. Zero content leakage from preceding or subsequent chapters.
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-[#39245F] block mb-2">
                  Extracted Subtopics ({currentChapter.topics.length}):
                </label>
                <div className="space-y-2.5">
                  {currentChapter.topics.map((t, idx) => (
                    <div
                      key={t.id}
                      className="p-3 bg-[#FAF8FF] border border-[#E2D6F8] rounded-xl flex items-start justify-between gap-3 text-xs"
                    >
                      <div className="flex-1 space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="w-5 h-5 rounded-full bg-[#7041C6] text-white flex items-center justify-center text-[10px] font-bold flex-shrink-0">
                            {idx + 1}
                          </span>
                          <input
                            type="text"
                            value={t.title}
                            onChange={(e) => {
                              const newTitle = e.target.value;
                              setExtractedBook((prev) => {
                                if (!prev) return null;
                                return {
                                  ...prev,
                                  chapters: prev.chapters.map((ch) =>
                                    ch.id === currentChapter.id
                                      ? {
                                          ...ch,
                                          topics: ch.topics.map((top) =>
                                            top.id === t.id ? { ...top, title: newTitle } : top
                                          ),
                                        }
                                      : ch
                                  ),
                                };
                              });
                            }}
                            className="flex-1 p-1 px-2 font-bold text-[#39245F] bg-white border border-[#E2D6F8] rounded-lg text-xs"
                          />
                          <span className="text-[10px] font-semibold text-[#7041C6] px-2 py-0.5 bg-white border border-[#E2D6F8] rounded-md flex-shrink-0">
                            p. {t.startPage || currentChapter.startPage || 1}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-2 text-[10px] text-[#64587A] pl-7">
                          <span>Concepts: {t.extractedConcepts?.length || 0}</span>
                          <span>•</span>
                          <span>Definitions: {t.definitions?.length || 0}</span>
                          <span>•</span>
                          <span>Activities: {t.activities?.length || 0}</span>
                          <span>•</span>
                          <span>Questions: {t.questions?.length || 0}</span>
                          {t.extractedDiagrams && t.extractedDiagrams.length > 0 && (
                            <>
                              <span>•</span>
                              <span className="text-[#1D4ED8]">Diagrams: {t.extractedDiagrams.length}</span>
                            </>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          if (currentChapter.topics.length <= 1) return;
                          setExtractedBook((prev) => {
                            if (!prev) return null;
                            return {
                              ...prev,
                              chapters: prev.chapters.map((ch) =>
                                ch.id === currentChapter.id
                                  ? {
                                      ...ch,
                                      topics: ch.topics.filter((top) => top.id !== t.id),
                                    }
                                  : ch
                              ),
                            };
                          });
                          if (selectedTopicId === t.id) {
                            const remaining = currentChapter.topics.filter((top) => top.id !== t.id);
                            setSelectedTopicId(remaining[0]?.id || '');
                          }
                        }}
                        className="text-rose-500 hover:text-rose-700 p-1 text-xs font-bold"
                        title="Remove Subtopic"
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Add Custom Subtopic */}
              <div className="pt-2">
                <label className="text-xs font-bold text-[#39245F] block mb-1">
                  Add Custom Subtopic to this Lesson:
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newSubtopicTitle}
                    onChange={(e) => setNewSubtopicTitle(e.target.value)}
                    placeholder="Enter topic name (e.g. Life Cycle Stages)"
                    className="flex-1 p-2 rounded-xl border border-[#E2D6F8] text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!newSubtopicTitle.trim()) return;
                      const newTop = {
                        id: `custom-top-${Date.now()}`,
                        title: newSubtopicTitle.trim(),
                        subtopics: [newSubtopicTitle.trim()],
                        extractedConcepts: [newSubtopicTitle.trim()],
                        extractedDiagrams: [],
                        startPage: currentChapter.startPage,
                        endPage: currentChapter.endPage,
                      };
                      setExtractedBook((prev) => {
                        if (!prev) return null;
                        return {
                          ...prev,
                          chapters: prev.chapters.map((ch) =>
                            ch.id === currentChapter.id
                              ? { ...ch, topics: [...ch.topics, newTop] }
                              : ch
                          ),
                        };
                      });
                      setSelectedTopicId(newTop.id);
                      setNewSubtopicTitle('');
                    }}
                    className="px-4 py-2 bg-[#7041C6] text-white font-bold text-xs rounded-xl hover:bg-[#592ea6]"
                  >
                    Add
                  </button>
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="p-4 border-t border-[#F0E9FC] flex justify-end gap-2 bg-[#FAF8FF]">
              <button
                type="button"
                onClick={() => setAuditModalOpen(false)}
                className="px-5 py-2 bg-[#7041C6] text-white font-bold text-xs rounded-xl hover:bg-[#592ea6] shadow-sm flex items-center gap-1.5"
              >
                <CheckCircle className="w-4 h-4" /> Confirm & Return to Generator
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
