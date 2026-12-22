// Strict runtime-validated types and pure helpers for the live Administrator
// Coding Question Bank (Step 8B-6.2).
// Matches backend/app/routes/coding_admin.py and backend/app/schemas/coding_schema.py exactly.

import { codePointLength } from '../lib/textMetrics.ts';

export { codePointLength };

export const SUPPORTED_CODING_LANGUAGES = [
  'python',
  'java',
  'cpp',
  'javascript',
  'c',
] as const;

export type CodingLanguage = (typeof SUPPORTED_CODING_LANGUAGES)[number];

export const CODING_LANGUAGE_LABELS: Record<CodingLanguage, string> = {
  python: 'Python 3',
  java: 'Java',
  cpp: 'C++',
  javascript: 'JavaScript (Node)',
  c: 'C',
};

export const CODING_DIFFICULTY_VALUES = ['easy', 'medium', 'hard'] as const;
export type CodingDifficulty = (typeof CODING_DIFFICULTY_VALUES)[number];

// Exact limits matching backend/app/schemas/coding_schema.py
export const MAX_CODING_TITLE_LENGTH = 150;
export const MAX_CODING_DESCRIPTION_LENGTH = 10000;
export const MAX_CODING_FORMAT_LENGTH = 5000;
export const MAX_CODING_CONSTRAINTS_LENGTH = 5000;
export const MAX_CODING_SAMPLE_LENGTH = 10000;
export const MAX_CODING_LANGUAGE_CSV_LENGTH = 100;
export const MAX_HIDDEN_TEST_CASES = 50;
export const MAX_TEST_CASE_FIELD_LENGTH = 10000;
export const MAX_HIDDEN_TEST_CASES_JSON_BYTES = 100000;
export const MIN_TIME_LIMIT_SECONDS = 0.1;
export const MAX_TIME_LIMIT_SECONDS = 15.0;
export const DEFAULT_TIME_LIMIT_SECONDS = 1.0;

/**
 * Compute UTF-8 byte length of compact JSON matching Python
 * len(json.dumps(val, ensure_ascii=False, separators=(",", ":")).encode("utf-8")).
 */
export function utf8JsonByteLength(cases: readonly CodingTestCase[]): number {
  const serialized = JSON.stringify(
    cases.map((tc) => ({ input: tc.input, expected_output: tc.expected_output }))
  );
  return new TextEncoder().encode(serialized).length;
}

export interface CodingTestCase {
  input: string;
  expected_output: string;
}

export interface ParsedHiddenTestCase {
  index: number;
  valid: boolean;
  input: string | null;
  expected_output: string | null;
  issue: string | null;
}

export interface AdminCodingQuestion {
  id: number;
  title: string;
  description: string;
  difficulty: string;
  language: string | null;
  allowed_languages: string[] | null;
  /** Canonical normalized languages reconciled from allowed_languages or legacy language CSV. */
  effective_languages: string[];
  input_format: string | null;
  output_format: string | null;
  constraints: string | null;
  sample_input: string | null;
  sample_output: string | null;
  hidden_test_cases: ParsedHiddenTestCase[];
  hidden_test_case_count: number | null;
  time_limit: number | null;
  created_at: string | null;
  /** Non-empty when stored record violates current validation rules or contains malformed legacy JSON. */
  content_issues: string[];
}

export interface CodingDraftTestCase {
  draftId: string;
  input: string;
  expected_output: string;
}

export interface CodingCreateDraft {
  title: string;
  description: string;
  difficulty: string;
  allowed_languages: string[];
  input_format: string;
  output_format: string;
  constraints: string;
  sample_input: string;
  sample_output: string;
  hidden_test_cases: CodingDraftTestCase[];
  time_limit: string;
}

export interface CodingCreatePayload {
  title: string;
  description: string;
  difficulty: CodingDifficulty;
  language: string;
  allowed_languages: CodingLanguage[];
  input_format: string | null;
  output_format: string | null;
  constraints: string | null;
  sample_input: string | null;
  sample_output: string | null;
  hidden_test_cases: CodingTestCase[];
  time_limit: number;
}

export interface CodingTestCaseFieldErrors {
  input?: string;
  expected_output?: string;
  row?: string;
}

export interface CodingFieldErrors {
  title?: string;
  description?: string;
  difficulty?: string;
  allowed_languages?: string;
  input_format?: string;
  output_format?: string;
  constraints?: string;
  sample_input?: string;
  sample_output?: string;
  hidden_test_cases?: string;
  test_cases?: Record<string, CodingTestCaseFieldErrors>;
  time_limit?: string;
  form?: string;
}

