import { useRef, useState, type MouseEvent } from 'react';

type AuthMode = 'login' | 'signup';

interface RespondentFormProps {
  authMode: AuthMode;
  onAuthModeChange: (value: AuthMode) => void;
  employeeId: string;
  email: string;
  password: string;
  onEmployeeIdChange: (value: string) => void;
  onEmailChange: (value: string) => void;
  onPasswordChange: (value: string) => void;
  onSubmit: () => void;
  loading?: boolean;
  error?: string | null;
  sectionCount?: number;
  questionCount?: number;
}

const inputClass =
  'w-full px-3 py-2 bg-input-background border border-border rounded-md text-xs text-foreground placeholder:text-muted-foreground/70 focus:outline-none focus:ring-2 focus:ring-accent/60 focus:border-accent transition-all disabled:opacity-60';

function AuthFace({
  mode,
  active,
  props,
}: {
  mode: AuthMode;
  active: boolean;
  props: RespondentFormProps;
}) {
  const {
    employeeId,
    email,
    password,
    onEmployeeIdChange,
    onEmailChange,
    onPasswordChange,
    onSubmit,
    onAuthModeChange,
    loading = false,
    error = null,
  } = props;
  const isSignup = mode === 'signup';
  const fieldsDisabled = !active || loading;
  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const canSubmit =
    active && employeeId.trim().length > 0 && emailValid && password.length >= 8 && !loading;

  return (
    <form
      className={`auth-face ${isSignup ? 'auth-face--back' : ''}`}
      aria-hidden={!active}
      onSubmit={(e) => {
        e.preventDefault();
        if (canSubmit) onSubmit();
      }}
    >
      <div className="mb-4">
        <h2 className="text-lg leading-tight" style={{ fontFamily: 'var(--font-display)' }}>
          {isSignup ? 'Create your account' : 'Welcome back'}
        </h2>
        <p className="text-[11px] text-muted-foreground mt-0.5">
          {isSignup
            ? 'Set a password so you can pause and resume anytime.'
            : 'Sign in to continue where you left off.'}
        </p>
      </div>

      <div className="space-y-3">
        <div>
          <label
            htmlFor={`${mode}-employeeId`}
            className="block mb-1 text-[11px] font-medium text-foreground"
          >
            Employee ID
          </label>
          <input
            id={`${mode}-employeeId`}
            type="text"
            inputMode="numeric"
            autoComplete="username"
            value={employeeId}
            onChange={(e) => onEmployeeIdChange(e.target.value)}
            className={inputClass}
            placeholder="e.g., 1234"
            disabled={fieldsDisabled}
          />
        </div>

        <div>
          <label
            htmlFor={`${mode}-email`}
            className="block mb-1 text-[11px] font-medium text-foreground"
          >
            Email
          </label>
          <input
            id={`${mode}-email`}
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => onEmailChange(e.target.value)}
            className={inputClass}
            placeholder="e.g., 1234@hexaware.com"
            disabled={fieldsDisabled}
          />
        </div>

        <div>
          <label
            htmlFor={`${mode}-password`}
            className="block mb-1 text-[11px] font-medium text-foreground"
          >
            Password
          </label>
          <input
            id={`${mode}-password`}
            type="password"
            autoComplete={isSignup ? 'new-password' : 'current-password'}
            value={password}
            onChange={(e) => onPasswordChange(e.target.value)}
            className={inputClass}
            placeholder={isSignup ? 'At least 8 characters' : 'Your password'}
            disabled={fieldsDisabled}
          />
        </div>

        {active && error && (
          <p className="text-[11px] leading-tight text-red-600">{error}</p>
        )}

        <button
          type="submit"
          disabled={!canSubmit}
          className="auth-submit w-full px-3 py-2 text-xs font-medium rounded-md bg-primary text-primary-foreground disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {loading
            ? 'Please wait…'
            : isSignup
              ? 'Create account & begin'
              : 'Sign in & continue'}
        </button>
      </div>

      <p className="mt-4 text-center text-[11px] text-muted-foreground">
        {isSignup ? 'Already have an account?' : 'New to the assessment?'}{' '}
        <button
          type="button"
          disabled={!active}
          onClick={() => onAuthModeChange(isSignup ? 'login' : 'signup')}
          className="text-accent font-medium hover:underline disabled:pointer-events-none"
        >
          {isSignup ? 'Sign in' : 'Create an account'}
        </button>
      </p>
    </form>
  );
}

