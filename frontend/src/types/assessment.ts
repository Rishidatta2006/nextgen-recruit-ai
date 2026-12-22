export const MAX_AI_ANSWER_LENGTH = 10000;
export const VALID_MCQ_ANSWERS = ['A', 'B', 'C', 'D'] as const;
export type McqChoice = (typeof VALID_MCQ_ANSWERS)[number];

export type AssessmentErrorKind =
  | 'disabled'
  | 'unavailable'
  | 'expired'
  | 'blocked'
  | 'duplicate'
  | 'forbidden'
  | 'not_found'
  | 'validation'
  | 'network'
  | 'timeout'
  | 'server'
  | 'unknown';

export interface AssessmentApiError {
  kind: AssessmentErrorKind;
  status: number | null;
  message: string;
}

export interface ExamQuestionItem {
  question_id: number;
  question_text: string;
  skill_tag: string;
  difficulty_level: string;
  question_type: string;
  option_a: string | null;
  option_b: string | null;
  option_c: string | null;
  option_d: string | null;
}

export type AssessmentPhase = 'mcq' | 'coding' | 'completed';
export type ExamSessionStatus = 'in_progress' | 'submitted' | 'expired';

export interface ExamStartData {
  exam_id: number;
  application_id: number;
  total_questions: number;
  questions: ExamQuestionItem[];
  assessment_phase: AssessmentPhase;
  has_coding_phase: boolean;
  expires_at: string | null;
}

export interface AssessmentAvailability {
  mcq_enabled: boolean;
  coding_enabled: boolean;
  ai_interview_enabled: boolean;
}

export const UNAVAILABLE_ASSESSMENT_AVAILABILITY: AssessmentAvailability = {
  mcq_enabled: false,
  coding_enabled: false,
  ai_interview_enabled: false,
};

export interface ExamMcqSummaryData {
  score: number;
  total_questions: number;
  percentage: number;
  status: 'pass' | 'fail';
}

export interface ExamSessionData {
  exam_id: number;
  application_id: number;
  status: ExamSessionStatus;
  assessment_phase: AssessmentPhase;
  has_coding_phase: boolean;
  expires_at: string | null;
  total_questions: number;
  questions: ExamQuestionItem[];
  mcq_result: ExamMcqSummaryData | null;
}

export interface ExamSubmitAnswerItem {
  question_id: number;
  answer: McqChoice;
}

export interface ExamResultData {
  exam_id: number;
  score: number;
  total_questions: number;
  percentage: number;
  status: string;
  shortlisted: boolean;
  assessment_phase: AssessmentPhase;
  message: string | null;
}

export interface CodingQuestionData {
  id: number;
  title: string;
  description: string;
  difficulty: string;
  allowed_languages: string[];
  input_format: string | null;
  output_format: string | null;
  constraints: string | null;
  sample_input: string | null;
  sample_output: string | null;
  time_limit: number | null;
  question_number: number;
  total_questions: number;
}

export interface RunCodeResultData {
  stdout: string | null;
  stderr: string | null;
  compile_output: string | null;
  execution_time: number | null;
  status: string;
  status_description: string | null;
}

export interface SanitizedTestResultItem {
  id: number | string | null;
  passed: boolean;
  status: string | null;
  time: number | string | null;
  memory: number | string | null;
}

export interface ExamCodeSubmitData {
  submission_id: number | null;
  passed_tests: number | null;
  total_tests: number | null;
  score: number | null;
  status: string;
  execution_time: number | null;
  has_next_question: boolean;
  message: string | null;
  test_results: SanitizedTestResultItem[];
  error_kind: string | null;
}

export interface AiInterviewDisclosure {
  input_mode: string;
  monitoring_enabled: boolean;
  camera_required: boolean;
  microphone_required: boolean;
  ai_processing: string;
  ai_limitations: string;
  human_review: string;
  support: string;
}

export interface AiInterviewEvaluation {
  evaluation_available: boolean;
  score: number | null;
  confidence_score: number | null;
  skill_match_score: number | null;
  clarity_score: number | null;
  reasoning_score: number | null;
  consistency_score: number | null;
  feedback: string;
  strength: string;
  weakness: string;
}

export interface AiInterviewStartData {
  session_id: number;
  question_number: number;
  max_questions: number;
  first_question: string;
  time_allowed_s: number;
  question_difficulty: string;
  question_type: string;
  status: 'started' | 'resumed';
  job_title: string | null;
  candidate_name: string | null;
  input_mode: string;
  monitoring_enabled: boolean;
  ai_disclosure: AiInterviewDisclosure | null;
}

