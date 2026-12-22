// Strict runtime-validated types and pure helpers for the live Administrator
// MCQ Question Bank (Step 8B-6.1).
// Matches backend/app/routes/question_admin.py and backend/app/schemas/question_schema.py exactly.

import { codePointLength, foldForCaseInsensitiveMatch } from '../lib/textMetrics.ts';

export const MAX_MCQ_QUESTION_TEXT_LENGTH = 5000;
export const MAX_MCQ_SKILL_TAG_LENGTH = 100;
export const MAX_MCQ_TOPIC_LENGTH = 100;
export const MAX_MCQ_OPTION_LENGTH = 1000;

export const MCQ_DIFFICULTY_VALUES = ['easy', 'medium', 'hard'] as const;
export const MCQ_ANSWER_KEYS = ['A', 'B', 'C', 'D'] as const;

export type McqDifficulty = (typeof MCQ_DIFFICULTY_VALUES)[number];
export type McqAnswerKey = (typeof MCQ_ANSWER_KEYS)[number];
export type McqValidationStatusCategory = 'pending' | 'approved' | 'unknown';

export interface AdminMcqQuestion {
  question_id: number;
  question_text: string;
  skill_tag: string;
  topic: string | null;
  difficulty_level: string;
  question_type: string;
  option_a: string | null;
  option_b: string | null;
  option_c: string | null;
  option_d: string | null;
  /** Authorized admin-only correct answer key ('A'|'B'|'C'|'D' when valid, raw string for legacy invalid rows, or null). */
  correct_answer: string | null;
  validation_status: string | null;
  validation_status_category: McqValidationStatusCategory;
  created_by: number | null;
  created_at: string | null;
  /** Empty array when record satisfies all MCQ approval content rules; populated for legacy/unsupported rows. */
  content_issues: string[];
}

export interface McqCreateDraft {
  question_text: string;
  skill_tag: string;
  topic: string;
  difficulty_level: string;
  option_a: string;
  option_b: string;
  option_c: string;
  option_d: string;
  correct_answer: string;
}

export interface McqCreatePayload {
  question_text: string;
  skill_tag: string;
  topic: string | null;
  difficulty_level: McqDifficulty;
  question_type: 'MCQ';
  option_a: string;
  option_b: string;
  option_c: string;
  option_d: string;
  correct_answer: McqAnswerKey;
}

export interface McqFieldErrors {
  question_text?: string;
  skill_tag?: string;
  topic?: string;
  difficulty_level?: string;
  option_a?: string;
  option_b?: string;
  option_c?: string;
  option_d?: string;
  correct_answer?: string;
  form?: string;
}

export interface AdminMcqSummary {
  total: number;
  pending: number;
  approved: number;
  other_status: number;
  invalid_content: number;
  easy: number;
  medium: number;
  hard: number;
}

export type AdminMcqListParseResult =
  | { status: 'ok'; data: AdminMcqQuestion[] }
  | { status: 'invalid'; reason: string };

export type AdminMcqItemParseResult =
  | { status: 'ok'; data: AdminMcqQuestion }
  | { status: 'invalid'; reason: string };

export function createEmptyMcqDraft(): McqCreateDraft {
  return {
    question_text: '',
    skill_tag: '',
    topic: '',
    difficulty_level: 'medium',
    option_a: '',
    option_b: '',
    option_c: '',
    option_d: '',
    correct_answer: '',
  };
}

