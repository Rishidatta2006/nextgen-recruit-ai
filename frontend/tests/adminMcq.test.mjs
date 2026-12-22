import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AxiosError, AxiosHeaders } from 'axios';
import api from '../src/services/api.ts';
import {
  canApproveMcqQuestion,
  classifyMcqValidationStatus,
  computeAdminMcqSummary,
  createEmptyMcqDraft,
  filterAdminMcqQuestions,
  formatMcqDifficultyLabel,
  getAvailableMcqSkills,
  getStoredMcqContentIssues,
  isMcqDraftDirty,
  MAX_MCQ_OPTION_LENGTH,
  MAX_MCQ_QUESTION_TEXT_LENGTH,
  MAX_MCQ_SKILL_TAG_LENGTH,
  MAX_MCQ_TOPIC_LENGTH,
  parseAdminMcqListResponse,
  validateMcqCreateDraft,
} from '../src/types/adminMcq.ts';
import { codePointLength, foldForCaseInsensitiveMatch } from '../src/lib/textMetrics.ts';
import {
  approveAdminMcqQuestion,
  createAdminMcqQuestion,
  fetchAdminMcqQuestions,
  formatMcqApiError,
} from '../src/services/adminMcqService.ts';
import { AdminResponseError } from '../src/services/adminService.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_ROOT = path.resolve(__dirname, '..');

function makeQuestionRaw(overrides = {}) {
  return {
    question_id: 1,
    question_text: 'Which SQL clause filters grouped rows?',
    skill_tag: 'SQL',
    topic: 'Aggregation',
    difficulty_level: 'easy',
    question_type: 'MCQ',
    option_a: 'WHERE',
    option_b: 'HAVING',
    option_c: 'ORDER BY',
    option_d: 'DISTINCT',
    correct_answer: 'B',
    validation_status: 'pending',
    created_by: 9,
    created_at: '2026-12-01T12:00:00',
    ...overrides,
  };
}

describe('types/adminMcq response parsing and legacy record preservation', () => {
  it('parses bare JSON array, sorts by question_id ASC, and strips unexpected sensitive fields', () => {
    const res = parseAdminMcqListResponse([
      makeQuestionRaw({
        question_id: 12,
        validation_status: 'approved',
        password_hash: 'SECRET',
        token: 'SECRET_TOKEN',
        resume_path: '/private/r.pdf',
      }),
      makeQuestionRaw({
        question_id: 3,
        topic: null,
        created_by: null,
        created_at: null,
      }),
    ]);
    assert.equal(res.status, 'ok');
    assert.deepEqual(
      res.data.map((q) => q.question_id),
      [3, 12]
    );
    assert.equal(res.data[0].topic, null);
    assert.equal(res.data[0].created_by, null);
    assert.equal(res.data[0].content_issues.length, 0);
    assert.equal(canApproveMcqQuestion(res.data[0]), true);
    assert.equal(res.data[1].validation_status_category, 'approved');
    assert.equal(canApproveMcqQuestion(res.data[1]), false);
    assert.equal('password_hash' in res.data[1], false);
    assert.equal('token' in res.data[1], false);
    assert.equal('resume_path' in res.data[1], false);
  });

  it('preserves empty list honestly and rejects wrapped or structurally invalid payloads', () => {
    assert.deepEqual(parseAdminMcqListResponse([]), { status: 'ok', data: [] });
    assert.equal(parseAdminMcqListResponse({ success: true, data: [] }).status, 'invalid');
    assert.equal(parseAdminMcqListResponse(null).status, 'invalid');
    assert.equal(
      parseAdminMcqListResponse([makeQuestionRaw({ question_id: 0 })]).status,
      'invalid'
    );
    assert.equal(
      parseAdminMcqListResponse([makeQuestionRaw({ question_id: -2 })]).status,
      'invalid'
    );
    assert.equal(
      parseAdminMcqListResponse([
        makeQuestionRaw({ question_id: 5 }),
        makeQuestionRaw({ question_id: 5 }),
      ]).status,
      'invalid'
    );
    assert.equal(
      parseAdminMcqListResponse([makeQuestionRaw({ question_text: 123 })]).status,
      'invalid'
    );
  });

  it('preserves legacy invalid records while flagging content issues and blocking approval', () => {
    const res = parseAdminMcqListResponse([
      makeQuestionRaw({ question_id: 1 }),
      makeQuestionRaw({
        question_id: 2,
        question_type: 'coding',
        option_c: null,
        option_d: '   ',
        correct_answer: 'Z',
      }),
      makeQuestionRaw({
        question_id: 3,
        option_a: 'Same',
        option_b: '  same  ',
        validation_status: 'pending',
      }),
    ]);
    assert.equal(res.status, 'ok');
    assert.equal(res.data.length, 3);
    assert.equal(canApproveMcqQuestion(res.data[0]), true);
    assert.ok(res.data[1].content_issues.length >= 3);
    assert.equal(canApproveMcqQuestion(res.data[1]), false);
    assert.ok(res.data[2].content_issues.some((m) => /distinct/i.test(m)));
    assert.equal(canApproveMcqQuestion(res.data[2]), false);

    const summary = computeAdminMcqSummary(res.data);
    assert.equal(summary.total, 3);
    assert.equal(summary.pending, 3);
    assert.equal(summary.invalid_content, 2);
  });
});