export interface AdminCodingSummary {
  total: number;
  easy: number;
  medium: number;
  hard: number;
  invalid_content: number;
}

export type AdminCodingListParseResult =
  | { status: 'ok'; data: AdminCodingQuestion[] }
  | { status: 'invalid'; reason: string };

export type AdminCodingItemParseResult =
  | { status: 'ok'; data: AdminCodingQuestion }
  | { status: 'invalid'; reason: string };

let draftCaseSeq = 0;
export function createDraftTestCase(input = '', expectedOutput = ''): CodingDraftTestCase {
  draftCaseSeq += 1;
  return {
    draftId: `tc-${draftCaseSeq}`,
    input,
    expected_output: expectedOutput,
  };
}

export function createEmptyCodingDraft(): CodingCreateDraft {
  return {
    title: '',
    description: '',
    difficulty: 'medium',
    allowed_languages: [...SUPPORTED_CODING_LANGUAGES],
    input_format: '',
    output_format: '',
    constraints: '',
    sample_input: '',
    sample_output: '',
    hidden_test_cases: [],
    time_limit: String(DEFAULT_TIME_LIMIT_SECONDS),
  };
}

export function isCodingDraftDirty(draft: CodingCreateDraft): boolean {
  return Boolean(
    draft.title.trim() ||
      draft.description.trim() ||
      draft.input_format.trim() ||
      draft.output_format.trim() ||
      draft.constraints.trim() ||
      draft.sample_input.length > 0 ||
      draft.sample_output.length > 0 ||
      draft.hidden_test_cases.length > 0 ||
      draft.difficulty !== 'medium' ||
      draft.time_limit !== String(DEFAULT_TIME_LIMIT_SECONDS) ||
      draft.allowed_languages.length !== SUPPORTED_CODING_LANGUAGES.length
  );
}

export function formatCodingDifficultyLabel(raw: string): string {
  const norm = raw.trim().toLowerCase();
  if (norm === 'easy') return 'Easy';
  if (norm === 'medium') return 'Medium';
  if (norm === 'hard') return 'Hard';
  return raw.trim() || 'Unknown';
}

export function formatCodingLanguageLabel(lang: string): string {
  const norm = lang.trim().toLowerCase();
  if (norm in CODING_LANGUAGE_LABELS) {
    return CODING_LANGUAGE_LABELS[norm as CodingLanguage];
  }
  return lang.trim() || 'Unknown';
}

export function formatTimeLimitLabel(timeLimit: number | null): string {
  if (timeLimit === null || !Number.isFinite(timeLimit)) return 'Not specified';
  return `${timeLimit} s`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPositiveSafeInt(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    Number.isSafeInteger(value) &&
    value > 0
  );
}

function normalizeOptionalString(
  value: unknown
): { ok: true; value: string | null } | { ok: false } {
  if (value === null || value === undefined) {
    return { ok: true, value: null };
  }
  if (typeof value !== 'string') {
    return { ok: false };
  }
  return { ok: true, value };
}

function extractEffectiveLanguages(
  allowedRaw: unknown,
  legacyCsv: string | null,
  issues: string[]
): { allowedList: string[] | null; effective: string[] } {
  let allowedList: string[] | null = null;
  const fromAllowed: string[] = [];

  if (allowedRaw !== null && allowedRaw !== undefined) {
    if (!Array.isArray(allowedRaw)) {
      issues.push('Stored allowed_languages is malformed (expected a list).');
    } else {
      allowedList = [];
      for (const entry of allowedRaw) {
        if (typeof entry !== 'string') {
          issues.push('Stored allowed_languages contains a non-string entry.');
          continue;
        }
        const norm = entry.trim().toLowerCase();
        if (!norm) {
          issues.push('Stored allowed_languages contains an empty entry.');
          continue;
        }
        allowedList.push(entry);
        if (!(SUPPORTED_CODING_LANGUAGES as readonly string[]).includes(norm)) {
          issues.push(`Stored allowed_languages contains unsupported language "${norm}".`);
        }
        if (!fromAllowed.includes(norm)) {
          fromAllowed.push(norm);
        }
      }
    }
  }

  const fromLegacy: string[] = [];
  if (legacyCsv !== null && legacyCsv.trim().length > 0) {
    for (const part of legacyCsv.split(',')) {
      const norm = part.trim().toLowerCase();
      if (!norm) continue;
      if (norm === 'all') {
        for (const sup of SUPPORTED_CODING_LANGUAGES) {
          if (!fromLegacy.includes(sup)) fromLegacy.push(sup);
        }
        continue;
      }
      if (!(SUPPORTED_CODING_LANGUAGES as readonly string[]).includes(norm)) {
        issues.push(`Stored legacy language contains unsupported value "${norm}".`);
      }
      if (!fromLegacy.includes(norm)) {
        fromLegacy.push(norm);
      }
    }
  }

  if (fromAllowed.length > 0 && fromLegacy.length > 0) {
    const aSet = new Set(fromAllowed);
    const lSet = new Set(fromLegacy);
    const same = aSet.size === lSet.size && [...aSet].every((x) => lSet.has(x));
    if (!same) {
      issues.push('Stored legacy language CSV disagrees with allowed_languages.');
    }
    return { allowedList, effective: fromAllowed };
  }

  if (fromAllowed.length > 0) {
    return { allowedList, effective: fromAllowed };
  }

  if (fromLegacy.length > 0) {
    return { allowedList, effective: fromLegacy };
  }

  issues.push('No valid supported programming languages are stored on this record.');
  return { allowedList, effective: [] };
}

