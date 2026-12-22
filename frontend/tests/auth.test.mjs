import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { AxiosError, AxiosHeaders } from 'axios';
import {
  isAuthRole,
  isPublicRegisterRole,
  parseLoginResponseData,
  parseRegisterResponseData,
  parseMeResponseData,
} from '../src/types/auth.ts';
import {
  getRoleDashboardPath,
  getSafeReturnPath,
} from '../src/lib/authRouting.ts';
import { normalizeApiError } from '../src/services/apiErrors.ts';
import { isTargetForConfiguredApi } from '../src/services/api.ts';
import { SessionIdentityTracker } from '../src/lib/sessionIdentity.ts';

function makeAxiosError(status, data, headers = {}, code, message = 'Request failed') {
  return new AxiosError(message, code, {}, {}, {
    status,
    statusText: '',
    headers: new AxiosHeaders(headers),
    config: { headers: new AxiosHeaders() },
    data,
  });
}

describe('types/auth runtime validation', () => {
  it('accepts only supported backend roles', () => {
    assert.equal(isAuthRole('applicant'), true);
    assert.equal(isAuthRole('recruiter'), true);
    assert.equal(isAuthRole('superadmin'), true);
    assert.equal(isAuthRole('admin'), false);
    assert.equal(isAuthRole(''), false);
    assert.equal(isAuthRole(null), false);

    assert.equal(isPublicRegisterRole('applicant'), true);
    assert.equal(isPublicRegisterRole('recruiter'), true);
    assert.equal(isPublicRegisterRole('superadmin'), false);
  });

  it('validates login response envelopes and rejects malformed payloads', () => {
    assert.deepEqual(
      parseLoginResponseData({
        success: true,
        data: {
          access_token: 'tok',
          token_type: 'bearer',
          user_id: 1,
          user_name: 'Alice',
          role: 'applicant',
        },
      }),
      {
        access_token: 'tok',
        token_type: 'bearer',
        user_id: 1,
        user_name: 'Alice',
        role: 'applicant',
      }
    );

    assert.equal(
      parseLoginResponseData({
        success: true,
        data: { access_token: 'tok', token_type: 'basic', user_id: 1, user_name: 'Alice', role: 'applicant' },
      }),
      null
    );
    assert.equal(
      parseLoginResponseData({
        success: true,
        data: { access_token: 'tok', token_type: 'bearer', user_id: 0, user_name: 'Alice', role: 'applicant' },
      }),
      null
    );
    assert.equal(
      parseLoginResponseData({
        success: true,
        data: { access_token: 'tok', token_type: 'bearer', user_id: 1, user_name: 'Alice', role: 'admin' },
      }),
      null
    );
    assert.equal(parseLoginResponseData({ success: false, data: {} }), null);
  });

  it('validates register and /auth/me response payloads', () => {
    assert.deepEqual(
      parseRegisterResponseData({
        success: true,
        data: { user_id: 2, name: 'Bob', role: 'recruiter' },
      }),
      { user_id: 2, name: 'Bob', role: 'recruiter' }
    );
    assert.equal(
      parseRegisterResponseData({
        success: true,
        data: { user_id: 2, name: 'Root', role: 'superadmin' },
      }),
      null
    );
    assert.equal(
      parseRegisterResponseData({
        success: true,
        data: { user_id: -1, name: 'Bob', role: 'recruiter' },
      }),
      null
    );

    assert.deepEqual(
      parseMeResponseData({
        success: true,
        data: { user_id: 3, name: 'Root', email: 'r@example.com', role: 'superadmin' },
      }),
      { user_id: 3, name: 'Root', email: 'r@example.com', role: 'superadmin' }
    );
    assert.equal(
      parseMeResponseData({
        success: true,
        data: { user_id: 3, name: 'Root', email: '', role: 'superadmin' },
      }),
      null
    );
    assert.equal(
      parseMeResponseData({
        success: true,
        data: { user_id: 3, name: 'Root', email: 'r@example.com', role: 'owner' },
      }),
      null
    );
  });
});

