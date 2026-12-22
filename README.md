<div align="center">

# NEXTGEN-RECRUIT

### Full-Stack Recruitment Management & Assessment Platform

[![CI Verification](https://img.shields.io/github/actions/workflow/status/Rishidatta2006/nextgen-recruit-ai/ci.yml?branch=frontend-integration&label=CI&style=flat-square)](https://github.com/Rishidatta2006/nextgen-recruit-ai/actions/workflows/ci.yml)
[![Python 3.12](https://img.shields.io/badge/Python-3.12-3776AB?style=flat-square&logo=python&logoColor=white)](https://www.python.org/)
[![FastAPI 0.115](https://img.shields.io/badge/FastAPI-0.115-009688?style=flat-square&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![React 19](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev/)
[![TypeScript 5.8](https://img.shields.io/badge/TypeScript-5.8-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![MySQL 8.0](https://img.shields.io/badge/MySQL-8.0-4479A1?style=flat-square&logo=mysql&logoColor=white)](https://www.mysql.com/)

**A role-based recruitment platform built with React, TypeScript, Tailwind CSS v4, FastAPI, and dual-schema MySQL 8.0 — engineered around strict human-in-the-loop hiring decisions, transaction-safe workflows, and fail-closed security guards.**

[Overview](#-overview) · [Architecture](#-architecture) · [Workflows](#-role-workflows) · [Quick Start](#-local-setup) · [CI & Testing](#-testing--ci-status) · [Deployment](#-deployment) · [Limitations](#-honest-current-limitations)

</div>

---

## 📋 Overview

**NEXTGEN-RECRUIT** separates recruitment administration, candidate pipelines, and optional assessment capabilities behind explicit authorization, concurrency, and privacy boundaries:

- **22 Protected Routes (`20` live + `2` flag-gated assessment routes)** across Applicant, Recruiter, and Superadmin portals.
- **Human-in-the-Loop Decisions:** Hiring, rejection, interview scheduling, and rescheduling are human-initiated under strict `first-writer-wins` row locking and audit logging.
- **Concurrency & Mutation Safety:** Optimistic revision tokens (`rv1.` / `jv1.`) on admin approvals, serialized profile/application creation, and client-side uncertainty recovery that preserves locks until server state reconciles.
- **Security & Privacy Controls:** JWT auth with DB-authoritative role checks, bounded thread-safe rate limiting with trusted-proxy verification, private PDF resume storage (`no-store`, `nosniff`), and minimized production `GET /ready` responses.
- **Disabled Surveillance:** Legacy behavioral tracking, camera/microphone ingestion, proctoring logs, and automated hiring re-scoring are unconditionally disabled (`HTTP 503`).

---

## 🛠️ Technology Stack

| Layer | Technology | Purpose |
| --- | --- | --- |
| **Frontend** | React 19, TypeScript 5.8, Vite 6, Tailwind CSS v4 | Responsive SPA (light/dark themes, reduced-motion support) |
| **Backend** | FastAPI 0.115, Python 3.12, SQLAlchemy 2.1, Pydantic v2 | REST API, RBAC, transaction locking, schema readiness |
| **Database** | MySQL 8.0 (two logical schemas via PyMySQL) | `hiringdatabase` (18 tables) & `examdatabase` (2 tables) |
| **Reverse Proxy** | Caddy 2 (`frontend/Caddyfile`) | Static SPA serving, `/api/*` proxy, CSP, 6 MB upload cap |
| **Containers & CI** | Docker Compose (`docker-compose.prod.yml`), GitHub Actions | Reproducible builds, Compose & Caddy validation |

---

## 🏗️ Architecture

```mermaid
flowchart LR
    User["Browser (Applicant / Recruiter / Superadmin)"] -->|"HTTPS :443"| Caddy["Caddy 2 Reverse Proxy\n(SPA fallback, CSP, 6 MB cap)"]
    Caddy -->|"Static dist/"| SPA["React 19 + TypeScript SPA"]
    Caddy -->|"/api/* (stripped)"| API["FastAPI (Single-Worker Uvicorn)\nNon-root container"]
    API -->|"DML-only (18 tables)"| HiringDB[("MySQL 8.0\nhiringdatabase")]
    API -->|"DML-only (2 tables)"| ExamDB[("MySQL 8.0\nexamdatabase")]
    API -->|"Private volume"| Storage[("Resume PDF Storage\n/app/storage/resumes")]
```

---

## 👥 Role Workflows

### Applicant Portal (`/applicant/*`)
- **Dashboard & Profile:** Live application metrics, profile management, and validated PDF resume upload/download.
- **Jobs & Applications:** Browse approved, non-expired jobs, submit applications (optional resume supported), inspect stage-specific status, and view sanitized rejection feedback.
- **Interviews & Flag-Gated Assessments:** View scheduled interviews; MCQ/coding (`IntegratedAssessment`) and text-only AI interviews (`AiInterview`) remain server-gated (`ASSESSMENT_*_ENABLED=false` by default).

### Recruiter Portal (`/recruiter/*`)
- **Company Profile & Job Management:** Create/update company profile, post jobs (`Pending` until admin approval), filter jobs, and close approved postings.
- **Applicant Pipeline & Candidate Review:** Filter applicants (`qualified`, `shortlisted`, `interview`, `all_passed`, `all`), download resumes securely, review evidence, schedule/reschedule interviews, and record terminal human decisions.

### Superadmin Portal (`/admin/*`)
- **Dashboard & Analytics:** Platform-wide user, job, application, and interview distributions with integrity reconciliation.
- **Approvals & Directories:** Revision-protected (`rv1.` / `jv1.`) recruiter and job approvals, current recruiters directory, and read-only user directory.
- **Question Banks & Accommodations:** Manage MCQ and coding question banks (answer-key and hidden test-case confidentiality preserved) and extend active exam deadlines with audit logging.

---

## 📁 Repository Structure

```text
nextgen-recruit-ai/
├── .github/workflows/ci.yml               # Backend core, frontend, Compose & Caddy CI
├── .env.example                           # Root Docker Compose environment template
├── docker-compose.prod.yml                # Single-host production Compose (Caddy + FastAPI + MySQL)
├── docker-compose.yml                     # Retired legacy dev Compose (kept for reference only)
├── backend/
│   ├── app/
│   │   ├── config/                        # Assessment flags, ATS & Redis config
│   │   ├── models/                        # 20 SQLAlchemy tables (18 hiring + 2 exam)
│   │   ├── routes/                        # FastAPI routers
│   │   ├── schemas/                       # Pydantic v2 schemas
│   │   ├── services/                      # ATS, assessment, interview & notification services
│   │   ├── utils/                         # Auth, rate limiting, file validation, readiness
│   │   └── main.py                        # FastAPI app, security headers, /health, /ready
│   ├── scripts/
│   │   ├── init_db.py                     # Explicit dev-only schema initializer (refuses prod)
│   │   ├── provision_prod_schemas.sql     # Two-schema & DML-only MySQL account template
│   │   ├── add_indexes.sql                # Optional performance indexes
│   │   └── backup.sh                      # MySQL + storage backup script with SHA-256
│   ├── tests/                             # Isolated pytest regression suites
│   ├── Dockerfile                         # Python 3.12-slim single-worker Uvicorn image
│   ├── requirements-core.txt              # Verified minimal core runtime dependencies
│   └── requirements.txt                   # Full legacy/optional ML dependency list
├── frontend/
│   ├── public/og-image.png                # Open Graph preview asset
│   ├── src/
│   │   ├── components/                    # PortalShell, NotificationBell, ParticleBackground, etc.
│   │   ├── context/                       # AuthContext & theme/data state
│   │   ├── lib/                           # Routing, formatting & uncertainty utilities
│   │   ├── pages/                         # Applicant, Recruiter, Admin & Auth pages
│   │   ├── services/                      # Typed Axios clients with runtime validation
│   │   └── types/                         # TypeScript contracts & parsers
│   ├── tests/                             # Node.js unit & guardrail test suites
│   ├── Caddyfile                          # Same-origin SPA + /api reverse proxy config
│   ├── Dockerfile                         # Node 20 -> Caddy 2 static production image
│   └── .env.example                       # Public frontend env template (VITE_API_BASE_URL=/api)
└── docs/                                  # Verification reports & production checklist
```

---

## 🚀 Local Setup

### Prerequisites
- **Python 3.12**
- **Node.js 24+** (matching CI; native `.ts` test imports)
- **MySQL 8.0**

### 1. Provision Local Development Schemas
Create `nextgen_hiring_dev` and `nextgen_exam_dev` (`utf8mb4_unicode_ci`) with a DML-only runtime user (`nextgen_dev_app@127.0.0.1`) and temporary initialization user, then configure `backend/.env` from `backend/.env.example`.

```powershell
# Inspect schemas (read-only)
backend\.venv\Scripts\python.exe backend\scripts\init_db.py --dry-run

# Initialize empty development databases (refuses ENVIRONMENT=production)
backend\.venv\Scripts\python.exe backend\scripts\init_db.py --apply
```

### 2. Backend & Frontend Startup
```powershell
# Backend (from repo root)
python -m venv backend\.venv
backend\.venv\Scripts\pip install -r backend\requirements-core.txt
backend\.venv\Scripts\python.exe -m uvicorn --app-dir backend app.main:app --host 127.0.0.1 --port 8000

# Frontend (in a second terminal)
cd frontend
npm ci
npm run dev
```

Frontend runs at `http://127.0.0.1:5173` and proxies `/api/*` to `http://127.0.0.1:8000`.

### Synthetic Demo Accounts (Local / Demo Only)
- Never commit real credentials or PII. For portfolio demonstrations, register disposable synthetic accounts through `/register` (for `applicant` and `recruiter` roles) or insert synthetic accounts in your local/staging database.
- Elevated `superadmin` accounts cannot be self-registered publicly and must be provisioned explicitly by the operator in the target database.

---

## 🔐 Environment Configuration (No Secrets)

Templates are provided in [.env.example](.env.example), [backend/.env.example](backend/.env.example), and [frontend/.env.example](frontend/.env.example):

| Variable | Scope | Purpose |
| --- | --- | --- |
| `ENVIRONMENT` | Backend | `development` or `production` (disables `/docs`, enables HSTS, minimizes `/ready`) |
| `SECRET_KEY` | Backend | Strong random JWT signing key (min 32 chars) |
| `DATABASE_URL` / `EXAM_DATABASE_URL` | Backend | Dual-schema MySQL 8 connection strings (DML-only account) |
| `ALLOWED_ORIGINS` | Backend | Explicit comma-separated frontend origins (never `*`) |
| `TRUST_PROXY_HEADERS` / `TRUSTED_PROXY_IPS` | Backend | Exact reverse-proxy IP allowlist for `X-Forwarded-For` |
| `ASSESSMENT_*_ENABLED` | Backend | Fail-closed flags (`false` by default) |
| `SITE_ADDRESS` | Caddy | Domain for automatic HTTPS (or `:80` for local container test) |
| `VITE_API_BASE_URL` | Frontend | `/api` for same-origin proxy (or explicit backend HTTPS URL) |

---

## 🧪 Testing & CI Status

All three jobs in [ci.yml](.github/workflows/ci.yml) pass on `frontend-integration`:
- **Backend Core Regression Suite:** `129 passed` in isolated SQLite regression suites (`backend/tests/test_ats_logic.py` is explicitly excluded because optional ATS ML packages are omitted from `requirements-core.txt`).
- **Frontend Suite:** `126 passed` (`node --test tests/*.test.mjs`), `npm run typecheck` (`0` errors), `npm run lint` (`0` errors/warnings), and `npm run build`.
- **Containers:** `docker compose -f docker-compose.prod.yml config -q`, both Docker image builds, and `caddy validate`.

---

## 🚢 Deployment

See [docs/production-deployment-checklist.md](docs/production-deployment-checklist.md) and [docs/stage-12-preparation.md](docs/stage-12-preparation.md) for full operator instructions:
- **Single-Host Docker Compose (`docker-compose.prod.yml`):** Serves the compiled Vite SPA and `/api/*` proxy through Caddy 2 on ports `80`/`443`, keeping MySQL 8 and FastAPI private on an internal bridge network.
- **Zero-Cost Vercel Portfolio Demo (`frontend/vercel.json`):**
  - Deploy `frontend/` to Vercel Hobby (`npm run build`, output `dist`) with `VITE_PUBLIC_PORTFOLIO_DEMO=true` set in Vercel Environment Variables.
  - Exposes `/__preview` (`Applicant`, `Recruiter`, and `Admin` portals) using isolated synthetic data with zero backend calls, zero real authentication/tokens, and SPA fallback routing (`frontend/vercel.json`).
  - Leave `VITE_PUBLIC_PORTFOLIO_DEMO` unset (`false`) for real production deployments backed by FastAPI and MySQL 8.

---

## ⚠️ Honest Current Limitations

- **Demonstration-only core container for ATS:** `backend/requirements-core.txt` omits optional ML dependencies (`torch`, `sentence-transformers`, `numpy`, `scikit-learn`, `pdfplumber`). Without them, new applications remain in `Pending` (`eligibility_status=0`), limiting ATS-dependent recruiter workflows until the ATS ML worker/stack is separately resolved.
- **Disabled Assessments:** `ASSESSMENT_MCQ_ENABLED`, `ASSESSMENT_CODING_ENABLED`, and `ASSESSMENT_AI_INTERVIEW_ENABLED` remain `false` pending live Judge0, Ollama, and privacy/consent verification.
- **Deferred Features:** Self-service password reset (`ForgotPassword.tsx` displays an operator notice), job-closure `AuditLog` entries, HttpOnly cookie auth, and distributed Redis-backed rate limiting for multi-worker deployments.
- **Licensing:** No `LICENSE` file is currently included in this repository.
