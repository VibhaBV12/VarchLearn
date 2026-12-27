import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  PlusCircle,
  PlayCircle,
  BarChart3,
  ArrowRight,
  Clock,
  Sparkles,
  CheckCircle2,
  ClipboardList,
} from 'lucide-react';
import { useAdmin } from '../context/AdminContext';
import { ADMIN_API_CONFIG, adminApiRequest } from '../services/apiClient';

interface DashboardStatsPayload {
  totalClasses: number;
  totalStudents: number;
  activeStudents: number;
  publishedAssessments: number;
  totalActivities: number;
  pendingAiActivities: number;
  recentActivity?: Array<{ title: string; time: string; tag: string }>;
}

export const DashboardPage: React.FC = () => {
  const { adminUser, assessments, students, classes, activityBank } = useAdmin();
  const [liveStats, setLiveStats] = useState<DashboardStatsPayload | null>(null);

  useEffect(() => {
    if (ADMIN_API_CONFIG.useMockApi) return;
    adminApiRequest<{ stats: DashboardStatsPayload }>('/analytics/dashboard')
      .then((res) => setLiveStats(res.stats))
      .catch(() => {});
  }, []);

  const firstName = (adminUser?.name || 'Teacher').replace(/^Dr\.\s*/i, '').split(' ')[0];
  const pendingCount = liveStats?.pendingAiActivities ?? activityBank.filter((a) => a.approvalStatus === 'Pending Review').length;
  const recentQuizzes = assessments.slice(0, 3);
  const recentFeed = liveStats?.recentActivity || [];

  return (
    <div className="space-y-8 max-w-6xl mx-auto">
      {/* Agenda Hero — "What do you want to do today?" */}
      <div className="bg-gradient-to-br from-[#39245F] via-[#532B9E] to-[#7041C6] rounded-3xl p-8 text-white shadow-xl space-y-6">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/15 text-purple-100 text-xs font-bold">
            <Sparkles className="w-3.5 h-3.5 text-[#FFB800]" />
            Today's Agenda
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight">
            Hi {firstName}, what do you want to do today?
          </h1>
          <p className="text-sm sm:text-base text-purple-100 max-w-2xl">
            Start from one guided flow — upload or pick materials, auto-generate VARK content and a quiz, then share it or run it right on your desktop.
          </p>
        </div>

        {/* Two Primary Agenda Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Link
            to="/create-space"
            className="group bg-white text-[#24163D] rounded-2xl p-6 shadow-lg hover:shadow-2xl transition-all flex flex-col justify-between gap-4 border-2 border-transparent hover:border-[#FFB800]"
          >
            <div className="space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-[#F3EEFC] text-[#7041C6] flex items-center justify-center group-hover:scale-105 transition-transform">
                <PlusCircle className="w-6 h-6" />
              </div>
              <div>
                <h2 className="text-xl font-extrabold text-[#39245F]">
                  Create a New Learning Space & Quiz
                </h2>
                <p className="text-sm text-[#64587A] mt-1">
                  Pick a class, section & subject, upload documents, generate Visual/Audio/Read-Write/Kinesthetic materials & a ready-to-share quiz.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 text-sm font-extrabold text-[#7041C6]">
              Start 4-Step Flow <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
            </div>
          </Link>

          <Link
            to="/quizzes"
            className="group bg-white/10 backdrop-blur border border-white/20 hover:bg-white/20 text-white rounded-2xl p-6 transition-all flex flex-col justify-between gap-4"
          >
            <div className="space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-[#FFB800] text-[#39245F] flex items-center justify-center group-hover:scale-105 transition-transform">
                <PlayCircle className="w-6 h-6" />
              </div>
              <div>
                <h2 className="text-xl font-extrabold">
                  Take a Test / Use Existing Space
                </h2>
                <p className="text-sm text-purple-100 mt-1">
                  Open an existing predefined quiz, copy its shareable link for students, or launch it directly on this desktop.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 text-sm font-extrabold text-[#FFB800]">
              Open Quizzes & Spaces <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
            </div>
          </Link>
        </div>
      </div>

      {/* Quick Access Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Link
          to="/insights"
          className="bg-white rounded-2xl p-5 border border-[#E2D6F8] hover:border-[#7041C6] shadow-sm transition-all flex items-center justify-between"
        >
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <BarChart3 className="w-5 h-5" />
            </div>
            <div>
              <p className="text-sm font-extrabold text-[#39245F]">Overview & Insights</p>
              <p className="text-xs text-[#64587A]">
                {liveStats?.totalStudents ?? students.length} students · {liveStats?.totalClasses ?? classes.length} sections
              </p>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-[#7041C6]" />
        </Link>

        <Link
          to="/quizzes"
          className="bg-white rounded-2xl p-5 border border-[#E2D6F8] hover:border-[#7041C6] shadow-sm transition-all flex items-center justify-between"
        >
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <div>
              <p className="text-sm font-extrabold text-[#39245F]">Ready Quizzes</p>
              <p className="text-xs text-[#64587A]">
                {liveStats?.publishedAssessments ?? assessments.filter((a) => a.status === 'Published').length} published & shareable
              </p>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-[#7041C6]" />
        </Link>

        <Link
          to="/activity-bank"
          className="bg-white rounded-2xl p-5 border border-[#E2D6F8] hover:border-[#7041C6] shadow-sm transition-all flex items-center justify-between"
        >
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center">
              <ClipboardList className="w-5 h-5" />
            </div>
            <div>
              <p className="text-sm font-extrabold text-[#39245F]">Items to Review</p>
              <p className="text-xs text-[#64587A]">{pendingCount} awaiting approval</p>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-[#7041C6]" />
        </Link>
      </div>

      {/* Bottom Two Columns: Quick Launch + Live Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-2xl p-6 border border-[#E2D6F8] shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-extrabold text-[#39245F]">Quick Start a Quiz</h2>
            <Link to="/quizzes" className="text-xs font-bold text-[#7041C6] hover:underline">
              View all
            </Link>
          </div>
          {recentQuizzes.length === 0 ? (
            <div className="p-6 rounded-xl bg-[#FAF8FF] border border-dashed border-[#E2D6F8] text-center space-y-2">
              <p className="text-sm font-bold text-[#39245F]">No learning spaces created yet</p>
              <Link
                to="/create-space"
                className="inline-flex items-center gap-1.5 text-xs font-bold text-[#7041C6] hover:underline"
              >
                Create your first quiz <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          ) : (
            <div className="space-y-3">
              {recentQuizzes.map((quiz) => (
                <div
                  key={quiz.id}
                  className="p-4 rounded-xl bg-[#FAF8FF] border border-[#E2D6F8] flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-extrabold text-[#24163D] truncate">{quiz.name}</p>
                    <p className="text-xs text-[#64587A]">
                      {quiz.targetClassNames.join(', ') || 'All Classes'} · {quiz.activities.length} modality sections
                    </p>
                  </div>
                  <Link
                    to={`/take-quiz/${quiz.id}`}
                    className="px-3.5 py-2 rounded-xl bg-[#7041C6] text-white text-xs font-bold hover:bg-[#532B9E] shrink-0"
                  >
                    Take on Desktop
                  </Link>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white rounded-2xl p-6 border border-[#E2D6F8] shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-extrabold text-[#39245F]">Recent Activity</h2>
            <span className="text-[11px] font-semibold text-[#8F84A6] flex items-center gap-1">
              <Clock className="w-3.5 h-3.5" /> Live from database
            </span>
          </div>
          {recentFeed.length === 0 ? (
            <p className="text-sm text-[#64587A]">No recent quiz submissions or spaces yet.</p>
          ) : (
            <div className="space-y-3">
              {recentFeed.map((item, i) => (
                <div
                  key={i}
                  className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-[#FAF8FF] border border-[#E2D6F8]"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#24163D] truncate">{item.title}</p>
                    <p className="text-xs text-[#8F84A6]">{item.time}</p>
                  </div>
                  <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-[#F3EEFC] text-[#7041C6] shrink-0">
                    {item.tag}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
