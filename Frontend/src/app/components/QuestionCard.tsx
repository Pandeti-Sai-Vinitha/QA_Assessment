import type { CSSProperties, ReactNode } from 'react';
import type { QuestionChoice, ResponseType } from '../csvUtils';

type RangeSliderStyle = CSSProperties & { '--range-progress': string };

interface QuestionCardProps {
  questionNumber: number;
  totalQuestions: number;
  question: string;
  responseType: ResponseType;
  choices: QuestionChoice[];
  evidence?: string;
  mandatory: boolean;
  /** Single string for single/text/scale/number; multi uses " | " joined values */
  value: string;
  onChange: (value: string) => void;
  sectionName: string;
  dimensionName: string;
  /** Hide section/dimension badges when the card is already shown under a section heading */
  hideMeta?: boolean;
  headerAction?: ReactNode;
}

function ChoiceButton({
  label,
  description,
  selected,
  onClick,
  index,
  shape = 'circle',
}: {
  label: string;
  description: string;
  selected: boolean;
  onClick: () => void;
  index: number;
  shape?: 'circle' | 'square';
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`
        w-full h-full text-left px-2.5 py-1.5 rounded-md border transition-all duration-200
        hover:border-accent
        ${selected
          ? 'border-accent bg-accent/5'
          : 'border-border bg-card hover:bg-secondary/50'
        }
      `}
      style={{
        animationDelay: `${index * 30}ms`,
        animation: 'slideIn 0.3s ease-out forwards',
        opacity: 0,
      }}
    >
      <div className="flex gap-2.5 items-center">
        <div
          className={`
            flex-shrink-0 w-6 h-6 flex items-center justify-center border transition-all text-[10px]
            ${shape === 'circle' ? 'rounded-full' : 'rounded'}
            ${selected
              ? 'border-accent bg-accent text-white'
              : 'border-muted-foreground/30 text-muted-foreground'
            }
          `}
          style={{ fontFamily: 'var(--font-display)' }}
        >
          {label}
        </div>
        <p className="text-xs text-foreground leading-snug">{description}</p>
      </div>
    </button>
  );
}