export interface AiInterviewSummaryCore {
  input_mode: string;
  monitoring_enabled: boolean;
  human_review_required: boolean;
  overall_score: number | null;
  performance_score: number | null;
  total_answers: number;
  evaluated_answers: number;
  ai_evaluation_available: boolean;
  ai_disclosure: AiInterviewDisclosure | null;
  summary: string;
}

export interface AiInterviewSubmitData {
  session_id: number;
  question_number: number;
  transcript: string;
  response_text: string;
  input_mode: string;
  monitoring_enabled: boolean;
  ai_disclosure: AiInterviewDisclosure | null;
  evaluation: AiInterviewEvaluation;
  interview_complete: boolean;
  summary: AiInterviewSummaryCore | null;
  next_question: string | null;
  next_question_type: string | null;
  next_question_difficulty: string | null;
  next_question_time: number | null;
  next_question_number: number | null;
  questions_remaining: number | null;
}

export interface AiInterviewStatusData {
  session_id: number;
  status: string;
  total_questions: number;
  max_questions: number;
  job_title: string | null;
  candidate_name: string | null;
  overall_score: number | null;
  performance_score: number | null;
  next_question: string | null;
  input_mode: string;
  monitoring_enabled: boolean;
  ai_disclosure: AiInterviewDisclosure | null;
}

export interface AiInterviewFinishData {
  session_id: number;
  status: string;
  input_mode: string;
  monitoring_enabled: boolean;
  ai_disclosure: AiInterviewDisclosure | null;
  summary: AiInterviewSummaryCore;
}

export interface AiInterviewAnswerDetail {
  question_number: number;
  question: string;
  question_type: string | null;
  question_difficulty: string | null;
  transcript: string;
  score: number | null;
  confidence_score: number | null;
  skill_match_score: number | null;
  clarity_score: number | null;
  reasoning_score: number | null;
  consistency_score: number | null;
  feedback: string;
  strength: string;
  weakness: string;
}

export interface AiInterviewFullSummaryData {
  session_id: number;
  candidate_name: string | null;
  job_title: string | null;
  overall_score: number | null;
  performance_score: number | null;
  total_questions: number;
  input_mode: string;
  monitoring_enabled: boolean;
  ai_disclosure: AiInterviewDisclosure | null;
  summary: AiInterviewSummaryCore | null;
  answers: AiInterviewAnswerDetail[];
}

export interface AiInterviewSessionListItem {
  session_id: number;
  application_id: number;
  job_title: string | null;
  status: string;
  total_questions: number;
  max_questions: number;
  overall_score: number | null;
  performance_score: number | null;
  input_mode: string;
  monitoring_enabled: boolean;
  created_at: string;
}

export type AiEvaluationCoverage = 'complete' | 'partial' | 'unavailable';

export const DEFAULT_AI_DISCLOSURE: AiInterviewDisclosure = {
  input_mode: 'text',
  monitoring_enabled: false,
  camera_required: false,
  microphone_required: false,
  ai_processing:
    'This interview is text-based. Your written responses may be processed by an optional automated AI system solely to assist with structured feedback.',
  ai_limitations:
    'Automated AI feedback is optional, may be unavailable or imperfect, and is never treated as a hiring, rejection, or integrity decision. Service errors never count against you.',
  human_review:
    'A human recruiter reviews completed interviews and makes all final hiring decisions.',
  support:
    'Contact the recruitment team or platform support for assistance or accommodations.',
};

// ── Primitive helpers ─────────────────────────────────────────────────────────

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asPositiveInt(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
    ? value
    : null;
}

function asNonNegativeInt(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    ? value
    : null;
}

function asFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function asNullableFiniteNumber(value: unknown): number | null | undefined {
  if (value === null || value === undefined) return null;
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function asNullableString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function asNonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value : null;
}

function asPhase(value: unknown): AssessmentPhase | null {
  if (value === 'mcq' || value === 'coding' || value === 'completed') {
    return value;
  }
  return null;
}

function asExamStatus(value: unknown): ExamSessionStatus | null {
  if (value === 'in_progress' || value === 'submitted' || value === 'expired') {
    return value;
  }
  return null;
}

export function parsePositiveRouteId(raw: string | undefined): number | null {
  if (!raw || !/^\d+$/.test(raw)) return null;
  const num = Number.parseInt(raw, 10);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
}

