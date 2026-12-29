import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BarChart3,
  Check,
  Copy,
  PlayCircle,
  PlusCircle,
  Search,
  Send,
  Share2,
  Sparkles,
} from 'lucide-react';
import { useAdmin } from '../context/AdminContext';
import { MultimodalStudioModal } from '../components/MultimodalStudioModal';

export const QuizzesSpacesPage: React.FC = () => {
  const { assessments, classes, publishAssessment } = useAdmin();
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState('All');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showStudio, setShowStudio] = useState(false);

  const filtered = assessments.filter((a) => {
    const matchesSearch =
      a.name.toLowerCase().includes(search.toLowerCase()) ||
      a.description.toLowerCase().includes(search.toLowerCase());
    const matchesClass = classFilter === 'All' || a.targetClassIds.includes(classFilter);
    return matchesSearch && matchesClass;
  });

  const handleCopyLink = (id: string) => {
    const url = `${window.location.origin}/quiz/${id}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-[#39245F]">Quizzes & Learning Spaces</h1>
          <p className="text-sm text-[#64587A]">
            Launch an existing quiz on this desktop, copy its shareable link for students, or create a new learning space.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setShowStudio(true)}
            className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-[#7041C6] hover:opacity-95 text-white text-sm font-bold flex items-center gap-2 shadow-sm"
          >
            <Sparkles className="w-4 h-4" /> Multimodal VARK Studio
          </button>
          <Link
            to="/create-space"
            className="px-4 py-2.5 rounded-xl bg-[#7041C6] hover:bg-[#532B9E] text-white text-sm font-bold flex items-center gap-2 shadow-sm"
          >
            <PlusCircle className="w-4 h-4" /> Create New Space & Quiz
          </Link>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl p-4 border border-[#E2D6F8] flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-[#8F84A6] absolute left-3 top-3" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search quizzes or topics..."
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-[#E2D6F8] text-sm"
          />
        </div>
        <select
          value={classFilter}
          onChange={(e) => setClassFilter(e.target.value)}
          className="px-3.5 py-2 rounded-xl border border-[#E2D6F8] text-sm font-semibold bg-white"
        >
          <option value="All">All Classes & Sections</option>
          {classes.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} (Sec {c.section})
            </option>
          ))}
        </select>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white rounded-2xl p-10 border border-dashed border-[#E2D6F8] text-center space-y-3">
          <p className="text-base font-extrabold text-[#39245F]">No matching quizzes found</p>
          <Link to="/create-space" className="inline-flex items-center gap-2 text-sm font-bold text-[#7041C6] hover:underline">
            <PlusCircle className="w-4 h-4" /> Create a new quiz in 4 steps
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((quiz) => (
            <div
              key={quiz.id}
              className="bg-white rounded-2xl p-5 border border-[#E2D6F8] shadow-sm flex flex-col justify-between gap-4"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                      quiz.status === 'Published' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'
                    }`}
                  >
                    {quiz.status === 'Published' ? 'Ready & Shareable' : 'Draft'}
                  </span>
                  <span className="text-[11px] font-semibold text-[#8F84A6]">
                    {quiz.activities.length} modality section{quiz.activities.length === 1 ? '' : 's'}
                  </span>
                </div>
                <h3 className="text-lg font-extrabold text-[#39245F]">{quiz.name}</h3>
                <p className="text-xs text-[#64587A] line-clamp-2">{quiz.description}</p>
                <p className="text-xs font-semibold text-[#4A3B69]">
                  Classes: <span className="text-[#7041C6]">{quiz.targetClassNames.join(', ') || 'Unassigned'}</span>
                </p>
              </div>

              <div className="flex flex-wrap gap-2 pt-2 border-t border-[#F3EEFC]">
                <Link
                  to={`/take-quiz/${quiz.id}`}
                  className="flex-1 min-w-[140px] px-3 py-2 rounded-xl bg-[#7041C6] hover:bg-[#532B9E] text-white text-xs font-bold flex items-center justify-center gap-1.5"
                >
                  <PlayCircle className="w-3.5 h-3.5" /> Take on Desktop
                </Link>
                <button
                  type="button"
                  onClick={() => handleCopyLink(quiz.id)}
                  className="px-3 py-2 rounded-xl bg-[#F3EEFC] hover:bg-[#E6D9FA] text-[#39245F] text-xs font-bold flex items-center gap-1.5"
                >
                  {copiedId === quiz.id ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Share2 className="w-3.5 h-3.5" />}
                  {copiedId === quiz.id ? 'Copied!' : <span className="flex items-center gap-1"><Copy className="w-3 h-3" /> Share</span>}
                </button>
                {quiz.status === 'Draft' && (
                  <button
                    type="button"
                    onClick={() => publishAssessment(quiz.id)}
                    className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1"
                  >
                    <Send className="w-3.5 h-3.5" /> Publish
                  </button>
                )}
                <Link
                  to="/insights"
                  className="px-3 py-2 rounded-xl border border-[#E2D6F8] text-[#64587A] hover:text-[#39245F] text-xs font-bold flex items-center gap-1"
                  title="View Insights"
                >
                  <BarChart3 className="w-3.5 h-3.5" />
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}

      {showStudio && <MultimodalStudioModal onClose={() => setShowStudio(false)} />}
    </div>
  );
};
