# Production Deployment Checklist — NEXTGEN-RECRUIT

> [!IMPORTANT]
> Baseline commit: `c1756d3` on `frontend-integration`. All assessment activation flags default to `false` (`ASSESSMENT_MCQ_ENABLED`, `ASSESSMENT_CODING_ENABLED`, `ASSESSMENT_AI_INTERVIEW_ENABLED`). Do **not** deploy `docker-compose.yml` as-is to production — it is configured for local development/staging (exposes DB/Redis ports and runs Vite dev server).

## 1. Required Environment Variables & Secrets
- `ENVIRONMENT=production` (disables `/docs`, `/redoc`, `/openapi.json`, enables `HSTS`, and minimizes `GET /ready`).
- `SECRET_KEY` — cryptographically random string, minimum **32 characters** (`python -c "import secrets; print(secrets.token_urlsafe(64))"`). Never commit or reuse dev keys.
- `ACCESS_TOKEN_EXPIRE_MINUTES` — default `60`.
- `DATABASE_URL` — `mysql+pymysql://<app_user>:<password>@<host>/<hiring_db>` (DML-only runtime account).
- `EXAM_DATABASE_URL` — `mysql+pymysql://<app_user>:<password>@<host>/<exam_db>` (DML-only runtime account).
- `ALLOWED_ORIGINS` — comma-separated exact HTTPS frontend origin(s), e.g. `https://app.example.com` (never `*`).
- `SUPPORT_EMAIL` — optional support/accommodation contact shown in user-facing error/disclosure copy.
- `TRUST_PROXY_HEADERS=true` and `TRUSTED_PROXY_IPS=<proxy_ip_list>` **only** when running behind a known reverse proxy.
- `MAX_RATE_LIMIT_KEYS` — optional cap for in-process rate-limit keys (default `10000`).
- `ASSESSMENT_MCQ_ENABLED=false`, `ASSESSMENT_CODING_ENABLED=false`, `ASSESSMENT_AI_INTERVIEW_ENABLED=false` for limited release.
- `FRONTEND` build-time: set `VITE_API_BASE_URL` or proxy `/api` to the FastAPI backend on the same origin; never set `VITE_VISUAL_PREVIEW=true` in production.