// ── Exam & Coding parsers ─────────────────────────────────────────────────────

function parseExamQuestion(raw: unknown): ExamQuestionItem | null {
  if (!isRecord(raw)) return null;
  const question_id = asPositiveInt(raw.question_id);
  const question_text = asNonEmptyString(raw.question_text);
  const skill_tag = typeof raw.skill_tag === 'string' ? raw.skill_tag : '';
  const difficulty_level = typeof raw.difficulty_level === 'string' ? raw.difficulty_level : '';
  const question_type = typeof raw.question_type === 'string' ? raw.question_type : 'MCQ';
  if (question_id === null || question_text === null) return null;
  return {
    question_id,
    question_text,
    skill_tag,
    difficulty_level,
    question_type,
    option_a: asNullableString(raw.option_a),
    option_b: asNullableString(raw.option_b),
    option_c: asNullableString(raw.option_c),
    option_d: asNullableString(raw.option_d),
  };
}

export function parseExamStartResponse(raw: unknown): ExamStartData | null {
  if (!isRecord(raw) || !Array.isArray(raw.questions)) return null;
  const exam_id = asPositiveInt(raw.exam_id);
  const application_id = asPositiveInt(raw.application_id);
  const total_questions = asNonNegativeInt(raw.total_questions);
  const assessment_phase = asPhase(raw.assessment_phase ?? 'mcq');
  if (
    exam_id === null ||
    application_id === null ||
    total_questions === null ||
    assessment_phase === null
  ) {
    return null;
  }
  const questions: ExamQuestionItem[] = [];
  for (const item of raw.questions) {
    const parsed = parseExamQuestion(item);
    if (!parsed) return null;
    questions.push(parsed);
  }
  return {
    exam_id,
    application_id,
    total_questions,
    questions,
    assessment_phase,
    has_coding_phase: raw.has_coding_phase === true,
    expires_at: asNullableString(raw.expires_at),
  };
}

export function parseAssessmentAvailabilityResponse(
  raw: unknown
): AssessmentAvailability | null {
  if (!isRecord(raw) || raw.success !== true || !isRecord(raw.data)) {
    return null;
  }
  const { mcq_enabled, coding_enabled, ai_interview_enabled } = raw.data;
  if (
    typeof mcq_enabled !== 'boolean' ||
    typeof coding_enabled !== 'boolean' ||
    typeof ai_interview_enabled !== 'boolean'
  ) {
    return null;
  }
  return { mcq_enabled, coding_enabled, ai_interview_enabled };
}

function parseExamMcqSummary(raw: unknown): ExamMcqSummaryData | null {
  if (!isRecord(raw)) return null;
  const score = asNonNegativeInt(raw.score);
  const total_questions = asPositiveInt(raw.total_questions);
  const percentage = asFiniteNumber(raw.percentage);
  const status = raw.status === 'pass' || raw.status === 'fail' ? raw.status : null;
  if (
    score === null ||
    total_questions === null ||
    score > total_questions ||
    percentage === null ||
    status === null
  ) {
    return null;
  }
  return { score, total_questions, percentage, status };
}

export function parseExamSessionResponse(raw: unknown): ExamSessionData | null {
  if (!isRecord(raw) || !Array.isArray(raw.questions)) return null;
  const exam_id = asPositiveInt(raw.exam_id);
  const application_id = asPositiveInt(raw.application_id);
  const status = asExamStatus(raw.status);
  const assessment_phase = asPhase(raw.assessment_phase ?? 'mcq');
  const total_questions = asNonNegativeInt(raw.total_questions);
  if (
    exam_id === null ||
    application_id === null ||
    status === null ||
    assessment_phase === null ||
    total_questions === null
  ) {
    return null;
  }
  const questions: ExamQuestionItem[] = [];
  for (const item of raw.questions) {
    const parsed = parseExamQuestion(item);
    if (!parsed) return null;
    questions.push(parsed);
  }
  return {
    exam_id,
    application_id,
    status,
    assessment_phase,
    has_coding_phase: raw.has_coding_phase === true,
    expires_at: asNullableString(raw.expires_at),
    total_questions,
    questions,
    mcq_result: parseExamMcqSummary(raw.mcq_result),
  };
}

