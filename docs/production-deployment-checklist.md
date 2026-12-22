# Production Deployment Checklist — NEXTGEN-RECRUIT

> [!IMPORTANT]
> Baseline commit: `d8f1711` on `frontend-integration`. All assessment activation flags default to `false` (`ASSESSMENT_MCQ_ENABLED`, `ASSESSMENT_CODING_ENABLED`, `ASSESSMENT_AI_INTERVIEW_ENABLED`). Deploy using `docker-compose.prod.yml` (NOT legacy `docker-compose.yml`, which is retired and unsafe).

## 1. Required Environment Variables & Secrets
Copy root `.env.example` -> `.env` and `backend/.env.example` -> `backend/.env` with strong values:
- `SITE_ADDRESS` — exact HTTPS domain for Caddy TLS (e.g. `app.yourdomain.com`; `:80` is ONLY for isolated local HTTP container testing).
- `ENVIRONMENT=production` (disables `/docs`, `/redoc`, `/openapi.json`, enables `HSTS`, minimizes `GET /ready`).
- `SECRET_KEY` — cryptographically random string, minimum **32 characters** (`python -c "import secrets; print(secrets.token_urlsafe(64))"`). Never commit or reuse dev keys.
- `ACCESS_TOKEN_EXPIRE_MINUTES` — default `60`.
- `MYSQL_ROOT_PASSWORD`, `MYSQL_HIRING_DB=hiringdatabase` — strong MySQL root password for the private `mysql` container.
- `DATABASE_URL` — `mysql+pymysql://nextgen_app:<URL_ENCODED_PASSWORD>@mysql:3306/hiringdatabase`.
- `EXAM_DATABASE_URL` — `mysql+pymysql://nextgen_app:<URL_ENCODED_PASSWORD>@mysql:3306/examdatabase`.
- `ALLOWED_ORIGINS` — exact HTTPS frontend origin(s), e.g. `https://app.yourdomain.com` (never `*`).
- `TRUST_PROXY_HEADERS=true` and `TRUSTED_PROXY_IPS=172.28.0.10` (exact static IP of the Caddy `web` container in `docker-compose.prod.yml` — `rate_limit.py` uses exact IP equality, not CIDR ranges).
- `MAX_RATE_LIMIT_KEYS` — default `10000`.
- `SUPPORT_EMAIL` — operator support/accommodation contact shown in candidate guidance.
- `ASSESSMENT_MCQ_ENABLED=false`, `ASSESSMENT_CODING_ENABLED=false`, `ASSESSMENT_AI_INTERVIEW_ENABLED=false`.
- Build-time frontend: `VITE_API_BASE_URL=/api`; never set `VITE_VISUAL_PREVIEW=true`.