export default function QuestionCard({
  questionNumber,
  totalQuestions,
  question,
  responseType,
  choices,
  evidence,
  mandatory,
  value,
  onChange,
  sectionName,
  dimensionName,
  hideMeta = false,
  headerAction,
}: QuestionCardProps) {
  const selectedMulti = value
    ? value.split(' | ').map((s) => s.trim()).filter(Boolean)
    : [];

  const toggleMulti = (optionId: string) => {
    const set = new Set(selectedMulti);
    if (set.has(optionId)) set.delete(optionId);
    else set.add(optionId);
    onChange(Array.from(set).join(' | '));
  };

  const isNumberType = responseType === 'Number';
  const numberSpecialChoice = choices.find(
    (c) =>
      ["don't know", 'dont know', 'n/a', 'not applicable'].includes(
        c.description.trim().toLowerCase()
      )
  );
  const isNumberSpecial = numberSpecialChoice?.id === value;
  const scaleChoices = choices
    .map((choice) => ({
      choice,
      scaleValue: Number(choice.description.match(/^\s*(\d+)\s*=/)?.[1]),
    }))
    .filter(({ scaleValue }) => Number.isInteger(scaleValue));
  const selectedScaleChoice = scaleChoices.find(({ choice }) => choice.id === value);
  const scaleSpecialChoices = choices.filter(
    (choice) => !scaleChoices.some(({ choice: scaleChoice }) => scaleChoice.id === choice.id)
  );
  const selectedScaleSpecialChoice = scaleSpecialChoices.find(
    (choice) => choice.id === value
  );
  const currentNumber = Number(value);
  const numberSpecialPosition = 120;
  const numberSliderMax = numberSpecialChoice ? numberSpecialPosition : 100;
  const sliderNumberValue = isNumberSpecial
    ? numberSpecialPosition
    : Number.isFinite(currentNumber)
      ? Math.max(0, Math.min(100, currentNumber))
      : 0;
  const numberSliderStyle: RangeSliderStyle = {
    '--range-progress': `${(sliderNumberValue / numberSliderMax) * 100}%`,
  };
  const scaleSliderChoices = [
    ...scaleChoices.map(({ choice, scaleValue }) => ({
      choice,
      label: String(scaleValue),
      description: choice.description.replace(/^\s*\d+\s*=\s*/, ''),
    })),
    ...scaleSpecialChoices.map((choice) => ({
      choice,
      label: '–',
      description: choice.description,
    })),
  ];
  const selectedScaleIndex = scaleSliderChoices.findIndex(
    ({ choice }) => choice.id === value
  );
  const scaleSliderValue = Math.max(0, selectedScaleIndex);
  const scaleSliderStyle: RangeSliderStyle = {
    '--range-progress': `${
      selectedScaleIndex > 0
        ? (selectedScaleIndex / (scaleSliderChoices.length - 1)) * 100
        : 0
    }%`,
  };

  return (
    <div className="animate-[fadeIn_0.4s_ease-out]">
      <div className="mb-4">
        <div className="flex items-center gap-3 mb-3">
          <div className="flex items-baseline gap-1.5">
            <span
              className="text-xl leading-none text-accent/25"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {questionNumber.toString().padStart(2, '0')}
            </span>
            <span className="text-muted-foreground text-[10px]">
              / {totalQuestions.toString().padStart(2, '0')}
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {!hideMeta && (
              <>
                <div className="inline-block px-2 py-0.5 bg-accent/10 rounded-full">
                  <span className="text-accent text-[10px] tracking-wider uppercase">
                    {sectionName}
                  </span>
                </div>
                <div className="inline-block px-2 py-0.5 bg-secondary rounded-full">
                  <span className="text-muted-foreground text-[10px] tracking-wider uppercase">
                    {dimensionName}
                  </span>
                </div>
              </>
            )}
            {!mandatory && (
              <div className="inline-block px-2 py-0.5 border border-border rounded-full">
                <span className="text-muted-foreground text-[10px] tracking-wider uppercase">
                  Optional
                </span>
              </div>
            )}
          </div>
          {headerAction && <div className="ml-auto flex-shrink-0">{headerAction}</div>}
        </div>

        <h2
          className="text-base leading-[1.35] text-foreground max-w-4xl"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          {question}
        </h2>
        {evidence && (
          <p className="mt-1.5 text-[11px] text-muted-foreground max-w-4xl">
            {evidence}
          </p>
        )}
      </div>

      {responseType === 'Text' && (
        <textarea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          rows={4}
          className="w-full px-3 py-2 text-xs bg-input-background border border-border rounded-md focus:outline-none focus:ring-2 focus:ring-accent"
          placeholder="Type your answer here..."
        />
      )}

      {isNumberType && (
        <div className="space-y-2 max-w-md">
          <div className="flex items-center justify-between gap-3 text-xs">
            <span className="text-muted-foreground">Select a value from 0 to 100</span>
            <span className="font-medium tabular-nums text-foreground">
              {isNumberSpecial
                ? numberSpecialChoice.description
                : value.trim()
                  ? `${value}%`
                  : 'Not selected'}
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={numberSliderMax}
            step={1}
            value={sliderNumberValue}
            onChange={(e) => {
              const nextValue = Number(e.target.value);
              if (numberSpecialChoice && nextValue > 100) {
                onChange(numberSpecialChoice.id);
              } else {
                onChange(String(nextValue));
              }
            }}
            aria-label={question}
            aria-valuetext={
              isNumberSpecial
                ? numberSpecialChoice.description
                : value.trim()
                  ? `${sliderNumberValue}%`
                  : 'Select a percentage'
            }
            style={numberSliderStyle}
            className="survey-range-slider w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
          />
          <div className="relative h-4 text-[10px] text-muted-foreground tabular-nums">
            {[0, 25, 50, 75, 100].map((tick) => (
              <span
                key={tick}
                className="absolute -translate-x-1/2"
                style={{ left: `${(tick / numberSliderMax) * 100}%` }}
              >
                {tick}%
              </span>
            ))}
            {numberSpecialChoice && (
              <span className="absolute right-0 text-right">
                {numberSpecialChoice.description}
              </span>
            )}
          </div>
        </div>
      )}

      {responseType === 'Scale 1-4' && scaleSliderChoices.length > 0 && (
        <div className="max-w-3xl space-y-3">
          <div className="flex items-center justify-between gap-3 text-xs">
            <span className="text-muted-foreground">Drag to select a rating</span>
            <span className="font-medium text-foreground">
              {selectedScaleChoice?.choice.description ??
                selectedScaleSpecialChoice?.description ??
                'Not selected'}
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={scaleSliderChoices.length - 1}
            step={1}
            value={scaleSliderValue}
            onChange={(e) => {
              const nextChoice = scaleSliderChoices[Number(e.target.value)];
              if (nextChoice) onChange(nextChoice.choice.id);
            }}
            aria-label={question}
            aria-valuetext={
              selectedScaleChoice?.choice.description ??
              selectedScaleSpecialChoice?.description ??
              'Select a rating'
            }
            style={scaleSliderStyle}
            className="survey-range-slider w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
          />
          <div className="relative min-h-9 text-[10px] leading-snug">
            {scaleSliderChoices.map(({ choice, label, description }, index) => {
              const selected = choice.id === value;
              const lastIndex = scaleSliderChoices.length - 1;
              const stopCount = Math.max(1, lastIndex);
              const isFirst = index === 0;
              const isLast = index === lastIndex;
              return (
                <div
                  key={choice.id}
                  className={`absolute top-0 ${
                    selected ? 'text-foreground font-medium' : 'text-muted-foreground'
                  }`}
                  style={{
                    left: `${(index / stopCount) * 100}%`,
                    width: `${100 / stopCount}%`,
                    transform: isFirst ? 'none' : isLast ? 'translateX(-100%)' : 'translateX(-50%)',
                    textAlign: isFirst ? 'left' : isLast ? 'right' : 'center',
                  }}
                >
                  <div className="mb-0.5 tabular-nums">{label}</div>
                  <div>{description}</div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {(responseType === 'Single choice' ||
        (responseType === 'Scale 1-4' && scaleChoices.length === 0)) && (
        <div className="grid gap-1.5 lg:grid-cols-2">
          {choices.map((choice, index) => (
            <ChoiceButton
              key={choice.id}
              label={choice.label}
              description={choice.description}
              selected={value === choice.id}
              onClick={() => onChange(choice.id)}
              index={index}
            />
          ))}
        </div>
      )}

      {responseType === 'Multi choice' && (
        <div className="grid gap-1.5 lg:grid-cols-2">
          <p className="text-[11px] text-muted-foreground mb-1 lg:col-span-2">Select all that apply</p>
          {choices.map((choice, index) => {
            const checked = selectedMulti.includes(choice.id);
            return (
              <ChoiceButton
                key={choice.id}
                label={checked ? '✓' : choice.label}
                description={choice.description}
                selected={checked}
                onClick={() => toggleMulti(choice.id)}
                index={index}
                shape="square"
              />
            );
          })}
        </div>
      )}

      <style>{`
        @keyframes fadeIn {
          from { opacity: 0; transform: translateY(6px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @keyframes slideIn {
          from { opacity: 0; transform: translateX(-6px); }
          to { opacity: 1; transform: translateX(0); }
        }
      `}</style>
    </div>
  );
}