export function parseExamResultResponse(raw: unknown): ExamResultData | null {
  if (!isRecord(raw)) return null;
  const exam_id = asPositiveInt(raw.exam_id);
  const score = asNonNegativeInt(raw.score);
  const total_questions = asNonNegativeInt(raw.total_questions);
  const percentage = asFiniteNumber(raw.percentage);
  const status = asNonEmptyString(raw.status);
  const assessment_phase = asPhase(raw.assessment_phase ?? 'completed');
  if (
    exam_id === null ||
    score === null ||
    total_questions === null ||
    percentage === null ||
    status === null ||
    assessment_phase === null
  ) {
    return null;
  }
  return {
    exam_id,
    score,
    total_questions,
    percentage,
    status,
    shortlisted: raw.shortlisted === true,
    assessment_phase,
    message: asNullableString(raw.message),
  };
}

export function buildMcqSubmitAnswers(
  questions: readonly ExamQuestionItem[],
  selectedAnswers: Readonly<Record<number, McqChoice | undefined>>
): ExamSubmitAnswerItem[] {
  const seen = new Set<number>();
  const result: ExamSubmitAnswerItem[] = [];
  for (const q of questions) {
    if (seen.has(q.question_id)) continue;
    const choice = selectedAnswers[q.question_id];
    if (choice && VALID_MCQ_ANSWERS.includes(choice)) {
      seen.add(q.question_id);
      result.push({ question_id: q.question_id, answer: choice });
    }
  }
  return result;
}

export function parseCodingQuestionResponse(raw: unknown): CodingQuestionData | null {
  if (!isRecord(raw)) return null;
  const id = asPositiveInt(raw.id);
  const title = asNonEmptyString(raw.title);
  const description = asNonEmptyString(raw.description);
  const difficulty = typeof raw.difficulty === 'string' ? raw.difficulty : 'medium';
  if (id === null || title === null || description === null) return null;

  const allowed_languages = Array.isArray(raw.allowed_languages)
    ? raw.allowed_languages.filter(
        (lang): lang is string => typeof lang === 'string' && lang.trim().length > 0
      )
    : [];

  return {
    id,
    title,
    description,
    difficulty,
    allowed_languages,
    input_format: asNullableString(raw.input_format),
    output_format: asNullableString(raw.output_format),
    constraints: asNullableString(raw.constraints),
    sample_input: asNullableString(raw.sample_input),
    sample_output: asNullableString(raw.sample_output),
    time_limit: asFiniteNumber(raw.time_limit),
    question_number: asPositiveInt(raw.question_number) ?? 1,
    total_questions: asPositiveInt(raw.total_questions) ?? 1,
  };
}

export function parseRunCodeResponse(raw: unknown): RunCodeResultData | null {
  if (!isRecord(raw)) return null;
  const status = asNonEmptyString(raw.status);
  if (!status) return null;
  return {
    stdout: asNullableString(raw.stdout),
    stderr: asNullableString(raw.stderr),
    compile_output: asNullableString(raw.compile_output),
    execution_time: asFiniteNumber(raw.execution_time),
    status,
    status_description: asNullableString(raw.status_description),
  };
}

/**
 * Explicitly strips any unexpected fields from test_results so confidential
 * hidden test inputs, expected outputs, or stdout never enter UI state.
 */
function sanitizeTestResults(raw: unknown): SanitizedTestResultItem[] {
  if (!Array.isArray(raw)) return [];
  const items: SanitizedTestResultItem[] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) continue;
    const idRaw = entry.id;
    const id =
      typeof idRaw === 'number' || typeof idRaw === 'string' ? idRaw : null;
    const timeRaw = entry.time;
    const time =
      typeof timeRaw === 'number' || typeof timeRaw === 'string' ? timeRaw : null;
    const memRaw = entry.memory;
    const memory =
      typeof memRaw === 'number' || typeof memRaw === 'string' ? memRaw : null;
    items.push({
      id,
      passed: entry.passed === true,
      status: asNullableString(entry.status),
      time,
      memory,
    });
  }
  return items;
}

export function parseExamCodeSubmitResponse(raw: unknown): ExamCodeSubmitData | null {
  if (!isRecord(raw)) return null;
  const status = asNonEmptyString(raw.status);
  if (!status) return null;
  const score = asNullableFiniteNumber(raw.score);
  if (score === undefined) return null;
  return {
    submission_id: asPositiveInt(raw.submission_id),
    passed_tests: asNonNegativeInt(raw.passed_tests),
    total_tests: asNonNegativeInt(raw.total_tests),
    score,
    status,
    execution_time: asFiniteNumber(raw.execution_time),
    has_next_question: raw.has_next_question === true,
    message: asNullableString(raw.message),
    test_results: sanitizeTestResults(raw.test_results),
    error_kind: asNullableString(raw.error_kind),
  };
}