function parseLegacyHiddenTestCases(
  raw: unknown,
  issues: string[]
): { cases: ParsedHiddenTestCase[]; count: number | null } {
  if (raw === null || raw === undefined) {
    return { cases: [], count: 0 };
  }
  if (!Array.isArray(raw)) {
    issues.push('Stored hidden_test_cases is malformed (expected a list).');
    return { cases: [], count: null };
  }

  const cases: ParsedHiddenTestCase[] = [];
  let hasInvalidCase = false;

  for (let i = 0; i < raw.length; i += 1) {
    const entry = raw[i];
    if (!isRecord(entry)) {
      hasInvalidCase = true;
      cases.push({
        index: i,
        valid: false,
        input: null,
        expected_output: null,
        issue: 'Malformed test case entry (expected an object with input and expected_output).',
      });
      continue;
    }

    const extraKeys = Object.keys(entry).filter(
      (k) => k !== 'input' && k !== 'expected_output'
    );
    const inputOk = typeof entry.input === 'string';
    const outputOk = typeof entry.expected_output === 'string';

    if (!inputOk || !outputOk || extraKeys.length > 0) {
      hasInvalidCase = true;
      const problems: string[] = [];
      if (!inputOk) problems.push('input is missing or not a string');
      if (!outputOk) problems.push('expected_output is missing or not a string');
      if (extraKeys.length > 0) problems.push('unexpected keys present');
      cases.push({
        index: i,
        valid: false,
        input: inputOk ? (entry.input as string) : null,
        expected_output: outputOk ? (entry.expected_output as string) : null,
        issue: `Invalid stored test case (${problems.join('; ')}).`,
      });
      continue;
    }

    cases.push({
      index: i,
      valid: true,
      input: entry.input as string,
      expected_output: entry.expected_output as string,
      issue: null,
    });
  }

  if (hasInvalidCase) {
    issues.push('One or more stored hidden test cases have malformed structure.');
  }
  if (raw.length > MAX_HIDDEN_TEST_CASES) {
    issues.push(`Stored hidden_test_cases exceeds ${MAX_HIDDEN_TEST_CASES} entries.`);
  }

  return { cases, count: raw.length };
}

/**
 * Strictly validate structural shape of one CodingQuestionOut object.
 * Legacy malformed languages, time limits, or test cases are preserved visibly
 * in `content_issues` without silently dropping or repairing the record.
 * Unexpected sensitive fields are stripped via allow-list copying.
 */
