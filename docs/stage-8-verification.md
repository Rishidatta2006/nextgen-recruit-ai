# Stage 8 Verification Status — Administrator Portal Integration

> **Status notice:** Stage 8 is an **implementation checkpoint on `frontend-integration` with documented outstanding QA requirements** — **not** a production-readiness certification, full WCAG compliance claim, or merge-to-`main` approval. All Stage 9 assessment safety blockers must be resolved before assessment activation (never deferred to Stage 11).

## 1. Stage 8 Implementation & Step 8C-3.1 Corrections

- **Live Protected Routes (`22` total):** `8` live Admin + `6` live Recruiter + `6` live Applicant + `2` deferred Stage 9 Applicant `ProtectedNotice` routes (`/applicant/exam/:applicationId`, `/applicant/ai-interview/:applicationId`).
- **Admin Preview Files (`8/8`):** Preserved LF-identical to `HEAD` (`Dashboard.tsx` and `Analytics.tsx` confirmed `0`-line diff vs `HEAD`).
- **Contrast Token Corrections (`frontend/src/index.css`, mathematical CSS token calculations — NOT rendered DOM color-picker measurements):**
  - Light `--warning`: `32 92% 38%` -> `32 92% 31%` (`warning/surface`: `4.18:1` -> **`5.84:1`**, `warning/bg`: `3.89:1` -> **`5.44:1`**, `warning/surface-subtle`: `3.63:1` -> **`5.07:1`**, `warning/5`: **`5.44:1`**, `warning/10`: **`5.07:1`**).
  - Dark `--primary-fg`: `0 0% 100%` -> `222 42% 8%` and `--primary-hover`: `213 84% 50%` -> `213 84% 65%` (preserving `--primary: 213 84% 58%`): `primary-fg/primary`: `3.44:1` -> **`5.48:1`**, `primary-fg/primary-hover`: **`6.84:1`**, `primary/surface`: **`5.12:1`**.
  - Covered by executable CSS token contrast assertions in `frontend/tests/admin.test.mjs`.
- **Step 8C-3.1 Modified Frontend Files (`13` files total — `11` source + `2` tests; reconciled from `"12"` prose typo):**
  - `index.css`, `AdminJobReviewDialog.tsx`, `AdminMcqReviewDialog.tsx`, `AdminRecruiterReviewDialog.tsx`, `AdminCodingQuestionForm.tsx`, `AdminMcqQuestionForm.tsx`, `LiveCodingQuestions.tsx`, `LiveQuestionBank.tsx`, `adminCodingService.ts`, `pages/applicant/Dashboard.tsx`, `pages/recruiter/ManageJobs.tsx`, `tests/admin.test.mjs`, `tests/adminCoding.test.mjs`.
- **Session Identity & Uncertainty Stores (Step 8C-3):** `SessionIdentityTracker` (`src/lib/sessionIdentity.ts`) and `SessionScopedUncertaintyStore` (`src/lib/adminUncertainty.ts`). Live `admin1 -> admin2 -> admin1` isolation verified (`8C-3.1 Batch 2A`); routine visibility-triggered `/auth/me` revalidation and outage recovery while holding an active lock verified via automated unit tests only.
- **Preview Isolation (Step 8C-3):** `CandidatePerformancePreview.tsx` isolated from live `CandidatePerformance.tsx` (zero protected preview fixture leakage in production `dist/` bundles).

## 2. Actual MySQL Transaction & Concurrency Evidence (MySQL `8.0.44`)

