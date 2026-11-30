import type { ReactNode } from 'react';

interface SurveyHeaderProps {
  compact?: boolean;
  dense?: boolean;
  saveStatus?: 'idle' | 'saving' | 'saved' | 'error';
  onSignOut?: () => void;
  employeeId?: string;
  email?: string;
  subtitle?: string;
  actions?: ReactNode;
}

const saveStatusStyles: Record<string, { dot: string; text: string; label: string }> = {
  saving: { dot: 'bg-accent animate-pulse', text: 'text-muted-foreground', label: 'Saving…' },
  saved: { dot: 'bg-emerald-500', text: 'text-emerald-700', label: 'Progress saved' },
  error: { dot: 'bg-red-500', text: 'text-red-600', label: 'Save failed — retry on Next' },
};

export default function SurveyHeader({
  compact = false,
  dense = false,
  saveStatus = 'idle',
  onSignOut,
  employeeId,
  email,
  subtitle = 'Pre-Read Questionnaire',
  actions,
}: SurveyHeaderProps) {
  const status = saveStatusStyles[saveStatus];
  const initials = (employeeId || email || '?').slice(0, 2).toUpperCase();

  return (
    <header
      className={`brand-bar z-10 flex-shrink-0 text-foreground ${
        compact ? 'px-4 py-2.5' : dense ? 'px-4 py-2' : 'px-6 py-4'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <div className="flex items-center gap-3 min-w-0">
          <div className="brand-mark h-9 w-9 flex-shrink-0" aria-hidden="true">
            <span className="text-[13px] tracking-tight">QE</span>
          </div>
          <div className="flex items-baseline gap-2 min-w-0">
            <h1
              className={`tracking-tight whitespace-nowrap text-primary ${compact ? 'text-base' : dense ? 'text-lg' : 'text-xl'}`}
              style={{ fontFamily: 'var(--font-display)' }}
            >
              QE Assessment
            </h1>
            <span className="truncate text-xs text-accent font-medium">{subtitle}</span>
          </div>
        </div>

        <div className="ml-auto flex items-center justify-end gap-2.5">
          {status && (
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border border-border bg-secondary px-2.5 py-1 text-[11px] ${status.text}`}
              aria-live="polite"
            >
              <span className={`h-1.5 w-1.5 rounded-full ${status.dot}`} />
              {status.label}
            </span>
          )}
          {actions}
          {(employeeId || email) && (
            <div className="hidden sm:flex items-center gap-2 rounded-full border border-border bg-card py-0.5 pl-0.5 pr-3">
              <span
                className="flex h-6 w-6 items-center justify-center rounded-full bg-accent/20 text-[10px] font-semibold text-primary"
                aria-hidden="true"
              >
                {initials}
              </span>
              <span className="max-w-[12rem] truncate text-[11px] text-muted-foreground">
                {email || employeeId}
              </span>
            </div>
          )}
          {onSignOut && (
            <button
              onClick={onSignOut}
              className="rounded-full border border-border px-3 py-1 text-[11px] text-primary transition-colors hover:border-accent hover:bg-accent/10"
            >
              Sign out
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
