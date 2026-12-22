import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMcqSubmitAnswers,
  classifyAssessmentHttpError,
  createSubmissionLock,
  deriveCoverageFromAnswers,
  formatRemainingDuration,
  getAiEvaluationCoverage,
  getRemainingDeadlineMs,
  parseAiInterviewFinishResponse,
  parseAiInterviewFullSummaryResponse,
  parseAiInterviewStartResponse,
  parseAiInterviewStatusResponse,
  parseAiInterviewSubmitResponse,
  parseAssessmentAvailabilityResponse,
  parseCodingQuestionResponse,
  parseExamCodeSubmitResponse,
  parseExamResultResponse,
  parseExamSessionResponse,
  parseExamStartResponse,
  parseMyAiInterviewsResponse,
  parsePositiveRouteId,
  parseRunCodeResponse,
} from '../src/types/assessment.ts';

describe('assessment route & contract parsers', () => {
  it('validates positive numeric route identifiers strictly', () => {
    assert.equal(parsePositiveRouteId('42'), 42);
    assert.equal(parsePositiveRouteId('0'), null);
    assert.equal(parsePositiveRouteId('-5'), null);
    assert.equal(parsePositiveRouteId('42abc'), null);
    assert.equal(parsePositiveRouteId(undefined), null);
  });

  it('parses exam start, resume session, and MCQ result transitions cleanly', () => {
    const start = parseExamStartResponse({
      exam_id: 12,
      application_id: 7,
      total_questions: 1,
      assessment_phase: 'mcq',
      has_coding_phase: true,
      expires_at: '2026-12-22T12:00:00Z',
      questions: [
        {
          question_id: 101,
          question_text: 'What is HTTP 409?',
          skill_tag: 'HTTP',
          difficulty_level: 'easy',
          question_type: 'MCQ',
          option_a: 'OK',
          option_b: 'Conflict',
          option_c: 'Not Found',
          option_d: 'Created',
        },
      ],
    });
    assert.equal(start?.exam_id, 12);
    assert.equal(start?.has_coding_phase, true);
    assert.equal(parseExamStartResponse({ exam_id: 0, questions: [] }), null);

    // Resume in coding phase with empty MCQ list
    const codingResume = parseExamSessionResponse({
      exam_id: 12,
      application_id: 7,
      status: 'in_progress',
      assessment_phase: 'coding',
      has_coding_phase: true,
      expires_at: '2026-12-22T12:00:00Z',
      total_questions: 0,
      questions: [],
    });
    assert.equal(codingResume?.assessment_phase, 'coding');
    assert.equal(codingResume?.status, 'in_progress');

    // Legitimate 0 score preserved on MCQ result
    const zeroResult = parseExamResultResponse({
      exam_id: 12,
      score: 0,
      total_questions: 8,
      percentage: 0,
      status: 'fail',
      shortlisted: false,
      assessment_phase: 'coding',
      message: 'MCQ phase submitted. Proceed to the coding phase.',
    });
    assert.equal(zeroResult?.score, 0);
    assert.equal(zeroResult?.percentage, 0);
    assert.equal(zeroResult?.assessment_phase, 'coding');
    assert.equal(zeroResult?.shortlisted, false);

    // Build submit payload: deduplicates and skips unanswered questions
    const payload = buildMcqSubmitAnswers(
      [
        ...start.questions,
        ...start.questions, // duplicate guard
        {
          question_id: 102,
          question_text: 'Unanswered Q',
          skill_tag: 'SQL',
          difficulty_level: 'medium',
          question_type: 'MCQ',
          option_a: 'A',
          option_b: 'B',
          option_c: 'C',
          option_d: 'D',
        },
      ],
      { 101: 'B', 102: undefined }
    );
    assert.deepEqual(payload, [{ question_id: 101, answer: 'B' }]);
  });

  it('parses coding question, run result, and strips confidential hidden test fields', () => {
    const q = parseCodingQuestionResponse({
      id: 9,
      title: 'Two Sum',
      description: 'Return indices.',
      difficulty: 'easy',
      allowed_languages: ['python', 'javascript'],
      input_format: 'Array and target',
      output_format: 'Indices',
      constraints: 'n >= 2',
      sample_input: '2 7 11 15\n9\n',
      sample_output: '0 1\n',
      time_limit: 1.5,
      question_number: 1,
      total_questions: 1,
      hidden_test_cases: [{ input: 'secret', expected_output: '42' }],
    });
    assert.equal(q?.sample_input, '2 7 11 15\n9\n');
    assert.equal('hidden_test_cases' in q, false);

    const run = parseRunCodeResponse({
      stdout: '0 1\n',
      stderr: null,
      compile_output: null,
      execution_time: 0.04,
      status: 'success',
      status_description: 'Accepted',
    });
    assert.equal(run?.stdout, '0 1\n');
    assert.equal(parseRunCodeResponse({ stdout: 'hi' }), null);

    // Strips stdout/stderr/expected_output from hidden test results and preserves 0 score
    const submitted = parseExamCodeSubmitResponse({
      submission_id: 55,
      passed_tests: 0,
      total_tests: 3,
      score: 0,
      status: 'failed',
      execution_time: 0.12,
      has_next_question: false,
      message: '0 of 3 test cases passed.',
      test_results: [
        {
          id: 1,
          passed: false,
          status: 'Wrong Answer',
          time: '0.02',
          memory: 1024,
          stdout: 'SECRET_STDOUT',
          expected_output: 'SECRET_EXPECTED',
          input: 'SECRET_INPUT',
        },
      ],
    });
    assert.equal(submitted?.score, 0);
    assert.equal(submitted?.passed_tests, 0);
    assert.deepEqual(submitted?.test_results, [
      { id: 1, passed: false, status: 'Wrong Answer', time: '0.02', memory: 1024 },
    ]);
  });
});