- Verified against isolated local dev databases (`nextgen_hiring_dev`: `18` tables, `nextgen_exam_dev`: `2` tables), restricted DML-only runtime account, `ENVIRONMENT=development`, `DEMO_MODE=false`, `dashboard.router` mounted, zero DDL/schema/privilege changes, verified cleanup to `0` rows across all `20` tables with startup readiness passing.
- **Reconciled Step 8C-1 concurrency trial discrepancy (preserved):** Step 8C-1 prose stated `44` pairwise barrier trials, while its enumerated scenarios totaled **`49`** (`15` recruiter + `5` rec-edit + `15` job + `3` indep-job + `5` job-edit + `5` MCQ approve + `1` MCQ approve-vs-delete) before the `5`-thread coding creation batch (**`54` total**). Original discrepancy retained honestly.
- **Browser-verified real-MySQL workflows (Steps `8C-2`, `8C-3`, `8C-3.1`):**
  - Dashboard (`503` outage + `Retry`, cancelled-interview masking), Analytics (reconciled, zero `"confirmed hire"`, malformed `200` + `Retry`).
  - Recruiter Approvals (long name wrap, Cancel `0` mut, Reject `200`, Approve `200`, malformed `rv1.` per-row fail-closed + `Refresh`, non-material `company_size` edit `200` per hash contract, material `company_name` edit stale `rv1.` `409` + auto-refresh, `dblClick` Approve `1` PUT `200`).
  - Current Recruiters (material edit removes verified profile -> `0` verified).
  - Job Approvals (expired `#182` server `409`, today enabled, unverified/rejected Approve disabled, `429`/`403` without auto-retry, `Job Details -> Confirm` safe focus on `Cancel`, concurrent `#187` `409`, stale `jv1.` after recruiter identity/verification reset `409` + auto-refresh, `dblClick` Reject & Approve `1` PUT `200` each).
  - User Management (superadmin excluded, legacy `auditor` role, `email_verified=NULL`/`false`/`true`, read-only).
  - MCQ Question Bank (`🚀` `1/5000`, `straße`/`STRASSE` blocked `0` POSTs, legacy `#82` omitted/blocked, `422` sanitized without lock, `404` refresh without lock, concurrent `409`, `500`-after-commit + SPA nav + ack gate, `dblClick` Create & Approve `1` request each).
  - Coding Questions (non-list legacy JSON survival, hidden cases collapsed `" λ🚀 "` `4 code points`, draft discard `0` POSTs, dark-mode native scrollbars, `dblClick` `POST [201]` + `GET [503]` `post_create_refresh` lock, `500`-after-commit + alert auto-scroll/focus + SPA nav + ack gate, singular detail `GET [503]` fallback).

## 3. Reconciled Responsive & Theme Matrix (Unique Page × Viewport × Theme Cells — No Inferences)

- **Step 8C-3.1 Admin (`Batch 4B`): `19` unique `(page, viewport, theme)` combinations** *(plus `1` separate `#71` Inspect modal check at `390×844` Dark, NOT counted as a page combination)*:
  - `1920×1080` Light (`8`): Dashboard, Analytics *(minor `"8 user accounts"` wrap)*, Recruiter Approvals, Current Recruiters, Job Approvals, Users Management, Question Bank, Coding Questions.
  - `1440×900` Dark (`4`): Job Approvals, Question Bank, Coding Questions, Users Management.
  - `1366×768` Light (`1`): Dashboard.
  - `1280×800` Light (`1`): Coding Questions.
  - `768×1024` Light (`1`) & Dark (`1`): Coding Questions (sidebar collapses).
  - `390×844` Dark (`3`): Job Approvals, Question Bank, Coding Questions.
- **Step 8C-3.1 Recruiter (`Batch 4C`): `21` unique `(page, viewport, theme)` combinations** *(plus `1` post-fix rerun of `/recruiter/jobs` at `768×1024` Dark replacing the failing observation, NOT counted as a 22nd combination)*:
  - `1440×900` Light (`6`) & Dark (`6`): all `6/6` pages (`12/12` cells).
  - `768×1024` Dark (`3`): Dashboard, Candidate Performance, Jobs *(caught `"View Applicants"` clip -> fixed `md` -> `lg` in `ManageJobs.tsx` and re-verified PASS)*.
  - `390×844` Light (`4`): Dashboard, Profile, Jobs, Applicants *(native select truncates long title on `390px`)*.
  - `390×844` Dark (`2`): Candidate Performance, Post Job.
- **Total unique Admin + Recruiter combinations verified in Step 8C-3.1:** **`40 / 168`** (`19 + 21`).
- **Cumulative prior Step 8C-2 spot-checks (kept distinct):** `1440×900` dark and `390×844` light/dark on selected admin pages before Step 8C-3.1 contrast changes.
- **Public & Applicant spot-checks (`Step 8C-3.1`):** `/` (`1440×900` Light & Dark, `ParticleBackground` crisp), `/applicant/dashboard` (`1440×900` Light & Dark), `/applicant/jobs` (`1440×900` Light), mobile drawers across all `3` portals (`390×844` Light).

## 4. Preview Configuration Evidence (All 4 Configurations Classified Individually)

