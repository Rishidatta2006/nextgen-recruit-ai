# Stage 12 Preparation — Container Deployment & CI

- **Branch:** `frontend-integration`
- **Parent commit:** `d8f1711afe78761a89616cc4b71f160cff61ca25`
- **Main branch:** `df62e29b9e26a652f5abdf315cdd471dc1a3112c` (unchanged)
- **Date:** 2026-12-22

## 1. Deployment Artifacts Prepared
- **Backend container:** [requirements-core.txt](../backend/requirements-core.txt) (pinned Python `3.12` core dependencies matching verified `.venv`), [backend/Dockerfile](../backend/Dockerfile) (`python:3.12-slim`, non-root `appuser`, `storage/` owned by `appuser:appgroup`, `--no-proxy-headers` single-worker Uvicorn, `/health` check), [backend/.dockerignore](../backend/.dockerignore).
- **Same-origin frontend & Caddy proxy:** [frontend/Dockerfile](../frontend/Dockerfile) (`npm ci` + `npm run build` with `VITE_API_BASE_URL=/api`), [frontend/Caddyfile](../frontend/Caddyfile) (SPA fallback, `/api/*` stripped via `handle_path`, `6MB` request body cap, security headers & CSP, no unbundled Caddy rate-limit plugin assumed), [frontend/.dockerignore](../frontend/.dockerignore).
- **Production Compose & schema provisioning:** [docker-compose.prod.yml](../docker-compose.prod.yml) (private `mysql` & `backend`, explicit secrets, one MySQL 8 instance with two schemas, persistent `mysql_data` / `backend_storage` / `caddy_*` volumes, static Caddy IP `172.28.0.10` for `TRUSTED_PROXY_IPS`, Redis omitted, assessment flags `"false"`), retired legacy [docker-compose.yml](../docker-compose.yml), and [provision_prod_schemas.sql](../backend/scripts/provision_prod_schemas.sql).
- **Environment, CI & docs:** [.env.example](../.env.example), [backend/.env.example](../backend/.env.example), [frontend/.env.example](../frontend/.env.example), [.gitignore](../.gitignore) (`!requirements-core.txt`), [ci.yml](../.github/workflows/ci.yml) (backend core suite, frontend tests/typecheck/lint/build, `docker compose config`, both container builds, and `caddy validate` — no auto-deploy or image publishing), and [production-deployment-checklist.md](production-deployment-checklist.md).

## 2. Verification & Honest Limitations
- **Source-level & suite checks (Step 12B):**
  - Core backend `pytest` (excluding documented optional-ML `test_ats_logic.py`): `129 passed`.
  - Frontend `node --test tests/*.test.mjs`: `126 passed, 0 failed`; `typecheck`: `0`; `lint`: `0`; `vite build` (`VITE_API_BASE_URL=/api`): `0`.
  - `app.main` imports cleanly without `redis`, `slowapi`, `celery`, `torch`, or `faster-whisper`; `GET /ready` minimizes production payloads; `init_db.py` refuses `ENVIRONMENT=production`; all `ASSESSMENT_*_ENABLED` flags remain `False`; `ParticleBackground.tsx` is unchanged.
- **Container runtime verification:** Docker is **not installed** locally (`DOCKER_NOT_INSTALLED`). Compose validation, container image builds, and `caddy validate` are **pending GitHub Actions CI** (or an operator Docker host).
- **ATS limitation:** This minimal core deployment is **demonstration-only unless the ATS workflow is separately resolved** — omitting optional ML dependencies leaves new applications in `Pending` (`eligibility_status=0`) and limits ATS-dependent recruiter workflows.

## 3. Remaining Blockers Before Live Launch
1. Run GitHub Actions CI (or local Docker host) to verify `docker compose -f docker-compose.prod.yml config`, image builds, and `caddy validate`.
2. Provision hosting, DNS/HTTPS (`SITE_ADDRESS`), strong secrets, two-schema MySQL 8 with `nextgen_app` DML-only user, and reviewed DDL.
3. Verify off-host encrypted backups + isolated restore test, support password-reset runbook (`SUPPORT_EMAIL`), and resolve ATS ML worker/manual screening policy.
4. Keep `ASSESSMENT_*_ENABLED=false` until separate Stage 12+ Judge0, Ollama, and privacy/retention gates pass.