export function isMcqDraftDirty(draft: McqCreateDraft): boolean {
  return Boolean(
    draft.question_text.trim() ||
      draft.skill_tag.trim() ||
      draft.topic.trim() ||
      draft.option_a.trim() ||
      draft.option_b.trim() ||
      draft.option_c.trim() ||
      draft.option_d.trim() ||
      draft.correct_answer.trim()
  );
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

export function classifyMcqValidationStatus(raw: string | null): {
  category: McqValidationStatusCategory;
  label: string;
} {
  if (!raw) return { category: 'unknown', label: 'Status unavailable' };
  const norm = raw.trim().toLowerCase();
  if (norm === 'pending') return { category: 'pending', label: 'Pending' };
  if (norm === 'approved') return { category: 'approved', label: 'Approved' };
  return { category: 'unknown', label: `Unrecognized (${raw.trim()})` };
}

export function formatMcqDifficultyLabel(raw: string): string {
  const norm = raw.trim().toLowerCase();
  if (norm === 'easy') return 'Easy';
  if (norm === 'medium') return 'Medium';
  if (norm === 'hard') return 'Hard';
  return raw.trim() || 'Unknown';
}

/**
 * Mirrors backend validate_stored_mcq_question() without exposing question text,
 * answer options, or correct_answer in issue messages.
 */
export function getStoredMcqContentIssues(record: {
  question_text: string;
  skill_tag: string;
  topic: string | null;
  difficulty_level: string;
  question_type: string;
  option_a: string | null;
  option_b: string | null;
  option_c: string | null;
  option_d: string | null;
  correct_answer: string | null;
}): string[] {
  const issues: string[] = [];

  if (record.question_type.trim() !== 'MCQ') {
    issues.push('Unsupported question type (only MCQ can be approved here).');
  }

  const diffNorm = record.difficulty_level.trim().toLowerCase();
  if (!(MCQ_DIFFICULTY_VALUES as readonly string[]).includes(diffNorm)) {
    issues.push('Invalid difficulty level for MCQ approval.');
  }

  const qText = record.question_text.trim();
  if (!qText) {
    issues.push('Question text is empty.');
  } else if (codePointLength(qText) > MAX_MCQ_QUESTION_TEXT_LENGTH) {
    issues.push(`Question text exceeds ${MAX_MCQ_QUESTION_TEXT_LENGTH} characters.`);
  }

  const skill = record.skill_tag.trim();
  if (!skill) {
    issues.push('Skill tag is empty.');
  } else if (codePointLength(skill) > MAX_MCQ_SKILL_TAG_LENGTH) {
    issues.push(`Skill tag exceeds ${MAX_MCQ_SKILL_TAG_LENGTH} characters.`);
  }

  if (record.topic !== null && codePointLength(record.topic.trim()) > MAX_MCQ_TOPIC_LENGTH) {
    issues.push(`Topic exceeds ${MAX_MCQ_TOPIC_LENGTH} characters.`);
  }

  const rawOpts = [
    { key: 'A', val: record.option_a },
    { key: 'B', val: record.option_b },
    { key: 'C', val: record.option_c },
    { key: 'D', val: record.option_d },
  ];
  const validTrimmed: string[] = [];
  for (const opt of rawOpts) {
    const trimmed = typeof opt.val === 'string' ? opt.val.trim() : '';
    if (!trimmed) {
      issues.push(`Option ${opt.key} is missing or empty.`);
    } else if (codePointLength(trimmed) > MAX_MCQ_OPTION_LENGTH) {
      issues.push(`Option ${opt.key} exceeds ${MAX_MCQ_OPTION_LENGTH} characters.`);
    } else {
      validTrimmed.push(trimmed);
    }
  }
  if (validTrimmed.length === 4) {
    const folded = validTrimmed.map((o) => foldForCaseInsensitiveMatch(o));
    if (new Set(folded).size !== 4) {
      issues.push('All four answer options must be distinct.');
    }
  }

  const ansNorm =
    typeof record.correct_answer === 'string'
      ? record.correct_answer.trim().toUpperCase()
      : '';
  if (!(MCQ_ANSWER_KEYS as readonly string[]).includes(ansNorm)) {
    issues.push('Stored correct answer must be A, B, C, or D.');
  }

  return issues;
}

export function canApproveMcqQuestion(
  question: Pick<AdminMcqQuestion, 'validation_status_category' | 'content_issues'>
): boolean {
  return (
    question.validation_status_category === 'pending' &&
    question.content_issues.length === 0
  );
}

/**
 * Strictly validate structural shape of one QuestionOut object from the backend.
 * Legacy content-rule failures are captured in `content_issues` instead of hiding
 * the record from administrators.
 * Unexpected sensitive fields are stripped via allow-list copying.
 */
export function parseAdminMcqItem(raw: unknown): AdminMcqItemParseResult {
  if (!isRecord(raw)) {
    return { status: 'invalid', reason: 'Malformed question record in response.' };
  }
  if (!isPositiveSafeInt(raw.question_id)) {
    return { status: 'invalid', reason: 'Invalid question_id in question response.' };
  }
  if (typeof raw.question_text !== 'string') {
    return { status: 'invalid', reason: 'Invalid question_text in question response.' };
  }
  if (typeof raw.skill_tag !== 'string') {
    return { status: 'invalid', reason: 'Invalid skill_tag in question response.' };
  }
  if (typeof raw.difficulty_level !== 'string') {
    return { status: 'invalid', reason: 'Invalid difficulty_level in question response.' };
  }
  if (typeof raw.question_type !== 'string') {
    return { status: 'invalid', reason: 'Invalid question_type in question response.' };
  }

  const topic = normalizeOptionalString(raw.topic);
  const optA = normalizeOptionalString(raw.option_a);
  const optB = normalizeOptionalString(raw.option_b);
  const optC = normalizeOptionalString(raw.option_c);
  const optD = normalizeOptionalString(raw.option_d);
  const correctAnswer = normalizeOptionalString(raw.correct_answer);
  const validationStatus = normalizeOptionalString(raw.validation_status);
  const createdAt = normalizeOptionalString(raw.created_at);

  if (
    !topic.ok ||
    !optA.ok ||
    !optB.ok ||
    !optC.ok ||
    !optD.ok ||
    !correctAnswer.ok ||
    !validationStatus.ok ||
    !createdAt.ok
  ) {
    return { status: 'invalid', reason: 'Unexpected field type in question record.' };
  }

  let createdBy: number | null = null;
  if (raw.created_by !== null && raw.created_by !== undefined) {
    if (
      typeof raw.created_by !== 'number' ||
      !Number.isFinite(raw.created_by) ||
      !Number.isSafeInteger(raw.created_by)
    ) {
      return { status: 'invalid', reason: 'Invalid created_by in question record.' };
    }
    createdBy = raw.created_by;
  }

  const statusClassified = classifyMcqValidationStatus(validationStatus.value);
  const baseFields = {
    question_text: raw.question_text,
    skill_tag: raw.skill_tag,
    topic: topic.value,
    difficulty_level: raw.difficulty_level,
    question_type: raw.question_type,
    option_a: optA.value,
    option_b: optB.value,
    option_c: optC.value,
    option_d: optD.value,
    correct_answer: correctAnswer.value,
  };

  return {
    status: 'ok',
    data: {
      question_id: raw.question_id,
      ...baseFields,
      validation_status: validationStatus.value,
      validation_status_category: statusClassified.category,
      created_by: createdBy,
      created_at: createdAt.value,
      content_issues: getStoredMcqContentIssues(baseFields),
    },
  };
}

/**
 * Parse bare JSON array returned by GET /admin/questions.
 * Rejects wrapped envelopes or non-array payloads.
 */
export function parseAdminMcqListResponse(raw: unknown): AdminMcqListParseResult {
  if (!Array.isArray(raw)) {
    return {
      status: 'invalid',
      reason: 'Unexpected question-bank response format (expected a JSON list).',
    };
  }

  const seenIds = new Set<number>();
  const rows: AdminMcqQuestion[] = [];

  for (const item of raw) {
    const parsed = parseAdminMcqItem(item);
    if (parsed.status === 'invalid') {
      return parsed;
    }
    if (seenIds.has(parsed.data.question_id)) {
      return {
        status: 'invalid',
        reason: 'Duplicate question_id returned in question-bank response.',
      };
    }
    seenIds.add(parsed.data.question_id);
    rows.push(parsed.data);
  }

  // Deterministic ordering by question_id ascending (matches backend).
  rows.sort((a, b) => a.question_id - b.question_id);
  return { status: 'ok', data: rows };
}

/**
 * Validate MCQ creation draft mirroring backend QuestionCreate rules exactly.
 * Never truncates inputs; never exposes submitted question text or answers in errors.
 */
export function validateMcqCreateDraft(draft: McqCreateDraft): {
  errors: McqFieldErrors;
  payload: McqCreatePayload | null;
} {
  const errors: McqFieldErrors = {};

  const questionText = draft.question_text.trim();
  if (!questionText) {
    errors.question_text = 'Question text is required.';
  } else if (codePointLength(questionText) > MAX_MCQ_QUESTION_TEXT_LENGTH) {
    errors.question_text = `Question text must be ${MAX_MCQ_QUESTION_TEXT_LENGTH} characters or fewer.`;
  }

  const skillTag = draft.skill_tag.trim();
  if (!skillTag) {
    errors.skill_tag = 'Skill tag is required.';
  } else if (codePointLength(skillTag) > MAX_MCQ_SKILL_TAG_LENGTH) {
    errors.skill_tag = `Skill tag must be ${MAX_MCQ_SKILL_TAG_LENGTH} characters or fewer.`;
  }

  const topicTrimmed = draft.topic.trim();
  if (codePointLength(topicTrimmed) > MAX_MCQ_TOPIC_LENGTH) {
    errors.topic = `Topic must be ${MAX_MCQ_TOPIC_LENGTH} characters or fewer.`;
  }

  const diffNorm = draft.difficulty_level.trim().toLowerCase();
  if (!(MCQ_DIFFICULTY_VALUES as readonly string[]).includes(diffNorm)) {
    errors.difficulty_level = 'Select easy, medium, or hard.';
  }

  const optKeys = ['option_a', 'option_b', 'option_c', 'option_d'] as const;
  const optLabels: Record<(typeof optKeys)[number], string> = {
    option_a: 'Option A',
    option_b: 'Option B',
    option_c: 'Option C',
    option_d: 'Option D',
  };
  const trimmedOpts: Record<(typeof optKeys)[number], string> = {
    option_a: draft.option_a.trim(),
    option_b: draft.option_b.trim(),
    option_c: draft.option_c.trim(),
    option_d: draft.option_d.trim(),
  };

  for (const key of optKeys) {
    const val = trimmedOpts[key];
    if (!val) {
      errors[key] = `${optLabels[key]} is required.`;
    } else if (codePointLength(val) > MAX_MCQ_OPTION_LENGTH) {
      errors[key] = `${optLabels[key]} must be ${MAX_MCQ_OPTION_LENGTH} characters or fewer.`;
    }
  }

  // Conservative Unicode case-folding duplicate detection (Python backend casefold() remains authoritative).
  const firstIndexByFolded = new Map<string, (typeof optKeys)[number]>();
  for (const key of optKeys) {
    const val = trimmedOpts[key];
    if (!val || codePointLength(val) > MAX_MCQ_OPTION_LENGTH) continue;
    const folded = foldForCaseInsensitiveMatch(val);
    const prevKey = firstIndexByFolded.get(folded);
    if (prevKey) {
      errors[key] = `${optLabels[key]} must differ from ${optLabels[prevKey]} (case-insensitive).`;
    } else {
      firstIndexByFolded.set(folded, key);
    }
  }

  const ansNorm = draft.correct_answer.trim().toUpperCase();
  if (!(MCQ_ANSWER_KEYS as readonly string[]).includes(ansNorm)) {
    errors.correct_answer = 'Select the correct answer option (A, B, C, or D).';
  } else {
    const ansField = `option_${ansNorm.toLowerCase()}` as (typeof optKeys)[number];
    if (!trimmedOpts[ansField]) {
      errors.correct_answer = `Option ${ansNorm} must be filled in before selecting it as the correct answer.`;
    }
  }

  if (Object.keys(errors).length > 0) {
    return { errors, payload: null };
  }

  return {
    errors: {},
    payload: {
      question_text: questionText,
      skill_tag: skillTag,
      topic: topicTrimmed.length > 0 ? topicTrimmed : null,
      difficulty_level: diffNorm as McqDifficulty,
      question_type: 'MCQ',
      option_a: trimmedOpts.option_a,
      option_b: trimmedOpts.option_b,
      option_c: trimmedOpts.option_c,
      option_d: trimmedOpts.option_d,
      correct_answer: ansNorm as McqAnswerKey,
    },
  };
}

export function computeAdminMcqSummary(rows: readonly AdminMcqQuestion[]): AdminMcqSummary {
  const s: AdminMcqSummary = {
    total: rows.length,
    pending: 0,
    approved: 0,
    other_status: 0,
    invalid_content: 0,
    easy: 0,
    medium: 0,
    hard: 0,
  };
  for (const r of rows) {
    if (r.validation_status_category === 'pending') s.pending += 1;
    else if (r.validation_status_category === 'approved') s.approved += 1;
    else s.other_status += 1;

    if (r.content_issues.length > 0) s.invalid_content += 1;

    const d = r.difficulty_level.trim().toLowerCase();
    if (d === 'easy') s.easy += 1;
    else if (d === 'medium') s.medium += 1;
    else if (d === 'hard') s.hard += 1;
  }
  return s;
}

export function getAvailableMcqSkills(rows: readonly AdminMcqQuestion[]): string[] {
  const set = new Set<string>();
  for (const r of rows) {
    const trimmed = r.skill_tag.trim();
    if (trimmed) set.add(trimmed);
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b));
}

