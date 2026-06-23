# NextGenRecruit — Frontend

A React (Vite + TailwindCSS) frontend for the NextGenRecruit AI-powered recruitment platform.

## Tech Stack

- **React 19** + React Router 7
- **Vite 8** (dev server + build)
- **TailwindCSS 3**
- **Axios** — API calls with JWT auth interceptor
- **Lucide React** — icons
- **Chart.js + react-chartjs-2** — analytics dashboards
- **Monaco Editor** — in-browser code editor (coding exam)
- **TensorFlow.js** — webcam proctoring (face/object detection)

## Running Locally

```bash
cd frontend
npm install
npm run dev
# Opens at http://localhost:5173
```

Requires the FastAPI backend running at `http://127.0.0.1:8000`.

---

## Features

### Applicant Portal
- Dashboard, profile management, job browsing, application tracking
- MCQ + coding exam (integrated with proctoring)
- **AI Interview** — voice-based adaptive interview with animated avatar (new)
- Jitsi video interview (recruiter-scheduled)
- Notification bell

### Recruiter Portal
- Dashboard, job posting, applicant pipeline, exam results
- Behavior monitoring (cheating detection heatmap)
- Interview scheduling (Jitsi)

### Admin Portal
- User management, recruiter approvals, job approvals, platform analytics, question bank

---

## AI Interview Feature

The AI interview is available from **My Interviews** page for eligible applicants (shortlisted/interview stage).

### How It Works

1. Applicant clicks **Start AI Interview** next to their application
2. System loads job context + applicant skills and generates a personalized first question
3. The animated avatar speaks the question using **Web Speech API (TTS)**
4. Applicant records their answer through the browser microphone
5. Audio is sent to the backend → **Whisper** transcribes it → **Ollama** evaluates it
6. Scores + feedback are shown; avatar adapts the next question based on performance
7. After `AI_INTERVIEW_MAX_QUESTIONS` questions, a full summary is auto-generated

### Prerequisite Services

Before using the AI interview, ensure these are running:

| Service | Command | Notes |
|---------|---------|-------|
| FastAPI backend | `uvicorn app.main:app --reload` | From `backend/` |
| Ollama | `ollama serve` | Must be running locally |
| Ollama model | `ollama pull mistral` | Or whichever model is configured |

> The AI interview **does not require** an internet connection once Ollama model is downloaded.

### Avatar States

| State | Appearance | When |
|-------|-----------|------|
| `idle` | Gentle floating animation | Between actions |
| `speaking` | Pulsing rings + animated mouth | TTS playing question |
| `listening` | Waveform bars + green ring | Microphone recording |

---

## Environment

No `.env` file needed for the frontend. The API base URL is `http://127.0.0.1:8000` (configured in `src/services/api.js`).

---

## Project Structure

```
src/
├── components/
│   ├── AvatarAssistant.jsx    # 2D animated SVG avatar
│   ├── AudioRecorder.jsx      # MediaRecorder wrapper
│   ├── Layout.jsx             # App shell with sidebar
│   ├── Sidebar.jsx
│   ├── Navbar.jsx
│   ├── WebcamProctor.jsx      # TF.js proctoring
│   └── ...
├── pages/
│   ├── applicant/
│   │   ├── AIInterviewPage.jsx     # AI interview experience (new)
│   │   ├── InterviewsPage.jsx      # Lists AI + Jitsi interviews
│   │   ├── IntegratedExamPage.jsx  # MCQ + coding exam
│   │   └── ...
│   ├── recruiter/
│   └── admin/
├── services/
│   ├── api.js                 # Axios instance + JWT interceptor
│   ├── aiInterviewService.js  # AI interview API calls (new)
│   ├── behaviorService.js
│   └── ...
└── context/
    └── AuthContext.jsx
```