export function parseAdminCodingItem(raw: unknown): AdminCodingItemParseResult {
  if (!isRecord(raw)) {
    return { status: 'invalid', reason: 'Malformed coding question record in response.' };
  }
  if (!isPositiveSafeInt(raw.id)) {
    return { status: 'invalid', reason: 'Invalid coding question id in response.' };
  }
  if (typeof raw.title !== 'string') {
    return { status: 'invalid', reason: 'Invalid title in coding question response.' };
  }
  if (typeof raw.description !== 'string') {
    return { status: 'invalid', reason: 'Invalid description in coding question response.' };
  }
  if (typeof raw.difficulty !== 'string') {
    return { status: 'invalid', reason: 'Invalid difficulty in coding question response.' };
  }

  const language = normalizeOptionalString(raw.language);
  const inputFormat = normalizeOptionalString(raw.input_format);
  const outputFormat = normalizeOptionalString(raw.output_format);
  const constraints = normalizeOptionalString(raw.constraints);
  const sampleInput = normalizeOptionalString(raw.sample_input);
  const sampleOutput = normalizeOptionalString(raw.sample_output);
  const createdAt = normalizeOptionalString(raw.created_at);

  if (
    !language.ok ||
    !inputFormat.ok ||
    !outputFormat.ok ||
    !constraints.ok ||
    !sampleInput.ok ||
    !sampleOutput.ok ||
    !createdAt.ok
  ) {
    return { status: 'invalid', reason: 'Unexpected field type in coding question record.' };
  }

  let timeLimit: number | null = null;
  if (raw.time_limit !== null && raw.time_limit !== undefined) {
    if (typeof raw.time_limit !== 'number' || !Number.isFinite(raw.time_limit)) {
      return { status: 'invalid', reason: 'Invalid time_limit in coding question record.' };
    }
    timeLimit = raw.time_limit;
  }

  const contentIssues: string[] = [];

  if (!raw.title.trim()) contentIssues.push('Stored title is empty.');
  if (!raw.description.trim()) contentIssues.push('Stored description is empty.');
  const diffNorm = raw.difficulty.trim().toLowerCase();
  if (!(CODING_DIFFICULTY_VALUES as readonly string[]).includes(diffNorm)) {
    contentIssues.push('Stored difficulty is not easy, medium, or hard.');
  }
  if (
    timeLimit !== null &&
    (timeLimit < MIN_TIME_LIMIT_SECONDS || timeLimit > MAX_TIME_LIMIT_SECONDS)
  ) {
    contentIssues.push(
      `Stored time limit (${timeLimit} s) is outside ${MIN_TIME_LIMIT_SECONDS}–${MAX_TIME_LIMIT_SECONDS} s.`
    );
  }

  const { allowedList, effective } = extractEffectiveLanguages(
    raw.allowed_languages,
    language.value,
    contentIssues
  );
  const { cases, count } = parseLegacyHiddenTestCases(raw.hidden_test_cases, contentIssues);

  return {
    status: 'ok',
    data: {
      id: raw.id,
      title: raw.title,
      description: raw.description,
      difficulty: raw.difficulty,
      language: language.value,
      allowed_languages: allowedList,
      effective_languages: effective,
      input_format: inputFormat.value,
      output_format: outputFormat.value,
      constraints: constraints.value,
      sample_input: sampleInput.value,
      sample_output: sampleOutput.value,
      hidden_test_cases: cases,
      hidden_test_case_count: count,
      time_limit: timeLimit,
      created_at: createdAt.value,
      content_issues: contentIssues,
    },
  };
}

/**
 * Parse bare JSON array returned by GET /coding-questions.
 * Rejects wrapped envelopes or non-array payloads.
 */
export function parseAdminCodingListResponse(raw: unknown): AdminCodingListParseResult {
  if (!Array.isArray(raw)) {
    return {
      status: 'invalid',
      reason: 'Unexpected coding questions response format (expected a JSON list).',
    };
  }

  const seenIds = new Set<number>();
  const rows: AdminCodingQuestion[] = [];

  for (const item of raw) {
    const parsed = parseAdminCodingItem(item);
    if (parsed.status === 'invalid') return parsed;
    if (seenIds.has(parsed.data.id)) {
      return {
        status: 'invalid',
        reason: 'Duplicate coding question id returned in response.',
      };
    }
    seenIds.add(parsed.data.id);
    rows.push(parsed.data);
  }

  rows.sort((a, b) => a.id - b.id);
  return { status: 'ok', data: rows };
}

/**
 * Validate CodingQuestionCreate draft mirroring backend coding_schema.py exactly.
 * - Uses Unicode code-point lengths matching Python len().
 * - Preserves ALL meaningful whitespace in sample_input, sample_output, and hidden_test_cases.
 * - Rejects exact-input duplicates and conflicting expected outputs without trimming.
 * - Enforces compact UTF-8 JSON aggregate byte limit (100,000 bytes).
 * - Never clamps time_limit or truncates strings.
 */
