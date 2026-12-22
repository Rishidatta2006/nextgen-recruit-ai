import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AxiosError, AxiosHeaders } from 'axios';
import api from '../src/services/api.ts';
import { AdminResponseError } from '../src/services/adminService.ts';
import { SessionScopedUncertaintyStore } from '../src/lib/adminUncertainty.ts';
import {
  codePointLength,
  computeAdminCodingSummary,
  createDraftTestCase,
  createEmptyCodingDraft,
  filterAdminCodingQuestions,
  formatCodingDifficultyLabel,
  formatCodingLanguageLabel,
  formatTimeLimitLabel,
  isCodingDraftDirty,
  MAX_CODING_CONSTRAINTS_LENGTH,
  MAX_CODING_DESCRIPTION_LENGTH,
  MAX_CODING_FORMAT_LENGTH,
  MAX_CODING_SAMPLE_LENGTH,
  MAX_CODING_TITLE_LENGTH,
  MAX_HIDDEN_TEST_CASES,
  MAX_HIDDEN_TEST_CASES_JSON_BYTES,
  MAX_TEST_CASE_FIELD_LENGTH,
  MAX_TIME_LIMIT_SECONDS,
  MIN_TIME_LIMIT_SECONDS,
  parseAdminCodingItem,
  parseAdminCodingListResponse,
  SUPPORTED_CODING_LANGUAGES,
  utf8JsonByteLength,
  validateCodingCreateDraft,
} from '../src/types/adminCoding.ts';
import * as codingService from '../src/services/adminCodingService.ts';
import { ADMIN_PENDING_ROUTES } from '../src/types/admin.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_ROOT = path.resolve(__dirname, '..');

function makeCodingOutRaw(overrides = {}) {
  return {
    id: 10,
    title: 'Sum Two Numbers',
    description: 'Return the sum of two integers.',
    difficulty: 'easy',
    language: 'python,javascript',
    allowed_languages: ['python', 'javascript'],
    input_format: 'Two integers separated by space.',
    output_format: 'Single integer.',
    constraints: '-1000 <= a, b <= 1000',
    sample_input: ' 2 3 \n',
    sample_output: '5\n',
    hidden_test_cases: [
      { input: '1 2', expected_output: '3' },
      { input: ' -5  5 \n\n', expected_output: ' 0 ' },
    ],
    time_limit: 1.5,
    created_at: '2026-12-20T10:15:00',
    ...overrides,
  };
}

function makeAxiosErr(status, data, code) {
  return new AxiosError(
    'request failed',
    code ?? (status ? 'ERR_BAD_RESPONSE' : 'ERR_NETWORK'),
    { headers: new AxiosHeaders() },
    undefined,
    status
      ? {
          status,
          statusText: 'ERR',
          headers: new AxiosHeaders(),
          config: { headers: new AxiosHeaders() },
          data: data ?? {},
        }
      : undefined
  );
}

