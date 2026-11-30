import { useEffect, useState } from 'react';
import SurveyHeader from './SurveyHeader';
import QuestionBankManager from './QuestionBankManager';

const API = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');

interface RespondentRow {
  submission_id: string;
  employee_id: string;
  email: string;
  status: string;
  answered_count: number;
  total_questions: number;
  last_question_id: string;
  started_at: string;
  submitted_at: string;
  updated_at: string;
}

interface Overview {
  total_respondents: number;
  completed_count: number;
  in_progress_count: number;
  total_questions: number;
  respondents: RespondentRow[];
}

interface AdminDashboardProps {
  token: string;
  onSignOut: () => void;
}

async function getResponseError(response: Response, fallback: string): Promise<string> {
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    const body = await response.json().catch(() => null);
    return body?.detail || fallback;
  }

  const body = await response.text();
  if (
    contentType.includes('text/html') ||
    /^\s*<!doctype html/i.test(body) ||
    /^\s*<html/i.test(body)
  ) {
    return 'The admin API returned the frontend page instead of data. Check VITE_API_BASE_URL when hosted, or the /admin proxy when running locally.';
  }
  return body || fallback;
}

export default function AdminDashboard({ token, onSignOut }: AdminDashboardProps) {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [view, setView] = useState<'respondents' | 'questions'>('respondents');

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${API}/admin/overview`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        throw new Error(await getResponseError(res, 'Failed to load admin overview'));
      }
      if (!res.headers.get('content-type')?.includes('application/json')) {
        throw new Error(
          await getResponseError(res, 'Admin API did not return JSON')
        );
      }
      setOverview(await res.json());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    const id = setInterval(load, 15000);
    return () => clearInterval(id);
  }, [token]);

  const handleDownload = async () => {
    setDownloading(true);
    setError(null);
    try {
      const res = await fetch(`${API}/admin/download-data`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        throw new Error(await getResponseError(res, 'Download failed'));
      }
      if (res.headers.get('content-type')?.includes('text/html')) {
        throw new Error(
          'The admin API returned the frontend page instead of a ZIP. Check VITE_API_BASE_URL when hosted, or the /admin proxy when running locally.'
        );
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'qe_assessment_data.zip';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Download failed');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="h-screen overflow-hidden flex flex-col bg-background">
      <SurveyHeader
        compact
        subtitle="Admin console"
        onSignOut={onSignOut}
        actions={
          <>
            <button
              onClick={load}
              className="rounded-full border border-border px-3 py-1 text-[11px] text-primary transition-colors hover:border-accent hover:bg-accent/10"
            >
              Refresh
            </button>
            <button
              onClick={handleDownload}
              disabled={downloading}
              className="brand-button rounded-full px-3 py-1 text-[11px] font-medium disabled:opacity-50"
            >
              {downloading ? 'Preparing…' : 'Download CSV (ZIP)'}
            </button>
          </>
        }
      />

      <main className="app-canvas flex-1 min-h-0 overflow-y-auto scrollbar-invisible">
        <section className="brand-soft relative overflow-hidden border-b border-border px-4 md:px-8 pt-6 pb-16">
          <div className="auth-glow auth-glow--1" aria-hidden="true" />
          <div
            className={`relative z-10 mx-auto flex flex-wrap items-end justify-between gap-4 ${
              view === 'questions' ? 'max-w-7xl' : 'max-w-6xl'
            }`}
          >
            <div>
              <div className="text-[10px] uppercase tracking-[0.2em] text-accent font-medium">
                {view === 'questions' ? 'Question bank' : 'Overview'}
              </div>
              <h2 className="text-2xl mt-1 text-primary" style={{ fontFamily: 'var(--font-display)' }}>
                {view === 'questions'
                  ? 'Sections, dimensions & questions'
                  : 'Respondent progress & data export'}
              </h2>
              <p className="text-xs text-muted-foreground mt-1">
                {view === 'questions'
                  ? 'Changes are saved to questions.csv and apply to respondents on their next page load.'
                  : loading
                    ? 'Refreshing…'
                    : 'Live view — auto-refreshes every 15 seconds'}
              </p>
            </div>
            <div className="relative grid grid-cols-2 rounded-full border border-border bg-card p-1 text-xs shadow-sm" role="tablist">
              <span
                className="auth-toggle__pill absolute inset-y-1 left-1 w-[calc(50%-0.25rem)] rounded-full bg-primary"
                style={{ transform: view === 'questions' ? 'translateX(100%)' : 'translateX(0)' }}
              />
              {(['respondents', 'questions'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={view === tab}
                  onClick={() => setView(tab)}
                  className={`relative z-10 rounded-full px-4 py-1.5 transition-colors ${
                    view === tab ? 'text-white' : 'text-primary'
                  }`}
                >
                  {tab === 'respondents' ? 'Respondents' : 'Question bank'}
                </button>
              ))}
            </div>
          </div>
        </section>

        {view === 'respondents' ? (
        <div className="relative z-10 max-w-6xl mx-auto -mt-10 px-4 md:px-8 pb-8 space-y-6">
          {error && <p className="text-sm text-red-600">{error}</p>}

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {[
              { label: 'Total respondents', value: overview?.total_respondents, dot: 'bg-accent' },
              { label: 'Completed', value: overview?.completed_count, dot: 'bg-emerald-500' },
              { label: 'In progress', value: overview?.in_progress_count, dot: 'bg-amber-500' },
              { label: 'Questions in survey', value: overview?.total_questions, dot: 'bg-primary' },
            ].map((card) => (
              <div key={card.label} className="brand-card screen-enter relative overflow-hidden p-4">
                <div className="brand-strip absolute inset-x-0 top-0 h-[3px]" />
                <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground mb-1">
                  <span className={`h-1.5 w-1.5 rounded-full ${card.dot}`} />
                  {card.label}
                </div>
                <div className="text-3xl text-primary" style={{ fontFamily: 'var(--font-display)' }}>
                  {card.value ?? '—'}
                </div>
              </div>
            ))}
          </div>

          <div className="brand-card overflow-hidden">
            <div className="px-4 py-3 border-b border-border flex items-center justify-between">
              <h2 className="text-base" style={{ fontFamily: 'var(--font-display)' }}>
                Respondents
              </h2>
              <span className="text-[11px] text-muted-foreground">
                {overview?.respondents.length ?? 0} total
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-secondary text-primary/80">
                  <tr>
                    <th className="text-left p-3 font-medium">Employee ID</th>
                    <th className="text-left p-3 font-medium">Email</th>
                    <th className="text-left p-3 font-medium">Status</th>
                    <th className="text-left p-3 font-medium">Answered</th>
                    <th className="text-left p-3 font-medium">Last Q</th>
                    <th className="text-left p-3 font-medium">Updated</th>
                  </tr>
                </thead>
                <tbody>
                  {(overview?.respondents || []).length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-6 text-center text-muted-foreground">
                        No respondents yet.
                      </td>
                    </tr>
                  ) : (
                    overview!.respondents.map((r) => (
                      <tr key={r.submission_id} className="border-t border-border hover:bg-secondary/50 transition-colors">
                        <td className="p-3 font-medium text-primary">{r.employee_id}</td>
                        <td className="p-3 break-all">{r.email}</td>
                        <td className="p-3">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] uppercase tracking-wide ${
                              r.status === 'completed'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                r.status === 'completed' ? 'bg-emerald-500' : 'bg-amber-500'
                              }`}
                            />
                            {r.status.replace('_', ' ')}
                          </span>
                        </td>
                        <td className="p-3">
                          <div className="flex items-center gap-2">
                            <div className="h-1.5 w-20 overflow-hidden rounded-full bg-secondary">
                              <div
                                className="h-full rounded-full bg-accent"
                                style={{
                                  width: `${
                                    r.total_questions > 0
                                      ? (r.answered_count / r.total_questions) * 100
                                      : 0
                                  }%`,
                                }}
                              />
                            </div>
                            <span className="tabular-nums">
                              {r.answered_count} / {r.total_questions}
                            </span>
                          </div>
                        </td>
                        <td className="p-3">{r.last_question_id || '—'}</td>
                        <td className="p-3 text-muted-foreground">
                          {r.updated_at || r.submitted_at || r.started_at || '—'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <p className="text-[11px] text-muted-foreground">
            Download includes CSVs from the data folder (questions, answers, submissions, question_options, etc.).
            Password hashes and auth sessions are excluded.
          </p>
        </div>
        ) : (
          <div className="relative z-10 max-w-7xl mx-auto -mt-10 px-4 md:px-8 pb-8">
            <QuestionBankManager token={token} />
          </div>
        )}
      </main>
    </div>
  );
}
