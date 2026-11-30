interface DimensionProgress {
  id: number;
  name: string;
  questionCount: number;
  completed: number;
  reviewQuestionCount: number;
  reviewAnsweredCount: number;
  mandatoryMissingCount: number;
  reviewMandatoryMissingCount: number;
  firstQuestionIndex: number;
  questions: {
    id: string;
    text: string;
    index: number;
    answered: boolean;
    mandatory: boolean;
    markedForReview: boolean;
  }[];
}

interface SectionProgress {
  id: number;
  name: string;
  dimensions: DimensionProgress[];
  questionCount: number;
  completed: number;
  reviewQuestionCount: number;
  reviewAnsweredCount: number;
  mandatoryMissingCount: number;
  reviewMandatoryMissingCount: number;
  firstQuestionIndex: number;
}

interface DimensionNavProps {
  sections: SectionProgress[];
  currentSection: number;
  currentDimension: number;
  currentQuestionIndex: number;
  disabled?: boolean;
  showRequiredValidation: boolean;
  onJumpToQuestion: (index: number) => void;
}

export default function DimensionNav({
  sections,
  currentSection,
  currentDimension,
  currentQuestionIndex,
  disabled = false,
  showRequiredValidation,
  onJumpToQuestion,
}: DimensionNavProps) {
  return (
    <nav className="space-y-1 text-xs">
      <h3 className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground mb-2 px-3 mt-4">
        Sections
      </h3>
      {sections.map((section) => {
        const sectionReadyCount = section.completed - section.reviewAnsweredCount;
        const sectionReviewProgress =
          section.reviewQuestionCount - section.reviewMandatoryMissingCount;
        const isSectionActive = section.id === currentSection;
        const showDimensions = isSectionActive && section.dimensions.length > 0;
        const sectionParts = section.name.match(/^([A-Z])\.\s*(.*)$/);
        const sectionBadge = sectionParts?.[1] ?? String(section.id);
        const sectionTitle = sectionParts?.[2] ?? section.name;

        return (
          <div key={section.id} className="px-1">
            <div
              className={`
                p-1 rounded-lg transition-all
                ${isSectionActive ? 'bg-card ring-1 ring-accent/40 shadow-sm' : 'hover:bg-card/70'}
              `}
            >
              <button
                type="button"
                disabled={disabled}
                onClick={() => onJumpToQuestion(section.firstQuestionIndex)}
                className="w-full text-left px-2 py-1.5 rounded-md disabled:cursor-wait"
                aria-current={isSectionActive ? 'location' : undefined}
              >
                <div className="flex items-center gap-2">
                  <div
                    className={`
                      w-5 h-5 rounded-full flex items-center justify-center text-[10px] flex-shrink-0
                      ${isSectionActive ? 'bg-primary text-accent' : 'bg-accent/15 text-primary/70'}
                    `}
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    {sectionBadge}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div
                      className={`text-[11px] leading-snug truncate ${
                        isSectionActive ? 'text-primary font-medium' : 'text-muted-foreground'
                      }`}
                    >
                      {sectionTitle}
                    </div>
                    <div className="flex items-center gap-2 mt-1">
                      <div className="flex-1 h-1 bg-muted rounded-full overflow-hidden">
                        <div className="flex h-full w-full">
                          <div
                            className="h-full bg-emerald-500 transition-all duration-500"
                            style={{
                              width: `${
                                section.questionCount > 0
                                  ? (sectionReadyCount / section.questionCount) * 100
                                  : 0
                              }%`,
                            }}
                          />
                          <div
                            className="h-full bg-amber-500 transition-all duration-500"
                            style={{
                              width: `${
                                section.questionCount > 0
                                  ? (sectionReviewProgress / section.questionCount) * 100
                                  : 0
                              }%`,
                            }}
                          />
                          <div
                            className="h-full bg-red-500 transition-all duration-500"
                            style={{
                              width: `${
                                section.questionCount > 0
                                  ? (section.mandatoryMissingCount / section.questionCount) * 100
                                  : 0
                              }%`,
                            }}
                          />
                        </div>
                      </div>
                      <span className="text-[10px] text-muted-foreground flex-shrink-0 tabular-nums">
                        {section.completed}/{section.questionCount}
                      </span>
                    </div>
                  </div>
                </div>
              </button>

              {/* Sub-categories only while this section is active */}
              {showDimensions && (
                <div className="ml-7 mt-2 space-y-0.5 border-l border-accent/30 pl-2">
                  {section.dimensions.map((dim) => {
                    const isDimActive = dim.id === currentDimension;
                    const dimReadyCount = dim.completed - dim.reviewAnsweredCount;
                    const dimReviewProgress =
                      dim.reviewQuestionCount - dim.reviewMandatoryMissingCount;
                    return (
                      <div key={dim.id} className="space-y-0.5">
                        <button
                          type="button"
                          disabled={disabled}
                          onClick={() => onJumpToQuestion(dim.firstQuestionIndex)}
                          className={`
                            w-full px-2 py-1 rounded text-left text-[10px] transition-colors disabled:cursor-wait
                            ${isDimActive ? 'bg-accent/20 text-primary font-medium' : 'text-muted-foreground hover:bg-secondary hover:text-foreground'}
                          `}
                          aria-current={isDimActive ? 'location' : undefined}
                        >
                          <span className="flex justify-between gap-2">
                            <span className="truncate">{dim.name}</span>
                            <span className="flex flex-shrink-0 items-center gap-1.5 tabular-nums">
                              {dim.reviewQuestionCount > 0 && (
                                <span className="text-amber-700">{dim.reviewQuestionCount} review</span>
                              )}
                              {dim.completed}/{dim.questionCount}
                            </span>
                          </span>
                        </button>
                        <div className="ml-2 mr-2 flex h-1 overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full bg-emerald-500"
                            style={{
                              width: `${
                                dim.questionCount > 0
                                  ? (dimReadyCount / dim.questionCount) * 100
                                  : 0
                              }%`,
                            }}
                          />
                          <div
                            className="h-full bg-amber-500"
                            style={{
                              width: `${
                                dim.questionCount > 0
                                  ? (dimReviewProgress / dim.questionCount) * 100
                                  : 0
                              }%`,
                            }}
                          />
                          <div
                            className="h-full bg-red-500"
                            style={{
                              width: `${
                                dim.questionCount > 0
                                  ? (dim.mandatoryMissingCount / dim.questionCount) * 100
                                  : 0
                              }%`,
                            }}
                          />
                        </div>
                        {isDimActive && (
                          <div className="ml-1 space-y-0.5 border-l border-border pl-1.5">
                            {dim.questions.map((question) => {
                              const isQuestionActive = question.index === currentQuestionIndex;
                              const missingMandatory =
                                showRequiredValidation &&
                                question.mandatory &&
                                !question.answered;
                              const statusClass = missingMandatory
                                ? 'bg-red-50 text-red-700'
                                : question.markedForReview
                                  ? 'bg-amber-50 text-amber-800'
                                  : question.answered
                                    ? 'bg-emerald-50 text-emerald-800'
                                    : 'bg-card/70 text-muted-foreground';
                              const statusHoverClass = missingMandatory
                                ? 'hover:bg-red-100'
                                : question.markedForReview
                                  ? 'hover:bg-amber-100'
                                  : question.answered
                                    ? 'hover:bg-emerald-100'
                                    : 'hover:bg-card';
                              const statusLabel =
                                question.mandatory && !question.answered
                                  ? 'Not answered (required)'
                                  : question.markedForReview
                                    ? 'Marked for review'
                                    : question.answered
                                      ? 'Answered'
                                      : 'Not answered (optional)';
                              return (
                                <button
                                  key={question.id}
                                  type="button"
                                  disabled={disabled}
                                  onClick={() => onJumpToQuestion(question.index)}
                                  title={`${question.id}: ${question.text}`}
                                  aria-label={`${question.id}: ${question.text} — ${statusLabel}`}
                                  aria-current={isQuestionActive ? 'step' : undefined}
                                  className={`
                                    flex w-full items-start gap-1.5 rounded px-1.5 py-1 text-left text-[10px] leading-snug
                                    ${statusHoverClass} disabled:cursor-wait
                                    ${statusClass}
                                    ${isQuestionActive ? 'ring-1 ring-accent font-medium' : ''}
                                  `}
                                >
                                  <span className="flex-shrink-0 tabular-nums">{question.id}</span>
                                  <span className="line-clamp-2">{question.text}</span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </nav>
  );
}
