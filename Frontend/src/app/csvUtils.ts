export type ResponseType = 'Text' | 'Single choice' | 'Multi choice' | 'Scale 1-4' | 'Number';

export interface QuestionChoice {
  id: string;
  label: string;
  description: string;
}

export interface Question {
  id: string;
  text: string;
  responseType: ResponseType;
  choices: QuestionChoice[];
  evidence?: string;
  mandatory: boolean;
  sectionId: number;
  sectionName: string;
  dimensionId: number;
  dimensionName: string;
}

export interface DimensionGroup {
  id: number;
  name: string;
  questions: Question[];
}

export interface SectionGroup {
  id: number;
  name: string;
  dimensions: DimensionGroup[];
}

function parseCsvLine(line: string): string[] {
  const cols = line.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/);
  return cols.map((c) => c.replace(/^"|"$/g, '').replace(/""/g, '"'));
}

function parseOptions(options: string | undefined): QuestionChoice[] {
  if (!options?.trim()) return [];
  return options
    .split('|')
    .map((opt) => opt.trim())
    .filter(Boolean)
    .map((description, idx) => {
      const label = String.fromCharCode(65 + idx); // A, B, C...
      return { id: description, label, description };
    });
}

const API = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');

/** Live question bank from the backend; falls back to the bundled CSV if the API is unreachable. */
export async function fetchQuestionsCSV(): Promise<Record<string, string>[]> {
  try {
    const live = await fetch(`${API}/catalog/questions`);
    if (live.ok && live.headers.get('content-type')?.includes('application/json')) {
      const rows = (await live.json()) as Record<string, string>[];
      if (Array.isArray(rows) && rows.length > 0) return rows;
    }
  } catch {
    // fall through to the static copy
  }
  const response = await fetch('/questions.csv');
  const text = await response.text();
  const lines = text.trim().split(/\r?\n/);
  if (lines.length < 2) return [];
  const headers = parseCsvLine(lines[0]);
  return lines.slice(1).map((line) => {
    const cols = parseCsvLine(line);
    const obj: Record<string, string> = {};
    headers.forEach((h, i) => {
      obj[h] = cols[i] ?? '';
    });
    return obj;
  });
}

/** Group by section -> dimension (sub-category) */
export function groupQuestionsBySection(rows: Record<string, string>[]): SectionGroup[] {
  const sections: SectionGroup[] = [];
  const sectionIndex = new Map<string, SectionGroup>();
  let sectionId = 1;
  let dimensionId = 1;

  rows.forEach((row) => {
    const sectionName = row.section || 'General';
    const dimensionName = row.dimension || 'General';

    let section = sectionIndex.get(sectionName);
    if (!section) {
      section = { id: sectionId++, name: sectionName, dimensions: [] };
      sectionIndex.set(sectionName, section);
      sections.push(section);
    }

    let dimension = section.dimensions.find((d) => d.name === dimensionName);
    if (!dimension) {
      dimension = { id: dimensionId++, name: dimensionName, questions: [] };
      section.dimensions.push(dimension);
    }

    const responseType = (row.response_type || 'Text') as ResponseType;
    dimension.questions.push({
      id: row.id,
      text: row.question,
      responseType,
      choices: parseOptions(row.response_options),
      evidence: row.evidence_or_example || undefined,
      mandatory: (row.mandatory || 'N').toUpperCase() === 'Y',
      sectionId: section.id,
      sectionName: section.name,
      dimensionId: dimension.id,
      dimensionName: dimension.name,
    });
  });

  return sections;
}

export function flattenQuestions(sections: SectionGroup[]): Question[] {
  return sections.flatMap((section) =>
    section.dimensions.flatMap((dim) =>
      dim.questions.map((q) => ({
        ...q,
        sectionId: section.id,
        sectionName: section.name,
        dimensionId: dim.id,
        dimensionName: dim.name,
      }))
    )
  );
}
