import type { Question } from '../csvUtils';

interface SubmitReviewModalProps {
  open: boolean;
  questions: Question[];
  answers: Record<string, string>;
  markedForReview: ReadonlySet<string>;
  submitting: boolean;
  error?: string | null;
  onClose: () => void;
  onJumpTo: (index: number) => void;
  onConfirmSubmit: () => void;
}

function isAnsweredValue(value: string | undefined) {
  return typeof value === 'string' && value.trim().length > 0;
}

export default function SubmitReviewModal({
  open,
  questions,
  answers,
  markedForReview,
  submitting,
  error,
  onClose,
  onJumpTo,
  onConfirmSubmit,
}: SubmitReviewModalProps) {
  if (!open) return null;

  const rows = questions.map((q, index) => {
    const answered = isAnsweredValue(answers[q.id]);
    const marked = markedForReview.has(q.id);
    const missingMandatory = q.mandatory && !answered;
    return { q, index, answered, marked, missingMandatory };
  });

  const answeredCount = rows.filter((r) => r.answered && !r.marked).length;
  const reviewCount = rows.filter((r) => r.marked).length;
  const unansweredCount = rows.length - answeredCount - reviewCount;
  const missingMandatoryCount = rows.filter((r) => r.missingMandatory).length;
  const canSubmit = missingMandatoryCount === 0 && !submitting;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-primary/30 backdrop-blur-sm"
        onClick={submitting ? undefined : onClose}
      />
      <div
        className="screen-enter relative w-full max-w-2xl max-h-[85vh] bg-card border border-border rounded-xl shadow-2xl flex flex-col overflow-hidden"
        role="dialog"
        aria-modal="true"
        aria-labelledby="submit-review-title"
      >
        <div className="brand-soft relative px-5 py-4 flex-shrink-0 border-b border-border">
          <div className="brand-strip absolute inset-x-0 top-0 h-1" />
          <div className="text-[10px] uppercase tracking-[0.18em] text-accent font-medium">Step 1 of 2</div>
          <h2
            id="submit-review-title"
            className="text-xl mt-0.5 text-primary"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Review before submit
          </h2>
          <p className="text-xs text-muted-foreground mt-1">
            Check what you answered, then confirm to finalize your submission.
          </p>
          <div className="mt-3 flex flex-wrap gap-2 text-[11px]">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-emerald-800">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              Answered: {answeredCount}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-amber-800">
              <span className="w-2 h-2 rounded-full bg-amber-500" />
              Marked for review: {reviewCount}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-muted-foreground">
              <span className="w-2 h-2 rounded-full bg-muted-foreground/40" />
              Unanswered: {unansweredCount}
            </span>
            {missingMandatoryCount > 0 && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-2.5 py-1 text-red-700">
                <span className="w-2.5 h-2.5 rounded-full bg-red-500" />
                Mandatory missing: {missingMandatoryCount}
              </span>
            )}
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto scrollbar-invisible px-3 py-2">
          <ul className="space-y-1.5">
            {rows.map(({ q, index, answered, marked, missingMandatory }) => {
              const preview = answers[q.id]?.trim() || '';
              return (
                <li key={q.id}>
                  <button
                    type="button"
                    onClick={() => onJumpTo(index)}
                    className={`
                      w-full text-left rounded-md border px-3 py-2 transition-colors
                      ${
                        missingMandatory
                          ? 'border-red-200 bg-red-50/80 hover:bg-red-50'
                          : marked
                            ? 'border-amber-200 bg-amber-50/80 hover:bg-amber-50'
                            : answered
                              ? 'border-emerald-200 bg-emerald-50/80 hover:bg-emerald-50'
                              : 'border-border bg-secondary/30 hover:bg-secondary/50'
                      }
                    `}
                  >
                    <div className="flex items-start gap-2">
                      <span
                        className={`
                          mt-0.5 flex-shrink-0 text-[10px] font-medium px-1.5 py-0.5 rounded
                          ${
                            missingMandatory
                              ? 'bg-red-500 text-white'
                              : marked
                                ? 'bg-amber-500 text-white'
                                : answered
                                  ? 'bg-emerald-500 text-white'
                                  : 'bg-muted text-muted-foreground'
                          }
                        `}
                      >
                        {q.id}
                      </span>
                      {marked && (
                        <span className="mt-0.5 flex-shrink-0 rounded bg-amber-500 px-1.5 py-0.5 text-[9px] font-medium text-white">
                          Review
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="text-xs text-foreground leading-snug line-clamp-2">
                          {q.text}
                        </div>
                        <div className="mt-1 text-[10px] text-muted-foreground flex flex-wrap gap-x-2 gap-y-0.5">
                          <span>{q.sectionName}</span>
                          <span>·</span>
                          <span>{q.dimensionName}</span>
                          {!q.mandatory && <span>· Optional</span>}
                        </div>
                        {answered ? (
                          <div
                            className={`mt-1 text-[11px] line-clamp-2 ${
                              marked ? 'text-amber-800' : 'text-emerald-800'
                            }`}
                          >
                            {preview}
                          </div>
                        ) : (
                          <div
                            className={`mt-1 text-[11px] ${
                              missingMandatory ? 'text-red-700' : 'text-amber-800'
                            }`}
                          >
                            {marked && <span className="font-medium">Marked for review · </span>}
                            {missingMandatory ? 'Not answered (required)' : 'Not answered (optional)'}
                          </div>
                        )}
                      </div>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="px-5 py-3 border-t border-border bg-secondary/50 flex-shrink-0 space-y-2">
          {error && <p className="text-xs text-red-600">{error}</p>}
          {missingMandatoryCount > 0 && (
            <p className="text-[11px] text-red-600">
              Complete all mandatory questions before submitting. Click a red item to jump to it.
            </p>
          )}
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-3 py-1.5 text-xs text-primary border border-border rounded-md hover:border-accent hover:bg-secondary disabled:opacity-50"
            >
              Back to questions
            </button>
            <button
              type="button"
              onClick={onConfirmSubmit}
              disabled={!canSubmit}
              className="brand-button px-4 py-1.5 text-xs font-medium rounded-md disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {submitting ? 'Submitting…' : 'Confirm & submit'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
