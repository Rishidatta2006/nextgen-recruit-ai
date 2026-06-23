<div align="center">

# 🚀 NextGenRecruit

### AI-Powered Enterprise Hiring Platform

[![CI — NextGenRecruit](https://img.shields.io/badge/CI-passing-brightgreen?style=flat-square&logo=github-actions)](/.github/workflows/ci.yml)
[![Python 3.11](https://img.shields.io/badge/Python-3.11-3776AB?style=flat-square&logo=python&logoColor=white)](https://python.org)
[![React 19](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=white)](https://react.dev)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.100+-009688?style=flat-square&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow?style=flat-square)](LICENSE)
[![Docker](https://img.shields.io/badge/Docker-Ready-2496ED?style=flat-square&logo=docker&logoColor=white)](docker-compose.yml)

**A full-stack recruitment automation platform that replaces manual hiring with AI-driven adaptive interviews, behavioral proctoring, resume screening, and data-backed hiring decisions — all running locally without cloud AI dependencies.**

[Features](#-features) · [Architecture](#-architecture) · [Quick Start](#-quick-start) · [Tech Stack](#-tech-stack) · [Screenshots](#-screenshots) · [API Documentation](#-api-documentation) · [Contributing](#contributing)

</div>

---

## 📋 Problem Statement

Modern recruitment is broken:

- **Manual screening** of hundreds of resumes wastes HR hours on mismatched candidates
- **Unstructured interviews** introduce bias and inconsistency across interviewers
- **No integrity verification** — candidates can freely use AI tools during assessments
- **Opaque rejections** leave candidates without actionable feedback for improvement
- **Fragmented tooling** forces recruiters to juggle multiple platforms

**NextGenRecruit** solves this with a single, integrated platform where AI handles screening, interviewing, proctoring, and evaluation — while humans make the final hiring decision backed by comprehensive data.

---

## ✨ Features

### 🤖 AI-Powered Adaptive Interviews
- **20-question adaptive interview engine** powered by local LLMs (Ollama/Mistral)
- Questions dynamically adjust difficulty based on candidate performance
- Speech-to-text transcription via faster-whisper — no cloud APIs required
- Animated AI avatar with text-to-speech for a natural interview experience

### 📄 Intelligent Resume Screening (ATS)
- Semantic resume matching using `sentence-transformers` embeddings
- Automatic skill extraction and job-requirement gap analysis
- Configurable matching thresholds and category weights

### 🛡️ Behavioral Proctoring & Integrity Engine
- Real-time face detection and presence tracking (face-api.js)
- Tab switch, copy-paste, and keyboard shortcut monitoring
- Multi-voice detection and background noise analysis
- 3-tier warning system with automatic session termination

### 🧠 Multi-Factor Decision Engine
- Weighted scoring across 6 categories: Technical, Reasoning, Communication, Skill Validation, Consistency, Integrity
- Trust Score computation with penalty-based behavioral deductions
- Risk classification (LOW / MEDIUM / HIGH) with configurable thresholds
- Hiring signals: Strong Hire → Hire with Review → Further Review → Do Not Hire

### 📊 Recruiter Analytics Dashboard
- Candidate performance rings, trust scores, and suspicion metrics
- AI-generated narrative assessments with strengths/weaknesses
- Sortable, filterable candidate lists with one-click Select/Reject
- Real-time statistics bar with aggregate hiring analytics

### 💌 Transparent Rejection Feedback
- AI-generated, stage-specific feedback for rejected candidates
- Identifies exact skill gaps with improvement roadmaps
- Professional, empathetic communication — not generic rejection emails

### 👨‍💻 Integrated Coding Assessment
- In-browser code editor (Monaco) with multi-language support
- Secure code execution via Judge0 sandbox
- Automated test case validation and code analysis

### 🔐 Enterprise Security
- JWT authentication with RBAC (Admin, Recruiter, Applicant)
- Rate limiting on authentication endpoints
- Security headers (HSTS, X-Frame-Options, CSP)
- Non-root Docker containers
- Fail-fast secret validation — app refuses to start without proper keys

---

## 🏗️ Architecture

```mermaid
graph TB
    subgraph Client["Frontend (React 19 + Vite)"]
        UI[Auth / Dashboard / Interview UI]
        CM[Camera Monitor<br/>face-api.js]
        AR[Audio Recorder<br/>MediaRecorder API]
        BT[Behavioral Tracker<br/>Tab/Copy/Keyboard]
    end

    subgraph API["Backend (FastAPI)"]
        AUTH[Auth & RBAC]
        ATS[ATS Resume<br/>Screening]
        EXAM[Exam & Coding<br/>Assessment]
        AI_INT[AI Interview<br/>Engine]
        DE[Decision<br/>Engine]
        FEEDBACK[Rejection<br/>Feedback]
    end

    subgraph AI["Local AI Stack"]
        OLLAMA[Ollama<br/>Mistral LLM]
        WHISPER[faster-whisper<br/>Speech-to-Text]
        EMBED[sentence-transformers<br/>Embeddings]
    end

    subgraph Data["Data Layer"]
        MYSQL[(MySQL 8.0<br/>Hiring + Exam DBs)]
        REDIS[(Redis 7<br/>Cache + Celery)]
        JUDGE0[Judge0<br/>Code Sandbox]
    end

    UI --> AUTH
    CM --> AI_INT
    AR --> AI_INT
    BT --> AI_INT
    AUTH --> MYSQL
    ATS --> EMBED
    AI_INT --> OLLAMA
    AI_INT --> WHISPER
    EXAM --> JUDGE0
    DE --> MYSQL
    FEEDBACK --> OLLAMA
    AI_INT --> REDIS
```

### Request Flow

```
Candidate Applies → ATS Resume Screen → Exam + Proctoring → AI Interview (20 Qs)
    → Decision Engine (Trust + Performance) → Recruiter Dashboard → Select/Reject
    → [If Rejected] AI Feedback Generation → Candidate Receives Improvement Roadmap
```

---

## 🛠️ Tech Stack

| Layer | Technology | Purpose |
|-------|-----------|---------|
| **Frontend** | React 19, Vite 8, Tailwind CSS | SPA with dark enterprise UI |
| **Backend** | FastAPI, Python 3.11, SQLAlchemy | REST API with async support |
| **Database** | MySQL 8.0 (dual databases) | Relational data storage |
| **Cache/Queue** | Redis 7, Celery | Task queue & behavioral event buffering |
| **AI — LLM** | Ollama (Mistral) | Question generation, evaluation, feedback |
| **AI — STT** | faster-whisper | Local speech-to-text transcription |
| **AI — Embeddings** | sentence-transformers | Resume-job semantic matching |
| **Code Execution** | Judge0 | Sandboxed multi-language code runner |
| **Face Detection** | face-api.js, TensorFlow.js | Browser-side face presence tracking |
| **Code Editor** | Monaco Editor | In-browser IDE for coding exams |
| **Containerization** | Docker, Docker Compose | Multi-service orchestration |
| **CI/CD** | GitHub Actions | Lint, security scan, test, build |

---

## 📸 Screenshots

> **Note:** Add screenshots of your running application here. Recommended screenshots:
>
> | Screen | Path |
> |--------|------|
> | Login Page | `docs/screenshots/login.png` |
> | Applicant Dashboard | `docs/screenshots/applicant-dashboard.png` |
> | AI Interview Session | `docs/screenshots/ai-interview.png` |
> | Recruiter Performance Dashboard | `docs/screenshots/candidate-performance.png` |
> | Admin Dashboard | `docs/screenshots/admin-dashboard.png` |

---

## 🚀 Quick Start

### Prerequisites

- **Python 3.11+**
- **Node.js 20+** and npm
- **MySQL 8.0**
- **Redis** (optional — app degrades gracefully)
- **Ollama** — [Download here](https://ollama.com/download)

### Option 1: Docker Compose (Recommended)

```bash
# Clone the repository
git clone https://github.com/YOUR_USERNAME/NextGenRecruit.git
cd NextGenRecruit

# Configure environment
cp .env.example .env
cp backend/.env.example backend/.env
# Edit both .env files with your values

# Start all services
docker-compose up --build

# Access the application
# Frontend: http://localhost:5173
# Backend:  http://localhost:8000
# API Docs: http://localhost:8000/docs
```

### Option 2: Local Development

#### 1. Clone & Configure

```bash
git clone https://github.com/YOUR_USERNAME/NextGenRecruit.git
cd NextGenRecruit

cp backend/.env.example backend/.env
# Edit backend/.env — set SECRET_KEY, DATABASE_URL, etc.
```

#### 2. Database Setup

```sql
-- In MySQL shell:
CREATE DATABASE hiringdatabase;
CREATE DATABASE examdatabase;
CREATE USER 'nextgenrecruit'@'localhost' IDENTIFIED BY 'YourStrongPassword';
GRANT ALL ON hiringdatabase.* TO 'nextgenrecruit'@'localhost';
GRANT ALL ON examdatabase.* TO 'nextgenrecruit'@'localhost';
FLUSH PRIVILEGES;
```

#### 3. Backend

```bash
cd backend
python -m venv venv

# Windows:
venv\Scripts\activate
# macOS/Linux:
source venv/bin/activate

pip install -r requirements.txt
python start.py
# Backend running at http://localhost:8000
```

#### 4. Frontend

```bash
cd frontend
npm install
npm run dev
# Frontend running at http://localhost:5173
```

#### 5. Ollama (Required for AI Features)

```bash
ollama serve
ollama pull mistral
```

#### 6. Seed Demo Data (Optional)

```bash
cd backend
python -m app.scripts.seed_demo_data
python -m app.scripts.seed_question_bank
```

---

## 🔐 Environment Variables

### Backend (`backend/.env`)

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `SECRET_KEY` | ✅ | — | JWT signing key (min 32 chars). Generate: `python -c "import secrets; print(secrets.token_urlsafe(64))"` |
| `DATABASE_URL` | ✅ | — | Primary MySQL connection string |
| `EXAM_DATABASE_URL` | ✅ | — | Exam MySQL connection string |
| `ENVIRONMENT` | ❌ | `development` | Set to `production` to disable docs & enable HSTS |
| `ALLOWED_ORIGINS` | ❌ | `localhost:5173,3000` | Comma-separated CORS origins |
| `REDIS_URL` | ❌ | `redis://localhost:6379/0` | Redis connection string |
| `OLLAMA_BASE_URL` | ❌ | `http://localhost:11434` | Ollama API endpoint |
| `OLLAMA_MODEL` | ❌ | `mistral` | LLM model name |
| `JUDGE0_BASE_URL` | ❌ | `http://localhost:2358` | Judge0 code execution endpoint |
| `LOG_LEVEL` | ❌ | `INFO` | Logging verbosity |

### Frontend (`frontend/.env.development`)

| Variable | Default | Description |
|----------|---------|-------------|
| `VITE_API_BASE_URL` | `http://127.0.0.1:8000` | Backend API URL |

See [backend/.env.example](backend/.env.example) for full documentation with SQL setup commands.

---

## 📁 Project Structure

```
NextGenRecruit/
├── backend/
│   ├── app/
│   │   ├── config/          # Configuration & AI prompt templates
│   │   ├── ml/              # ML embedding utilities
│   │   ├── models/          # SQLAlchemy ORM models (20 tables)
│   │   ├── routes/          # FastAPI route handlers (16 modules)
│   │   ├── schemas/         # Pydantic request/response schemas
│   │   ├── scripts/         # Seed data & migration utilities
│   │   ├── services/        # Business logic (decision engine, AI, ATS)
│   │   ├── tasks/           # Celery async tasks
│   │   ├── utils/           # Security, rate limiting, validation
│   │   ├── database.py      # Primary DB connection
│   │   ├── exam_database.py # Exam DB connection
│   │   └── main.py          # FastAPI entry point
│   ├── scripts/             # SQL index & seed scripts
│   ├── tests/               # Test suite
│   ├── Dockerfile           # Multi-stage production build
│   ├── requirements.txt     # Python dependencies
│   └── start.py             # Dev startup with validation
├── frontend/
│   ├── src/
│   │   ├── components/      # Reusable UI (15 components)
│   │   ├── context/         # React context (auth state)
│   │   ├── hooks/           # Custom hooks (behavioral tracker)
│   │   ├── pages/           # Page components by role
│   │   │   ├── admin/       # Platform administration
│   │   │   ├── applicant/   # Job search & AI interview
│   │   │   ├── auth/        # Login, register, forgot password
│   │   │   └── recruiter/   # Dashboard & candidate evaluation
│   │   └── services/        # API service layer
│   ├── package.json
│   └── vite.config.js
├── docker-compose.yml        # Full-stack orchestration
├── .github/workflows/ci.yml  # CI pipeline
└── docs/                     # Architecture documentation
```

---

## 🔒 Security Features

| Feature | Implementation |
|---------|---------------|
| **Authentication** | JWT with HS256, configurable expiry |
| **Password Hashing** | PBKDF2-SHA256 via passlib |
| **Secret Management** | Env-only — app crashes without valid keys |
| **CORS** | Explicit origin whitelist (no wildcards) |
| **Rate Limiting** | 10 login/min, 5 registrations/hour per IP |
| **Security Headers** | X-Content-Type-Options, X-Frame-Options, Referrer-Policy, Permissions-Policy |
| **HSTS** | Enabled in production mode |
| **Docker** | Non-root user, multi-stage build |
| **API Docs** | Disabled in production |
| **CI Security** | Bandit SAST, Safety CVE check, hardcoded secret detection |

---

## 🧪 API Documentation

When running in development mode, interactive API documentation is available at:

- **Swagger UI:** [http://localhost:8000/docs](http://localhost:8000/docs)
- **ReDoc:** [http://localhost:8000/redoc](http://localhost:8000/redoc)

### Key Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/auth/register` | Register new user |
| POST | `/auth/login` | Authenticate & get JWT |
| GET | `/auth/me` | Get current user profile |
| POST | `/ai-interview/start` | Start AI interview session |
| POST | `/ai-interview/{id}/submit-answer` | Submit answer with audio |
| GET | `/ai-interview/{id}/summary` | Get full assessment summary |
| GET | `/recruiter/candidates` | List candidates with scores |
| POST | `/recruiter/decision` | Submit hiring decision |

---

## 🗺️ Roadmap

- [ ] **Expanded Test Suite** — Unit and integration tests with >80% coverage
- [ ] **Multi-language Interview Support** — Extend Whisper to support non-English interviews
- [ ] **Video Recording** — Record interview sessions for recruiter playback
- [ ] **Email Notifications** — Automated status update emails via SMTP
- [ ] **API Versioning** — `/api/v1/` prefix for backward compatibility
- [ ] **TypeScript Migration** — Gradual frontend migration for type safety
- [ ] **Kubernetes Deployment** — Helm charts for production orchestration
- [ ] **Analytics Export** — PDF report generation for hiring decisions
- [ ] **SSO Integration** — OAuth2 with Google/Microsoft for enterprise SSO

---

## 🤝 Contributing

Contributions are welcome! Please see [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines.

---

## 📄 License

This project is licensed under the **MIT License** — see the [LICENSE](LICENSE) file for details.

---

## 👤 Author

**Your Name**

- GitHub: [@your-username](https://github.com/your-username)
- LinkedIn: [your-profile](https://linkedin.com/in/your-profile)
- Portfolio: [your-portfolio.com](https://your-portfolio.com)

> *Built as a capstone project demonstrating full-stack development, AI/ML integration, security engineering, and DevOps practices.*

---

<div align="center">

**⭐ If you found this project useful, please consider giving it a star!**

</div>