| Configuration | Evidence | Status |
| --- | --- | --- |
| Dev preview enabled (`5174`, `VITE_VISUAL_PREVIEW=true`) | Browser-verified for all `3` roles (`8C-3.1 Batch 4A`, `0` `/api/` calls; isolated `CandidatePerformancePreview`) | **Browser-verified** |
| Dev preview disabled (`5173`, flag unset) | Verified via static `App.tsx:131-133` gating and live routes on `5173`; `/__preview/*` URL was **not** directly navigated on `5173` | **Static + live-route verified only** |
| Prod build served, flag unset (`4173`) | Browser-verified for all `3` roles (`8C-3.1 Batch 4A`, all redirected to `/`, `0` `/api/` calls, `0` preview bundles loaded) | **Browser-verified** |
| Prod build built with `VITE_VISUAL_PREVIEW=true` | Dual build verified byte-identical (`66` chunks, `0` preview fixture leaks); **not** separately served and navigated in a browser | **Build-scan verified only** |

## 5. Remaining QA Requirements (Carried Into Stage 11 Where Non-Blocking)

- Remaining **`128 / 168`** untested Admin/Recruiter responsive/theme combinations.
- Quantitative page overflow (`document.documentElement.scrollWidth <= window.innerWidth`), numeric FPS/frame-time, live `prefers-reduced-motion` emulation, and browser/server timezone override (`evaluate_script` denied by MCP policy — manual Chrome DevTools checklist below).
- Live browser `sessionStorage`-disabled/quota-exceeded exception behavior.
- Routine `document.hidden` visibility-triggered `/auth/me` revalidation and transient `/auth/me` outage recovery while holding an active uncertainty lock.
- Browser timeout/abort/interrupted-response faults and mid-session expired `401` during active mutation.
- Recruiter outage recovery on the other `5` recruiter pages (Dashboard only tested live) and `dblClick` on Interview schedule/reschedule, pre-interview reject, and Recruiter Reject.
- Exhaustive keyboard sweep across all dialogs at tablet/mobile sizes and live screen-reader (NVDA/VoiceOver) verification.
- Minor polish items: Candidate Review uncertainty banner remaining visible after the second `200` refresh clears the lock; Analytics `"8 user accounts"` wrapping beneath 2-line description at `1920×1080` Light.

### Manual Verification Checklist (Blocked by MCP Tool Policy)

1. Confirm `document.documentElement.scrollWidth <= window.innerWidth` at all `6` viewports across Admin, Recruiter, and Applicant routes.
2. Record `5s` idle on `/` (Light & Dark) in DevTools **Performance** with `ParticleBackground` visible (target ~60 FPS locally; investigate sustained `<24` FPS).
3. Enable `prefers-reduced-motion: reduce` in DevTools **Rendering** and verify transitions collapse (`0.01ms`) and `scroll-behavior: auto`.
4. Override timezone in DevTools **Sensors** (`America/Los_Angeles` / `UTC` while server stays `UTC+05:30`) and verify Job Approvals stays advisory while server enforces authoritative deadline.
5. Run Lighthouse Accessibility / DOM color picker and NVDA/VoiceOver announcements on live dialogs and live regions.

## 6. Known Backend Defects & Mandatory Stage 9 Assessment Blockers (Must Resolve Before Activation)

- **Backend defects (unchanged in Stage 8):**
  - `backend/app/routes/recruiter.py:353`: unknown legacy job status codes (e.g., `9`) incorrectly mapped to `"Pending Approval"`.
  - `applicant_profiles.education` and `experience` nullable in MySQL while API create schema requires strings; legacy `NULL` rows fail closed on `/applicant/profile` and `/applicant/jobs` without fabricating values.
  - `validation_errors.py` may echo attacker-controlled extra-field names in `loc` on `extra_forbidden`.
  - Opposite transaction ordering (admin job-approval-first vs recruiter edit) remains unverified under MySQL concurrency.
  - Durable monotonically increasing review revisions, distributed rate limiting, and durable server-side mutation idempotency remain absent.
  - Optional dependency test failure: `backend/tests/test_ats_logic.py::test_logic` (`RuntimeError`: optional `numpy` unavailable).
  - Existing backend deprecation warnings (`575` warnings under default pytest filter: `datetime.utcnow()`, Pydantic V1/V2, Starlette `BlockingPortal`).
- **Mandatory Stage 9 assessment activation blockers (never deferred to Stage 11):**
  - Coding execution errors (`status="error"`) must never be interpreted as candidate failure or enter weighted scores.
  - Minimum usable hidden test-case policy.
  - Real Judge0 resource-limit compatibility.
  - Assessment scoring correctness, confidentiality, privacy, consent, accessibility, human review, and appeal safeguards.
  - All applicant MCQ/coding exams, AI interviews, camera/mic, proctoring, behavioral monitoring, face recognition, automated ranking/hiring/rejection, Judge0 execution, and ATS model downloads remain **disabled**.