export function validateCodingCreateDraft(draft: CodingCreateDraft): {
  errors: CodingFieldErrors;
  payload: CodingCreatePayload | null;
} {
  const errors: CodingFieldErrors = {};

  const title = draft.title.trim();
  if (!title) {
    errors.title = 'Title is required.';
  } else if (codePointLength(title) > MAX_CODING_TITLE_LENGTH) {
    errors.title = `Title must be ${MAX_CODING_TITLE_LENGTH} characters or fewer.`;
  }

  const description = draft.description.trim();
  if (!description) {
    errors.description = 'Description is required.';
  } else if (codePointLength(description) > MAX_CODING_DESCRIPTION_LENGTH) {
    errors.description = `Description must be ${MAX_CODING_DESCRIPTION_LENGTH} characters or fewer.`;
  }

  const diffNorm = draft.difficulty.trim().toLowerCase();
  if (!(CODING_DIFFICULTY_VALUES as readonly string[]).includes(diffNorm)) {
    errors.difficulty = 'Select easy, medium, or hard.';
  }

  const seenLangs = new Set<string>();
  const validLangs: CodingLanguage[] = [];
  if (draft.allowed_languages.length === 0) {
    errors.allowed_languages = 'Select at least one supported programming language.';
  } else {
    for (const rawLang of draft.allowed_languages) {
      const lang = rawLang.trim().toLowerCase();
      if (!(SUPPORTED_CODING_LANGUAGES as readonly string[]).includes(lang)) {
        errors.allowed_languages = 'One or more selected languages are not supported.';
        break;
      }
      if (seenLangs.has(lang)) {
        errors.allowed_languages = 'Duplicate programming languages are not allowed.';
        break;
      }
      seenLangs.add(lang);
      validLangs.push(lang as CodingLanguage);
    }
    if (!errors.allowed_languages && validLangs.join(',').length > MAX_CODING_LANGUAGE_CSV_LENGTH) {
      errors.allowed_languages = 'Selected languages exceed maximum allowed length.';
    }
  }

  const inputFormat = draft.input_format.trim();
  if (inputFormat && codePointLength(inputFormat) > MAX_CODING_FORMAT_LENGTH) {
    errors.input_format = `Input format must be ${MAX_CODING_FORMAT_LENGTH} characters or fewer.`;
  }

  const outputFormat = draft.output_format.trim();
  if (outputFormat && codePointLength(outputFormat) > MAX_CODING_FORMAT_LENGTH) {
    errors.output_format = `Output format must be ${MAX_CODING_FORMAT_LENGTH} characters or fewer.`;
  }

  const constraints = draft.constraints.trim();
  if (constraints && codePointLength(constraints) > MAX_CODING_CONSTRAINTS_LENGTH) {
    errors.constraints = `Constraints must be ${MAX_CODING_CONSTRAINTS_LENGTH} characters or fewer.`;
  }

  // Raw text — preserve ALL whitespace (leading/trailing spaces, blank lines, empty strings).
  if (codePointLength(draft.sample_input) > MAX_CODING_SAMPLE_LENGTH) {
    errors.sample_input = `Sample input must be ${MAX_CODING_SAMPLE_LENGTH} characters or fewer.`;
  }
  if (codePointLength(draft.sample_output) > MAX_CODING_SAMPLE_LENGTH) {
    errors.sample_output = `Sample output must be ${MAX_CODING_SAMPLE_LENGTH} characters or fewer.`;
  }

  const timeRaw = draft.time_limit.trim();
  let parsedTime = Number.NaN;
  if (!timeRaw || !/^-?\d+(?:\.\d+)?$/.test(timeRaw)) {
    errors.time_limit = `Enter a finite number between ${MIN_TIME_LIMIT_SECONDS} and ${MAX_TIME_LIMIT_SECONDS} seconds.`;
  } else {
    parsedTime = Number(timeRaw);
    if (
      !Number.isFinite(parsedTime) ||
      parsedTime < MIN_TIME_LIMIT_SECONDS ||
      parsedTime > MAX_TIME_LIMIT_SECONDS
    ) {
      errors.time_limit = `Time limit must be between ${MIN_TIME_LIMIT_SECONDS} and ${MAX_TIME_LIMIT_SECONDS} seconds.`;
    }
  }

  const testCaseErrors: Record<string, CodingTestCaseFieldErrors> = {};
  if (draft.hidden_test_cases.length > MAX_HIDDEN_TEST_CASES) {
    errors.hidden_test_cases = `At most ${MAX_HIDDEN_TEST_CASES} hidden test cases are permitted.`;
  }

  const seenExactInputs = new Map<string, string>();
  const finalCases: CodingTestCase[] = [];

  for (const tc of draft.hidden_test_cases) {
    const rowErr: CodingTestCaseFieldErrors = {};
    if (codePointLength(tc.input) > MAX_TEST_CASE_FIELD_LENGTH) {
      rowErr.input = `Input must be ${MAX_TEST_CASE_FIELD_LENGTH} characters or fewer.`;
    }
    if (codePointLength(tc.expected_output) > MAX_TEST_CASE_FIELD_LENGTH) {
      rowErr.expected_output = `Expected output must be ${MAX_TEST_CASE_FIELD_LENGTH} characters or fewer.`;
    }

    // Exact whitespace-preserving duplicate and conflict detection matching backend.
    if (seenExactInputs.has(tc.input)) {
      const prevOut = seenExactInputs.get(tc.input);
      if (prevOut === tc.expected_output) {
        rowErr.row = 'Duplicate hidden test case (identical input and expected output).';
      } else {
        rowErr.row =
          'Conflicting expected output for an identical hidden test case input (whitespace is significant).';
      }
    } else {
      seenExactInputs.set(tc.input, tc.expected_output);
    }

    if (rowErr.input || rowErr.expected_output || rowErr.row) {
      testCaseErrors[tc.draftId] = rowErr;
    }
    finalCases.push({ input: tc.input, expected_output: tc.expected_output });
  }

  if (Object.keys(testCaseErrors).length > 0) {
    errors.test_cases = testCaseErrors;
    if (!errors.hidden_test_cases) {
      errors.hidden_test_cases = 'Review the highlighted hidden test case issues.';
    }
  }

  if (finalCases.length <= MAX_HIDDEN_TEST_CASES) {
    const byteSize = utf8JsonByteLength(finalCases);
    if (byteSize > MAX_HIDDEN_TEST_CASES_JSON_BYTES) {
      errors.hidden_test_cases = `Hidden test cases payload (${byteSize} UTF-8 bytes) exceeds the ${MAX_HIDDEN_TEST_CASES_JSON_BYTES}-byte limit.`;
    }
  }

  if (Object.keys(errors).length > 0) {
    return { errors, payload: null };
  }

  return {
    errors: {},
    payload: {
      title,
      description,
      difficulty: diffNorm as CodingDifficulty,
      language: validLangs.join(','),
      allowed_languages: validLangs,
      input_format: inputFormat.length > 0 ? inputFormat : null,
      output_format: outputFormat.length > 0 ? outputFormat : null,
      constraints: constraints.length > 0 ? constraints : null,
      // Preserve exact empty strings "" instead of converting to null so sample absence vs empty is unambiguous.
      sample_input: draft.sample_input,
      sample_output: draft.sample_output,
      hidden_test_cases: finalCases,
      time_limit: parsedTime,
    },
  };
}

