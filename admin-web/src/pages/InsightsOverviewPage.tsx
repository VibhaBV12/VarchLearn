import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  GraduationCap,
  Layers,
  Users,
} from 'lucide-react';
import { aiContentService } from '../services/aiContentService';
import { ModalityKey, VarkDiagnosticReport } from '../../../shared/types';
import { MODALITY_META } from '../../../shared/constants/theme';
import { ComparisonRowChart, ModalityBarChart } from '../components/Charts';

type InsightsTab = 'overview' | 'standards' | 'sections' | 'students';

export const InsightsOverviewPage: React.FC = () => {
  const [tab, setTab] = useState<InsightsTab>('overview');
  const [gradeFilter, setGradeFilter] = useState<string>('');
  const [classFilter, setClassFilter] = useState<string>('');
  const [subjectFilter, setSubjectFilter] = useState<string>('All');
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');

  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    setLoading(true);
    setError('');
    aiContentService
      .fetchInsights({
        gradeLevel: gradeFilter ? Number(gradeFilter) : undefined,
        classId: classFilter || undefined,
        subject: subjectFilter !== 'All' ? subjectFilter : undefined,
      })
      .then((res) => {
        setData(res);
        if (res.students?.length > 0 && !selectedStudentId) {
          setSelectedStudentId(res.students[0].id);
        }
      })
      .catch((err: any) => setError(err?.message || 'Failed to load insights.'))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gradeFilter, classFilter, subjectFilter]);

  const students: any[] = data?.students || [];
  const selectedStudent = students.find((s) => s.id === selectedStudentId) || students[0] || null;
  const overview = data?.overview;
  const byGrade: any[] = data?.byGrade || [];
  const byClass: any[] = data?.byClass || [];
  const bySubject: any[] = data?.bySubject || [];

  const availableGrades: number[] = data?.filters?.availableGrades || [];
  const availableClasses: Array<{ id: string; name: string; section: string; gradeLevel: number }> =
    data?.filters?.availableClasses || [];
  const availableSubjects: string[] = data?.filters?.availableSubjects || [];

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-[#39245F]">Overview & Insights</h1>
          <p className="text-sm text-[#64587A]">
            VARK learning capabilities, weak modalities, and coaching across Students, Sections, Standards, and Subjects.
          </p>
        </div>

        {/* Scope Filters */}
        <div className="flex flex-wrap gap-2">
          <select
            value={gradeFilter}
            onChange={(e) => {
              setGradeFilter(e.target.value);
              setClassFilter('');
            }}
            className="px-3 py-2 rounded-xl bg-white border border-[#E2D6F8] text-xs font-bold"
          >
            <option value="">All Standards</option>
            {availableGrades.map((g) => (
              <option key={g} value={String(g)}>
                Standard {g} (Class {g})
              </option>
            ))}
          </select>

          <select
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value)}
            className="px-3 py-2 rounded-xl bg-white border border-[#E2D6F8] text-xs font-bold"
          >
            <option value="">All Sections</option>
            {availableClasses
              .filter((c) => !gradeFilter || c.gradeLevel === Number(gradeFilter))
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} (Sec {c.section})
                </option>
              ))}
          </select>

          <select
            value={subjectFilter}
            onChange={(e) => setSubjectFilter(e.target.value)}
            className="px-3 py-2 rounded-xl bg-white border border-[#E2D6F8] text-xs font-bold"
          >
            <option value="All">All Subjects</option>
            {availableSubjects.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* View Switcher */}
      <div className="flex flex-wrap gap-2">
        {[
          { key: 'overview', label: 'Overview & Multi-Class', icon: BarChart3 },
          { key: 'standards', label: 'By Standard / Grade', icon: Layers },
          { key: 'sections', label: 'By Class / Section', icon: GraduationCap },
          { key: 'students', label: 'Student Profiles', icon: Users },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key as InsightsTab)}
              className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all ${
                active ? 'bg-[#7041C6] text-white shadow-sm' : 'bg-white border border-[#E2D6F8] text-[#39245F]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" /> {item.label}
            </button>
          );
        })}
      </div>

      {error ? (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm font-bold">{error}</div>
      ) : null}

      {loading ? (
        <div className="bg-white rounded-2xl p-10 border border-[#E2D6F8] text-center text-sm font-bold text-[#7041C6]">
          Loading insights from PostgreSQL...
        </div>
      ) : null}

      {/* TAB: OVERVIEW */}
      {!loading && tab === 'overview' && overview && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div className="bg-white rounded-2xl p-5 border border-[#E2D6F8]">
              <p className="text-xs font-semibold text-[#64587A]">Quiz Submissions</p>
              <p className="text-2xl font-extrabold text-[#39245F]">{data.totalSubmissions}</p>
            </div>
            <div className="bg-white rounded-2xl p-5 border border-[#E2D6F8]">
              <p className="text-xs font-semibold text-[#64587A]">Students in View</p>
              <p className="text-2xl font-extrabold text-[#39245F]">{students.length}</p>
            </div>
            <div className="bg-white rounded-2xl p-5 border border-[#E2D6F8]">
              <p className="text-xs font-semibold text-[#64587A]">Sections Covered</p>
              <p className="text-2xl font-extrabold text-[#7041C6]">{byClass.length}</p>
            </div>
            <div className="bg-white rounded-2xl p-5 border border-[#E2D6F8]">
              <p className="text-xs font-semibold text-[#64587A]">Subjects Analyzed</p>
              <p className="text-2xl font-extrabold text-emerald-600">{bySubject.length}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white rounded-2xl p-6 border border-[#E2D6F8] space-y-3">
              <h2 className="text-lg font-extrabold text-[#39245F]">Average VARK Combined Performance (0–100)</h2>
              <p className="text-xs text-[#64587A]">{overview.cohortSummary}</p>
              <ModalityBarChart
                items={(['visual', 'auditory', 'read_write', 'kinesthetic'] as ModalityKey[]).map((m) => ({
                  label: `${MODALITY_META[m].technicalName} (${overview.weakModalityStudentCounts[m]} need help)`,
                  value: overview.modalityAverages[m],
                  color: MODALITY_META[m].color,
                }))}
              />
              <p className="text-[11px] text-center text-[#64587A]">
                Formula: (Accuracy × 70%) + (Time Efficiency × 30%)
              </p>
            </div>

            <div className="bg-white rounded-2xl p-6 border border-[#E2D6F8] space-y-4">
              <h2 className="text-lg font-extrabold text-[#39245F] flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-amber-500" /> Common Attention & Weakness Signals
              </h2>
              {overview.commonAlerts.length === 0 ? (
                <p className="text-sm text-[#64587A]">No recurring behavioral alerts detected in this filter.</p>
              ) : (
                <ul className="space-y-2 text-xs">
                  {overview.commonAlerts.map((alert: string, i: number) => (
                    <li key={i} className="p-3 rounded-xl bg-amber-50 border border-amber-200 font-semibold text-amber-950">
                      {alert}
                    </li>
                  ))}
                </ul>
              )}

              {bySubject.length > 0 && (
                <div className="pt-2 border-t border-[#F3EEFC] space-y-2">
                  <h3 className="text-xs font-extrabold text-[#39245F] uppercase">By Subject</h3>
                  {bySubject.map((subj) => (
                    <div key={subj.subject} className="p-3 rounded-xl bg-[#FAF8FF] border border-[#E2D6F8] text-xs flex flex-wrap justify-between gap-2">
                      <span className="font-extrabold text-[#39245F]">
                        {subj.subject} <span className="text-[#8F84A6] font-normal">({subj.completedCount})</span>
                      </span>
                      <span className="text-[#4A3B69] font-semibold">
                        V {subj.modalityAverages.visual}% · A {subj.modalityAverages.auditory}% · R {subj.modalityAverages.read_write}% · K {subj.modalityAverages.kinesthetic}%
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Cohort Cross-Modal Correlation Matrix (strictly guarded at N >= 8) */}
          {overview.correlationMatrix && (
            <div className="bg-white rounded-2xl p-6 border border-[#E2D6F8] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-extrabold text-[#39245F]">Cross-Modality Correlation Matrix</h2>
                <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-[#F3EEFC] text-[#5B21B6]">
                  Sample: N = {overview.correlationMatrix.sampleSize}
                </span>
              </div>
              <p className="text-xs text-[#64587A]">{overview.correlationMatrix.takeaway}</p>
              {!overview.correlationMatrix.insufficientSample && (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr>
                        <th className="p-2 text-left text-[#64587A]">Modality</th>
                        {overview.correlationMatrix.dimensions.map((d: string) => (
                          <th key={d} className="p-2 text-center font-bold text-[#39245F] capitalize">
                            {d.replace(/_/g, ' ')}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {overview.correlationMatrix.dimensions.map((rowDim: string, ri: number) => (
                        <tr key={rowDim} className="border-t border-[#F3EEFC]">
                          <td className="p-2 font-bold text-[#39245F] capitalize">{rowDim.replace(/_/g, ' ')}</td>
                          {overview.correlationMatrix.matrix[ri].map((val: number | null, ci: number) => {
                            const bg =
                              val === null
                                ? 'bg-slate-50 text-slate-400'
                                : val >= 0.6
                                  ? 'bg-emerald-100 text-emerald-900 font-bold'
                                  : val >= 0.3
                                    ? 'bg-emerald-50 text-emerald-800'
                                    : val <= -0.3
                                      ? 'bg-rose-50 text-rose-800'
                                      : 'bg-white text-[#4A3B69]';
                            return (
                              <td key={ci} className={`p-2 text-center rounded ${bg}`}>
                                {val === null ? '—' : val.toFixed(2)}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB: STANDARDS */}
      {!loading && tab === 'standards' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {byGrade.length === 0 ? (
            <div className="col-span-full bg-white rounded-2xl p-8 border border-[#E2D6F8] text-center text-sm text-[#64587A]">
              No completed quiz submissions by standard yet.
            </div>
          ) : (
            byGrade.map((g) => (
              <div key={g.gradeLevel} className="bg-white rounded-2xl p-6 border border-[#E2D6F8] space-y-3">
                <div className="flex justify-between items-start">
                  <div>
                    <h3 className="text-lg font-extrabold text-[#39245F]">{g.label}</h3>
                    <p className="text-xs text-[#64587A]">
                      {g.sectionCount} section(s) · {g.studentCount} students · {g.completedCount} submissions
                    </p>
                  </div>
                </div>
                <p className="text-xs text-[#4A3B69]">{g.cohortSummary}</p>
                <ModalityBarChart
                  items={(['visual', 'auditory', 'read_write', 'kinesthetic'] as ModalityKey[]).map((m) => ({
                    label: MODALITY_META[m].technicalName,
                    value: g.modalityAverages[m],
                    color: MODALITY_META[m].color,
                  }))}
                />
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB: SECTIONS */}
      {!loading && tab === 'sections' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {byClass.map((cls) => (
            <div key={cls.classId} className="bg-white rounded-2xl p-6 border border-[#E2D6F8] space-y-3">
              <div>
                <h3 className="text-lg font-extrabold text-[#39245F]">
                  {cls.className} — Section {cls.section}
                </h3>
                <p className="text-xs text-[#64587A]">
                  {cls.studentCount} students · {cls.completedCount} completed · {cls.subjects.join(', ')}
                </p>
              </div>
              <p className="text-xs text-[#4A3B69]">{cls.cohortSummary}</p>
              <ModalityBarChart
                items={(['visual', 'auditory', 'read_write', 'kinesthetic'] as ModalityKey[]).map((m) => ({
                  label: MODALITY_META[m].technicalName,
                  value: cls.modalityAverages[m],
                  color: MODALITY_META[m].color,
                }))}
              />
            </div>
          ))}
        </div>
      )}

      {/* TAB: INDIVIDUAL STUDENTS */}
      {!loading && tab === 'students' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-4 bg-white rounded-2xl p-4 border border-[#E2D6F8] space-y-2 max-h-[600px] overflow-y-auto">
            <h2 className="text-xs font-extrabold uppercase text-[#8F84A6] px-2 pb-1">
              Students ({students.length})
            </h2>
            {students.map((stu) => {
              const active = selectedStudent?.id === stu.id;
              return (
                <button
                  key={stu.id}
                  type="button"
                  onClick={() => setSelectedStudentId(stu.id)}
                  className={`w-full text-left p-3 rounded-xl border text-xs transition-all ${
                    active ? 'bg-[#F3EEFC] border-[#7041C6]' : 'bg-[#FAF8FF] border-[#E2D6F8] hover:border-[#B69AE8]'
                  }`}
                >
                  <div className="font-extrabold text-[#39245F]">{stu.name}</div>
                  <div className="text-[#64587A]">
                    {stu.className} (Sec {stu.section}) · {stu.attemptCount} quiz(zes)
                  </div>
                </button>
              );
            })}
          </div>

          <div className="lg:col-span-8 space-y-4">
            {!selectedStudent ? (
              <div className="bg-white rounded-2xl p-8 border border-[#E2D6F8] text-center text-sm text-[#64587A]">
                Select a student to view their VARK profile.
              </div>
            ) : (
              <div className="bg-white rounded-2xl p-6 border border-[#E2D6F8] space-y-5">
                <div className="border-b border-[#F3EEFC] pb-3">
                  <h2 className="text-xl font-extrabold text-[#39245F]">{selectedStudent.name}</h2>
                  <p className="text-xs text-[#64587A]">
                    {selectedStudent.className} (Section {selectedStudent.section}) · Subjects:{' '}
                    {selectedStudent.subjects?.length ? selectedStudent.subjects.join(', ') : 'None yet'}
                  </p>
                </div>

                {!selectedStudent.latestReport ? (
                  <p className="text-sm text-[#64587A]">
                    No quiz completed yet. Launch a quiz on desktop or share a link to generate {selectedStudent.name}'s VARK profile.
                  </p>
                ) : (
                  (() => {
                    const report = selectedStudent.latestReport as VarkDiagnosticReport;
                    return (
                      <div className="space-y-5">
                        <p className="text-sm font-semibold text-[#4A3B69]">{report.overallSummary}</p>

                        <ModalityBarChart
                          items={(['visual', 'auditory', 'read_write', 'kinesthetic'] as ModalityKey[]).map((m) => ({
                            label: `${MODALITY_META[m].technicalName} (${report.modalities[m].correctCount}/${report.modalities[m].totalCount})`,
                            value: report.modalities[m].scorePercent,
                            color: MODALITY_META[m].color,
                          }))}
                        />

                        {report.attentionAlerts.length > 0 && (
                          <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 space-y-1.5 text-xs">
                            <div className="font-extrabold text-amber-900 uppercase">Attention Flags</div>
                            {report.attentionAlerts.map((al, i) => (
                              <div key={i} className="text-amber-950">• {al}</div>
                            ))}
                          </div>
                        )}

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                          {(['visual', 'auditory', 'read_write', 'kinesthetic'] as ModalityKey[]).map((m) => {
                            const d = report.modalities[m];
                            return (
                              <div key={m} className="p-3.5 rounded-xl bg-[#FAF8FF] border border-[#E2D6F8] space-y-1">
                                <div className="flex justify-between font-extrabold">
                                  <span style={{ color: MODALITY_META[m].color }}>{MODALITY_META[m].technicalName}</span>
                                  <span className="text-[#39245F]">{d.combinedScorePercent ?? d.scorePercent}% · {d.status}</span>
                                </div>
                                {(typeof d.accuracyPercent === 'number' || typeof d.timeEfficiencyPercent === 'number') && (
                                  <div className="text-[11px] text-[#64587A]">
                                    Acc: {d.accuracyPercent ?? d.scorePercent}% · Time Eff: {d.timeEfficiencyPercent ?? 0}%
                                    {typeof d.unansweredCount === 'number' && d.unansweredCount > 0 ? ` · ${d.unansweredCount} unanswered` : ''}
                                  </div>
                                )}
                                <p className="text-[#4A3B69]">{d.coachingRecommendation}</p>
                              </div>
                            );
                          })}
                        </div>

                        {report.crossModal && (
                          <div className="p-4 rounded-2xl bg-indigo-50/70 border border-indigo-200 space-y-2 text-xs">
                            <div className="flex flex-wrap justify-between gap-2 font-extrabold text-indigo-950 uppercase">
                              <span>Cross-Modal Transfer Profile</span>
                              <span>Next Card Deck: {report.crossModal.adaptiveNextLevels.visualCardGrid} cards</span>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              <div className="p-2.5 rounded-xl bg-white border border-indigo-100">
                                <strong>Audio → Visual Match:</strong>{' '}
                                {report.crossModal.transferBridges.audioToVisual.scorePercent !== null
                                  ? `${report.crossModal.transferBridges.audioToVisual.scorePercent}% (${report.crossModal.transferBridges.audioToVisual.correctCount}/${report.crossModal.transferBridges.audioToVisual.totalCount})`
                                  : 'Not tested yet'}
                                <p className="text-[11px] text-[#64587A] mt-0.5">
                                  {report.crossModal.transferBridges.audioToVisual.interpretation}
                                </p>
                              </div>
                              <div className="p-2.5 rounded-xl bg-white border border-indigo-100">
                                <strong>Visual Memory (4/8/12 Cards):</strong>{' '}
                                4:{' '}
                                {report.crossModal.transferBridges.visualMemoryCurve.level4.accuracyPercent ?? '—'}% · 8:{' '}
                                {report.crossModal.transferBridges.visualMemoryCurve.level8.accuracyPercent ?? '—'}% · 12:{' '}
                                {report.crossModal.transferBridges.visualMemoryCurve.level12.accuracyPercent ?? '—'}%
                              </div>
                            </div>
                            {report.crossModal.differentialFindings.map((f, i) => (
                              <div key={i} className="p-2 rounded-lg bg-white/80 border border-indigo-100">
                                <strong>{f.headline}:</strong> {f.practiceAction}
                              </div>
                            ))}
                          </div>
                        )}

                        {selectedStudent.history.length >= 2 && (
                          <div className="pt-3 border-t border-[#F3EEFC] space-y-3">
                            <h3 className="text-xs font-extrabold uppercase text-[#39245F]">
                              Progress Comparison (Previous → Latest)
                            </h3>
                            {(['visual', 'auditory', 'read_write', 'kinesthetic'] as ModalityKey[]).map((m) => {
                              const latest = selectedStudent.history[0];
                              const prev = selectedStudent.history[selectedStudent.history.length - 1];
                              return (
                                <ComparisonRowChart
                                  key={m}
                                  label={MODALITY_META[m].technicalName}
                                  previous={prev.scores[m]}
                                  latest={latest.scores[m]}
                                  color={MODALITY_META[m].color}
                                />
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })()
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
