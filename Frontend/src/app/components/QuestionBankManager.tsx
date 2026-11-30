import { useEffect, useMemo, useState } from 'react';
import QuestionCard from './QuestionCard';
import type { ResponseType } from '../csvUtils';

const API = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');

interface CatalogQuestion {
  id: string;
  question: string;
  response_type: ResponseType;
  options: string[];
  evidence: string;
  mandatory: boolean;
}

interface CatalogDimension {
  name: string;
  questions: CatalogQuestion[];
}

interface CatalogSection {
  name: string;
  dimensions: CatalogDimension[];
}

interface Catalog {
  sections: CatalogSection[];
  response_types: ResponseType[];
  total_questions: number;
}

interface QuestionDraft {
  id?: string;
  section: string;
  dimension: string;
  question: string;
  response_type: ResponseType;
  choices: string[];
  scaleLevels: string[];
  includeDontKnow: boolean;
  evidence: string;
  mandatory: boolean;
}

type NameDialog =
  | { kind: 'add-section' }
  | { kind: 'rename-section'; section: string }
  | { kind: 'add-dimension'; section: string }
  | { kind: 'rename-dimension'; section: string; dimension: string };

const DONT_KNOW = "Don't know";
const DEFAULT_SCALE = ['Not in place', 'Ad hoc', 'Defined & mostly followed', 'Optimized & measured'];
const TYPE_STYLES: Record<string, string> = {
  Text: 'bg-sky-50 text-sky-700 border-sky-200',
  'Single choice': 'bg-violet-50 text-violet-700 border-violet-200',
  'Multi choice': 'bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200',
  'Scale 1-4': 'bg-amber-50 text-amber-800 border-amber-200',
  Number: 'bg-emerald-50 text-emerald-700 border-emerald-200',
};

const inputClass =
  'w-full px-3 py-2 bg-input-background border border-border rounded-md text-xs text-foreground placeholder:text-muted-foreground/70 focus:outline-none focus:ring-2 focus:ring-accent/50 focus:border-accent';

async function readError(res: Response, fallback: string) {
  const body = await res.json().catch(() => null);
  const detail = body?.detail;
  if (Array.isArray(detail)) return detail.map((d) => d.msg).join(', ');
  return detail || fallback;
}

function draftFromQuestion(section: string, dimension: string, q?: CatalogQuestion): QuestionDraft {
  if (!q) {
    return {
      section,
      dimension,
      question: '',
      response_type: 'Single choice',
      choices: ['', ''],
      scaleLevels: [...DEFAULT_SCALE],
      includeDontKnow: true,
      evidence: '',
      mandatory: true,
    };
  }
  const includeDontKnow = q.options.includes(DONT_KNOW);
  const scale = q.options
    .map((o) => o.match(/^\s*\d+\s*=\s*(.*)$/)?.[1])
    .filter((v): v is string => Boolean(v));
  return {
    id: q.id,
    section,
    dimension,
    question: q.question,
    response_type: q.response_type,
    choices:
      q.response_type === 'Single choice' || q.response_type === 'Multi choice'
        ? [...q.options]
        : ['', ''],
    scaleLevels: scale.length ? scale : [...DEFAULT_SCALE],
    includeDontKnow,
    evidence: q.evidence,
    mandatory: q.mandatory,
  };
}

function optionsFromDraft(d: QuestionDraft): string[] {
  switch (d.response_type) {
    case 'Single choice':
    case 'Multi choice':
      return d.choices.map((c) => c.trim()).filter(Boolean);
    case 'Scale 1-4':
      return [
        ...d.scaleLevels.map((l, i) => `${i + 1} = ${l.trim()}`),
        ...(d.includeDontKnow ? [DONT_KNOW] : []),
      ];
    case 'Number':
      return ['0-100', ...(d.includeDontKnow ? [DONT_KNOW] : [])];
    default:
      return [];
  }
}

function nextSectionPrefix(sections: CatalogSection[]) {
  const letters = sections
    .map((s) => s.name.match(/^([A-Z])\./)?.[1])
    .filter((l): l is string => Boolean(l));
  if (!letters.length) return '';
  const next = String.fromCharCode(Math.max(...letters.map((l) => l.charCodeAt(0))) + 1);
  return next <= 'Z' ? `${next}. ` : '';
}