export type McqStatusFilter = 'all' | 'pending' | 'approved' | 'invalid' | 'other';
export type McqDifficultyFilter = 'all' | 'easy' | 'medium' | 'hard';

/**
 * Filter MCQs locally. Intentionally excludes `correct_answer` from ordinary
 * directory search so answers are not probed via search input.
 */
export function filterAdminMcqQuestions(
  rows: readonly AdminMcqQuestion[],
  query: string,
  statusFilter: McqStatusFilter,
  difficultyFilter: McqDifficultyFilter,
  skillFilter: string
): AdminMcqQuestion[] {
  const q = query.trim().toLowerCase();
  const skillNorm = skillFilter.trim().toLowerCase();
  return rows.filter((row) => {
    if (statusFilter === 'pending' && row.validation_status_category !== 'pending') return false;
    if (statusFilter === 'approved' && row.validation_status_category !== 'approved') return false;
    if (statusFilter === 'other' && row.validation_status_category !== 'unknown') return false;
    if (statusFilter === 'invalid' && row.content_issues.length === 0) return false;

    if (
      difficultyFilter !== 'all' &&
      row.difficulty_level.trim().toLowerCase() !== difficultyFilter
    ) {
      return false;
    }

    if (skillNorm && skillNorm !== 'all' && row.skill_tag.trim().toLowerCase() !== skillNorm) {
      return false;
    }

    if (!q) return true;
    const fields = [row.question_text, row.skill_tag, row.topic, String(row.question_id)];
    return fields.some((f) => f && f.toLowerCase().includes(q));
  });
}