// ── AI Interview parsers ──────────────────────────────────────────────────────

function parseDisclosure(raw: unknown): AiInterviewDisclosure | null {
  if (!isRecord(raw)) return null;
  const ai_processing = asNonEmptyString(raw.ai_processing);
  const ai_limitations = asNonEmptyString(raw.ai_limitations);
  const human_review = asNonEmptyString(raw.human_review);
  const support = asNonEmptyString(raw.support);
  if (!ai_processing || !ai_limitations || !human_review || !support) {
    return null;
  }
  return {
    input_mode: asNonEmptyString(raw.input_mode) ?? 'text',
    monitoring_enabled: raw.monitoring_enabled === true,
    camera_required: raw.camera_required === true,
    microphone_required: raw.microphone_required === true,
    ai_processing,
    ai_limitations,
    human_review,
    support,
  };
}

function parseEvaluation(raw: unknown): AiInterviewEvaluation | null {
  if (!isRecord(raw)) return null;
  const score = asNullableFiniteNumber(raw.score);
  const confidence_score = asNullableFiniteNumber(raw.confidence_score);
  const skill_match_score = asNullableFiniteNumber(raw.skill_match_score);
  const clarity_score = asNullableFiniteNumber(raw.clarity_score);
  const reasoning_score = asNullableFiniteNumber(raw.reasoning_score);
  const consistency_score = asNullableFiniteNumber(raw.consistency_score);
  if (
    score === undefined ||
    confidence_score === undefined ||
    skill_match_score === undefined ||
    clarity_score === undefined ||
    reasoning_score === undefined ||
    consistency_score === undefined
  ) {
    return null;
  }
  return {
    evaluation_available: raw.evaluation_available === true,
    score,
    confidence_score,
    skill_match_score,
    clarity_score,
    reasoning_score,
    consistency_score,
    feedback: typeof raw.feedback === 'string' ? raw.feedback : '',
    strength: typeof raw.strength === 'string' ? raw.strength : '',
    weakness: typeof raw.weakness === 'string' ? raw.weakness : '',
  };
}

function parseSummaryCore(raw: unknown): AiInterviewSummaryCore | null {
  if (!isRecord(raw)) return null;
  const overall_score = asNullableFiniteNumber(raw.overall_score);
  const performance_score = asNullableFiniteNumber(raw.performance_score);
  if (overall_score === undefined || performance_score === undefined) {
    return null;
  }
  const total_answers = asNonNegativeInt(raw.total_answers) ?? 0;
  const evaluated_answers = asNonNegativeInt(raw.evaluated_answers) ?? 0;
  return {
    input_mode: asNonEmptyString(raw.input_mode) ?? 'text',
    monitoring_enabled: raw.monitoring_enabled === true,
    human_review_required: raw.human_review_required !== false,
    overall_score,
    performance_score,
    total_answers,
    evaluated_answers,
    ai_evaluation_available: raw.ai_evaluation_available === true,
    ai_disclosure: parseDisclosure(raw.ai_disclosure),
    summary: typeof raw.summary === 'string' ? raw.summary : '',
  };
}

export function parseAiInterviewStartResponse(
  raw: unknown
): AiInterviewStartData | null {
  if (!isRecord(raw) || raw.success !== true) return null;
  const session_id = asPositiveInt(raw.session_id);
  const question_number = asPositiveInt(raw.question_number);
  const max_questions = asPositiveInt(raw.max_questions);
  const first_question = asNonEmptyString(raw.first_question);
  const status =
    raw.status === 'started' || raw.status === 'resumed' ? raw.status : null;
  if (
    session_id === null ||
    question_number === null ||
    max_questions === null ||
    first_question === null ||
    status === null
  ) {
    return null;
  }
  return {
    session_id,
    question_number,
    max_questions,
    first_question,
    time_allowed_s: asPositiveInt(raw.time_allowed_s) ?? 90,
    question_difficulty: asNonEmptyString(raw.question_difficulty) ?? 'medium',
    question_type: asNonEmptyString(raw.question_type) ?? 'technical',
    status,
    job_title: asNullableString(raw.job_title),
    candidate_name: asNullableString(raw.candidate_name),
    input_mode: asNonEmptyString(raw.input_mode) ?? 'text',
    monitoring_enabled: raw.monitoring_enabled === true,
    ai_disclosure: parseDisclosure(raw.ai_disclosure),
  };
}