export function computeAdminCodingSummary(
  rows: readonly AdminCodingQuestion[]
): AdminCodingSummary {
  const s: AdminCodingSummary = {
    total: rows.length,
    easy: 0,
    medium: 0,
    hard: 0,
    invalid_content: 0,
  };
  for (const r of rows) {
    const d = r.difficulty.trim().toLowerCase();
    if (d === 'easy') s.easy += 1;
    else if (d === 'medium') s.medium += 1;
    else if (d === 'hard') s.hard += 1;
    if (r.content_issues.length > 0) s.invalid_content += 1;
  }
  return s;
}

export type CodingDifficultyFilter = 'all' | 'easy' | 'medium' | 'hard';
export type CodingContentFilter = 'all' | 'valid' | 'invalid';

/**
 * Local directory filter. Intentionally excludes hidden_test_cases inputs and
 * expected outputs from ordinary search queries.
 */
export function filterAdminCodingQuestions(
  rows: readonly AdminCodingQuestion[],
  query: string,
  difficultyFilter: CodingDifficultyFilter,
  languageFilter: string,
  contentFilter: CodingContentFilter
): AdminCodingQuestion[] {
  const q = query.trim().toLowerCase();
  const langNorm = languageFilter.trim().toLowerCase();
  return rows.filter((row) => {
    if (
      difficultyFilter !== 'all' &&
      row.difficulty.trim().toLowerCase() !== difficultyFilter
    ) {
      return false;
    }
    if (langNorm && langNorm !== 'all' && !row.effective_languages.includes(langNorm)) {
      return false;
    }
    if (contentFilter === 'valid' && row.content_issues.length > 0) return false;
    if (contentFilter === 'invalid' && row.content_issues.length === 0) return false;
    if (!q) return true;
    const fields = [row.title, row.description, String(row.id)];
    return fields.some((f) => f && f.toLowerCase().includes(q));
  });
}