describe('AI interview contract parsers & evaluation coverage', () => {
  it('parses start, submit, status, finish, list, and full summary preserving 0 vs null', () => {
    const start = parseAiInterviewStartResponse({
      success: true,
      session_id: 3,
      question_number: 1,
      max_questions: 5,
      first_question: 'Tell me about yourself.',
      time_allowed_s: 60,
      question_difficulty: 'simple',
      question_type: 'behavioral',
      status: 'started',
      job_title: 'Backend Engineer',
      candidate_name: 'Alice',
      input_mode: 'text',
      monitoring_enabled: false,
      ai_disclosure: {
        input_mode: 'text',
        monitoring_enabled: false,
        camera_required: false,
        microphone_required: false,
        ai_processing: 'Text processed by optional AI.',
        ai_limitations: 'May be unavailable.',
        human_review: 'Human recruiter decides.',
        support: 'Contact support.',
      },
    });
    assert.equal(start?.monitoring_enabled, false);
    assert.equal(start?.input_mode, 'text');
    assert.equal(parseAiInterviewStartResponse({ success: false }), null);

    // Unavailable AI evaluation returns null scores (never 0)
    const unavailableSubmit = parseAiInterviewSubmitResponse({
      success: true,
      session_id: 3,
      question_number: 1,
      transcript: 'My answer',
      response_text: 'My answer',
      input_mode: 'text',
      monitoring_enabled: false,
      evaluation: {
        evaluation_available: false,
        score: null,
        confidence_score: null,
        skill_match_score: null,
        clarity_score: null,
        reasoning_score: null,
        consistency_score: null,
        feedback: 'Saved for human review.',
        strength: '',
        weakness: '',
      },
      interview_complete: false,
      next_question: 'Why this role?',
      next_question_number: 2,
      questions_remaining: 4,
    });
    assert.equal(unavailableSubmit?.evaluation.score, null);
    assert.equal(unavailableSubmit?.evaluation.evaluation_available, false);

    // Legitimate 0 score preserved cleanly in status, finish, list, and full summary
    const status = parseAiInterviewStatusResponse({
      success: true,
      session_id: 3,
      status: 'completed',
      total_questions: 2,
      max_questions: 5,
      job_title: 'Backend Engineer',
      candidate_name: 'Alice',
      overall_score: 0,
      performance_score: 0,
      next_question: null,
      input_mode: 'text',
      monitoring_enabled: false,
    });
    assert.equal(status?.overall_score, 0);

    const finished = parseAiInterviewFinishResponse({
      success: true,
      session_id: 3,
      status: 'completed',
      input_mode: 'text',
      monitoring_enabled: false,
      summary: {
        input_mode: 'text',
        monitoring_enabled: false,
        human_review_required: true,
        overall_score: 0,
        performance_score: 0,
        total_answers: 2,
        evaluated_answers: 1,
        ai_evaluation_available: true,
        summary: 'Awaiting human review.',
      },
    });
    assert.equal(finished?.summary.overall_score, 0);
    assert.equal(finished?.summary.evaluated_answers, 1);

    const list = parseMyAiInterviewsResponse({
      success: true,
      total: 1,
      sessions: [
        {
          session_id: 3,
          application_id: 7,
          job_title: 'Backend Engineer',
          status: 'completed',
          total_questions: 2,
          max_questions: 5,
          overall_score: 0,
          performance_score: 0,
          input_mode: 'text',
          monitoring_enabled: false,
          created_at: '2026-12-22 10:00:00',
        },
      ],
    });
    assert.equal(list?.[0].overall_score, 0);

    const full = parseAiInterviewFullSummaryResponse({
      success: true,
      session_id: 3,
      candidate_name: 'Alice',
      job_title: 'Backend Engineer',
      overall_score: 0,
      performance_score: 0,
      total_questions: 2,
      input_mode: 'text',
      monitoring_enabled: false,
      summary: finished.summary,
      answers: [
        {
          question_number: 1,
          question: 'Q1',
          transcript: 'A1',
          score: 0,
          confidence_score: 0,
          skill_match_score: 0,
          clarity_score: 0,
          reasoning_score: 0,
          consistency_score: 0,
          feedback: 'Off-topic',
          strength: '',
          weakness: '',
        },
        {
          question_number: 2,
          question: 'Q2',
          transcript: 'A2',
          score: null,
          confidence_score: null,
          skill_match_score: null,
          clarity_score: null,
          reasoning_score: null,
          consistency_score: null,
          feedback: 'AI unavailable',
          strength: '',
          weakness: '',
        },
      ],
    });
    assert.equal(full?.answers[0].score, 0);
    assert.equal(full?.answers[1].score, null);

    // Partial coverage distinguishes evaluated 0 from null unavailable
    const cov = deriveCoverageFromAnswers(full.answers, full.summary);
    assert.deepEqual(cov, { totalAnswers: 2, evaluatedAnswers: 1, coverage: 'partial' });
  });

  it('classifies complete, partial, and unavailable AI evaluation coverage', () => {
    assert.equal(getAiEvaluationCoverage({ totalAnswers: 3, evaluatedAnswers: 3 }), 'complete');
    assert.equal(getAiEvaluationCoverage({ totalAnswers: 3, evaluatedAnswers: 2 }), 'partial');
    assert.equal(getAiEvaluationCoverage({ totalAnswers: 3, evaluatedAnswers: 0 }), 'unavailable');
    assert.equal(getAiEvaluationCoverage({ totalAnswers: 0, evaluatedAnswers: 0 }), 'unavailable');
  });
});

