# Stage 7 Verification Status — Recruiter Portal Integration

> **Status notice:** Stage 7 is committed as a **conditional local checkpoint** on `frontend-integration`.
> - **Implementation:** Complete (all 6 recruiter pages live against FastAPI).
> - **Automated verification:** Complete (`68/68` backend, `44/44` frontend, `0` ESLint errors/warnings, `tsc`, dual builds with `0` preview leaks, `0` npm vulnerabilities).
> - **Live MySQL verification:** Complete for core workflows and concurrency guards (`nextgen_hiring_dev` / `nextgen_exam_dev`, MySQL 8.0.44).
> - **Browser verification:** **Partial** (interrupted during Step 7C-3 by HTTP `429 RESOURCE_EXHAUSTED` browser quota exhaustion).
> - **Production readiness / merge into `main`:** **Not established** — mandatory follow-up QA listed below must be completed first.

## 1. Stage 7 Scope

- **Backend (`backend/app/`):**
  - `routes/recruiter.py`, `routes/interview.py`, `routes/job.py`, `routes/dashboard.py`, `routes/admin.py`, `routes/applicant.py`
  - `schemas/recruiter_schema.py`, `schemas/interview_schema.py`, `schemas/job_schema.py`
  - `services/notification_service.py` (non-fatal return boolean, sanitized warnings)
  - `utils/interview_time.py` (strict naive `YYYY-MM-DD HH:MM` contract, MySQL offset check, premature decision guard)
  - `tests/test_functional_consistency.py`, `tests/test_recruiter_portal.py`
- **Frontend (`frontend/src/`):**
  - `types/recruiter.ts`, `services/recruiterService.ts`, `context/recruiterDataContextValue.ts`, `context/RecruiterDataContext.tsx`
  - `components/recruiter/RecruiterLayout.tsx`, `components/PortalShell.tsx` (mobile drawer dialog/focus trap/Escape/focus restoration), `App.tsx`
  - Live recruiter pages: `Dashboard.tsx`, `CompanyProfile.tsx`, `PostJob.tsx`, `ManageJobs.tsx`, `Applicants.tsx`, `CandidatePerformance.tsx`
  - Applicant compatibility: `services/applicantService.ts`, `pages/applicant/Interviews.tsx` (authoritative `interview_timezone`)
  - `tests/recruiter.test.mjs`

## 2. Completed Live Browser Workflows (Steps 7C-2 & 7C-3 Batch A1/A2)

- Unauthenticated redirects across all 6 recruiter routes, sign-out + browser Back protection, cross-role isolation (`applicant` -> `/applicant/dashboard`), and unauthorized/malformed job & candidate URLs.
- Company Profile: no-profile prompt, create profile -> Pending verification (persists across reload), rejected status banner + disabled Post Job, no-op save, rejected profile correction & resubmission -> Pending verification, verified profile size-only update preserving Verified status.
- Post Job: empty validation + focus management, skills add/remove/duplicate rejection, live preview accuracy, past deadline rejection, future deadline submission (`2027-06-30` -> `Jun 30, 2027` persisted with zero shift, status `Pending Approval`).
- Mid-form company verification revocation: `POST /api/jobs/` returned HTTP `403`, entered fields were preserved, profile status refreshed to `Company verification pending`, submit disabled, and zero unauthorized jobs were created.
- My Jobs: search, status/type filters, expired approved badge, zero unsupported edit/delete/close/reopen buttons, View Applicants navigation.
- Applicants & Candidate Review: filter counts (`all`, `all_passed`, `qualified`, `shortlisted`, `interview`), empty job switching without stale state, evidence display with zero/null preservation and caveats, zero prohibited trust/risk/behavior/rank/AI fields, future-interview decision lock, completed-pending guard.
- Interview & Human Decisions: explicit internal invitation (no link/date/email), scheduling (`UTC+05:30`, Jitsi link), rescheduling payload (`application_id`, `expected_interview_id`, `expected_scheduled_time`, `scheduled_time`) with atomic audit log and link preservation, pre-interview rejection (dismiss + confirm -> terminal), post-interview rejection and selection (attestation checkbox gates confirm -> terminal).
- Applicant parity (Step 7C-2): dashboard counts, canonical statuses, active vs completed interviews, `UTC+05:30` label, sanitized `RISK` rejection notice.

## 3. Completed Live MySQL Concurrency & Integrity Tests (Step 7C-1.1)

- Duplicate recruiter profile creation serialization via `User FOR UPDATE` (`5x` concurrent requests across 3 recruiters -> `[200, 400 x4]`).
- Administrator approval/rejection `review_revision` HMAC-SHA256 freshness token (`422` missing, `400` malformed, `409` stale/wrong).
- Stale reschedule HTTP `409` protection with `expected_interview_id` + `expected_scheduled_time` and atomic `AuditLog(decision="interview_rescheduled")`.
- Premature final decision HTTP `409` guard and post-commit `db.refresh()` removal.

## 4. Automated Regression Results

- Backend `pytest` (68 tests): `68 passed, 446 warnings` (default filter).
- Python `pip check`: `No broken requirements found.`
- Frontend Node tests: `44/44 passed` across `13` suites.
- TypeScript (`npm run typecheck`): passed.
- ESLint (`npx eslint . --max-warnings=0`): `0` errors, `0` warnings.
- Production builds (`VITE_VISUAL_PREVIEW` unset and `VITE_VISUAL_PREVIEW=true`): both succeeded with `0` preview fixture leaks in `dist/assets/`.
- `npm audit --omit=dev` and `npm audit`: `0` vulnerabilities.
- `git diff --check`: exit `0`.
- `ParticleBackground.tsx` SHA-256: `5766720B14F6DC79873E173EB466209CE7079F96DA48679D515E66062E39FDB4`.