export function parseAiInterviewSubmitResponse(
  raw: unknown
): AiInterviewSubmitData | null {
  if (!isRecord(raw) || raw.success !== true) return null;
  const session_id = asPositiveInt(raw.session_id);
  const question_number = asPositiveInt(raw.question_number);
  const evaluation = parseEvaluation(raw.evaluation);
  if (session_id === null || question_number === null || !evaluation) {
    return null;
  }
  const interview_complete = raw.interview_complete === true;
  return {
    session_id,
    question_number,
    transcript: typeof raw.transcript === 'string' ? raw.transcript : '',
    response_text:
      typeof raw.response_text === 'string'
        ? raw.response_text
        : typeof raw.transcript === 'string'
        ? raw.transcript
        : '',
    input_mode: asNonEmptyString(raw.input_mode) ?? 'text',
    monitoring_enabled: raw.monitoring_enabled === true,
    ai_disclosure: parseDisclosure(raw.ai_disclosure),
    evaluation,
    interview_complete,
    summary: interview_complete ? parseSummaryCore(raw.summary) : null,
    next_question: asNullableString(raw.next_question),
    next_question_type: asNullableString(raw.next_question_type),
    next_question_difficulty: asNullableString(raw.next_question_difficulty),
    next_question_time: asPositiveInt(raw.next_question_time),
    next_question_number: asPositiveInt(raw.next_question_number),
    questions_remaining: asNonNegativeInt(raw.questions_remaining),
  };
}

export function parseAiInterviewStatusResponse(
  raw: unknown
): AiInterviewStatusData | null {
  if (!isRecord(raw) || raw.success !== true) return null;
  const session_id = asPositiveInt(raw.session_id);
  const status = asNonEmptyString(raw.status);
  const total_questions = asNonNegativeInt(raw.total_questions);
  const max_questions = asPositiveInt(raw.max_questions);
  const overall_score = asNullableFiniteNumber(raw.overall_score);
  const performance_score = asNullableFiniteNumber(raw.performance_score);
  if (
    session_id === null ||
    status === null ||
    total_questions === null ||
    max_questions === null ||
    overall_score === undefined ||
    performance_score === undefined
  ) {
    return null;
  }
  return {
    session_id,
    status,
    total_questions,
    max_questions,
    job_title: asNullableString(raw.job_title),
    candidate_name: asNullableString(raw.candidate_name),
    overall_score,
    performance_score,
    next_question: asNullableString(raw.next_question),
    input_mode: asNonEmptyString(raw.input_mode) ?? 'text',
    monitoring_enabled: raw.monitoring_enabled === true,
    ai_disclosure: parseDisclosure(raw.ai_disclosure),
  };
}

export function parseAiInterviewFinishResponse(
  raw: unknown
): AiInterviewFinishData | null {
  if (!isRecord(raw) || raw.success !== true) return null;
  const session_id = asPositiveInt(raw.session_id);
  const status = asNonEmptyString(raw.status);
  const summary = parseSummaryCore(raw.summary);
  if (session_id === null || status === null || !summary) return null;
  return {
    session_id,
    status,
    input_mode: asNonEmptyString(raw.input_mode) ?? 'text',
    monitoring_enabled: raw.monitoring_enabled === true,
    ai_disclosure: parseDisclosure(raw.ai_disclosure),
    summary,
  };
}