describe('types/adminCoding response parsing (executable)', () => {
  it('parses valid bare-list and single-item responses, sorts by id ASC, and strips unexpected fields', () => {
    const rawList = [
      makeCodingOutRaw({
        id: 25,
        title: 'Second',
        password_hash: 'SECRET_HASH',
        reference_solution: 'SECRET_SOLUTION',
        internal_notes: 'SECRET_NOTE',
      }),
      makeCodingOutRaw({
        id: 4,
        title: 'First',
        language: null,
        input_format: null,
        output_format: null,
        constraints: null,
        sample_input: null,
        sample_output: null,
        created_at: null,
        hidden_test_cases: [],
        time_limit: null,
      }),
    ];

    const listRes = parseAdminCodingListResponse(rawList);
    assert.equal(listRes.status, 'ok');
    assert.deepEqual(
      listRes.data.map((q) => q.id),
      [4, 25]
    );
    assert.equal(listRes.data[0].sample_input, null);
    assert.equal(listRes.data[0].time_limit, null);
    assert.equal(listRes.data[0].hidden_test_case_count, 0);
    assert.equal(listRes.data[0].content_issues.length, 0);
    assert.equal('password_hash' in listRes.data[1], false);
    assert.equal('reference_solution' in listRes.data[1], false);
    assert.equal('internal_notes' in listRes.data[1], false);

    const single = parseAdminCodingItem(makeCodingOutRaw({ id: 7 }));
    assert.equal(single.status, 'ok');
    assert.equal(single.data.id, 7);
    assert.equal(single.data.hidden_test_cases.length, 2);
    assert.equal(single.data.hidden_test_cases[1].input, ' -5  5 \n\n');
    assert.equal(single.data.hidden_test_cases[1].expected_output, ' 0 ');
  });

  it('handles empty bare array honestly and rejects envelopes or invalid/duplicate IDs', () => {
    const empty = parseAdminCodingListResponse([]);
    assert.equal(empty.status, 'ok');
    assert.deepEqual(empty.data, []);

    assert.equal(parseAdminCodingListResponse(null).status, 'invalid');
    assert.equal(parseAdminCodingListResponse({ success: true, data: [] }).status, 'invalid');
    assert.equal(parseAdminCodingListResponse({}).status, 'invalid');

    for (const badId of [0, -1, 1.5, '10', null, Number.NaN]) {
      assert.equal(
        parseAdminCodingListResponse([makeCodingOutRaw({ id: badId })]).status,
        'invalid'
      );
    }
    assert.equal(
      parseAdminCodingListResponse([makeCodingOutRaw({ id: 3 }), makeCodingOutRaw({ id: 3 })])
        .status,
      'invalid'
    );
    assert.equal(
      parseAdminCodingItem(makeCodingOutRaw({ time_limit: '1.5' })).status,
      'invalid'
    );
    assert.equal(
      parseAdminCodingItem(makeCodingOutRaw({ sample_input: 123 })).status,
      'invalid'
    );
  });

  it('preserves legacy malformed languages, CSV mismatches, out-of-range time limits, and bad test cases visibly', () => {
    const legacyCsvOnly = parseAdminCodingItem(
      makeCodingOutRaw({
        id: 1,
        allowed_languages: null,
        language: 'all',
        hidden_test_cases: [
          { input: 'valid', expected_output: 'ok' },
          { input: 42, expected_output: 'bad' },
          { input: 'x', expected_output: 'y', extra: true },
          'not-an-object',
        ],
      })
    );
    assert.equal(legacyCsvOnly.status, 'ok');
    assert.deepEqual(legacyCsvOnly.data.effective_languages, [...SUPPORTED_CODING_LANGUAGES]);
    assert.equal(legacyCsvOnly.data.hidden_test_case_count, 4);
    assert.equal(legacyCsvOnly.data.hidden_test_cases[0].valid, true);
    assert.equal(legacyCsvOnly.data.hidden_test_cases[1].valid, false);
    assert.equal(legacyCsvOnly.data.hidden_test_cases[1].input, null);
    assert.equal(legacyCsvOnly.data.hidden_test_cases[2].valid, false);
    assert.equal(legacyCsvOnly.data.hidden_test_cases[3].valid, false);
    assert.ok(legacyCsvOnly.data.content_issues.some((i) => /malformed/i.test(i)));

    const badJsonShape = parseAdminCodingItem(
      makeCodingOutRaw({
        id: 2,
        allowed_languages: ['python', 'ruby'],
        language: 'java',
        time_limit: 99,
        hidden_test_cases: { legacy: 'dict' },
      })
    );
    assert.equal(badJsonShape.status, 'ok');
    assert.equal(badJsonShape.data.hidden_test_case_count, null);
    assert.ok(badJsonShape.data.content_issues.some((i) => /unsupported language/i.test(i)));
    assert.ok(badJsonShape.data.content_issues.some((i) => /disagrees/i.test(i)));
    assert.ok(badJsonShape.data.content_issues.some((i) => /time limit/i.test(i)));
    assert.ok(badJsonShape.data.content_issues.some((i) => /malformed/i.test(i)));

    // Step 8C-2: Backend now preserves non-list legacy JSON strings/objects verbatim;
    // directory parse must survive and keep valid sibling records intact.
    const mixedList = parseAdminCodingListResponse([
      makeCodingOutRaw({ id: 10, title: 'Valid Sibling' }),
      makeCodingOutRaw({
        id: 11,
        title: 'Legacy String & Object',
        allowed_languages: 'pascal',
        language: 'pascal',
        hidden_test_cases: { legacy: 'dict' },
      }),
    ]);
    assert.equal(mixedList.status, 'ok');
    assert.equal(mixedList.data.length, 2);
    assert.equal(mixedList.data[0].content_issues.length, 0);
    assert.equal(mixedList.data[1].hidden_test_case_count, null);
    assert.ok(mixedList.data[1].content_issues.some((i) => /allowed_languages is malformed/i.test(i)));
    assert.ok(mixedList.data[1].content_issues.some((i) => /hidden_test_cases is malformed/i.test(i)));

    assert.equal(formatCodingDifficultyLabel('hard'), 'Hard');
    assert.equal(formatCodingLanguageLabel('cpp'), 'C++');
    assert.equal(formatTimeLimitLabel(null), 'Not specified');
    assert.equal(formatTimeLimitLabel(2.5), '2.5 s');
  });
});