describe('types/adminMcq creation validation and filtering', () => {
  it('validates a complete MCQ draft and excludes server-controlled fields', () => {
    const draft = {
      ...createEmptyMcqDraft(),
      question_text: '  What is HTTP 409?  ',
      skill_tag: ' HTTP ',
      topic: '   ',
      difficulty_level: 'MEDIUM',
      option_a: ' Conflict ',
      option_b: 'Not Found',
      option_c: 'Created',
      option_d: 'Forbidden',
      correct_answer: 'a',
    };
    assert.equal(isMcqDraftDirty(draft), true);
    const { errors, payload } = validateMcqCreateDraft(draft);
    assert.deepEqual(errors, {});
    assert.deepEqual(payload, {
      question_text: 'What is HTTP 409?',
      skill_tag: 'HTTP',
      topic: null,
      difficulty_level: 'medium',
      question_type: 'MCQ',
      option_a: 'Conflict',
      option_b: 'Not Found',
      option_c: 'Created',
      option_d: 'Forbidden',
      correct_answer: 'A',
    });
    assert.equal('question_id' in payload, false);
    assert.equal('created_by' in payload, false);
    assert.equal('created_at' in payload, false);
    assert.equal('validation_status' in payload, false);
  });

  it('rejects blank fields, length overflows, duplicate options (case-insensitive), bad difficulty, and bad answer', () => {
    const emptyRes = validateMcqCreateDraft(createEmptyMcqDraft());
    assert.equal(emptyRes.payload, null);
    assert.ok(emptyRes.errors.question_text);
    assert.ok(emptyRes.errors.skill_tag);
    assert.ok(emptyRes.errors.option_a);
    assert.ok(emptyRes.errors.option_d);
    assert.ok(emptyRes.errors.correct_answer);

    const dupRes = validateMcqCreateDraft({
      question_text: 'Q',
      skill_tag: 'JS',
      topic: 'T'.repeat(MAX_MCQ_TOPIC_LENGTH + 1),
      difficulty_level: 'extreme',
      option_a: 'Alpha',
      option_b: '  alpha  ',
      option_c: 'C'.repeat(MAX_MCQ_OPTION_LENGTH + 1),
      option_d: 'Delta',
      correct_answer: 'E',
    });
    assert.equal(dupRes.payload, null);
    assert.ok(dupRes.errors.topic);
    assert.ok(dupRes.errors.difficulty_level);
    assert.ok(dupRes.errors.option_b);
    assert.ok(dupRes.errors.option_c);
    assert.ok(dupRes.errors.correct_answer);

    const overBounds = validateMcqCreateDraft({
      question_text: 'Q'.repeat(MAX_MCQ_QUESTION_TEXT_LENGTH + 1),
      skill_tag: 'S'.repeat(MAX_MCQ_SKILL_TAG_LENGTH + 1),
      topic: '',
      difficulty_level: 'easy',
      option_a: '1',
      option_b: '2',
      option_c: '3',
      option_d: '4',
      correct_answer: 'B',
    });
    assert.equal(overBounds.payload, null);
    assert.ok(overBounds.errors.question_text);
    assert.ok(overBounds.errors.skill_tag);
  });

  it('uses Unicode code-point lengths and conservative case-folding matching Python backend semantics', () => {
    // Supplementary emoji code points have UTF-16 length = 2*N, codePointLength = N
    const qExact = '🚀'.repeat(MAX_MCQ_QUESTION_TEXT_LENGTH);
    const sExact = 'é'.repeat(MAX_MCQ_SKILL_TAG_LENGTH);
    const tExact = '🔥'.repeat(MAX_MCQ_TOPIC_LENGTH);
    const oExact = '😀'.repeat(MAX_MCQ_OPTION_LENGTH);
    assert.equal(qExact.length, MAX_MCQ_QUESTION_TEXT_LENGTH * 2);
    assert.equal(codePointLength(qExact), MAX_MCQ_QUESTION_TEXT_LENGTH);
    assert.ok(
      validateMcqCreateDraft({
        question_text: qExact,
        skill_tag: sExact,
        topic: tExact,
        difficulty_level: 'easy',
        option_a: oExact,
        option_b: 'B',
        option_c: 'C',
        option_d: 'D',
        correct_answer: 'A',
      }).payload !== null
    );
    const overEmoji = validateMcqCreateDraft({
      question_text: `${qExact}🚀`,
      skill_tag: `${'😀'.repeat(MAX_MCQ_SKILL_TAG_LENGTH)}x`,
      topic: `${tExact}x`,
      difficulty_level: 'easy',
      option_a: `${oExact}x`,
      option_b: 'B',
      option_c: 'C',
      option_d: 'D',
      correct_answer: 'A',
    });
    assert.ok(overEmoji.errors.question_text);
    assert.ok(overEmoji.errors.skill_tag);
    assert.ok(overEmoji.errors.topic);
    assert.ok(overEmoji.errors.option_a);

    // Unicode case-folding divergences from toLowerCase()
    assert.equal(foldForCaseInsensitiveMatch('straße'), foldForCaseInsensitiveMatch('STRASSE'));
    assert.equal(foldForCaseInsensitiveMatch('ẞ'), foldForCaseInsensitiveMatch('ss'));
    assert.equal(foldForCaseInsensitiveMatch('ς'), foldForCaseInsensitiveMatch('σ'));
    assert.equal(foldForCaseInsensitiveMatch('ﬁle'), foldForCaseInsensitiveMatch('FILE'));

    const dupGerman = validateMcqCreateDraft({
      question_text: 'German sharp s?',
      skill_tag: 'Unicode',
      topic: '',
      difficulty_level: 'easy',
      option_a: '  straße  ',
      option_b: 'STRASSE',
      option_c: 'Other',
      option_d: 'Fourth',
      correct_answer: 'C',
    });
    assert.equal(dupGerman.payload, null);
    assert.ok(dupGerman.errors.option_b);

    const dupSigma = validateMcqCreateDraft({
      question_text: 'Greek sigma?',
      skill_tag: 'Unicode',
      topic: '',
      difficulty_level: 'easy',
      option_a: 'ος',
      option_b: 'ΟΣ',
      option_c: 'α',
      option_d: 'β',
      correct_answer: 'C',
    });
    assert.equal(dupSigma.payload, null);
    assert.ok(dupSigma.errors.option_b);

    // Stored legacy content check also uses codePointLength + case-folding
    const legacyIssues = getStoredMcqContentIssues({
      question_text: 'Legacy?',
      skill_tag: 'Unicode',
      topic: null,
      difficulty_level: 'easy',
      question_type: 'MCQ',
      option_a: 'straße',
      option_b: 'STRASSE',
      option_c: 'Other',
      option_d: 'Fourth',
      correct_answer: 'A',
    });
    assert.ok(legacyIssues.some((m) => /distinct/i.test(m)));

    // Exact codePointLength stored emoji option is NOT falsely rejected as >1000 chars
    const validEmojiStored = getStoredMcqContentIssues({
      question_text: qExact,
      skill_tag: 'Unicode',
      topic: null,
      difficulty_level: 'easy',
      question_type: 'MCQ',
      option_a: oExact,
      option_b: 'B',
      option_c: 'C',
      option_d: 'D',
      correct_answer: 'A',
    });
    assert.deepEqual(validEmojiStored, []);
  });

  it('filters by question text, skill, topic, ID, status, difficulty — excluding correct_answer from search', () => {
    const parsed = parseAdminMcqListResponse([
      makeQuestionRaw({ question_id: 1, question_text: 'Indexes speed up reads', skill_tag: 'SQL', topic: 'Indexing', difficulty_level: 'easy', correct_answer: 'B', option_b: 'UNIQUE_SECRET_ANSWER_TOKEN' }),
      makeQuestionRaw({ question_id: 2, question_text: 'Closures capture scope', skill_tag: 'JavaScript', topic: 'Scope', difficulty_level: 'hard', validation_status: 'approved', correct_answer: 'D' }),
    ]);
    assert.equal(parsed.status, 'ok');
    assert.deepEqual(getAvailableMcqSkills(parsed.data), ['JavaScript', 'SQL']);
    assert.equal(filterAdminMcqQuestions(parsed.data, 'indexes', 'all', 'all', 'all').length, 1);
    assert.equal(filterAdminMcqQuestions(parsed.data, 'scope', 'all', 'all', 'all').length, 1);
    assert.equal(filterAdminMcqQuestions(parsed.data, '2', 'all', 'all', 'all').length, 1);
    assert.equal(filterAdminMcqQuestions(parsed.data, 'UNIQUE_SECRET_ANSWER_TOKEN', 'all', 'all', 'all').length, 0);
    assert.equal(filterAdminMcqQuestions(parsed.data, '', 'pending', 'all', 'all').length, 1);
    assert.equal(filterAdminMcqQuestions(parsed.data, '', 'approved', 'hard', 'JavaScript').length, 1);
    assert.equal(filterAdminMcqQuestions(parsed.data, '', 'approved', 'easy', 'SQL').length, 0);
    assert.equal(formatMcqDifficultyLabel('hard'), 'Hard');
    assert.equal(classifyMcqValidationStatus('approved').label, 'Approved');
  });
});