describe('lib/authRouting safe redirects', () => {
  it('maps each verified role to its canonical dashboard', () => {
    assert.equal(getRoleDashboardPath('applicant'), '/applicant/dashboard');
    assert.equal(getRoleDashboardPath('recruiter'), '/recruiter/dashboard');
    assert.equal(getRoleDashboardPath('superadmin'), '/admin/dashboard');
  });

  it('preserves valid role-authorized paths and query strings', () => {
    assert.equal(getSafeReturnPath('/applicant/jobs?page=2', 'applicant'), '/applicant/jobs?page=2');
    assert.equal(getSafeReturnPath('/applicant/exam/42', 'applicant'), '/applicant/exam/42');
    assert.equal(getSafeReturnPath('/applicant/ai-interview/abc_1-2', 'applicant'), '/applicant/ai-interview/abc_1-2');
    assert.equal(getSafeReturnPath('/applicant/feedback/99?tab=notes', 'applicant'), '/applicant/feedback/99?tab=notes');
    assert.equal(getSafeReturnPath('/recruiter/applicants', 'recruiter'), '/recruiter/applicants');
    assert.equal(getSafeReturnPath('/admin/job-approvals', 'superadmin'), '/admin/job-approvals');
  });

  it('rejects external, malformed, preview, auth, unknown, and wrong-role paths', () => {
    const rejected = [
      'https://evil.example/applicant/jobs',
      '//evil.example/applicant/jobs',
      '/applicant\\jobs',
      '/applicant/jobs#frag',
      '/applicant/%2e%2e/admin/dashboard',
      '/applicant/jobs%2F..%2Fprofile',
      '/applicant/unknown-page',
      '/applicant/exam/42/extra',
      '/recruiter/dashboard',
      '/admin/dashboard',
      '/__preview/applicant/dashboard',
      '/login',
      '/register',
      '/forgot-password',
      '/applicant/jobs\u0000',
      '/applicant/jobs%00',
      null,
      '',
      '/',
    ];

    for (const candidate of rejected) {
      assert.equal(
        getSafeReturnPath(candidate, 'applicant'),
        '/applicant/dashboard',
        `Expected fallback for ${String(candidate)}`
      );
    }
  });
});

describe('services/apiErrors normalization', () => {
  it('normalizes auth, validation, rate-limit, server, and network failures safely', () => {
    assert.equal(
      normalizeApiError(makeAxiosError(401, { detail: 'No such user' }), 'login').message,
      'Invalid email or password.'
    );
    assert.match(
      normalizeApiError(makeAxiosError(401, { detail: 'Expired' }), 'me').message,
      /expired/i
    );

    const dup = normalizeApiError(
      makeAxiosError(400, { detail: 'Email already registered' }),
      'register'
    );
    assert.equal(dup.fieldErrors.email, 'An account with this email address already exists.');

    const validation = normalizeApiError(
      makeAxiosError(422, {
        detail: [
          { loc: ['body', 'name'], msg: 'Value error, Name too short', input: 'A' },
          { loc: ['body', 'email'], msg: 'value is not a valid email address: sensitive@example.com' },
        ],
      }),
      'register'
    );
    assert.equal(validation.fieldErrors.fullName, 'Name too short');
    assert.equal(validation.fieldErrors.email, 'Enter a valid email address.');
    assert.doesNotMatch(validation.fieldErrors.email, /sensitive@example\.com/);

    const rate = normalizeApiError(
      makeAxiosError(429, { detail: 'Rate limited' }, { 'retry-after': '3600' }),
      'register'
    );
    assert.equal(rate.retryAfterSeconds, 3600);
    assert.match(rate.message, /1 hour/);

    const serverErr = normalizeApiError(makeAxiosError(500, { detail: 'sqlite traceback' }));
    assert.doesNotMatch(serverErr.message, /sqlite/i);

    const adminErr = normalizeApiError(
      makeAxiosError(403, { detail: 'Super admin cannot self-register' }),
      'register'
    );
    assert.equal(adminErr.message, 'Administrator accounts cannot be registered publicly.');

    const timeout = normalizeApiError(new AxiosError('timeout of 15000ms exceeded', 'ECONNABORTED'));
    assert.equal(timeout.isTimeout, true);
    assert.equal(timeout.isNetworkError, true);

    const network = normalizeApiError(new AxiosError('Network Error', 'ERR_NETWORK'));
    assert.equal(network.isNetworkError, true);
    assert.equal(network.isTimeout, false);
  });
});