describe('types/adminCoding creation validation & whitespace (executable)', () => {
  it('produces valid payload preserving exact whitespace, empty strings, and canonical languages without server fields', () => {
    const draft = createEmptyCodingDraft();
    draft.title = '  Preserve Spaces  ';
    draft.description = '  Solve task.\nLine 2.  ';
    draft.difficulty = 'hard';
    draft.allowed_languages = ['python', 'cpp'];
    draft.input_format = '  Two lines  ';
    draft.output_format = '';
    draft.constraints = '   ';
    draft.sample_input = '  alpha \n\nbeta  ';
    draft.sample_output = '';
    draft.hidden_test_cases = [
      createDraftTestCase(' leading ', 'trailing '),
      createDraftTestCase('', ''),
      createDraftTestCase('line1\n\nline3', 'out\n'),
    ];
    draft.time_limit = '2.5';

    const { errors, payload } = validateCodingCreateDraft(draft);
    assert.deepEqual(errors, {});
    assert.ok(payload);
    assert.equal(payload.title, 'Preserve Spaces');
    assert.equal(payload.description, 'Solve task.\nLine 2.');
    assert.equal(payload.difficulty, 'hard');
    assert.deepEqual(payload.allowed_languages, ['python', 'cpp']);
    assert.equal(payload.language, 'python,cpp');
    assert.equal(payload.input_format, 'Two lines');
    assert.equal(payload.output_format, null);
    assert.equal(payload.constraints, null);
    // Meaningful whitespace & empty string preserved verbatim
    assert.equal(payload.sample_input, '  alpha \n\nbeta  ');
    assert.equal(payload.sample_output, '');
    assert.deepEqual(payload.hidden_test_cases, [
      { input: ' leading ', expected_output: 'trailing ' },
      { input: '', expected_output: '' },
      { input: 'line1\n\nline3', expected_output: 'out\n' },
    ]);
    assert.equal(payload.time_limit, 2.5);
    assert.equal('id' in payload, false);
    assert.equal('created_at' in payload, false);
    assert.equal('validation_status' in payload, false);
  });

  it('permits zero hidden test cases matching the backend schema contract', () => {
    const draft = createEmptyCodingDraft();
    draft.title = 'Zero cases test';
    draft.description = 'Permitted by current schema.';
    const { errors, payload } = validateCodingCreateDraft(draft);
    assert.deepEqual(errors, {});
    assert.deepEqual(payload.hidden_test_cases, []);
  });

  it('tracks dirty drafts including single-space sample input', () => {
    const clean = createEmptyCodingDraft();
    assert.equal(isCodingDraftDirty(clean), false);
    const wsOnly = createEmptyCodingDraft();
    wsOnly.sample_input = ' ';
    assert.equal(isCodingDraftDirty(wsOnly), true);
  });

  it('enforces required fields, languages, duplicates, and supplementary Unicode code-point boundaries', () => {
    const empty = createEmptyCodingDraft();
    empty.allowed_languages = [];
    const rEmpty = validateCodingCreateDraft(empty);
    assert.equal(rEmpty.payload, null);
    assert.ok(rEmpty.errors.title);
    assert.ok(rEmpty.errors.description);
    assert.ok(rEmpty.errors.allowed_languages);

    const badLang = createEmptyCodingDraft();
    badLang.title = 'T';
    badLang.description = 'D';
    badLang.allowed_languages = ['python', 'rust'];
    assert.ok(validateCodingCreateDraft(badLang).errors.allowed_languages);

    const dupLang = createEmptyCodingDraft();
    dupLang.title = 'T';
    dupLang.description = 'D';
    dupLang.allowed_languages = ['python', 'python'];
    assert.ok(validateCodingCreateDraft(dupLang).errors.allowed_languages);

    // 150 emoji code points have UTF-16 length 300, yet codePointLength === 150 (matches Python len()).
    const emoji150 = '😀'.repeat(MAX_CODING_TITLE_LENGTH);
    assert.equal(emoji150.length, MAX_CODING_TITLE_LENGTH * 2);
    assert.equal(codePointLength(emoji150), MAX_CODING_TITLE_LENGTH);

    const exactOk = createEmptyCodingDraft();
    exactOk.title = emoji150;
    exactOk.description = '😀'.repeat(MAX_CODING_DESCRIPTION_LENGTH);
    exactOk.input_format = 'a'.repeat(MAX_CODING_FORMAT_LENGTH);
    exactOk.output_format = 'b'.repeat(MAX_CODING_FORMAT_LENGTH);
    exactOk.constraints = 'c'.repeat(MAX_CODING_CONSTRAINTS_LENGTH);
    exactOk.sample_input = 'd'.repeat(MAX_CODING_SAMPLE_LENGTH);
    exactOk.sample_output = 'e'.repeat(MAX_CODING_SAMPLE_LENGTH);
    assert.equal(validateCodingCreateDraft(exactOk).payload !== null, true);

    const tooLong = createEmptyCodingDraft();
    tooLong.title = `${emoji150}x`;
    tooLong.description = `${'a'.repeat(MAX_CODING_DESCRIPTION_LENGTH + 1)}`;
    tooLong.input_format = `${'a'.repeat(MAX_CODING_FORMAT_LENGTH + 1)}`;
    tooLong.output_format = `${'a'.repeat(MAX_CODING_FORMAT_LENGTH + 1)}`;
    tooLong.constraints = `${'a'.repeat(MAX_CODING_CONSTRAINTS_LENGTH + 1)}`;
    tooLong.sample_input = `${'a'.repeat(MAX_CODING_SAMPLE_LENGTH + 1)}`;
    tooLong.sample_output = `${'a'.repeat(MAX_CODING_SAMPLE_LENGTH + 1)}`;
    const rLong = validateCodingCreateDraft(tooLong);
    assert.ok(rLong.errors.title);
    assert.ok(rLong.errors.description);
    assert.ok(rLong.errors.input_format);
    assert.ok(rLong.errors.output_format);
    assert.ok(rLong.errors.constraints);
    assert.ok(rLong.errors.sample_input);
    assert.ok(rLong.errors.sample_output);
  });

  it('enforces exact time-limit bounds and rejects NaN, Infinity, zero, negative, and non-numeric strings', () => {
    for (const bad of ['', 'abc', 'NaN', 'Infinity', '-Infinity', '0', '-1', '0.09', '15.01', '1e5']) {
      const d = createEmptyCodingDraft();
      d.title = 'T';
      d.description = 'D';
      d.time_limit = bad;
      const res = validateCodingCreateDraft(d);
      assert.equal(res.payload, null, `expected time_limit=${bad} rejected`);
      assert.ok(res.errors.time_limit, `expected error for time_limit=${bad}`);
    }

    for (const ok of [String(MIN_TIME_LIMIT_SECONDS), '1', '1.0', String(MAX_TIME_LIMIT_SECONDS)]) {
      const d = createEmptyCodingDraft();
      d.title = 'T';
      d.description = 'D';
      d.time_limit = ok;
      assert.equal(validateCodingCreateDraft(d).payload !== null, true, `expected ${ok} accepted`);
    }
  });

  it('preserves whitespace for exact duplicate/conflict detection and enforces count/field/UTF-8 byte limits', () => {
    // "a" and "a " are DISTINCT because whitespace is significant
    const distinctWs = createEmptyCodingDraft();
    distinctWs.title = 'WS';
    distinctWs.description = 'D';
    distinctWs.hidden_test_cases = [
      createDraftTestCase('a', '1'),
      createDraftTestCase('a ', '2'),
    ];
    assert.equal(validateCodingCreateDraft(distinctWs).payload !== null, true);

    // Exact duplicate input + expected_output
    const dupCase = createDraftTestCase('a ', '1');
    const exactDup = createEmptyCodingDraft();
    exactDup.title = 'Dup';
    exactDup.description = 'D';
    exactDup.hidden_test_cases = [createDraftTestCase('a ', '1'), dupCase];
    const rDup = validateCodingCreateDraft(exactDup);
    assert.equal(rDup.payload, null);
    assert.match(rDup.errors.test_cases[dupCase.draftId].row, /duplicate/i);

    // Conflicting expected_output for identical input
    const conflictCase = createDraftTestCase('a ', '2');
    const conflict = createEmptyCodingDraft();
    conflict.title = 'Conflict';
    conflict.description = 'D';
    conflict.hidden_test_cases = [createDraftTestCase('a ', '1'), conflictCase];
    const rConf = validateCodingCreateDraft(conflict);
    assert.equal(rConf.payload, null);
    assert.match(rConf.errors.test_cases[conflictCase.draftId].row, /conflicting/i);

    // Individual field limit & 51 test cases count limit
    const tooMany = createEmptyCodingDraft();
    tooMany.title = 'Count';
    tooMany.description = 'D';
    tooMany.hidden_test_cases = Array.from({ length: MAX_HIDDEN_TEST_CASES + 1 }, (_, i) =>
      createDraftTestCase(`i${i}`, `o${i}`)
    );
    assert.ok(validateCodingCreateDraft(tooMany).errors.hidden_test_cases);

    const fieldTooLong = createEmptyCodingDraft();
    fieldTooLong.title = 'FieldLen';
    fieldTooLong.description = 'D';
    const longTc = createDraftTestCase('x'.repeat(MAX_TEST_CASE_FIELD_LENGTH + 1), 'y');
    fieldTooLong.hidden_test_cases = [longTc];
    assert.ok(validateCodingCreateDraft(fieldTooLong).errors.test_cases[longTc.draftId].input);

    // Aggregate UTF-8 JSON byte limit (100,000 bytes) using multibyte characters
    const bigCases = [];
    for (let i = 0; i < 12; i += 1) {
      bigCases.push(createDraftTestCase(`${i}${'€'.repeat(3000)}`, 'ok'));
    }
    const totalBytes = utf8JsonByteLength(bigCases);
    assert.ok(totalBytes > MAX_HIDDEN_TEST_CASES_JSON_BYTES);
    const overBytes = createEmptyCodingDraft();
    overBytes.title = 'Bytes';
    overBytes.description = 'D';
    overBytes.hidden_test_cases = bigCases;
    assert.match(validateCodingCreateDraft(overBytes).errors.hidden_test_cases, /byte limit/i);
  });
});