export function parseAiInterviewFullSummaryResponse(
  raw: unknown
): AiInterviewFullSummaryData | null {
  if (!isRecord(raw) || raw.success !== true || !Array.isArray(raw.answers)) {
    return null;
  }
  const session_id = asPositiveInt(raw.session_id);
  const overall_score = asNullableFiniteNumber(raw.overall_score);
  const performance_score = asNullableFiniteNumber(raw.performance_score);
  const total_questions = asNonNegativeInt(raw.total_questions);
  if (
    session_id === null ||
    overall_score === undefined ||
    performance_score === undefined ||
    total_questions === null
  ) {
    return null;
  }
  const answers: AiInterviewAnswerDetail[] = [];
  for (const item of raw.answers) {
    if (!isRecord(item)) return null;
    const question_number = asPositiveInt(item.question_number);
    const question = typeof item.question === 'string' ? item.question : '';
    const score = asNullableFiniteNumber(item.score);
    const confidence_score = asNullableFiniteNumber(item.confidence_score);
    const skill_match_score = asNullableFiniteNumber(item.skill_match_score);
    const clarity_score = asNullableFiniteNumber(item.clarity_score);
    const reasoning_score = asNullableFiniteNumber(item.reasoning_score);
    const consistency_score = asNullableFiniteNumber(item.consistency_score);
    if (
      question_number === null ||
      score === undefined ||
      confidence_score === undefined ||
      skill_match_score === undefined ||
      clarity_score === undefined ||
      reasoning_score === undefined ||
      consistency_score === undefined
    ) {
      return null;
    }
    answers.push({
      question_number,
      question,
      question_type: asNullableString(item.question_type),
      question_difficulty: asNullableString(item.question_difficulty),
      transcript: typeof item.transcript === 'string' ? item.transcript : '',
      score,
      confidence_score,
      skill_match_score,
      clarity_score,
      reasoning_score,
      consistency_score,
      feedback: typeof item.feedback === 'string' ? item.feedback : '',
      strength: typeof item.strength === 'string' ? item.strength : '',
      weakness: typeof item.weakness === 'string' ? item.weakness : '',
    });
  }
  return {
    session_id,
    candidate_name: asNullableString(raw.candidate_name),
    job_title: asNullableString(raw.job_title),
    overall_score,
    performance_score,
    total_questions,
    input_mode: asNonEmptyString(raw.input_mode) ?? 'text',
    monitoring_enabled: raw.monitoring_enabled === true,
    ai_disclosure: parseDisclosure(raw.ai_disclosure),
    summary: parseSummaryCore(raw.summary),
    answers,
  };
}

export function parseMyAiInterviewsResponse(
  raw: unknown
): AiInterviewSessionListItem[] | null {
  if (!isRecord(raw) || raw.success !== true || !Array.isArray(raw.sessions)) {
    return null;
  }
  const sessions: AiInterviewSessionListItem[] = [];
  for (const item of raw.sessions) {
    if (!isRecord(item)) return null;
    const session_id = asPositiveInt(item.session_id);
    const application_id = asPositiveInt(item.application_id);
    const status = asNonEmptyString(item.status);
    const total_questions = asNonNegativeInt(item.total_questions);
    const max_questions = asPositiveInt(item.max_questions);
    const overall_score = asNullableFiniteNumber(item.overall_score);
    const performance_score = asNullableFiniteNumber(item.performance_score);
    if (
      session_id === null ||
      application_id === null ||
      status === null ||
      total_questions === null ||
      max_questions === null ||
      overall_score === undefined ||
      performance_score === undefined
    ) {
      return null;
    }
    sessions.push({
      session_id,
      application_id,
      job_title: asNullableString(item.job_title),
      status,
      total_questions,
      max_questions,
      overall_score,
      performance_score,
      input_mode: asNonEmptyString(item.input_mode) ?? 'text',
      monitoring_enabled: item.monitoring_enabled === true,
      created_at: typeof item.created_at === 'string' ? item.created_at : '',
    });
  }
  return sessions;
}

// ── Coverage, deadline, and error helpers ─────────────────────────────────────

/**
 * Distinguish complete AI evaluation from partial or unavailable coverage.
 * Legitimate numeric score 0 is treated as evaluated (never as missing).
 */
export function getAiEvaluationCoverage(params: {
  totalAnswers: number;
  evaluatedAnswers: number;
}): AiEvaluationCoverage {
  const total = Math.max(0, params.totalAnswers);
  const evaluated = Math.max(0, Math.min(total, params.evaluatedAnswers));
  if (total === 0 || evaluated === 0) return 'unavailable';
  if (evaluated < total) return 'partial';
  return 'complete';
}

export function deriveCoverageFromAnswers(
  answers: readonly { score: number | null }[],
  fallbackSummary?: AiInterviewSummaryCore | null
): { totalAnswers: number; evaluatedAnswers: number; coverage: AiEvaluationCoverage } {
  if (answers.length > 0) {
    const totalAnswers = answers.length;
    const evaluatedAnswers = answers.filter(
      (a) => typeof a.score === 'number' && Number.isFinite(a.score)
    ).length;
    return {
      totalAnswers,
      evaluatedAnswers,
      coverage: getAiEvaluationCoverage({ totalAnswers, evaluatedAnswers }),
    };
  }
  if (fallbackSummary) {
    const totalAnswers = fallbackSummary.total_answers;
    const evaluatedAnswers = fallbackSummary.evaluated_answers;
    return {
      totalAnswers,
      evaluatedAnswers,
      coverage: getAiEvaluationCoverage({ totalAnswers, evaluatedAnswers }),
    };
  }
  return { totalAnswers: 0, evaluatedAnswers: 0, coverage: 'unavailable' };
}