describe('error classification, deadlines, and duplicate submission protection', () => {
  it('classifies disabled, unavailable, expired, blocked, duplicate, timeout, and network errors', () => {
    assert.equal(
      classifyAssessmentHttpError(503, 'MCQ assessments are currently disabled pending review and activation.').kind,
      'disabled'
    );
    assert.equal(
      classifyAssessmentHttpError(503, 'Code evaluation is temporarily unavailable.').kind,
      'unavailable'
    );
    assert.equal(
      classifyAssessmentHttpError(409, 'Exam deadline has elapsed. Contact platform support.').kind,
      'expired'
    );
    assert.equal(
      classifyAssessmentHttpError(409, 'You have already submitted code for this exam.').kind,
      'duplicate'
    );
    assert.equal(
      classifyAssessmentHttpError(403, 'Exam blocked due to excessive violations.').kind,
      'blocked'
    );
    assert.equal(classifyAssessmentHttpError(null, null, { isTimeout: true }).kind, 'timeout');
    assert.equal(classifyAssessmentHttpError(null, null, { isNetworkError: true }).kind, 'network');
    // Does not leak internal SQL/traceback details
    const sanitized = classifyAssessmentHttpError(500, 'Traceback (most recent call last): SELECT * FROM users');
    assert.equal(sanitized.kind, 'server');
    assert.equal(sanitized.message.toLowerCase().includes('traceback'), false);
  });

  it('computes server-authoritative deadline remaining duration accurately', () => {
    const base = Date.parse('2026-12-22T12:00:00Z');
    assert.equal(getRemainingDeadlineMs('2026-12-22T12:05:30Z', base), 330000);
    assert.equal(formatRemainingDuration(330000), '05:30');
    assert.equal(formatRemainingDuration(3661000), '1:01:01');
    assert.equal(formatRemainingDuration(-5000), '00:00');
    assert.equal(getRemainingDeadlineMs(null, base), null);
  });

  it('blocks concurrent duplicate submissions and never auto-retries', async () => {
    const lock = createSubmissionLock();
    let calls = 0;
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });

    const p1 = lock.run(async () => {
      calls += 1;
      await gate;
      return 'ok';
    });
    const p2 = lock.run(async () => {
      calls += 1;
      return 'duplicate';
    });

    assert.equal(lock.isLocked(), true);
    release();
    const [r1, r2] = await Promise.all([p1, p2]);
    assert.equal(lock.isLocked(), false);
    assert.equal(calls, 1);
    assert.deepEqual(r1, { executed: true, value: 'ok' });
    assert.deepEqual(r2, { executed: false });

    // Failed attempt releases lock cleanly without automatic retry
    await assert.rejects(() =>
      lock.run(async () => {
        calls += 1;
        throw new Error('network failed');
      })
    );
    assert.equal(calls, 2);
    assert.equal(lock.isLocked(), false);
  });

  it('validates assessment availability flags and persistent mcq_result summary', () => {
    assert.deepEqual(
      parseAssessmentAvailabilityResponse({
        success: true,
        data: { mcq_enabled: true, coding_enabled: false, ai_interview_enabled: true },
      }),
      { mcq_enabled: true, coding_enabled: false, ai_interview_enabled: true }
    );
    assert.equal(parseAssessmentAvailabilityResponse({ success: false, data: {} }), null);
    assert.equal(
      parseAssessmentAvailabilityResponse({
        success: true,
        data: { mcq_enabled: 'true', coding_enabled: false, ai_interview_enabled: false },
      }),
      null
    );

    // Restores legitimate 0-score mcq_result in coding phase
    const restored = parseExamSessionResponse({
      exam_id: 12,
      application_id: 7,
      status: 'in_progress',
      assessment_phase: 'coding',
      has_coding_phase: true,
      expires_at: '2026-12-22T12:00:00Z',
      total_questions: 0,
      questions: [],
      mcq_result: { score: 0, total_questions: 8, percentage: 0, status: 'fail' },
    });
    assert.deepEqual(restored?.mcq_result, {
      score: 0,
      total_questions: 8,
      percentage: 0,
      status: 'fail',
    });

    // Rejects/omits malformed mcq_result without crashing session load
    const omitted = parseExamSessionResponse({
      exam_id: 12,
      application_id: 7,
      status: 'submitted',
      assessment_phase: 'completed',
      has_coding_phase: true,
      expires_at: '2026-12-22T12:00:00Z',
      total_questions: 0,
      questions: [],
      mcq_result: { score: 9, total_questions: 8, percentage: 112.5, status: 'pass' },
    });
    assert.equal(omitted?.mcq_result, null);
  });
});