describe('services/adminCodingService HTTP behavior & confidential error handling (executable)', () => {
  it('calls exact endpoints, does not retry or auto-approve/execute, and exposes no update/delete methods', async () => {
    assert.equal('updateAdminCodingQuestion' in codingService, false);
    assert.equal('deleteAdminCodingQuestion' in codingService, false);
    assert.equal('approveAdminCodingQuestion' in codingService, false);
    assert.equal('runCodingQuestion' in codingService, false);

    const getCalls = [];
    const postCalls = [];
    const origGet = api.get;
    const origPost = api.post;
    api.get = async (url, cfg) => {
      getCalls.push({ url, hasSignal: Boolean(cfg?.signal) });
      return {
        data: url === '/coding-questions' ? [makeCodingOutRaw({ id: 5 })] : makeCodingOutRaw({ id: 5 }),
      };
    };
    api.post = async (url, body) => {
      postCalls.push({ url, body });
      return { data: makeCodingOutRaw({ id: 12, ...body }) };
    };

    try {
      const controller = new AbortController();
      const list = await codingService.fetchAdminCodingQuestions(controller.signal);
      assert.equal(list.length, 1);
      assert.equal(getCalls[0].url, '/coding-questions');
      assert.equal(getCalls[0].hasSignal, true);

      const detail = await codingService.fetchAdminCodingQuestionById(5, controller.signal);
      assert.equal(detail.id, 5);
      assert.equal(getCalls[1].url, '/coding-questions/5');

      const draft = createEmptyCodingDraft();
      draft.title = 'API Test';
      draft.description = 'Check payload';
      draft.allowed_languages = ['python'];
      draft.sample_input = ' 1 ';
      draft.sample_output = '';
      draft.hidden_test_cases = [createDraftTestCase(' a\n ', ' b ')];
      const { payload } = validateCodingCreateDraft(draft);
      const created = await codingService.createAdminCodingQuestion(payload);
      assert.equal(created.id, 12);
      assert.equal(postCalls.length, 1);
      assert.equal(postCalls[0].url, '/coding-questions');
      assert.equal(postCalls[0].body.sample_input, ' 1 ');
      assert.equal(postCalls[0].body.sample_output, '');
      assert.deepEqual(postCalls[0].body.hidden_test_cases, [
        { input: ' a\n ', expected_output: ' b ' },
      ]);
      assert.equal(postCalls[0].body.language, 'python');
      assert.deepEqual(postCalls[0].body.allowed_languages, ['python']);

      await assert.rejects(() => codingService.fetchAdminCodingQuestionById(0));
    } finally {
      api.get = origGet;
      api.post = origPost;
    }
  });

  it('locks uncertain creation on malformed success, 5xx, network, timeout, and abort without retry', () => {
    for (const err of [
      new AdminResponseError('invalid', 'Bad shape'),
      makeAxiosErr(500),
      makeAxiosErr(undefined, undefined, 'ERR_NETWORK'),
      makeAxiosErr(undefined, undefined, 'ECONNABORTED'),
      { code: 'ERR_CANCELED' },
    ]) {
      const mapped = codingService.formatCodingApiError(err, 'create');
      assert.equal(mapped.kind, 'uncertain');
      assert.equal(mapped.lockAction, true);
      assert.equal(mapped.requiresRefresh, true);
    }

    assert.equal(codingService.formatCodingApiError(makeAxiosErr(401), 'create').kind, 'auth');
    assert.equal(codingService.formatCodingApiError(makeAxiosErr(403), 'list').kind, 'auth');
    assert.equal(codingService.formatCodingApiError(makeAxiosErr(404), 'detail').kind, 'not_found');
    assert.equal(codingService.formatCodingApiError(makeAxiosErr(429), 'create').kind, 'rate_limit');
    assert.match(codingService.formatCodingApiError(makeAxiosErr(503), 'detail').message, /this coding question/i);
    assert.match(codingService.formatCodingApiError(makeAxiosErr(503), 'list').message, /coding questions/i);
    assert.match(codingService.formatCodingApiError(makeAxiosErr(undefined, undefined, 'ERR_NETWORK'), 'detail').message, /this coding question/i);
  });

  it('sanitizes 422 validation errors and never echoes confidential hidden test-case values', () => {
    const secretIn = 'SUPER_SECRET_HIDDEN_INPUT_XYZ';
    const secretOut = 'SUPER_SECRET_EXPECTED_OUTPUT_XYZ';
    const err422 = makeAxiosErr(422, {
      detail: [
        {
          loc: ['body', 'hidden_test_cases', 1, 'expected_output'],
          msg: `Value error, ${secretOut}`,
          input: secretOut,
        },
        {
          loc: ['body', 'hidden_test_cases', 0, 'input'],
          msg: 'String should have at most 10000 characters',
          input: secretIn,
        },
      ],
    });
    const mapped = codingService.formatCodingApiError(err422, 'create');
    assert.equal(mapped.kind, 'validation');
    assert.ok(!mapped.message.includes(secretIn));
    assert.ok(!mapped.message.includes(secretOut));
    assert.ok(!mapped.fieldErrors.hidden_test_cases.includes(secretIn));
    assert.ok(!mapped.fieldErrors.hidden_test_cases.includes(secretOut));
    assert.match(mapped.fieldErrors.hidden_test_cases, /#2.*expected output/i);
    assert.match(mapped.fieldErrors.hidden_test_cases, /#1.*input/i);

    const conflict422 = makeAxiosErr(422, {
      detail: [
        {
          loc: ['body'],
          msg: `Value error, Conflicting expected_output for input ${secretIn}`,
          input: { hidden_test_cases: [{ input: secretIn, expected_output: secretOut }] },
        },
      ],
    });
    const mappedConflict = codingService.formatCodingApiError(conflict422, 'create');
    assert.ok(!mappedConflict.fieldErrors.hidden_test_cases.includes(secretIn));
    assert.ok(!mappedConflict.fieldErrors.hidden_test_cases.includes(secretOut));
    assert.match(mappedConflict.fieldErrors.hidden_test_cases, /conflicting/i);
  });
});

describe('types/adminCoding summary, search, and filtering (executable)', () => {
  it('computes honest summaries and excludes hidden test-case contents from ordinary search', () => {
    const parsed = parseAdminCodingListResponse([
      makeCodingOutRaw({
        id: 1,
        title: 'Two Sum',
        description: 'Array indices',
        difficulty: 'easy',
        allowed_languages: ['python'],
        language: 'python',
        hidden_test_cases: [{ input: 'NEEDLE_HIDDEN_TOKEN', expected_output: 'SECRET_ANSWER_99' }],
      }),
      makeCodingOutRaw({
        id: 2,
        title: 'Graph Shortest Path',
        description: 'Weighted edges',
        difficulty: 'hard',
        allowed_languages: ['cpp', 'java'],
        language: 'cpp,java',
        hidden_test_cases: [],
      }),
      makeCodingOutRaw({
        id: 3,
        title: 'Legacy Broken Row',
        description: 'Old schema entry',
        difficulty: 'medium',
        allowed_languages: null,
        language: 'pascal',
        hidden_test_cases: 'not-a-list',
      }),
    ]);
    assert.equal(parsed.status, 'ok');
    const summary = computeAdminCodingSummary(parsed.data);
    assert.deepEqual(summary, {
      total: 3,
      easy: 1,
      medium: 1,
      hard: 1,
      invalid_content: 1,
    });

    assert.equal(filterAdminCodingQuestions(parsed.data, 'two sum', 'all', 'all', 'all').length, 1);
    assert.equal(filterAdminCodingQuestions(parsed.data, 'weighted', 'all', 'all', 'all').length, 1);
    assert.equal(filterAdminCodingQuestions(parsed.data, '2', 'all', 'all', 'all').length, 1);
    assert.equal(filterAdminCodingQuestions(parsed.data, '', 'hard', 'cpp', 'all').length, 1);
    assert.equal(filterAdminCodingQuestions(parsed.data, '', 'all', 'all', 'invalid').length, 1);
    assert.equal(filterAdminCodingQuestions(parsed.data, '', 'all', 'all', 'valid').length, 2);
    assert.equal(filterAdminCodingQuestions(parsed.data, 'missing', 'all', 'all', 'all').length, 0);
    // Crucial confidentiality check: hidden test-case values must NOT match ordinary search
    assert.equal(
      filterAdminCodingQuestions(parsed.data, 'NEEDLE_HIDDEN_TOKEN', 'all', 'all', 'all').length,
      0
    );
    assert.equal(
      filterAdminCodingQuestions(parsed.data, 'SECRET_ANSWER_99', 'all', 'all', 'all').length,
      0
    );
  });
});

describe('coding admin routing, confidentiality, and source-level guardrails', () => {
  it('activates all 8 admin routes with zero pending admin notices and preserves 22 protected routes', () => {
    const appSrc = fs.readFileSync(path.join(FRONTEND_ROOT, 'src/App.tsx'), 'utf8');
    assert.deepEqual(ADMIN_PENDING_ROUTES, []);
    const protectedMatches = appSrc.match(/<ProtectedRoute\b/g) || [];
    assert.equal(protectedMatches.length, 22);
    assert.ok(!/AdminPendingNotice/.test(appSrc));
    assert.ok(!/ADMIN_PENDING_ROUTES/.test(appSrc));
    assert.match(
      appSrc,
      /path="\/admin\/coding-questions"[\s\S]*?allowedRoles=\{\['superadmin'\]\}[\s\S]*?LiveAdminLayout[\s\S]*?LiveCodingQuestions/
    );
  });

  it('keeps live coding modules free of storage, mock providers, update/delete, execution, and unsafe HTML', () => {
    const pageSrc = fs.readFileSync(
      path.join(FRONTEND_ROOT, 'src/pages/admin/LiveCodingQuestions.tsx'),
      'utf8'
    );
    const formSrc = fs.readFileSync(
      path.join(FRONTEND_ROOT, 'src/components/admin/AdminCodingQuestionForm.tsx'),
      'utf8'
    );
    const dialogSrc = fs.readFileSync(
      path.join(FRONTEND_ROOT, 'src/components/admin/AdminCodingReviewDialog.tsx'),
      'utf8'
    );
    const serviceSrc = fs.readFileSync(
      path.join(FRONTEND_ROOT, 'src/services/adminCodingService.ts'),
      'utf8'
    );

    for (const [name, src] of [
      ['LiveCodingQuestions', pageSrc],
      ['AdminCodingQuestionForm', formSrc],
      ['AdminCodingReviewDialog', dialogSrc],
      ['adminCodingService', serviceSrc],
    ]) {
      assert.ok(!/localStorage|sessionStorage/.test(src), `${name} must not use browser storage`);
      assert.ok(!/AdminDataContext/.test(src), `${name} must not import AdminDataContext`);
      assert.ok(!/chart\.js|react-chartjs-2/.test(src), `${name} must not import chart.js`);
      assert.ok(!/dangerouslySetInnerHTML/.test(src), `${name} must not use dangerouslySetInnerHTML`);
      assert.ok(!/judge0|\/coding-exam|\/exam\/submit-code|\/exam\/run-code/i.test(src), `${name} must not invoke execution endpoints`);
      assert.ok(!/api\.(put|patch|delete)/i.test(src), `${name} must not call put/patch/delete`);
      assert.ok(!/console\.(log|debug|info|warn|error)/.test(src), `${name} must not log payloads`);
    }

    // Opaque AuthContext sessionId (no FNV-1a JWT fingerprint) + explicit directory-review acknowledgement + duplicate guard
    assert.match(pageSrc, /codingUncertaintyStore/);
    assert.match(pageSrc, /sessionId/);
    assert.ok(!/sessionFingerprint/.test(pageSrc));
    assert.match(pageSrc, /createInFlightRef\.current/);
    assert.match(pageSrc, /post_create_refresh/);
    assert.match(formSrc, /coding-uncertain-ack/);
    assert.match(formSrc, /effectiveAckChecked/);
    assert.match(formSrc, /role="dialog"/);
    assert.match(formSrc, /aria-modal="true"/);
    assert.match(formSrc, /cancelBtnRef\.current\?\.focus\(\)/);
    assert.match(dialogSrc, /role="dialog"/);
    assert.match(dialogSrc, /aria-modal="true"/);
    assert.match(dialogSrc, /aria-expanded/);
    assert.match(dialogSrc, /does not restrict access to hidden test-case data/i);
    // No edit/delete/approve/bulk-export buttons in live coding UI
    assert.ok(!/>\s*(Edit|Delete|Approve|Reject|Archive|Export|Run code|Execute)\s*</i.test(pageSrc + dialogSrc));
    // Preview fixture sentinels must never appear in live modules
    for (const sentinel of ['CQ-201', 'LRU Cache Implementation', 'Rate Limiter Sliding Window', 'Debounce Utility Function']) {
      assert.ok(!(pageSrc + formSrc + dialogSrc).includes(sentinel), `sentinel leaked: ${sentinel}`);
    }
  });
});

describe('lib/adminUncertainty SessionScopedUncertaintyStore (executable)', () => {
  it('preserves active session locks across reads and prunes obsolete accounts and superseded sessions', () => {
    const store = new SessionScopedUncertaintyStore();
    store.set(10, { sessionId: 3, kind: 'uncertain', message: 'Check bank', refreshedAfterLock: false });
    assert.equal(store.size(), 1);
    assert.equal(store.read(10, 3)?.kind, 'uncertain');

    // Different sessionId for same user prunes stale entry and returns null.
    assert.equal(store.read(10, 4), null);
    assert.equal(store.size(), 0);

    // Setting a new entry for another account prunes previous account entries.
    store.set(10, { sessionId: 4, kind: 'post_create_refresh', message: 'Refresh', refreshedAfterLock: false });
    store.set(20, { sessionId: 5, kind: 'uncertain', message: 'Account B', refreshedAfterLock: false });
    assert.equal(store.size(), 1);
    assert.equal(store.read(20, 5)?.message, 'Account B');
    assert.equal(store.read(10, 4), null);
    assert.equal(store.size(), 0);

    // Sign-out / invalid user prunes everything.
    store.prune(null, 6);
    assert.equal(store.size(), 0);
  });

  it('clears lock explicitly via set(userId, null) and isolates null/invalid userIds', () => {
    const store = new SessionScopedUncertaintyStore();
    store.set(7, { sessionId: 2, kind: 'uncertain', message: 'Pending', refreshedAfterLock: true });
    store.set(7, null);
    assert.equal(store.read(7, 2), null);
    assert.equal(store.size(), 0);

    store.set(null, { sessionId: 2, kind: 'uncertain', message: 'Ignored', refreshedAfterLock: false });
    assert.equal(store.size(), 0);
  });
});