export function getRemainingDeadlineMs(
  expiresAtIso: string | null | undefined,
  nowMs: number = Date.now()
): number | null {
  if (!expiresAtIso) return null;
  const parsed = Date.parse(expiresAtIso);
  if (!Number.isFinite(parsed)) return null;
  return parsed - nowMs;
}

export function formatRemainingDuration(remainingMs: number): string {
  if (remainingMs <= 0) return '00:00';
  const totalSeconds = Math.ceil(remainingMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function formatUtcDateTime(iso: string | null | undefined): string {
  if (!iso) return 'Not specified';
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return iso;
  return new Date(parsed).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

function isSafeDetailMessage(detail: unknown): detail is string {
  if (typeof detail !== 'string') return false;
  const trimmed = detail.trim();
  if (!trimmed || trimmed.length > 320) return false;
  if (/traceback|sqlalchemy|pymysql|exception|select\s+.+from/i.test(trimmed)) {
    return false;
  }
  return true;
}

/**
 * Classifies backend assessment & AI interview HTTP/network errors while
 * preserving safe, actionable server messages for disabled/expired/unavailable states.
 */
export function classifyAssessmentHttpError(
  status: number | null,
  detail: unknown,
  options?: { isNetworkError?: boolean; isTimeout?: boolean; fallbackMessage?: string }
): AssessmentApiError {
  const safeDetail = isSafeDetailMessage(detail) ? detail.trim() : null;
  const lower = (safeDetail ?? '').toLowerCase();

  if (options?.isTimeout) {
    return {
      kind: 'timeout',
      status: null,
      message: 'The request timed out. Your current answers have been preserved. Please try again.',
    };
  }

  if (options?.isNetworkError || status === null) {
    return {
      kind: 'network',
      status: null,
      message:
        options?.fallbackMessage ||
        'Unable to reach the server. Check your connection and try again.',
    };
  }

  if (status === 503) {
    if (lower.includes('currently disabled') || lower.includes('disabled pending') || lower.includes('disabled and unavailable')) {
      return {
        kind: 'disabled',
        status,
        message:
          safeDetail ||
          'This workflow is currently disabled by platform configuration.',
      };
    }
    return {
      kind: 'unavailable',
      status,
      message:
        safeDetail ||
        'This service is temporarily unavailable. Please try again later or contact support if your deadline is affected.',
    };
  }

  if (status === 409) {
    if (lower.includes('deadline') || lower.includes('elapsed') || lower.includes('expired')) {
      return {
        kind: 'expired',
        status,
        message:
          safeDetail ||
          'The assessment deadline has elapsed. Contact platform support for technical interruptions or accommodations.',
      };
    }
    return {
      kind: 'duplicate',
      status,
      message:
        safeDetail ||
        'This action conflicts with the current session state. Refresh to view the latest status.',
    };
  }

  if (status === 403) {
    if (lower.includes('blocked')) {
      return {
        kind: 'blocked',
        status,
        message:
          safeDetail ||
          'This session is currently blocked. Contact platform support for assistance.',
      };
    }
    return {
      kind: 'forbidden',
      status,
      message:
        safeDetail ||
        'You do not have permission to access this assessment.',
    };
  }

  if (status === 404) {
    return {
      kind: 'not_found',
      status,
      message: safeDetail || 'The requested assessment session was not found.',
    };
  }

  if (status === 400 || status === 422) {
    return {
      kind: 'validation',
      status,
      message: safeDetail || 'Please review your input and try again.',
    };
  }

  if (status >= 500) {
    return {
      kind: 'server',
      status,
      message:
        'The server encountered an error. Your unsent answers have been preserved. Please try again later.',
    };
  }

  return {
    kind: 'unknown',
    status,
    message:
      safeDetail ||
      options?.fallbackMessage ||
      'The request could not be completed. Please try again.',
  };
}

/**
 * Simple single-flight mutation guard so rapid double-clicks or Enter presses
 * never send duplicate requests.
 */
export function createSubmissionLock() {
  let locked = false;
  return {
    isLocked(): boolean {
      return locked;
    },
    async run<T>(task: () => Promise<T>): Promise<{ executed: true; value: T } | { executed: false }> {
      if (locked) return { executed: false };
      locked = true;
      try {
        const value = await task();
        return { executed: true, value };
      } finally {
        locked = false;
      }
    },
  };
}