## 2. HTTPS, Reverse Proxy, CORS & Security Headers
- Terminate TLS (HTTPS) at the reverse proxy (Nginx / Caddy / managed load balancer) and route `/api/*` (stripping `/api` prefix) to Uvicorn/Gunicorn bound internally.
- Serve `frontend/dist/` with SPA fallback to `index.html`.
- Keep FastAPI `SecurityHeadersMiddleware` enabled (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`, `Strict-Transport-Security` in production).
- Add a strict `Content-Security-Policy` at the reverse proxy (especially important while bearer tokens reside in `localStorage`).
- Enforce request body size limits at the proxy (e.g., `client_max_body_size 6m;`) to complement endpoint-level 5 MB PDF upload limits.

## 3. Database Accounts, Storage & Backups
- **Least-privilege DB accounts:** Run the API with a DML-only account (`SELECT, INSERT, UPDATE, DELETE`) on the hiring and exam databases only. Use a separate temporary schema-owner account only during explicit provisioning/migrations, then revoke/drop it.
- **No automatic startup DDL:** App startup performs read-only schema checks only. Note: `backend/app/scripts/migrate_exam_lifecycle.py` targets the local development database (`nextgen_hiring_dev`) and is **not** a production migration runner — review and execute vetted DDL via your production migration process.
- **Persistent private resume storage:** Mount `RESUME_STORAGE_DIR` (e.g. Docker volume `backend_storage:/app/storage`) outside any public web root. Resumes are served exclusively through authenticated `GET /applicant/resume` and job-owner-restricted `GET /recruiter/applications/{application_id}/resume` (`attachment`, `no-store`, `nosniff`).
- **Backups & restore verification:** Schedule encrypted backups of both MySQL databases (`hiringdatabase`, `examdatabase`) and the resume storage volume. Periodically verify restores into an isolated staging environment before production upgrades. Document rollback plans alongside every schema change.

## 4. Startup & Health/Readiness Checks
- Liveness probe: `GET /health` -> HTTP `200` (`{"status": "ok"}`).
- Readiness probe: `GET /ready` -> HTTP `200` when both databases are reachable and schema-compatible, `503` otherwise. In `ENVIRONMENT=production`, responses omit DB targets, schema names, missing tables/columns, and internal errors.
- Note on `docker-compose.yml`: uses `backend/scripts/init_databases.sql` (dev bootstrap) and runs `npm run dev` on port `5173`. Use a dedicated production compose/orchestration manifest with compiled static assets and private DB/Redis networks.

## 5. Rate Limiting & Authentication Trade-offs
- **Single-process rate limiting:** `backend/app/utils/rate_limit.py` is bounded (`MAX_RATE_LIMIT_KEYS`), thread-safe, and never evicts active keys (fails closed with `429` at capacity). However, each Uvicorn/Gunicorn worker keeps an independent in-memory dictionary. For multi-worker or multi-instance production deployments, enforce shared rate limiting at the reverse proxy or migrate to Redis-backed `slowapi`.
- **Bearer token storage:** The frontend stores only the JWT access token in `localStorage` (no `user` object). Combined with strict XSS controls and proxy CSP, this works for initial release; HttpOnly cookie auth is deferred to post-release hardening.
- **Password recovery / support:** Self-service password reset is not implemented (`ForgotPassword.tsx` displays an honest notice). Provide a manual support/admin reset runbook before onboarding external users.

## 6. Recruitment Privacy, Data Retention & Optional ATS
- **Disabled monitoring:** Legacy behavioral tracking, camera/mic ingestion, proctoring logs, punitive warnings, and automated decision re-scoring remain unconditionally disabled (`HTTP 503`).
- **Human-in-the-loop:** All hiring/rejection decisions are human-initiated and terminal under strict first-writer-wins locking. Private accommodation reasons in `AuditLog` are excluded from `GET /exam/sessions` and recruiter endpoints.
- **Data retention:** Define retention and deletion policies for applicant profiles, resumes, applications, interview records, and audit logs before accepting real candidate data.
- **Optional ATS ML dependencies:** `numpy`, `torch`, `sentence-transformers`, and `pdfplumber` are listed in `backend/requirements.txt` for ATS scoring, but are not installed in the minimal dev venv (`test_ats_logic.py::test_logic` fails accordingly). When unavailable, ATS fails gracefully without fabricating scores.

## 7. Release Gates: Limited Release vs. Full Assessment Activation
| Gate | Limited Release (Assessments Disabled) | Full Assessment Activation |
| --- | --- | --- |
| `ENVIRONMENT=production`, strong `SECRET_KEY`, HTTPS, `ALLOWED_ORIGINS`, CSP | Required | Required |
| Least-privilege DB accounts, encrypted backups & tested restore | Required | Required |
| Persistent private resume volume | Required | Required |
| `ASSESSMENT_*_ENABLED=false` | Required | — |
| Real end-to-end **Judge0** sandbox & resource-limit testing | Not required | **Required** |
| Real end-to-end **Ollama** evaluation timeout/failure testing | Not required | **Required** |
| Privacy/consent sign-off & retention policy | Recommended / required by policy | **Required** |

## 8. Known Limitations & Remaining Verification Items
- Job-level closures (`PUT /recruiter/jobs/{job_id}/close`) are not written to `AuditLog` because `AuditLog` requires an `application_id` FK.
- Self-service password reset, full job edit/delete, DB-level composite unique constraints, and durable server-side idempotency keys remain deferred.
- Remaining manual browser checks blocked by MCP `evaluate_script` policy (exhaustive `scrollWidth` overflow sweep across untested viewports, FPS/reduced-motion timing, browser-vs-server timezone override) remain documented in [stage-8-verification.md](stage-8-verification.md).