export default function QuestionBankManager({ token }: { token: string }) {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [selectedSection, setSelectedSection] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<QuestionDraft | null>(null);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [nameDialog, setNameDialog] = useState<NameDialog | null>(null);
  const [nameValue, setNameValue] = useState('');
  const [previewValue, setPreviewValue] = useState('');
  const [search, setSearch] = useState('');

  const call = async (path: string, method = 'GET', body?: unknown) => {
    const res = await fetch(`${API}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) throw new Error(await readError(res, 'Request failed'));
    return res.json();
  };

  const applyCatalog = (next: Catalog) => {
    setCatalog(next);
    setSelectedSection((current) =>
      current && next.sections.some((s) => s.name === current)
        ? current
        : next.sections[0]?.name ?? null
    );
  };

  const run = async (fn: () => Promise<Catalog>) => {
    setBusy(true);
    setError(null);
    try {
      applyCatalog(await fn());
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Request failed');
      return false;
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    run(() => call('/admin/catalog'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const section = catalog?.sections.find((s) => s.name === selectedSection) ?? null;
  const filteredDimensions = useMemo(() => {
    if (!section) return [];
    const term = search.trim().toLowerCase();
    if (!term) return section.dimensions;
    return section.dimensions
      .map((d) => ({
        ...d,
        questions: d.questions.filter(
          (q) => q.question.toLowerCase().includes(term) || q.id.toLowerCase().includes(term)
        ),
      }))
      .filter((d) => d.questions.length > 0 || d.name.toLowerCase().includes(term));
  }, [section, search]);

  const openNameDialog = (dialog: NameDialog) => {
    setError(null);
    setNameDialog(dialog);
    setNameValue(
      dialog.kind === 'rename-section'
        ? dialog.section
        : dialog.kind === 'rename-dimension'
          ? dialog.dimension
          : dialog.kind === 'add-section'
            ? nextSectionPrefix(catalog?.sections ?? [])
            : ''
    );
  };

  const submitNameDialog = async () => {
    if (!nameDialog) return;
    const name = nameValue.trim();
    if (!name) return;
    const ok = await run(() => {
      switch (nameDialog.kind) {
        case 'add-section':
          return call('/admin/sections', 'POST', { name });
        case 'rename-section':
          return call('/admin/sections/rename', 'POST', { name: nameDialog.section, new_name: name });
        case 'add-dimension':
          return call('/admin/dimensions', 'POST', { section: nameDialog.section, name });
        case 'rename-dimension':
          return call('/admin/dimensions/rename', 'POST', {
            section: nameDialog.section,
            name: nameDialog.dimension,
            new_name: name,
          });
      }
    });
    if (ok) {
      if (nameDialog.kind === 'add-section') setSelectedSection(name);
      if (nameDialog.kind === 'rename-section' && selectedSection === nameDialog.section) {
        setSelectedSection(name);
      }
      setNameDialog(null);
    }
  };

  const deleteSection = (name: string, count: number) => {
    if (!window.confirm(`Delete section "${name}" and its ${count} question(s)? This cannot be undone.`)) return;
    run(() => call('/admin/sections/delete', 'POST', { name }));
  };

  const deleteDimension = (sectionName: string, name: string, count: number) => {
    if (!window.confirm(`Delete dimension "${name}" and its ${count} question(s)?`)) return;
    run(() => call('/admin/dimensions/delete', 'POST', { section: sectionName, name }));
  };

  const deleteQuestion = (q: CatalogQuestion) => {
    if (!window.confirm(`Delete question ${q.id}: "${q.question}"? Existing answers stay in answers.csv.`)) return;
    run(() => call(`/admin/questions/${encodeURIComponent(q.id)}`, 'DELETE'));
  };

  const moveQuestion = (q: CatalogQuestion, direction: 'up' | 'down') =>
    run(() => call(`/admin/questions/${encodeURIComponent(q.id)}/move`, 'POST', { direction }));

  const openEditor = (sectionName: string, dimension: string, q?: CatalogQuestion) => {
    setDraft(draftFromQuestion(sectionName, dimension, q));
    setDraftError(null);
    setPreviewValue('');
  };

  const saveDraft = async () => {
    if (!draft) return;
    const payload = {
      section: draft.section,
      dimension: draft.dimension,
      question: draft.question,
      response_type: draft.response_type,
      options: optionsFromDraft(draft),
      evidence: draft.evidence,
      mandatory: draft.mandatory,
    };
    setBusy(true);
    setDraftError(null);
    try {
      const result = draft.id
        ? await call(`/admin/questions/${encodeURIComponent(draft.id)}`, 'PUT', payload)
        : (await call('/admin/questions', 'POST', payload)).catalog;
      applyCatalog(result);
      setSelectedSection(draft.section);
      setDraft(null);
    } catch (e) {
      setDraftError(e instanceof Error ? e.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  };

  const draftDimensions =
    catalog?.sections.find((s) => s.name === draft?.section)?.dimensions ?? [];
  const previewChoices = draft
    ? optionsFromDraft(draft).map((description, idx) => ({
        id: description,
        label: String.fromCharCode(65 + idx),
        description,
      }))
    : [];

  return (
    <div className="grid gap-4 lg:grid-cols-[17rem_minmax(0,1fr)] items-start">
      {/* Sections */}
      <aside className="brand-card overflow-hidden lg:sticky lg:top-0">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <div>
            <h3 className="text-base text-primary" style={{ fontFamily: 'var(--font-display)' }}>
              Sections
            </h3>
            <p className="text-[10px] text-muted-foreground">
              {catalog?.sections.length ?? 0} sections · {catalog?.total_questions ?? 0} questions
            </p>
          </div>
          <button
            type="button"
            onClick={() => openNameDialog({ kind: 'add-section' })}
            className="brand-button rounded-full px-3 py-1 text-[11px] font-medium"
          >
            + Section
          </button>
        </div>
        <ul className="max-h-[60vh] overflow-y-auto scrollbar-invisible p-2 space-y-1">
          {catalog?.sections.map((s) => {
            const count = s.dimensions.reduce((n, d) => n + d.questions.length, 0);
            const active = s.name === selectedSection;
            const letter = s.name.match(/^([A-Z])\./)?.[1] ?? '•';
            return (
              <li key={s.name}>
                <button
                  type="button"
                  onClick={() => setSelectedSection(s.name)}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors ${
                    active ? 'bg-accent/15 ring-1 ring-accent/40' : 'hover:bg-secondary'
                  }`}
                >
                  <span
                    className={`grid h-7 w-7 flex-shrink-0 place-items-center rounded-full text-xs ${
                      active ? 'bg-primary text-accent' : 'bg-accent/15 text-primary/70'
                    }`}
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    {letter}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate text-[11px] ${active ? 'text-primary font-medium' : 'text-foreground'}`}>
                      {s.name.replace(/^[A-Z]\.\s*/, '')}
                    </span>
                    <span className="text-[10px] text-muted-foreground">
                      {s.dimensions.length} dimensions · {count} questions
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </aside>

      {/* Section detail */}
      <section className="space-y-4 min-w-0">
        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</div>
        )}

        {!section ? (
          <div className="brand-card p-8 text-center text-sm text-muted-foreground">
            {catalog ? 'No sections yet. Add one to get started.' : 'Loading question bank…'}
          </div>
        ) : (
          <>
            <div className="brand-card relative overflow-hidden px-5 py-4">
              <div className="brand-strip absolute inset-x-0 top-0 h-[3px]" />
              <div className="flex flex-wrap items-center gap-3">
                <div className="min-w-0 flex-1">
                  <div className="text-[10px] uppercase tracking-[0.16em] text-muted-foreground">Section</div>
                  <h3 className="text-xl text-primary truncate" style={{ fontFamily: 'var(--font-display)' }}>
                    {section.name}
                  </h3>
                </div>
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search questions…"
                  className={`${inputClass} max-w-[14rem]`}
                />
                <button
                  type="button"
                  onClick={() => openNameDialog({ kind: 'add-dimension', section: section.name })}
                  className="rounded-full border border-accent/50 bg-accent/10 px-3 py-1.5 text-[11px] text-primary hover:bg-accent/20"
                >
                  + Dimension
                </button>
                <button
                  type="button"
                  onClick={() => openNameDialog({ kind: 'rename-section', section: section.name })}
                  className="rounded-full border border-border px-3 py-1.5 text-[11px] text-primary hover:border-accent"
                >
                  Rename
                </button>
                <button
                  type="button"
                  onClick={() =>
                    deleteSection(
                      section.name,
                      section.dimensions.reduce((n, d) => n + d.questions.length, 0)
                    )
                  }
                  className="rounded-full border border-red-200 px-3 py-1.5 text-[11px] text-red-600 hover:bg-red-50"
                >
                  Delete
                </button>
              </div>
            </div>

            {filteredDimensions.length === 0 && (
              <div className="brand-card p-6 text-center text-xs text-muted-foreground">
                {search ? 'No questions match your search.' : 'This section has no dimensions yet. Add a dimension, then add questions to it.'}
              </div>
            )}

            {filteredDimensions.map((dim) => (
              <div key={dim.name} className="brand-card overflow-hidden">
                <div className="flex flex-wrap items-center gap-2 border-b border-border bg-secondary/50 px-4 py-2.5">
                  <span className="h-1.5 w-1.5 rounded-full bg-accent" />
                  <h4 className="flex-1 text-xs uppercase tracking-[0.14em] text-primary">{dim.name}</h4>
                  <span className="text-[10px] text-muted-foreground">{dim.questions.length} questions</span>
                  <button
                    type="button"
                    onClick={() => openEditor(section.name, dim.name)}
                    className="brand-button rounded-full px-3 py-1 text-[11px] font-medium"
                  >
                    + Question
                  </button>
                  <button
                    type="button"
                    onClick={() => openNameDialog({ kind: 'rename-dimension', section: section.name, dimension: dim.name })}
                    className="rounded-full px-2 py-1 text-[11px] text-primary hover:bg-card"
                  >
                    Rename
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteDimension(section.name, dim.name, dim.questions.length)}
                    className="rounded-full px-2 py-1 text-[11px] text-red-600 hover:bg-red-50"
                  >
                    Delete
                  </button>
                </div>

                {dim.questions.length === 0 ? (
                  <p className="px-4 py-4 text-[11px] text-muted-foreground">No questions in this dimension yet.</p>
                ) : (
                  <ul className="divide-y divide-border">
                    {dim.questions.map((q, i) => (
                      <li key={q.id} className="group flex items-start gap-3 px-4 py-3 hover:bg-secondary/30">
                        <span className="mt-0.5 flex-shrink-0 rounded-md bg-primary/5 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-primary">
                          {q.id}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-[13px] leading-snug text-foreground" style={{ fontFamily: 'var(--font-display)' }}>
                            {q.question}
                          </p>
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            <span className={`rounded-full border px-2 py-0.5 text-[10px] ${TYPE_STYLES[q.response_type] ?? ''}`}>
                              {q.response_type}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] ${
                                q.mandatory ? 'bg-red-50 text-red-700' : 'bg-secondary text-muted-foreground'
                              }`}
                            >
                              {q.mandatory ? 'Required' : 'Optional'}
                            </span>
                            {q.options.slice(0, 5).map((o) => (
                              <span key={o} className="rounded-full border border-border bg-card px-2 py-0.5 text-[10px] text-muted-foreground">
                                {o}
                              </span>
                            ))}
                            {q.options.length > 5 && (
                              <span className="text-[10px] text-muted-foreground">+{q.options.length - 5} more</span>
                            )}
                          </div>
                          {q.evidence && (
                            <p className="mt-1 text-[10px] italic text-muted-foreground">{q.evidence}</p>
                          )}
                        </div>
                        <div className="flex flex-shrink-0 items-center gap-1 opacity-70 group-hover:opacity-100">
                          <button
                            type="button"
                            disabled={busy || i === 0 || Boolean(search)}
                            onClick={() => moveQuestion(q, 'up')}
                            title="Move up"
                            className="grid h-7 w-7 place-items-center rounded-md text-xs text-primary hover:bg-secondary disabled:opacity-30"
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            disabled={busy || i === dim.questions.length - 1 || Boolean(search)}
                            onClick={() => moveQuestion(q, 'down')}
                            title="Move down"
                            className="grid h-7 w-7 place-items-center rounded-md text-xs text-primary hover:bg-secondary disabled:opacity-30"
                          >
                            ↓
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditor(section.name, dim.name, q)}
                            className="rounded-md border border-border px-2 py-1 text-[11px] text-primary hover:border-accent"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteQuestion(q)}
                            className="rounded-md px-2 py-1 text-[11px] text-red-600 hover:bg-red-50"
                          >
                            Delete
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </>
        )}
      </section>

      {/* Add / rename section or dimension */}
      {nameDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-primary/30 backdrop-blur-sm" onClick={() => setNameDialog(null)} />
          <form
            className="screen-enter relative w-full max-w-sm overflow-hidden rounded-xl border border-border bg-card shadow-2xl"
            onSubmit={(e) => {
              e.preventDefault();
              submitNameDialog();
            }}
          >
            <div className="brand-strip h-1" />
            <div className="p-5">
              <h3 className="text-lg text-primary" style={{ fontFamily: 'var(--font-display)' }}>
                {nameDialog.kind === 'add-section' && 'New section'}
                {nameDialog.kind === 'rename-section' && 'Rename section'}
                {nameDialog.kind === 'add-dimension' && 'New dimension'}
                {nameDialog.kind === 'rename-dimension' && 'Rename dimension'}
              </h3>
              {(nameDialog.kind === 'add-dimension' || nameDialog.kind === 'rename-dimension') && (
                <p className="text-[11px] text-muted-foreground">in {nameDialog.section}</p>
              )}
              {nameDialog.kind === 'add-section' && (
                <p className="text-[11px] text-muted-foreground">
                  Start with a letter prefix (e.g. “L. Security Testing”) so question IDs follow it.
                </p>
              )}
              <input
                autoFocus
                value={nameValue}
                onChange={(e) => setNameValue(e.target.value)}
                className={`${inputClass} mt-3`}
                placeholder="Name"
              />
              {error && <p className="mt-2 text-[11px] text-red-600">{error}</p>}
              <div className="mt-4 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setNameDialog(null)}
                  className="rounded-md border border-border px-3 py-1.5 text-xs text-primary hover:bg-secondary"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy || !nameValue.trim()}
                  className="brand-button rounded-md px-4 py-1.5 text-xs font-medium disabled:opacity-50"
                >
                  Save
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Question editor */}
      {draft && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-primary/30 backdrop-blur-sm" onClick={() => !busy && setDraft(null)} />
          <div className="screen-enter relative flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-border bg-card shadow-2xl">
            <div className="brand-soft relative flex-shrink-0 border-b border-border px-5 py-3">
              <div className="brand-strip absolute inset-x-0 top-0 h-1" />
              <div className="text-[10px] uppercase tracking-[0.18em] text-accent font-medium">
                {draft.id ? `Edit ${draft.id}` : 'New question'}
              </div>
              <h3 className="text-lg text-primary" style={{ fontFamily: 'var(--font-display)' }}>
                {draft.id ? 'Update question' : 'Add a question'}
              </h3>
            </div>

            <div className="grid min-h-0 flex-1 overflow-y-auto scrollbar-invisible md:grid-cols-2">
              <div className="space-y-3 p-5">
                <div className="grid grid-cols-2 gap-3">
                  <label className="block text-[11px] font-medium text-foreground">
                    Section
                    <select
                      value={draft.section}
                      onChange={(e) => {
                        const nextSection = e.target.value;
                        const dims = catalog?.sections.find((s) => s.name === nextSection)?.dimensions ?? [];
                        setDraft({ ...draft, section: nextSection, dimension: dims[0]?.name ?? '' });
                      }}
                      className={`${inputClass} mt-1`}
                    >
                      {catalog?.sections.map((s) => (
                        <option key={s.name} value={s.name}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block text-[11px] font-medium text-foreground">
                    Dimension
                    <select
                      value={draft.dimension}
                      onChange={(e) => setDraft({ ...draft, dimension: e.target.value })}
                      className={`${inputClass} mt-1`}
                    >
                      {draftDimensions.length === 0 && <option value="">No dimensions</option>}
                      {draftDimensions.map((d) => (
                        <option key={d.name} value={d.name}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <label className="block text-[11px] font-medium text-foreground">
                  Question
                  <textarea
                    value={draft.question}
                    onChange={(e) => setDraft({ ...draft, question: e.target.value })}
                    rows={2}
                    className={`${inputClass} mt-1`}
                    placeholder="e.g. How often are regression suites executed?"
                  />
                </label>

                <label className="block text-[11px] font-medium text-foreground">
                  Hint / example (optional)
                  <input
                    value={draft.evidence}
                    onChange={(e) => setDraft({ ...draft, evidence: e.target.value })}
                    className={`${inputClass} mt-1`}
                    placeholder="e.g. Jenkins / GitHub Actions"
                  />
                </label>

                <div>
                  <div className="mb-1 text-[11px] font-medium text-foreground">Response type</div>
                  <div className="flex flex-wrap gap-1.5">
                    {(catalog?.response_types ?? []).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => {
                          setDraft({ ...draft, response_type: t });
                          setPreviewValue('');
                        }}
                        className={`rounded-full border px-3 py-1 text-[11px] transition-colors ${
                          draft.response_type === t
                            ? 'border-primary bg-primary text-white'
                            : 'border-border text-primary hover:border-accent'
                        }`}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                </div>

                {(draft.response_type === 'Single choice' || draft.response_type === 'Multi choice') && (
                  <div>
                    <div className="mb-1 text-[11px] font-medium text-foreground">Options</div>
                    <div className="space-y-1.5">
                      {draft.choices.map((c, i) => (
                        <div key={i} className="flex items-center gap-1.5">
                          <span className="grid h-6 w-6 flex-shrink-0 place-items-center rounded-full bg-accent/15 text-[10px] text-primary">
                            {String.fromCharCode(65 + i)}
                          </span>
                          <input
                            value={c}
                            onChange={(e) => {
                              const choices = [...draft.choices];
                              choices[i] = e.target.value;
                              setDraft({ ...draft, choices });
                            }}
                            className={inputClass}
                            placeholder={`Option ${i + 1}`}
                          />
                          <button
                            type="button"
                            disabled={draft.choices.length <= 2}
                            onClick={() =>
                              setDraft({ ...draft, choices: draft.choices.filter((_, j) => j !== i) })
                            }
                            className="grid h-7 w-7 flex-shrink-0 place-items-center rounded-md text-red-600 hover:bg-red-50 disabled:opacity-30"
                            title="Remove option"
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => setDraft({ ...draft, choices: [...draft.choices, ''] })}
                      className="mt-2 rounded-full border border-dashed border-accent px-3 py-1 text-[11px] text-primary hover:bg-accent/10"
                    >
                      + Add option
                    </button>
                  </div>
                )}

                {draft.response_type === 'Scale 1-4' && (
                  <div>
                    <div className="mb-1 text-[11px] font-medium text-foreground">Scale levels</div>
                    <div className="space-y-1.5">
                      {draft.scaleLevels.map((l, i) => (
                        <div key={i} className="flex items-center gap-1.5">
                          <span className="grid h-6 w-6 flex-shrink-0 place-items-center rounded-full bg-amber-100 text-[10px] text-amber-800">
                            {i + 1}
                          </span>
                          <input
                            value={l}
                            onChange={(e) => {
                              const scaleLevels = [...draft.scaleLevels];
                              scaleLevels[i] = e.target.value;
                              setDraft({ ...draft, scaleLevels });
                            }}
                            className={inputClass}
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {draft.response_type === 'Number' && (
                  <p className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] text-emerald-800">
                    Respondents pick a value from 0 to 100 (%) using a slider.
                  </p>
                )}

                {draft.response_type === 'Text' && (
                  <p className="rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-[11px] text-sky-800">
                    Respondents type a free-text answer. No options needed.
                  </p>
                )}

                {(draft.response_type === 'Scale 1-4' || draft.response_type === 'Number') && (
                  <label className="flex items-center gap-2 text-[11px] text-foreground">
                    <input
                      type="checkbox"
                      checked={draft.includeDontKnow}
                      onChange={(e) => setDraft({ ...draft, includeDontKnow: e.target.checked })}
                      className="accent-[var(--accent)]"
                    />
                    Include “Don’t know” option
                  </label>
                )}

                <label className="flex items-center gap-2 text-[11px] text-foreground">
                  <input
                    type="checkbox"
                    checked={draft.mandatory}
                    onChange={(e) => setDraft({ ...draft, mandatory: e.target.checked })}
                    className="accent-[var(--accent)]"
                  />
                  Required question
                </label>
              </div>

              <div className="border-t border-border bg-secondary/40 p-5 md:border-l md:border-t-0">
                <div className="mb-2 text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
                  Live preview
                </div>
                <div className="rounded-xl border border-border bg-card p-4">
                  <QuestionCard
                    questionNumber={1}
                    totalQuestions={1}
                    question={draft.question || 'Your question will appear here'}
                    responseType={draft.response_type}
                    choices={previewChoices}
                    evidence={draft.evidence || undefined}
                    mandatory={draft.mandatory}
                    value={previewValue}
                    onChange={setPreviewValue}
                    sectionName={draft.section}
                    dimensionName={draft.dimension}
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-shrink-0 items-center justify-end gap-2 border-t border-border bg-secondary/50 px-5 py-3">
              {draftError && <p className="mr-auto text-[11px] text-red-600">{draftError}</p>}
              <button
                type="button"
                onClick={() => setDraft(null)}
                disabled={busy}
                className="rounded-md border border-border px-3 py-1.5 text-xs text-primary hover:bg-secondary"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={saveDraft}
                disabled={busy || !draft.question.trim() || !draft.dimension}
                className="brand-button rounded-md px-4 py-1.5 text-xs font-medium disabled:opacity-50"
              >
                {busy ? 'Saving…' : draft.id ? 'Save changes' : 'Add question'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