describe('services/adminMcqService requests and confidential error handling', () => {
  it('calls exact GET/POST/PUT endpoints with no auto-approval, no revision token, and no retry', async () => {
    const calls = [];
    const origGet = api.get;
    const origPost = api.post;
    const origPut = api.put;
    api.get = async (url) => {
      calls.push({ m: 'GET', url });
      return { data: [makeQuestionRaw()] };
    };
    api.post = async (url, body) => {
      calls.push({ m: 'POST', url, body });
      return { data: makeQuestionRaw({ question_id: 21, validation_status: 'pending' }) };
    };
    api.put = async (url, body) => {
      calls.push({ m: 'PUT', url, body });
      return { data: makeQuestionRaw({ question_id: 21, validation_status: 'approved' }) };
    };
    try {
      const list = await fetchAdminMcqQuestions();
      assert.equal(list.length, 1);
      const { payload } = validateMcqCreateDraft({
        question_text: 'Sample?',
        skill_tag: 'Go',
        topic: '',
        difficulty_level: 'easy',
        option_a: '1',
        option_b: '2',
        option_c: '3',
        option_d: '4',
        correct_answer: 'C',
      });
      const created = await createAdminMcqQuestion(payload);
      assert.equal(created.validation_status, 'pending');
      const approved = await approveAdminMcqQuestion(21);
      assert.equal(approved.validation_status, 'approved');
      assert.equal(calls.length, 3);
      assert.deepEqual(calls[0], { m: 'GET', url: '/admin/questions' });
      assert.equal(calls[1].m, 'POST');
      assert.equal(calls[1].url, '/admin/questions');
      assert.equal(calls[1].body.question_type, 'MCQ');
      assert.equal('validation_status' in calls[1].body, false);
      assert.deepEqual(calls[2], {
        m: 'PUT',
        url: '/admin/questions/21/approve',
        body: undefined,
      });

      await assert.rejects(() => approveAdminMcqQuestion(0));
      assert.equal(calls.length, 3);
    } finally {
      api.get = origGet;
      api.post = origPost;
      api.put = origPut;
    }
  });

  it('never leaks submitted question text or answer key in validation/error messages', () => {
    const SECRET_Q = 'CONFIDENTIAL_QUESTION_BODY_999';
    const SECRET_ANS = 'CONFIDENTIAL_ANSWER_OPTION_888';
    const err422 = new AxiosError(
      'fail',
      'ERR_BAD_RESPONSE',
      { headers: new AxiosHeaders() },
      undefined,
      {
        status: 422,
        statusText: 'Unprocessable Entity',
        headers: new AxiosHeaders(),
        config: { headers: new AxiosHeaders() },
        data: {
          detail: [
            {
              loc: ['body', 'question_text'],
              msg: `Value error involving ${SECRET_Q}`,
              input: SECRET_Q,
            },
            {
              loc: ['body', 'option_a'],
              msg: `must not be empty ${SECRET_ANS}`,
              input: SECRET_ANS,
            },
          ],
        },
      }
    );
    const mapped = formatMcqApiError(err422, 'create');
    assert.equal(mapped.kind, 'validation');
    assert.ok(!mapped.message.includes(SECRET_Q));
    assert.ok(!mapped.message.includes(SECRET_ANS));
    assert.ok(!JSON.stringify(mapped.fieldErrors).includes(SECRET_Q));
    assert.ok(!JSON.stringify(mapped.fieldErrors).includes(SECRET_ANS));

    const errNet = formatMcqApiError(
      new AxiosError('net', 'ERR_NETWORK', { headers: new AxiosHeaders() }),
      'create'
    );
    assert.equal(errNet.kind, 'uncertain');
    assert.equal(errNet.lockAction, true);

    const errBad = formatMcqApiError(new AdminResponseError('invalid', 'bad'), 'approve');
    assert.equal(errBad.kind, 'uncertain');
    assert.equal(errBad.lockAction, true);
  });
});