export default function RespondentForm(props: RespondentFormProps) {
  const { authMode, onAuthModeChange, sectionCount, questionCount } = props;
  const tiltRef = useRef<HTMLDivElement | null>(null);
  const [tilt, setTilt] = useState({ x: 0, y: 0 });

  const handleMouseMove = (e: MouseEvent<HTMLDivElement>) => {
    const el = tiltRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width - 0.5;
    const py = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({ x: -py * 6, y: px * 6 });
  };

  const stats = [
    { value: sectionCount ? String(sectionCount) : '11', label: 'Sections' },
    { value: questionCount ? String(questionCount) : '70+', label: 'Questions' },
    { value: '20–30', label: 'Minutes' },
  ];

  return (
    <div className="auth-page h-full w-full grid md:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] overflow-hidden">
      {/* Brand panel */}
      <aside className="auth-brand relative hidden md:flex flex-col justify-between overflow-hidden p-8 lg:p-10 text-primary-foreground">
        <div className="relative z-10">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-2.5 py-1 text-[10px] uppercase tracking-[0.18em] text-accent">
            Hexaware · Quality Engineering
          </div>
          <h1
            className="mt-5 text-3xl lg:text-4xl leading-[1.1]"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            QE Assessment
            <span className="block text-accent">Pre-Read Questionnaire</span>
          </h1>
          <p className="mt-3 max-w-sm text-xs leading-relaxed text-white/70">
            A short pre-read for application leads covering test process, automation,
            environments, data and the levers that will improve quality.
          </p>
        </div>

        <div className="auth-scene relative z-10 mx-auto my-6" aria-hidden="true">
          <div className="auth-cube">
            {['A', 'B', 'C', 'D', 'E', 'F'].map((letter, i) => (
              <div key={letter} className={`auth-cube__face auth-cube__face--${i}`}>
                {letter}
              </div>
            ))}
          </div>
          <div className="auth-ring auth-ring--1" />
          <div className="auth-ring auth-ring--2" />
        </div>

        <div className="relative z-10">
          <div className="grid grid-cols-3 gap-2">
            {stats.map((s) => (
              <div key={s.label} className="rounded-lg border border-white/10 bg-white/5 px-3 py-2.5">
                <div className="text-xl text-accent" style={{ fontFamily: 'var(--font-display)' }}>
                  {s.value}
                </div>
                <div className="text-[10px] uppercase tracking-wider text-white/60">{s.label}</div>
              </div>
            ))}
          </div>
          <ul className="mt-4 space-y-1.5 text-[11px] text-white/70">
            <li className="flex items-center gap-2">
              <span className="h-1.5 w-1.5 rounded-full bg-accent" />
              Answers autosave — leave anytime and resume later
            </li>
            <li className="flex items-center gap-2">
              <span className="h-1.5 w-1.5 rounded-full bg-accent" />
              One section per page, with a review step before submitting
            </li>
          </ul>
        </div>

        <div className="auth-glow auth-glow--1" aria-hidden="true" />
        <div className="auth-glow auth-glow--2" aria-hidden="true" />
      </aside>

      {/* Form panel */}
      <main className="auth-form-panel relative min-h-0 overflow-y-auto scrollbar-invisible flex items-center justify-center px-4 py-6">
        <div className="w-full max-w-sm">
          <div className="md:hidden mb-5 text-center">
            <h1 className="text-2xl" style={{ fontFamily: 'var(--font-display)' }}>
              QE Assessment
            </h1>
            <p className="text-xs text-muted-foreground">Pre-Read Questionnaire</p>
          </div>

          <div
            className="auth-toggle relative mb-4 grid grid-cols-2 rounded-full bg-secondary p-1 text-xs"
            role="tablist"
          >
            <span
              className="auth-toggle__pill absolute inset-y-1 left-1 w-[calc(50%-0.25rem)] rounded-full bg-card shadow-sm"
              style={{ transform: authMode === 'signup' ? 'translateX(100%)' : 'translateX(0)' }}
            />
            {(['login', 'signup'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                role="tab"
                aria-selected={authMode === mode}
                onClick={() => onAuthModeChange(mode)}
                className={`relative z-10 py-1.5 rounded-full transition-colors ${
                  authMode === mode ? 'text-foreground font-medium' : 'text-muted-foreground'
                }`}
              >
                {mode === 'login' ? 'Sign in' : 'Create account'}
              </button>
            ))}
          </div>

          <div
            ref={tiltRef}
            className="auth-stage"
            onMouseMove={handleMouseMove}
            onMouseLeave={() => setTilt({ x: 0, y: 0 })}
          >
            <div
              className="auth-tilt"
              style={{ transform: `rotateX(${tilt.x}deg) rotateY(${tilt.y}deg)` }}
            >
              <div className={`auth-card ${authMode === 'signup' ? 'is-flipped' : ''}`}>
                <AuthFace mode="login" active={authMode === 'login'} props={props} />
                <AuthFace mode="signup" active={authMode === 'signup'} props={props} />
              </div>
            </div>
          </div>

          <p className="mt-4 text-center text-[10px] text-muted-foreground">
            Your responses are saved securely and only visible to the assessment team.
          </p>
        </div>
      </main>
    </div>
  );
}
