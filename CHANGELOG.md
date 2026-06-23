# NextGenRecruit — AI Interview System

## CHANGELOG

### v3.0.0 — AI Interview Module (2026-04-16)

#### New Features Added

**AI-Powered Interview System** — A complete adaptive interview experience built alongside the existing recruiter-scheduled Jitsi interview flow.

---

#### Backend — New Files

| File | Purpose |
|------|---------|
| `backend/app/config/ai_interview_config.py` | Environment-based config: Ollama URL/model, Whisper model, audio limits |
| `backend/app/config/ai_interview_prompts.py` | Centralized Ollama prompt templates (first question, evaluation, next question, summary) |
| `backend/app/models/ai_interview_session.py` | Two new SQLAlchemy models: `AIInterviewSession` + `AIInterviewAnswer` |
| `backend/app/services/whisper_service.py` | faster-whisper transcription service (lazy singleton, temp file handling) |
| `backend/app/services/ollama_service.py` | Local Ollama HTTP client with safe JSON extraction and fallback defaults |
| `backend/app/services/behavior_service.py` | Lightweight behavioral signal analyzer (response delay, word count, tab switches) |
| `backend/app/routes/ai_interview.py` | Six REST endpoints under `/ai-interview/*` |
| `backend/migrate_ai_interview.py` | Standalone DB migration — creates two new tables in hiringdatabase |

#### Backend — Modified Files

| File | Change |
|------|--------|
| `backend/app/main.py` | Import + register AIInterviewSession, AIInterviewAnswer, ai_interview router |
| `backend/requirements.txt` | Added: `faster-whisper`, `httpx`, `aiofiles` |

---

#### Frontend — New Files

| File | Purpose |
|------|---------|
| `frontend/src/components/AvatarAssistant.jsx` | CSS/SVG animated 2D avatar (idle/speaking/listening states, no external deps) |
| `frontend/src/components/AudioRecorder.jsx` | MediaRecorder wrapper with timer, permission handling, auto-stop |
| `frontend/src/services/aiInterviewService.js` | Axios wrappers for all six AI interview API calls |
| `frontend/src/pages/applicant/AIInterviewPage.jsx` | Full interview UI — avatar + adaptive Q&A + TTS + summary screen |

#### Frontend — Modified Files

| File | Change |
|------|--------|
| `frontend/src/App.jsx` | Added route: `/applicant/ai-interview/:applicationId` |
| `frontend/src/pages/applicant/InterviewsPage.jsx` | Added AI interview entry section (preserves existing Jitsi section) |

---

#### API Endpoints Added

| Method | Path | Description |
|--------|------|-------------|
| POST | `/ai-interview/start` | Start session from application context, returns first question |
| POST | `/ai-interview/{session_id}/submit-answer` | Upload audio + behavior metrics, returns evaluation + next Q |
| GET | `/ai-interview/{session_id}/status` | Current session state and progress |
| POST | `/ai-interview/{session_id}/finish` | Force-complete session, generate summary |
| GET | `/ai-interview/{session_id}/summary` | Full summary with per-answer breakdown |
| GET | `/ai-interview/my-sessions` | List all sessions for current applicant |

---

#### Dependencies Added

```
faster-whisper>=1.0.0   # local speech-to-text (CPU-safe, Windows-compatible)
httpx>=0.27.0           # HTTP client for Ollama API calls
aiofiles>=23.0.0        # async file I/O for audio uploads
```

---

#### Environment Variables Added

| Variable | Default | Description |
|----------|---------|-------------|
| `OLLAMA_BASE_URL` | `http://localhost:11434` | Local Ollama server URL |
| `OLLAMA_MODEL` | `mistral` | Model name to use for all AI operations |
| `OLLAMA_TIMEOUT` | `120` | Seconds before Ollama request times out |
| `WHISPER_MODEL` | `base` | faster-whisper model size (tiny/base/small/medium) |
| `WHISPER_DEVICE` | `cpu` | Device for Whisper (cpu or cuda) |
| `WHISPER_LANGUAGE` | `en` | Language code for transcription |
| `AI_INTERVIEW_MAX_QUESTIONS` | `8` | Max questions per session (enforced in route logic) |
| `AI_INTERVIEW_MIN_QUESTIONS` | `5` | Minimum questions before summary |
| `AUDIO_UPLOAD_DIR` | `storage/ai_interview_audio` | Where recorded audio files are saved |
| `MAX_AUDIO_SIZE_MB` | `25` | Maximum audio upload size |

---

#### What Was NOT Changed

- Existing recruiter-scheduled Jitsi interview flow (`routes/interview.py`) — untouched
- ATS scoring module — untouched
- Exam / coding exam modules — untouched
- Existing database tables — no changes, only additions
- Frontend Jitsi embed in InterviewsPage — preserved below the new AI interview section

---

#### Setup Steps

See `README.md` → *AI Interview Setup* section for full instructions.