describe('MCQ source-level guardrails and confidentiality boundaries', () => {
  it('enforces no delete/edit calls, no browser storage, no AdminDataContext, and accessible dialogs', () => {
    const pageSrc = fs.readFileSync(
      path.join(FRONTEND_ROOT, 'src/pages/admin/LiveQuestionBank.tsx'),
      'utf8'
    );
    const formSrc = fs.readFileSync(
      path.join(FRONTEND_ROOT, 'src/components/admin/AdminMcqQuestionForm.tsx'),
      'utf8'
    );
    const reviewSrc = fs.readFileSync(
      path.join(FRONTEND_ROOT, 'src/components/admin/AdminMcqReviewDialog.tsx'),
      'utf8'
    );
    const svcSrc = fs.readFileSync(
      path.join(FRONTEND_ROOT, 'src/services/adminMcqService.ts'),
      'utf8'
    );

    for (const [name, src] of [
      ['LiveQuestionBank', pageSrc],
      ['AdminMcqQuestionForm', formSrc],
      ['AdminMcqReviewDialog', reviewSrc],
      ['adminMcqService', svcSrc],
    ]) {
      assert.ok(!/localStorage|sessionStorage/.test(src), `${name} must not use browser storage`);
      assert.ok(!/AdminDataContext/.test(src), `${name} must not import AdminDataContext`);
      assert.ok(!/dangerouslySetInnerHTML/.test(src), `${name} must not use dangerouslySetInnerHTML`);
      assert.ok(!/api\.delete|api\.patch/i.test(src), `${name} must not call DELETE or PATCH`);
      assert.ok(!/chart\.js|react-chartjs-2/.test(src), `${name} must not import chart.js`);
    }

    assert.match(pageSrc, /createInFlightRef\.current/);
    assert.match(pageSrc, /approveInFlightRef\.current/);
    assert.match(pageSrc, /succeeded_refresh_failed/);
    assert.match(pageSrc, /mcqUncertaintyStore/);
    assert.match(pageSrc, /post_create_refresh/);
    assert.match(pageSrc, /sessionId/);
    assert.ok(!/sessionFingerprint/.test(pageSrc));
    assert.match(formSrc, /mcq-uncertain-ack/);
    assert.match(formSrc, /codePointLength/);
    assert.ok(!/max-h-48 overflow-y-auto/.test(reviewSrc));
    assert.match(formSrc, /<fieldset/);
    assert.match(formSrc, /<legend/);
    assert.match(formSrc, /role="dialog"/);
    assert.match(formSrc, /aria-modal="true"/);
    assert.match(reviewSrc, /role="dialog"/);
    assert.match(reviewSrc, /aria-modal="true"/);
    assert.match(reviewSrc, /fallbackFocusRef/);
    // Keep correct_answer out of compact directory rows
    assert.ok(!/\.correct_answer/.test(pageSrc));
  });
});
