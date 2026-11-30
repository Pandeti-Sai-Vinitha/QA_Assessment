interface ProgressBarProps {
  answered: number;
  review: number;
  reviewAnswered: number;
  mandatoryMissing: number;
  reviewMandatoryMissing: number;
  showRequiredValidation: boolean;
  total: number;
}

export default function ProgressBar({
  answered,
  review,
  reviewAnswered,
  mandatoryMissing,
  reviewMandatoryMissing,
  showRequiredValidation,
  total,
}: ProgressBarProps) {
  const ready = Math.max(0, answered - reviewAnswered);
  const reviewProgress = Math.max(0, review - reviewMandatoryMissing);
  const optionalUnanswered = Math.max(
    0,
    total - ready - reviewProgress - mandatoryMissing
  );
  const getWidth = (count: number) => (total > 0 ? `${(count / total) * 100}%` : '0%');
  const percent = total > 0 ? Math.round((answered / total) * 100) : 0;

  return (
    <div className="w-full">
      <div className="flex justify-between items-end mb-2">
        <div>
          <div className="text-[10px] uppercase tracking-wider text-muted-foreground">Survey progress</div>
          <div className="text-[12px] text-foreground mt-0.5">
            {answered} of {total} answered
          </div>
        </div>
        <span className="text-2xl leading-none text-accent" style={{ fontFamily: 'var(--font-display)' }}>
          {percent}%
        </span>
      </div>
      <div
        className="flex h-1.5 bg-secondary rounded-full overflow-hidden"
        role="img"
        aria-label={
          showRequiredValidation
            ? `Survey progress: ${ready} answered, ${reviewProgress} marked for review, ${mandatoryMissing} mandatory unanswered, ${optionalUnanswered} optional unanswered`
            : `Survey progress: ${ready} answered, ${reviewProgress} marked for review, ${optionalUnanswered} unanswered`
        }
      >
        <div
          className="h-full bg-emerald-500 transition-all duration-700 ease-out"
          style={{ width: getWidth(ready) }}
        />
        <div
          className="h-full bg-amber-500 transition-all duration-700 ease-out"
          style={{ width: getWidth(reviewProgress) }}
        />
        <div
          className="h-full bg-red-500 transition-all duration-700 ease-out"
          style={{ width: getWidth(mandatoryMissing) }}
        />
      </div>
      <div className="mt-2 flex flex-wrap gap-x-2.5 gap-y-1 text-[9px] text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
          Answered {ready}
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
          Review {reviewProgress}
        </span>
        {showRequiredValidation && (
          <span className="inline-flex items-center gap-1 text-red-600">
            <span className="h-1.5 w-1.5 rounded-full bg-red-500" />
            Required missing {mandatoryMissing}
          </span>
        )}
        <span className="inline-flex items-center gap-1">
          <span className="h-1.5 w-1.5 rounded-full bg-secondary-foreground/30" />
          {showRequiredValidation ? 'Optional unanswered' : 'Unanswered'} {optionalUnanswered}
        </span>
      </div>
    </div>
  );
}
