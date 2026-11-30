import { useState, useEffect, useRef, useCallback } from 'react';
import {
  fetchQuestionsCSV,
  groupQuestionsBySection,
  flattenQuestions,
  type Question,
  type SectionGroup,
} from './csvUtils';
import SurveyHeader from './components/SurveyHeader';
import RespondentForm from './components/RespondentForm';
import QuestionCard from './components/QuestionCard';
import DimensionNav from './components/DimensionNav';
import ProgressBar from './components/ProgressBar';
import AdminDashboard from './components/AdminDashboard';
import SubmitReviewModal from './components/SubmitReviewModal';

const API = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');

export default function App() {
  const [step, setStep] = useState<'info' | 'survey' | 'complete' | 'already-done' | 'admin'>('info');
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const [employeeId, setEmployeeId] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [submissionId, setSubmissionId] = useState<string | null>(null);
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [sections, setSections] = useState<SectionGroup[]>([]);
  const [allQuestions, setAllQuestions] = useState<Question[]>([]);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [starting, setStarting] = useState(false);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [resumed, setResumed] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [showRequiredValidation, setShowRequiredValidation] = useState(false);
  const [markedForReview, setMarkedForReview] = useState<Set<string>>(() => new Set());
  const [attemptedSections, setAttemptedSections] = useState<Set<number>>(() => new Set());
  const [scrollTargetId, setScrollTargetId] = useState<string | null>(null);

  const questionScrollRef = useRef<HTMLDivElement | null>(null);
  const answersRef = useRef(answers);
  const submissionIdRef = useRef(submissionId);
  const authTokenRef = useRef(authToken);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);

  useEffect(() => {
    submissionIdRef.current = submissionId;
  }, [submissionId]);

  useEffect(() => {
    authTokenRef.current = authToken;
  }, [authToken]);

  useEffect(() => {
    fetchQuestionsCSV().then((rows) => {
      const grouped = groupQuestionsBySection(rows);
      setSections(grouped);
      setAllQuestions(flattenQuestions(grouped));
    });
  }, []);

  const persistProgress = useCallback(
    async (
      mode: 'save' | 'complete',
      nextAnswers: Record<string, string>,
      lastQuestionId: string
    ) => {
      const sid = submissionIdRef.current;
      if (!sid) return;
      const token = authTokenRef.current;
      if (!token) throw new Error('Sign in again to save your progress');

      const endpoint = mode === 'complete' ? '/session/complete' : '/session/save';
      if (mode === 'save') setSaveStatus('saving');

      const res = await fetch(`${API}${endpoint}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          submission_id: sid,
          answers: nextAnswers,
          last_question_id: lastQuestionId,
        }),
      });
      if (!res.ok) {
        const detail = await res.text();
        throw new Error(detail || 'Save failed');
      }
      if (mode === 'save') setSaveStatus('saved');
      return res.json();
    },
    []
  );

  const scheduleAutosave = useCallback(
    (nextAnswers: Record<string, string>, lastQuestionId: string) => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(() => {
        persistProgress('save', nextAnswers, lastQuestionId).catch(() => {
          setSaveStatus('error');
        });
      }, 500);
    },
    [persistProgress]
  );

  const findResumeIndex = (questions: Question[], restored: Record<string, string>, lastId: string) => {
    if (lastId) {
      const idx = questions.findIndex((q) => q.id === lastId);
      if (idx >= 0) return idx;
    }
    const firstUnanswered = questions.findIndex((q) => {
      const v = restored[q.id];
      return !(typeof v === 'string' && v.trim().length > 0);
    });
    return firstUnanswered >= 0 ? firstUnanswered : Math.max(0, questions.length - 1);
  };

  const handleStartSurvey = async () => {
    if (
      !employeeId.trim() ||
      !email.trim() ||
      (!authTokenRef.current && password.length < 8) ||
      allQuestions.length === 0
    ) return;

    setStarting(true);
    setSubmitError(null);

    try {
      let token = authTokenRef.current;
      if (!token) {
        const authRes = await fetch(`${API}/auth/${authMode}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            employee_id: employeeId.trim(),
            email: email.trim(),
            password,
          }),
        });
        if (!authRes.ok) {
          const detail = await authRes.json().catch(() => null);
          throw new Error(detail?.detail || 'Sign in failed');
        }
        const authData = await authRes.json();
        token = authData.access_token;
        if (typeof token !== 'string' || !token) {
          throw new Error('Sign in response did not include a session token');
        }
        setAuthToken(token);
        authTokenRef.current = token;

        const role = (authData.user?.role || 'user').toLowerCase();
        if (role === 'admin') {
          setEmployeeId(authData.user?.employee_id || employeeId.trim());
          setEmail(authData.user?.email || email.trim());
          setPassword('');
          setStep('admin');
          return;
        }
      }

      const res = await fetch(`${API}/session/start`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const detail = await res.json().catch(() => null);
        throw new Error(detail?.detail || 'Failed to start survey');
      }
      const data = await res.json();
      setEmployeeId(data.employee_id);
      setEmail(data.email);
      setPassword('');
      setMarkedForReview(new Set());
      setAttemptedSections(new Set());
      setShowRequiredValidation(false);

      if (data.status === 'completed') {
        setSubmissionId(String(data.submission_id));
        setAnswers(data.answers || {});
        setStep('already-done');
        return;
      }

      const restored: Record<string, string> = data.answers || {};
      setSubmissionId(String(data.submission_id));
      setAnswers(restored);
      setResumed(!!data.resumed);
      const resumeIndex = findResumeIndex(allQuestions, restored, data.last_question_id || '');
      setCurrentQuestionIndex(resumeIndex);
      setScrollTargetId(allQuestions[resumeIndex]?.id ?? null);
      setSaveStatus('idle');
      setStep('survey');
    } catch (e) {
      setSubmitError(e instanceof Error ? e.message : 'Failed to start session');
    } finally {
      setStarting(false);
    }
  };

  const handleSignOut = async () => {
    const token = authTokenRef.current;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    if (token && step === 'survey' && currentQuestion) {
      try {
        await persistProgress('save', answers, currentQuestion.id);
      } catch (e) {
        setSubmitError(
          e instanceof Error ? e.message : 'Could not save your progress before signing out'
        );
        return;
      }
    }
    if (token) {
      try {
        const res = await fetch(`${API}/auth/logout`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) {
          throw new Error('Could not sign out. Please try again.');
        }
      } catch (e) {
        setSubmitError(e instanceof Error ? e.message : 'Could not sign out');
        return;
      }
    }

    setAuthToken(null);
    authTokenRef.current = null;
    setSubmissionId(null);
    setAnswers({});
    answersRef.current = {};
    setMarkedForReview(new Set());
    setAttemptedSections(new Set());
    setShowRequiredValidation(false);
    setPassword('');
    setSubmitError(null);
    setSaveStatus('idle');
    setResumed(false);
    setStep('info');
  };

  const totalQuestions = allQuestions.length;
  const currentQuestion = allQuestions[currentQuestionIndex];
  const currentSectionId = currentQuestion?.sectionId ?? 1;
  const currentDimensionId = currentQuestion?.dimensionId ?? 1;

  const isAnswered = (q: Question | undefined) => {
    if (!q) return false;
    const v = answers[q.id];
    return typeof v === 'string' && v.trim().length > 0;
  };

  const sectionsWithProgress = sections.map((section) => {
    const dims = section.dimensions.map((dim) => {
      const dimQuestions = allQuestions.filter((q) => q.dimensionId === dim.id);
      const completed = dimQuestions.filter((q) => {
        const v = answers[q.id];
        return typeof v === 'string' && v.trim().length > 0;
      }).length;
      const reviewQuestionCount = dimQuestions.filter((q) =>
        markedForReview.has(q.id)
      ).length;
      const reviewAnsweredCount = dimQuestions.filter(
        (q) => markedForReview.has(q.id) && isAnswered(q)
      ).length;
      const mandatoryMissingCount = showRequiredValidation
        ? dimQuestions.filter((q) => q.mandatory && !isAnswered(q)).length
        : 0;
      const reviewMandatoryMissingCount = showRequiredValidation
        ? dimQuestions.filter(
            (q) => q.mandatory && !isAnswered(q) && markedForReview.has(q.id)
          ).length
        : 0;
      return {
        id: dim.id,
        name: dim.name,
        questionCount: dimQuestions.length,
        completed,
        reviewQuestionCount,
        reviewAnsweredCount,
        mandatoryMissingCount,
        reviewMandatoryMissingCount,
        firstQuestionIndex: allQuestions.findIndex((q) => q.dimensionId === dim.id),
        questions: dimQuestions.map((q) => ({
          id: q.id,
          text: q.text,
          index: allQuestions.findIndex((question) => question.id === q.id),
          answered: isAnswered(q),
          mandatory: q.mandatory,
          markedForReview: markedForReview.has(q.id),
        })),
      };
    });
    const questionCount = dims.reduce((s, d) => s + d.questionCount, 0);
    const completed = dims.reduce((s, d) => s + d.completed, 0);
    const reviewQuestionCount = dims.reduce((s, d) => s + d.reviewQuestionCount, 0);
    const reviewAnsweredCount = dims.reduce((s, d) => s + d.reviewAnsweredCount, 0);
    const mandatoryMissingCount = dims.reduce((s, d) => s + d.mandatoryMissingCount, 0);
    const reviewMandatoryMissingCount = dims.reduce(
      (s, d) => s + d.reviewMandatoryMissingCount,
      0
    );
    return {
      id: section.id,
      name: section.name,
      dimensions: dims,
      questionCount,
      completed,
      reviewQuestionCount,
      reviewAnsweredCount,
      mandatoryMissingCount,
      reviewMandatoryMissingCount,
      firstQuestionIndex: allQuestions.findIndex((q) => q.sectionId === section.id),
    };
  });

  const questionIndexById: Record<string, number> = {};
  allQuestions.forEach((q, index) => {
    questionIndexById[q.id] = index;
  });

  const sectionPosition = sections.findIndex((s) => s.id === currentSectionId);
  const currentSectionGroup = sections[sectionPosition];
  const isLastSection = sectionPosition === sections.length - 1;
  const currentSectionQuestions = allQuestions.filter((q) => q.sectionId === currentSectionId);
  const sectionAnsweredCount = currentSectionQuestions.filter((q) => isAnswered(q)).length;
  const sectionValidationOn =
    showRequiredValidation || attemptedSections.has(currentSectionId);
  const sectionMissingRequired = currentSectionQuestions.filter(
    (q) => q.mandatory && !isAnswered(q)
  );

  // Reset scroll when switching sections, then honour any pending scroll target
  useEffect(() => {
    if (questionScrollRef.current) questionScrollRef.current.scrollTop = 0;
  }, [currentSectionId]);

  useEffect(() => {
    if (!scrollTargetId) return;
    const el = document.getElementById(`q-${scrollTargetId}`);
    el?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    setScrollTargetId(null);
  }, [scrollTargetId, currentSectionId]);

  const handleAnswerChange = (questionId: string, value: string) => {
    const next = { ...answers, [questionId]: value };
    setAnswers(next);
    const index = questionIndexById[questionId];
    if (index !== undefined) setCurrentQuestionIndex(index);
    scheduleAutosave(next, questionId);
  };

  const toggleMarkedForReview = (questionId: string) => {
    setMarkedForReview((current) => {
      const updated = new Set(current);
      if (updated.has(questionId)) updated.delete(questionId);
      else updated.add(questionId);
      return updated;
    });
  };

  /** Move focus to a question; saves first when the move crosses into another section. */
  const goToQuestion = async (index: number) => {
    const target = allQuestions[index];
    if (!target || !currentQuestion) return;

    if (target.sectionId !== currentQuestion.sectionId) {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      setSubmitting(true);
      setSubmitError(null);
      try {
        await persistProgress('save', answers, currentQuestion.id);
      } catch (e) {
        setSubmitError(e instanceof Error ? e.message : 'Failed to save');
        setSaveStatus('error');
        return;
      } finally {
        setSubmitting(false);
      }
    }

    setCurrentQuestionIndex(index);
    setScrollTargetId(target.id);
  };

  const goToSection = (position: number) => {
    const section = sections[position];
    if (!section) return;
    const firstIndex = allQuestions.findIndex((q) => q.sectionId === section.id);
    if (firstIndex >= 0) goToQuestion(firstIndex);
  };

  const handlePreviousSection = () => {
    if (sectionPosition > 0) goToSection(sectionPosition - 1);
  };

  const handleNextSection = async () => {
    if (!currentQuestion) return;

    if (sectionMissingRequired.length > 0) {
      setAttemptedSections((current) => new Set(current).add(currentSectionId));
      const firstMissing = sectionMissingRequired[0];
      setCurrentQuestionIndex(questionIndexById[firstMissing.id]);
      setScrollTargetId(firstMissing.id);
      return;
    }

    if (!isLastSection) {
      goToSection(sectionPosition + 1);
      return;
    }

    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      await persistProgress('save', answers, currentQuestion.id);
      setShowRequiredValidation(true);
      setReviewOpen(true);
    } catch (e) {
      setSubmitError(e instanceof Error ? e.message : 'Failed to save');
      setSaveStatus('error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmSubmit = async () => {
    if (!currentQuestion) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      await persistProgress('complete', answers, currentQuestion.id);
      setReviewOpen(false);
      setStep('complete');
    } catch (e) {
      setSubmitError(e instanceof Error ? e.message : 'Failed to submit');
      setSaveStatus('error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleJumpFromReview = (index: number) => {
    setReviewOpen(false);
    setCurrentQuestionIndex(index);
    setScrollTargetId(allQuestions[index]?.id ?? null);
  };

  const answeredCount = allQuestions.filter((q) => isAnswered(q)).length;
  const reviewAnsweredCount = allQuestions.filter(
    (q) => markedForReview.has(q.id) && isAnswered(q)
  ).length;
  const mandatoryMissingCount = showRequiredValidation
    ? allQuestions.filter((q) => q.mandatory && !isAnswered(q)).length
    : 0;
  const reviewMandatoryMissingCount = showRequiredValidation
    ? allQuestions.filter(
        (q) => q.mandatory && !isAnswered(q) && markedForReview.has(q.id)
      ).length
    : 0;

  if (step === 'admin' && authToken) {
    return <AdminDashboard token={authToken} onSignOut={handleSignOut} />;
  }

  if (step === 'info') {
    return (
      <div className="h-dvh overflow-hidden bg-background">
        <RespondentForm
          authMode={authMode}
          onAuthModeChange={(mode) => {
            setAuthMode(mode);
            setSubmitError(null);
          }}
          employeeId={employeeId}
          email={email}
          password={password}
          onEmployeeIdChange={setEmployeeId}
          onEmailChange={setEmail}
          onPasswordChange={setPassword}
          onSubmit={handleStartSurvey}
          loading={starting}
          error={submitError}
          sectionCount={sections.length || undefined}
          questionCount={allQuestions.length || undefined}
        />
      </div>
    );
  }

  if (step === 'already-done' || step === 'complete') {
    const isComplete = step === 'complete';
    const details = [
      { label: 'Employee ID', value: employeeId },
      { label: 'Email', value: email },
      ...(isComplete
        ? [{ label: 'Questions answered', value: `${answeredCount} of ${totalQuestions}` }]
        : []),
      ...(submissionId ? [{ label: 'Submission ID', value: submissionId }] : []),
    ];
    return (
      <div className="h-screen overflow-hidden flex flex-col bg-background">
        <SurveyHeader compact onSignOut={handleSignOut} employeeId={employeeId} email={email} />
        <div className="brand-soft relative flex-1 min-h-0 overflow-y-auto scrollbar-invisible flex items-center justify-center px-4 py-8 text-foreground">
          <div className="auth-glow auth-glow--1" aria-hidden="true" />
          <div className="brand-card screen-enter relative z-10 max-w-xl w-full overflow-hidden px-8 py-8 text-center">
            <div className="brand-strip absolute inset-x-0 top-0 h-1" />
            <div
              className={`mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border ${
                isComplete
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-600 shadow-[0_0_30px_rgba(16,185,129,0.25)]'
                  : 'border-accent/40 bg-accent/10 text-accent'
              }`}
            >
              {isComplete ? (
                <svg className="h-8 w-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                </svg>
              ) : (
                <svg className="h-8 w-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
              )}
            </div>
            <div className="text-[10px] uppercase tracking-[0.2em] text-accent mb-2">
              {isComplete ? 'Submission received' : 'Already on record'}
            </div>
            <h2 className="text-3xl leading-tight mb-2 text-primary" style={{ fontFamily: 'var(--font-display)' }}>
              {isComplete ? 'Assessment complete' : 'Assessment already submitted'}
            </h2>
            <p className="text-sm text-muted-foreground mb-6 max-w-sm mx-auto">
              {isComplete
                ? 'Thank you. Your responses have been recorded and shared with the assessment team.'
                : 'This Employee ID and email already have a completed submission. Contact the assessment team if you need to update your responses.'}
            </p>
            <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border text-left">
              {details.map((d) => (
                <div key={d.label} className="bg-secondary/60 p-4">
                  <div className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">{d.label}</div>
                  <div className="text-sm text-primary break-all">{d.value}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen overflow-hidden flex flex-col bg-background">
      <SurveyHeader
        compact
        saveStatus={saveStatus}
        onSignOut={handleSignOut}
        employeeId={employeeId}
        email={email}
      />
      <div className="flex flex-1 min-h-0 overflow-hidden">
        <aside className="brand-sidebar w-72 flex-shrink-0 p-3 text-[11px] text-foreground overflow-y-auto scrollbar-invisible">
          <div className="glass-card mb-3 p-3">
            <div className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">Respondent</div>
            <div className="text-xs text-primary font-medium mb-0.5 truncate">ID {employeeId}</div>
            <div className="text-[10px] text-muted-foreground truncate">{email}</div>
            {resumed && (
              <div className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-accent/15 px-2 py-0.5 text-[10px] text-accent">
                <span className="h-1.5 w-1.5 rounded-full bg-accent" />
                Resumed previous progress
              </div>
            )}
          </div>

          <div className="glass-card mb-3 p-3">
            <ProgressBar
              answered={answeredCount}
              review={markedForReview.size}
              reviewAnswered={reviewAnsweredCount}
              mandatoryMissing={mandatoryMissingCount}
              reviewMandatoryMissing={reviewMandatoryMissingCount}
              showRequiredValidation={showRequiredValidation}
              total={totalQuestions}
            />
          </div>

          <DimensionNav
            sections={sectionsWithProgress}
            currentSection={currentSectionId}
            currentDimension={currentDimensionId}
            currentQuestionIndex={currentQuestionIndex}
            disabled={submitting}
            showRequiredValidation={showRequiredValidation}
            onJumpToQuestion={goToQuestion}
          />
        </aside>

        <main className="app-canvas flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
          {currentSectionGroup && (
            <>
              <div className="flex-shrink-0 px-4 md:px-6 pt-4">
                <div className="brand-card relative overflow-hidden px-4 py-3 flex items-center gap-4">
                  <div className="brand-strip absolute inset-x-0 top-0 h-[3px]" />
                  <div className="relative h-12 w-12 flex-shrink-0" aria-hidden="true">
                    <svg className="absolute inset-0 h-full w-full -rotate-90" viewBox="0 0 48 48">
                      <circle cx="24" cy="24" r="21" fill="none" stroke="var(--secondary)" strokeWidth="3" />
                      <circle
                        cx="24"
                        cy="24"
                        r="21"
                        fill="none"
                        stroke="var(--accent)"
                        strokeWidth="3"
                        strokeLinecap="round"
                        strokeDasharray={`${
                          currentSectionQuestions.length > 0
                            ? (sectionAnsweredCount / currentSectionQuestions.length) * 131.95
                            : 0
                        } 131.95`}
                        className="transition-all duration-500"
                      />
                    </svg>
                    <div
                      className="absolute inset-[6px] grid place-items-center rounded-full text-lg text-primary shadow-[inset_0_0_0_1px_rgba(212,165,116,0.35)]"
                      style={{
                        fontFamily: 'var(--font-display)',
                        background: 'radial-gradient(circle at 30% 25%, #ffffff, #f5ece0 75%)',
                      }}
                    >
                      {currentSectionGroup.name.match(/^([A-Z])\./)?.[1] ?? sectionPosition + 1}
                    </div>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
                      Section {sectionPosition + 1} of {sections.length}
                    </div>
                    <h2
                      className="text-lg leading-tight truncate"
                      style={{ fontFamily: 'var(--font-display)' }}
                    >
                      {currentSectionGroup.name.replace(/^[A-Z]\.\s*/, '')}
                    </h2>
                  </div>
                  <div className="flex-shrink-0 flex flex-col items-end gap-1 text-[11px] tabular-nums">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/30 bg-accent/10 px-2.5 py-1 text-primary">
                      <span className="h-1.5 w-1.5 rounded-full bg-accent" />
                      {sectionAnsweredCount} / {currentSectionQuestions.length} answered
                    </span>
                    {sectionValidationOn && sectionMissingRequired.length > 0 && (
                      <span className="text-red-600">
                        {sectionMissingRequired.length} required left
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div
                ref={questionScrollRef}
                className="flex-1 min-h-0 overflow-y-auto scrollbar-invisible px-4 md:px-6 py-4"
              >
                <div className="flex items-start gap-5">
                <div className="flex-1 min-w-0 space-y-6">
                  {currentSectionGroup.dimensions.map((dim) => (
                    <section key={dim.id} className="space-y-3">
                      <h3 className="flex items-center gap-2 text-[11px] uppercase tracking-[0.14em] text-primary">
                        <span className="h-1.5 w-1.5 rounded-full bg-accent" />
                        {dim.name}
                        <span className="h-px flex-1 bg-gradient-to-r from-accent/40 to-transparent" />
                      </h3>
                      {dim.questions.map((q) => {
                        const index = questionIndexById[q.id];
                        const answered = isAnswered(q);
                        const marked = markedForReview.has(q.id);
                        const missing = sectionValidationOn && q.mandatory && !answered;
                        const focused = index === currentQuestionIndex;
                        return (
                          <div
                            key={q.id}
                            id={`q-${q.id}`}
                            onFocusCapture={() => setCurrentQuestionIndex(index)}
                            className={`scroll-mt-2 rounded-xl border bg-card p-4 transition-all shadow-[0_1px_2px_rgba(30,37,56,0.04)] ${
                              missing
                                ? 'border-red-300 bg-red-50/40'
                                : marked
                                  ? 'border-amber-300'
                                  : focused
                                    ? 'border-accent/60 shadow-[0_12px_28px_-18px_rgba(30,37,56,0.35)]'
                                    : 'border-border hover:border-accent/40'
                            }`}
                          >
                            <QuestionCard
                              questionNumber={index + 1}
                              totalQuestions={totalQuestions}
                              question={q.text}
                              responseType={q.responseType}
                              choices={q.choices}
                              evidence={q.evidence}
                              mandatory={q.mandatory}
                              value={answers[q.id] ?? ''}
                              onChange={(value) => handleAnswerChange(q.id, value)}
                              sectionName={q.sectionName}
                              dimensionName={q.dimensionName}
                              hideMeta
                              headerAction={
                                <button
                                  type="button"
                                  onClick={() => toggleMarkedForReview(q.id)}
                                  className={`px-2 py-0.5 text-[10px] rounded border transition-colors ${
                                    marked
                                      ? 'border-amber-500 bg-amber-50 text-amber-800'
                                      : 'border-border text-muted-foreground hover:border-amber-400 hover:text-amber-800'
                                  }`}
                                >
                                  {marked ? 'Marked for review' : 'Mark for review'}
                                </button>
                              }
                            />
                            {missing && (
                              <p className="mt-2 text-[11px] text-red-600">
                                This question is required.
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </section>
                  ))}
                  {submitError && !reviewOpen && (
                    <p className="text-xs text-red-600">{submitError}</p>
                  )}
                </div>

                <aside className="hidden xl:block w-64 flex-shrink-0 sticky top-0 space-y-3">
                  <div className="brand-card p-4">
                    <div className="text-[10px] uppercase tracking-[0.16em] text-muted-foreground mb-2">
                      In this section
                    </div>
                    <ul className="space-y-2">
                      {currentSectionGroup.dimensions.map((dim) => {
                        const dimAnswered = dim.questions.filter((q) => isAnswered(q)).length;
                        const dimDone = dimAnswered === dim.questions.length;
                        return (
                          <li key={dim.id}>
                            <button
                              type="button"
                              onClick={() => setScrollTargetId(dim.questions[0]?.id ?? null)}
                              className="w-full text-left group"
                            >
                              <div className="flex items-center justify-between gap-2 text-[11px]">
                                <span className="truncate text-foreground group-hover:text-primary">
                                  {dim.name}
                                </span>
                                <span
                                  className={`flex-shrink-0 tabular-nums ${
                                    dimDone ? 'text-emerald-600' : 'text-muted-foreground'
                                  }`}
                                >
                                  {dimAnswered}/{dim.questions.length}
                                </span>
                              </div>
                              <div className="mt-1 h-1 rounded-full bg-secondary overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all duration-500 ${
                                    dimDone ? 'bg-emerald-500' : 'bg-accent'
                                  }`}
                                  style={{
                                    width: `${
                                      dim.questions.length > 0
                                        ? (dimAnswered / dim.questions.length) * 100
                                        : 0
                                    }%`,
                                  }}
                                />
                              </div>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>

                  <div className="rounded-xl border border-accent/30 bg-accent/10 p-4 text-[11px] text-primary">
                    <div className="font-medium mb-1">Autosave is on</div>
                    <p className="text-muted-foreground leading-relaxed">
                      Your answers are saved as you move between sections. You can sign out and resume
                      later from where you left off.
                    </p>
                  </div>
                </aside>
                </div>
              </div>

              <div className="flex-shrink-0 flex items-center justify-between gap-3 border-t border-border bg-card/80 backdrop-blur px-4 md:px-6 py-2.5">
                <button
                  onClick={handlePreviousSection}
                  disabled={sectionPosition <= 0 || submitting}
                  className="px-3 py-1.5 text-[11px] text-primary border border-border rounded-md hover:border-accent hover:bg-secondary disabled:opacity-40 disabled:cursor-not-allowed transition-all"
                >
                  ← Previous section
                </button>

                <div className="flex items-center gap-1.5">
                  {sectionsWithProgress.map((s, pos) => {
                    const done = s.questionCount > 0 && s.completed === s.questionCount;
                    const active = pos === sectionPosition;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => goToSection(pos)}
                        disabled={submitting}
                        title={s.name}
                        aria-label={s.name}
                        aria-current={active ? 'step' : undefined}
                        className={`h-1.5 rounded-full transition-all ${
                          active ? 'w-6 bg-primary' : done ? 'w-1.5 bg-emerald-500' : 'w-1.5 bg-accent/40 hover:bg-accent'
                        }`}
                      />
                    );
                  })}
                </div>

                <button
                  onClick={handleNextSection}
                  disabled={submitting}
                  className="brand-button px-4 py-1.5 text-[11px] font-medium rounded-md disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {submitting ? 'Saving…' : isLastSection ? 'Review & submit' : 'Next section →'}
                </button>
              </div>
            </>
          )}
        </main>
      </div>

      <SubmitReviewModal
        open={reviewOpen}
        questions={allQuestions}
        answers={answers}
        markedForReview={markedForReview}
        submitting={submitting}
        error={submitError}
        onClose={() => setReviewOpen(false)}
        onJumpTo={handleJumpFromReview}
        onConfirmSubmit={handleConfirmSubmit}
      />
    </div>
  );
}