## 2. Single-Host Networking, HTTPS, CSP & Reverse Proxy
- **Private ports:** In `docker-compose.prod.yml`, `mysql` (`3306`) and `backend` (`8000`) publish **no host ports** and sit exclusively on the private `internal` bridge network (`172.28.0.0/24`). Only Caddy (`web`) exposes `80` and `443`.
- **Same-origin SPA + API:** [frontend/Caddyfile](../frontend/Caddyfile) serves compiled static assets from `/srv` with SPA fallback (`try_files {path} /index.html`), strips `/api` via `handle_path /api/*`, and proxies API calls to `backend:8000`.
- **Security headers & limits:** Caddy sets `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, strict `Content-Security-Policy` (`connect-src 'self'`), and `request_body { max_size 6MB }` on `/api/*`. FastAPI `SecurityHeadersMiddleware` adds `Strict-Transport-Security` when `ENVIRONMENT=production`.
- **Rate limiting limitation:** Standard `caddy:2-alpine` does **not** include a Caddy rate-limiting plugin. `backend/Dockerfile` runs **single-worker Uvicorn** so bounded, thread-safe in-process rate limiting ([rate_limit.py](../backend/app/utils/rate_limit.py)) remains accurate. Scaling to multiple workers/instances requires reverse-proxy rate limiting or Redis-backed `slowapi`.

## 3. Database Provisioning, Storage & Migrations
- **One MySQL 8 instance, two logical schemas:** `hiringdatabase` (18 tables) and `examdatabase` (2 tables).
- **Explicit provisioning procedure (never bypass `init_db.py` production guards):**
  1. Start `mysql` only: `docker compose -f docker-compose.prod.yml up -d mysql`.
  2. Review [provision_prod_schemas.sql](../backend/scripts/provision_prod_schemas.sql), replace password placeholders and host pattern (`'172.28.0.%'`), and run it as MySQL `root` inside the `mysql` container to create both schemas, the DML-only `nextgen_app` runtime user (`SELECT, INSERT, UPDATE, DELETE`), and temporarily `nextgen_migrate`.
  3. Generate and review exact table-creation DDL from an isolated staging/dev database initialized via `init_db.py` (never bypass `init_db.py`'s `ENVIRONMENT=production` guard, and note `migrate_exam_lifecycle.py` targets local `nextgen_hiring_dev` only):
     ```bash
     # On an isolated staging/dev MySQL initialized with init_db.py --apply:
     mysqldump --no-data --single-transaction --databases nextgen_hiring_dev nextgen_exam_dev > reviewed_schema.sql
     # Review reviewed_schema.sql (18 + 2 tables) and update schema names to hiringdatabase / examdatabase.
     ```
  4. Apply `reviewed_schema.sql` and review [add_indexes.sql](../backend/scripts/add_indexes.sql) using the temporary `nextgen_migrate` account (`mysql -u nextgen_migrate -p < reviewed_schema.sql`).
  5. **Drop `nextgen_migrate`** immediately after schema provisioning and verify `SHOW GRANTS FOR 'nextgen_app'@'172.28.0.%'`.
- **Private resume storage:** `backend_storage` mounts `/app/storage` inside `backend` (`RESUME_STORAGE_DIR=/app/storage/resumes`) outside any public web root. Resumes are served solely via authenticated endpoints (`attachment`, `no-store`, `nosniff`).

## 4. Startup, Health & Smoke Checks
```bash
# Build and start Caddy web proxy + single-worker FastAPI backend + private MySQL 8
docker compose -f docker-compose.prod.yml up -d --build

# Verify service health
docker compose -f docker-compose.prod.yml ps
```
- Liveness probe (via Caddy): `GET https://<domain>/api/health` -> HTTP `200` (`{"status":"ok"}`).
- Readiness probe (via Caddy): `GET https://<domain>/api/ready` -> HTTP `200` (`{"ready":true,"environment":"production","checks":{"database":"ok","exam_database":"ok","redis":"degraded"}}`), omitting DB targets, schema names, missing tables/columns, and raw errors.
- Smoke checks: `/login` renders, login/me succeeds, SPA deep link reload (e.g. `/applicant/jobs`) resolves without 404, unauthorized route redirects cleanly.

## 5. Backups, Verified Restore & Rollback
- **Automated dumps:** Use [backup.sh](../backend/scripts/backup.sh) (backs up `hiringdatabase`, `examdatabase`, and `/app/storage` with SHA-256 checksums) and copy archives off-host with encryption.
- **Restore verification (required before go-live):** Practice restoring `hiringdatabase.sql.gz`, `examdatabase.sql.gz`, and `storage.tar.gz` into an isolated staging environment and verify table counts (18 + 2) plus `/api/ready`.
- **Rollback:** Keep the previous container image tag and pre-upgrade DB dump; to roll back, stop `web`/`backend`, restore the pre-upgrade dump + `backend_storage` snapshot if schema/data changed, and redeploy the prior image tag.

## 6. ATS Dependency Limitation & Recruitment Scope
> [!WARNING]
> **Minimal deployment is demonstration-only unless the ATS workflow is separately resolved:** `backend/Dockerfile` installs [requirements-core.txt](../backend/requirements-core.txt), which omits `torch`, `sentence-transformers`, `numpy`, `scikit-learn`, and `pdfplumber` (and excludes unused Whisper/Celery). When these optional ATS dependencies are absent, submitting an application fails ATS scoring gracefully **and leaves new applications in `Pending` (`eligibility_status=0`)**, which limits downstream recruiter workflows that depend on ATS screening/shortlisting. Do **not** describe the full end-to-end recruitment pipeline as operational unless the ATS workflow is separately resolved and verified.

- **Disabled features:** All assessment flags stay `false`; legacy monitoring/proctoring/audio endpoints stay unconditionally `HTTP 503`.
- **Password recovery:** Self-service password reset is not implemented (`ForgotPassword.tsx` shows an operator notice); establish an admin/support reset procedure before onboarding external users.
- **Redis:** Intentionally omitted from `docker-compose.prod.yml` because Celery/behavioral buffering is disabled and single-worker Uvicorn handles in-process rate limiting.

## 7. Release Gates: Limited Release vs. Full Assessment Activation
| Gate | Limited Release (Assessments Disabled) | Full Assessment Activation |
| --- | --- | --- |
| Explicit secrets, HTTPS (`SITE_ADDRESS`), CSP, `ALLOWED_ORIGINS`, proxy IPs | **Required** | **Required** |
| Two-schema MySQL 8 + DML-only `nextgen_app` + tested backup/restore | **Required** | **Required** |
| Private `backend_storage` volume & password-reset support runbook | **Required** | **Required** |
| `ASSESSMENT_*_ENABLED=false` | **Required** | — |
| ATS ML stack (`requirements.txt` / dedicated worker) or manual screening policy | Decide / document (`Pending` if core-only) | Required if ATS screening needed |
| Live end-to-end **Judge0** sandbox + **Ollama** timeout/quality verification | Not required | **Required** |
| Privacy disclosure, consent & data-retention sign-off | Policy-dependent | **Required** |