describe('services/api credential boundaries', () => {
  const origin = 'http://127.0.0.1:5173';

  it('allows relative and matching configured API requests under /api', () => {
    assert.equal(isTargetForConfiguredApi('/auth/me', '/api', origin), true);
    assert.equal(isTargetForConfiguredApi('auth/login', '/api', origin), true);
    assert.equal(isTargetForConfiguredApi('http://127.0.0.1:5173/api/auth/me', '/api', origin), true);
    assert.equal(isTargetForConfiguredApi('/api/jobs?page=1', '/api', origin), true);
  });

  it('rejects external URLs, protocol-relative URLs, sibling prefixes, and baseURL overrides', () => {
    assert.equal(isTargetForConfiguredApi('https://evil.example/api/auth/me', '/api', origin), false);
    assert.equal(isTargetForConfiguredApi('//evil.example/api/auth/me', '/api', origin), false);
    assert.equal(isTargetForConfiguredApi('http://127.0.0.1:5173/other', '/api', origin), false);
    assert.equal(isTargetForConfiguredApi('http://127.0.0.1:5173/api-other/me', '/api', origin), false);
    assert.equal(isTargetForConfiguredApi('../other', '/api', origin), false);
    assert.equal(isTargetForConfiguredApi('/secret', '/api', origin, 'https://evil.example'), false);
    assert.equal(isTargetForConfiguredApi('/other', '/api', origin, 'http://127.0.0.1:5173'), false);
    assert.equal(isTargetForConfiguredApi('', '/api', origin), false);
    assert.equal(isTargetForConfiguredApi('http://[invalid', '/api', origin), false);
  });

  it('supports absolute configured production API URLs strictly', () => {
    const prodApi = 'https://api.nextgen-recruit.example/v1';
    assert.equal(isTargetForConfiguredApi('/auth/me', prodApi, origin), true);
    assert.equal(isTargetForConfiguredApi('https://api.nextgen-recruit.example/v1/auth/me', prodApi, origin), true);
    assert.equal(isTargetForConfiguredApi('https://api.nextgen-recruit.example/v1-other/x', prodApi, origin), false);
    assert.equal(isTargetForConfiguredApi('https://api.nextgen-recruit.example/health', prodApi, origin), false);
    assert.equal(isTargetForConfiguredApi('https://other.example/v1/auth/me', prodApi, origin), false);
  });
});

describe('lib/sessionIdentity authenticated session stability', () => {
  it('keeps sessionId stable across routine /auth/me revalidation and outage recovery for the same session', () => {
    const tracker = new SessionIdentityTracker();
    assert.equal(tracker.getCurrentSessionId(), 0);

    // Initial hydration advances from 0 -> 1.
    const s1 = tracker.resolveVerifiedSession(42, 'tok-a');
    assert.equal(s1, 1);

    // Tab-visibility / expiry-hint revalidation of exact same (userId, token) keeps s1.
    assert.equal(tracker.resolveVerifiedSession(42, 'tok-a'), s1);

    // Temporary backend outage preserves identity; recovery of same session keeps s1.
    assert.equal(tracker.markUnavailable(), s1);
    assert.equal(tracker.resolveVerifiedSession(42, 'tok-a'), s1);
  });

  it('advances sessionId on explicit login, account switch, token replacement, and invalidation', () => {
    const tracker = new SessionIdentityTracker();
    const s1 = tracker.startNewSession(10, 'tok-1');
    assert.equal(s1, 1);

    // Same-account explicit re-login starts a fresh session.
    const s2 = tracker.startNewSession(10, 'tok-1');
    assert.ok(s2 > s1);

    // Token replacement for same user advances sessionId.
    const s3 = tracker.resolveVerifiedSession(10, 'tok-2');
    assert.ok(s3 > s2);

    // Outage followed by different user advances sessionId.
    assert.equal(tracker.markUnavailable(), s3);
    const s4 = tracker.resolveVerifiedSession(11, 'tok-2');
    assert.ok(s4 > s3);

    // Sign-out / 401 / 403 invalidation advances sessionId and clears identity.
    const s5 = tracker.invalidateSession();
    assert.ok(s5 > s4);
    assert.deepEqual(tracker.getSnapshot(), { sessionId: s5, userId: null });

    // Re-verifying previous token after invalidation creates a new session.
    const s6 = tracker.resolveVerifiedSession(11, 'tok-2');
    assert.ok(s6 > s5);
  });
});