## 5. Browser Quota Exhaustion & Source-Only / Unit-Tested Corrections

During Step 7C-3 Batch A2, the browser automation subagent hit `RESOURCE_EXHAUSTED (code 429)`. Per policy, retries were halted immediately. The following corrections are verified by source review, TypeScript, ESLint, build, and unit tests (not yet live-browser-verified):

- `PostJob.tsx` / `ManageJobs.tsx` / `recruiter.ts`: `user_id`-scoped `sessionStorage` uncertain-outcome lock storing only `{ recordedAt, jobsListReviewedAt }` (never form contents).
- `CompanyProfile.tsx`: uncertain feedback banner preserved on field edits while `uncertainLocked` is true.
- `CandidatePerformance.tsx`: schedule/reschedule form toggles guarded while `isUncertainLocked` is true.
- `PortalShell.tsx`: mobile drawer `role="dialog"`, `aria-modal="true"`, `aria-expanded`, initial focus, `Tab`/`Shift+Tab` focus trap, and Escape/close focus restoration.

## 6. Mandatory Outstanding Browser QA (Unverified / Partially Verified)

The following **17 items** are **NOT passed** and must be completed before merging into `main` or deploying:

1. HTTP `5xx` and network interruption mutation recovery across Company Profile, Post Job, and Candidate Review.
2. Failed authoritative refresh preserving mutation locks.
3. Post Job uncertainty protection across navigation, Back, and full reload.
4. Storage-unavailable behavior and account isolation for uncertainty metadata.
5. Rapid duplicate submissions in the actual browser.
6. Two-session stale rescheduling HTTP `409` handling in the browser.
7. Backend outage and recovery across recruiter pages.
8. Complete six-viewport responsive matrix (`1920x1080`, `1440x900`, `1366x768`, `1280x800`, `768x1024`, `390x844`).
9. Light and dark theme verification across all six live recruiter pages.
10. Quantitative horizontal overflow and button-wrapping checks.
11. Mobile drawer focus containment, Escape dismissal, and focus restoration in the browser.
12. Full keyboard and modal accessibility verification.
13. Interactive development preview isolation (`VITE_VISUAL_PREVIEW=true` live dev server).
14. Actual production-served preview route exclusion (served bundle navigation check).
15. Applicant compatibility rerun after shared `PortalShell.tsx` changes.
16. Browser timezone emulation differing from the server database timezone (`UTC+05:30`).
17. Reduced-motion live interaction and animation FPS measurements.

## 7. Backend Warning Classification

Under the default pytest warning filter (**446 warnings total**, 0 correctness/transaction failures):

- **436** `DeprecationWarning` — `datetime.datetime.utcnow()` (`security.py:66`: 407; `recruiter.py`: 16; `interview.py`: 11; `exam.py`: 2).
- **8** `PydanticDeprecatedSince20` — Pydantic V1-style validators/config (`behavioral_schema.py`: 3; `coding_schema.py`: 3; `exam_schema.py`: 1; `question_schema.py`: 1).
- **1** `UserWarning` — Pydantic V2 `orm_mode` -> `from_attributes` config rename.
- **1** `DeprecationWarning` — Starlette `testclient.py:40` (`anyio.abc.BlockingPortal`).

With expanded warning reporting (`-W always`), **3** additional `ResourceWarning: unclosed file` warnings were observed in `backend/tests/test_applicant_portal.py` (`lines 276, 294, 305` — assertions calling `open(...).read()` without a `with` statement). Warnings are intentionally **not** suppressed globally.

## 8. Deferred Technical Debt & Architectural Limitations

> **Important:**
> - `sessionStorage` uncertain-outcome safeguards are a tab-scoped UX guard only and **are not server-side idempotency**.
> - Application-level `SELECT ... FOR UPDATE` locking **is not a substitute for database uniqueness constraints**.

Backlog items deferred beyond Stage 7:

- Database uniqueness constraints for recruiter profiles and applications.
- Durable monotonically increasing review and mutation revisions.
- Server-side job creation idempotency keys.
- Full timezone-aware storage and API contracts.
- Daylight-saving transition handling.
- Windows IANA timezone data availability (`tzdata`).
- Independent browser and device uncertainty handling.
- Secure resume retrieval (authenticated download/authorization boundary).
- Interview cancellation and decision reversal policy.
- Completed interviews with pending decisions.
- Reliable attendance policy without claiming independent attendance verification.
- Legacy assessment privacy restrictions.
- Optional service integration (Redis, Celery, ML/ATS, Judge0, SMTP, Ollama).
- Production database migrations.
- Distributed rate limiting.
- Deployment hardening.

## 9. Conditions Required Before Merge to `main` or Production Deployment

1. Complete all **17** mandatory outstanding browser QA items above on an unexhausted browser session.
2. Complete Stage 8 (Admin portal integration) and Stage 9 (Assessments / AI interview privacy & consent review).
3. Implement database uniqueness constraints, server-side idempotency, authenticated meeting room access, and deployment hardening from the deferred backlog.
4. Confirm clean MySQL migrations and production environment configuration without `DEMO_MODE` or preview flags.
