/**
 * AIInterviewPage.jsx — v3.0 (Enterprise)
 * -----------------------------------------
 * Full AI interview experience: adaptive questions, per-question timer,
 * comprehensive monitoring (browser + camera + audio), warning system.
 *
 * Flow:
 *   1. Start session → receive question pool + first question + time_allowed_s
 *   2. TTS speaks question → timer starts → recording phase
 *   3. Timer expires → auto-submit OR candidate manually stops recording
 *   4. Whisper + Ollama evaluate → show result flash (3s) → next question
 *   5. Monitoring: track tabs, copy-paste, inactivity, camera, audio noise
 *   6. Warnings: 1 yellow → 2 orange → 3 red + terminate
 *   7. Summary screen on completion/termination
 */

import React, {
  useState, useEffect, useCallback, useRef,
} from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  BrainCircuit, X, AlertCircle, Trophy, TrendingUp,
  MessageSquare, CheckCircle, BarChart2, ArrowLeft,
  ShieldCheck, Shield, ShieldAlert, AlertTriangle,
  Star, Clock, Zap, Eye, Activity,
} from 'lucide-react';

import AvatarAssistant        from '../../components/AvatarAssistant';
import AudioRecorder          from '../../components/AudioRecorder';
import CameraMonitor          from '../../components/CameraMonitor';
import QuestionTimer          from '../../components/QuestionTimer';
import MonitoringWarningModal from '../../components/MonitoringWarningModal';
import * as aiSvc             from '../../services/aiInterviewService';

// ─────────────────────────────────────────────────────────────────────────────
// CONSTANTS
// ─────────────────────────────────────────────────────────────────────────────

const PHASE = {
  LOADING:    'loading',
  QUESTION:   'question',
  RECORDING:  'recording',
  PROCESSING: 'processing',
  RESULT:     'result',
  SUMMARY:    'summary',
  ERROR:      'error',
};

const MAX_INACTIVITY_MS = 30_000; // 30s idle = inactivity event

const scoreColor = s => s >= 75 ? '#34d399' : s >= 50 ? '#fbbf24' : '#f87171';

const DIFF_CFG = {
  simple:  { label: 'Simple',  color: '#34d399', bg: 'rgba(52,211,153,0.12)'  },
  medium:  { label: 'Medium',  color: '#fbbf24', bg: 'rgba(251,191,36,0.12)'  },
  complex: { label: 'Complex', color: '#f87171', bg: 'rgba(248,113,113,0.12)' },
};

const SIGNAL_CFG = {
  'Strong Hire':         { color: '#34d399', icon: '🟢' },
  'Hire with Review':    { color: '#6ee7b7', icon: '🟡' },
  'Further Review Needed': { color: '#fbbf24', icon: '🔶' },
  'Do Not Hire':         { color: '#f87171', icon: '🔴' },
};

const RISK_CFG = {
  LOW:    { label: 'Low Risk',    color: '#34d399', Icon: ShieldCheck },
  MEDIUM: { label: 'Medium Risk', color: '#fbbf24', Icon: Shield },
  HIGH:   { label: 'High Risk',   color: '#f87171', Icon: ShieldAlert },
};

// ─────────────────────────────────────────────────────────────────────────────
// MAIN COMPONENT
// ─────────────────────────────────────────────────────────────────────────────

const AIInterviewPage = () => {
  const { applicationId } = useParams();
  const navigate = useNavigate();

  // ── Session state ──────────────────────────────────────────────────────────
  const [phase, setPhase]             = useState(PHASE.LOADING);
  const [sessionId, setSessionId]     = useState(null);
  const [jobTitle, setJobTitle]       = useState('');
  const [candidateName, setCandidateName] = useState('');
  const [maxQuestions, setMaxQuestions] = useState(20);
  const [errorMsg, setErrorMsg]       = useState('');

  // ── Current question ───────────────────────────────────────────────────────
  const [currentQuestion, setCurrentQuestion]     = useState('');
  const [questionNumber, setQuestionNumber]       = useState(1);
  const [questionType, setQuestionType]           = useState('');
  const [questionDifficulty, setQuestionDifficulty] = useState('simple');
  const [timeAllowedS, setTimeAllowedS]           = useState(45);
  const [timerKey, setTimerKey]                   = useState(0); // force re-mount timer on new question

  // ── Evaluation ────────────────────────────────────────────────────────────
  const [lastEvaluation, setLastEvaluation]   = useState(null);
  const [lastTranscript, setLastTranscript]   = useState('');

  // ── Summary ───────────────────────────────────────────────────────────────
  const [summary, setSummary]   = useState(null);

  // ── Avatar ────────────────────────────────────────────────────────────────
  const [avatarState, setAvatarState] = useState('idle');

  // ── Monitoring state ───────────────────────────────────────────────────────
  const [warningCount, setWarningCount]       = useState(0);
  const [showWarning, setShowWarning]         = useState(false);
  const [warningType, setWarningType]         = useState('');
  const [sessionTerminated, setSessionTerminated] = useState(false);
  const [tabSwitchCount, setTabSwitchCount]   = useState(0);
  const [copyPasteCount, setCopyPasteCount]   = useState(0);
  const [inactivityCount, setInactivityCount] = useState(0);
  const [warningReason, setWarningReason]     = useState('');
  const [fullscreenWarning, setFullscreenWarning] = useState(false);

  // ── Refs ───────────────────────────────────────────────────────────────────
  const sessionIdRef          = useRef(null);
  const phaseRef              = useRef(PHASE.LOADING);
  const questionEndTimeRef    = useRef(null);
  const recordingStartTimeRef = useRef(null);
  const tabSwitchRef          = useRef(0);
  const copyPasteRef          = useRef(0);
  const inactivityRef         = useRef(0);
  const warningCountRef       = useRef(0);
  const inactivityTimerRef    = useRef(null);
  const lastActivityRef       = useRef(Date.now());
  const audioRecorderRef      = useRef(null);
  const cameraRef             = useRef(null);
  const ttsRef                = useRef(null);
  const timerExpiredRef       = useRef(false);

  // Keep refs in sync with state
  useEffect(() => { phaseRef.current = phase; }, [phase]);
  useEffect(() => { sessionIdRef.current = sessionId; }, [sessionId]);
  useEffect(() => { warningCountRef.current = warningCount; }, [warningCount]);

  // ─────────────────────────────────────────────────────────────────────────
  // MONITORING HELPERS
  // ─────────────────────────────────────────────────────────────────────────

  // Violation type → human-readable reason
  const VIOLATION_REASON_MAP = {
    'Tab / Window Switch':     'Tab switch detected — browser window or tab lost focus',
    'Tab Switch':              'Tab switch detected — browser window or tab lost focus',
    'Copy Detected':           'Clipboard copy activity detected during interview',
    'Paste Detected':          'Clipboard paste activity detected during interview',
    'Cut Detected':            'Clipboard cut activity detected during interview',
    'Multiple Faces Detected': 'Multiple people detected in camera view',
    'Face Not Detected':       'Your face is not visible in the camera frame',
    'Inactivity Detected':     'No interaction detected for an extended period',
    'Fullscreen Exit':         'Fullscreen mode was exited during the interview',
    'Mobile Phone Detected':   'Mobile phone detected in camera view',
    'Audio Detected':          'Suspicious background audio or noise detected',
  };

  const issueWarning = useCallback(async (type) => {
    const reason   = VIOLATION_REASON_MAP[type] || `Suspicious activity detected: ${type}`;
    const newCount = warningCountRef.current + 1;
    warningCountRef.current = newCount;
    setWarningCount(newCount);
    setWarningType(type);
    setWarningReason(reason);
    setShowWarning(true);
    window.speechSynthesis?.cancel();

    // POST warning to backend
    try {
      if (sessionIdRef.current) {
        const result = await aiSvc.recordWarning(
          sessionIdRef.current, type, `Warning #${newCount}: ${type} — ${reason}`
        );
        if (result?.session_terminated) {
          setSessionTerminated(true);
          if (result.summary) setSummary(result.summary);
          setPhase(PHASE.SUMMARY);
        }
      }
    } catch (e) {
      console.error('[MONITOR] Warning POST failed:', e);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ─────────────────────────────────────────────────────────────────────────
  // BROWSER MONITORING (runs throughout entire interview)
  // ─────────────────────────────────────────────────────────────────────────

  useEffect(() => {
    // Tab visibility / window blur
    const onVisibility = () => {
      if (document.hidden) {
        tabSwitchRef.current += 1;
        setTabSwitchCount(c => c + 1);
        if (phaseRef.current !== PHASE.SUMMARY && phaseRef.current !== PHASE.ERROR) {
          issueWarning('Tab / Window Switch');
        }
      }
    };
    const onBlur = () => {
      // window.blur fires when alt-tab or click outside
      if (phaseRef.current !== PHASE.SUMMARY && phaseRef.current !== PHASE.ERROR) {
        tabSwitchRef.current += 1;
        setTabSwitchCount(c => c + 1);
        issueWarning('Tab / Window Switch');
      }
    };
    const onFullscreen = () => {
      if (!document.fullscreenElement && phaseRef.current !== PHASE.SUMMARY && phaseRef.current !== PHASE.ERROR) {
        setFullscreenWarning(true);
        issueWarning('Fullscreen Exit');
      }
    };

    // Copy / paste
    const onCopyPaste = (e) => {
      if (phaseRef.current !== PHASE.SUMMARY && phaseRef.current !== PHASE.ERROR) {
        copyPasteRef.current += 1;
        setCopyPasteCount(c => c + 1);
        if (copyPasteRef.current === 1 || copyPasteRef.current % 3 === 0) {
          issueWarning(`${e.type.charAt(0).toUpperCase() + e.type.slice(1)} Detected`);
        }
      }
    };

    // Keyboard shortcut detection
    const onKeyDown = (e) => {
      const suspicious = (e.ctrlKey || e.metaKey) && ['c', 'v', 'x', 'a'].includes(e.key.toLowerCase());
      if (suspicious && phaseRef.current !== PHASE.SUMMARY) {
        copyPasteRef.current += 1;
        setCopyPasteCount(c => c + 1);
      }
      lastActivityRef.current = Date.now();
    };

    const onMouseMove = () => { lastActivityRef.current = Date.now(); };
    const onMouseDown = () => { lastActivityRef.current = Date.now(); };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', onBlur);
    document.addEventListener('copy', onCopyPaste);
    document.addEventListener('paste', onCopyPaste);
    document.addEventListener('cut', onCopyPaste);
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('fullscreenchange', onFullscreen);

    // Inactivity detection — check every 10s during recording phase
    inactivityTimerRef.current = setInterval(() => {
      if (phaseRef.current === PHASE.RECORDING) {
        const idle = Date.now() - lastActivityRef.current;
        if (idle > MAX_INACTIVITY_MS) {
          inactivityRef.current += 1;
          setInactivityCount(c => c + 1);
          lastActivityRef.current = Date.now(); // reset so it doesn't fire every check
        }
      }
    }, 10_000);

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('copy', onCopyPaste);
      document.removeEventListener('paste', onCopyPaste);
      document.removeEventListener('cut', onCopyPaste);
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('fullscreenchange', onFullscreen);
      clearInterval(inactivityTimerRef.current);
    };
  }, [issueWarning]);

  // ─────────────────────────────────────────────────────────────────────────
  // TTS
  // ─────────────────────────────────────────────────────────────────────────

  const speakText = useCallback((text, onDone) => {
    if (!window.speechSynthesis) { onDone?.(); return; }
    window.speechSynthesis.cancel();
    const utt = new SpeechSynthesisUtterance(text);
    utt.rate  = 0.9; utt.pitch = 1.05; utt.volume = 1;
    const voices = window.speechSynthesis.getVoices();
    const preferred = voices.find(v => v.lang.startsWith('en') &&
      (v.name.includes('Google') || v.name.includes('Natural')))
      || voices.find(v => v.lang.startsWith('en')) || voices[0];
    if (preferred) utt.voice = preferred;
    utt.onstart = () => setAvatarState('speaking');
    utt.onend   = () => { setAvatarState('idle'); questionEndTimeRef.current = Date.now(); ttsRef.current = null; onDone?.(); };
    utt.onerror = () => { setAvatarState('idle'); questionEndTimeRef.current = Date.now(); onDone?.(); };
    ttsRef.current = utt;
    window.speechSynthesis.speak(utt);
  }, []);

  // ─────────────────────────────────────────────────────────────────────────
  // SHOW QUESTION
  // ─────────────────────────────────────────────────────────────────────────

  const showQuestion = useCallback((qText, qNum, qType, qDiff, qTimeS) => {
    timerExpiredRef.current = false;
    tabSwitchRef.current = 0;
    copyPasteRef.current = 0;
    inactivityRef.current = 0;
    cameraRef.current?.resetMetrics?.();

    setCurrentQuestion(qText);
    setQuestionNumber(qNum);
    setQuestionType(qType || 'technical');
    setQuestionDifficulty(qDiff || 'medium');
    setTimeAllowedS(qTimeS || 90);
    setTimerKey(k => k + 1); // reset timer component
    setPhase(PHASE.QUESTION);
    setAvatarState('speaking');

    speakText(qText, () => {
      setPhase(PHASE.RECORDING);
      setAvatarState('listening');
      recordingStartTimeRef.current = Date.now();
    });
  }, [speakText]);

  // ─────────────────────────────────────────────────────────────────────────
  // TIMER EXPIRY — auto submit current recording
  // ─────────────────────────────────────────────────────────────────────────

  const handleTimerExpire = useCallback(() => {
    if (phaseRef.current !== PHASE.RECORDING) return;
    timerExpiredRef.current = true;
    window.speechSynthesis?.cancel();
    // Force stop the audio recorder — onstop will trigger handleRecordingComplete
    if (audioRecorderRef.current?.isRecording) {
      audioRecorderRef.current.forceStop();
    } else {
      // No active recording — create empty blob and submit
      const emptyBlob = new Blob([], { type: 'audio/webm' });
      handleRecordingComplete(emptyBlob, 0);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ─────────────────────────────────────────────────────────────────────────
  // SUBMIT ANSWER
  // ─────────────────────────────────────────────────────────────────────────

  const handleRecordingComplete = useCallback(async (blob, durationMs) => {
    if (phaseRef.current === PHASE.PROCESSING) return; // guard double-fire
    setPhase(PHASE.PROCESSING);
    setAvatarState('idle');

    const responseDelayMs = questionEndTimeRef.current
      ? Math.max(0, (recordingStartTimeRef.current || Date.now()) - questionEndTimeRef.current)
      : 0;

    const timeUsedS = durationMs ? Math.round(durationMs / 1000) : 0;
    const visualMetrics = cameraRef.current?.getVisualMetrics?.() ?? null;

    try {
      const result = await aiSvc.submitAnswer(sessionIdRef.current, blob, {
        questionText:        currentQuestion,
        questionNumber,
        questionType,
        questionDifficulty,
        timeAllowedS,
        timeUsedS,
        timeExpired:         timerExpiredRef.current,
        responseDelayMs,
        answerDurationMs:    durationMs,
        tabSwitchCount:      tabSwitchRef.current,
        copyPasteEvents:     copyPasteRef.current,
        inactivityEvents:    inactivityRef.current,
        visualMetrics,
      });

      setLastTranscript(result.transcript || '');
      setLastEvaluation(result.evaluation || null);
      setPhase(PHASE.RESULT);

      setTimeout(() => {
        if (result.interview_complete) {
          setSummary(result.summary);
          setPhase(PHASE.SUMMARY);
        } else {
          showQuestion(
            result.next_question,
            result.next_question_number,
            result.next_question_type || 'technical',
            result.next_question_difficulty || 'medium',
            result.next_question_time || 90,
          );
        }
      }, 3500);

    } catch (err) {
      console.error('[AI-INTERVIEW] Submit failed:', err);
      setPhase(PHASE.ERROR);
      setErrorMsg(
        err?.response?.data?.detail ||
        'Failed to submit answer. Please check your connection and try again.'
      );
    }
  }, [currentQuestion, questionNumber, questionType, questionDifficulty, timeAllowedS, showQuestion]);

  // ─────────────────────────────────────────────────────────────────────────
  // INIT
  // ─────────────────────────────────────────────────────────────────────────

  useEffect(() => {
    if (!applicationId) {
      setPhase(PHASE.ERROR);
      setErrorMsg('No application ID provided. Please start from your applications page.');
      return;
    }
    
    // Request fullscreen on load
    document.documentElement.requestFullscreen().catch(() => {
      console.warn('Could not automatically enter fullscreen');
    });

    if (window.speechSynthesis) window.speechSynthesis.getVoices();

    aiSvc.startAIInterview(Number(applicationId))
      .then(data => {
        setSessionId(data.session_id);
        setJobTitle(data.job_title || '');
        setCandidateName(data.candidate_name || '');
        setMaxQuestions(data.max_questions || 20);
        showQuestion(
          data.first_question,
          data.question_number || 1,
          data.question_type || 'behavioral',
          data.question_difficulty || 'simple',
          data.time_allowed_s || 45,
        );
      })
      .catch(err => {
        console.error('[AI-INTERVIEW] Start failed:', err);
        setPhase(PHASE.ERROR);
        setErrorMsg(err?.response?.data?.detail || 'Failed to start AI interview.');
      });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applicationId]);

  // ─────────────────────────────────────────────────────────────────────────
  // EARLY EXIT
  // ─────────────────────────────────────────────────────────────────────────

  const handleFinishEarly = useCallback(async () => {
    if (!sessionIdRef.current) return;
    window.speechSynthesis?.cancel();
    setPhase(PHASE.PROCESSING);
    try {
      const data = await aiSvc.finishSession(sessionIdRef.current);
      setSummary(data.summary);
      setPhase(PHASE.SUMMARY);
    } catch {
      navigate('/applicant/interviews');
    }
  }, [navigate]);

  // ─────────────────────────────────────────────────────────────────────────
  // WARNING ACKNOWLEDGMENT
  // ─────────────────────────────────────────────────────────────────────────

  const handleWarningAcknowledge = useCallback(() => {
    setShowWarning(false);
  }, []);

  const handleTerminalDone = useCallback(() => {
    navigate('/applicant/interviews');
  }, [navigate]);

  // ─────────────────────────────────────────────────────────────────────────
  // RENDER HELPERS
  // ─────────────────────────────────────────────────────────────────────────

  const diffCfg  = DIFF_CFG[questionDifficulty] || DIFF_CFG.medium;
  const isActive = [PHASE.QUESTION, PHASE.RECORDING, PHASE.PROCESSING, PHASE.RESULT].includes(phase);

  // ─────────────────────────────────────────────────────────────────────────
  // RENDER
  // ─────────────────────────────────────────────────────────────────────────

  return (
    <div style={S.page}>
      {/* Ambient orbs */}
      <div style={S.orbL} /><div style={S.orbR} />

      {fullscreenWarning && (
        <div style={{
          position: 'fixed', top: 0, left: 0, right: 0, background: '#ef4444', color: 'white',
          padding: '12px', textAlign: 'center', zIndex: 9999, fontWeight: 'bold', display: 'flex',
          justifyContent: 'center', alignItems: 'center', gap: '16px'
        }}>
          <AlertTriangle size={20} />
          <span>You must be in fullscreen mode to take this interview.</span>
          <button 
            onClick={() => {
              document.documentElement.requestFullscreen().catch(() => {});
              setFullscreenWarning(false);
            }}
            style={{
              padding: '6px 12px', background: 'white', color: '#ef4444', 
              border: 'none', borderRadius: '4px', fontWeight: 'bold', cursor: 'pointer'
            }}
          >
            Return to Fullscreen
          </button>
        </div>
      )}

      {/* Warning modal */}
      {showWarning && !sessionTerminated && (
        <MonitoringWarningModal
          warningNumber={warningCount}
          warningType={warningType}
          warningReason={warningReason}
          onAcknowledge={handleWarningAcknowledge}
          isTerminal={warningCount >= 3}
          onDone={handleTerminalDone}
        />
      )}

      {/* ── Header ─────────────────────────────────────────────────────────── */}
      <header style={S.header}>
        <button onClick={() => navigate('/applicant/interviews')} style={S.backBtn}>
          <ArrowLeft size={14} /> Back
        </button>

        <div style={S.headerCenter}>
          <BrainCircuit size={18} color="#818cf8" />
          <span style={S.headerTitle}>AI Interview</span>
          {jobTitle && <span style={S.headerSub}>• {jobTitle}</span>}
        </div>

        <div style={S.headerRight}>
          {/* Monitoring indicators */}
          {isActive && (
            <div style={S.monitorRow}>
              {tabSwitchCount > 0 && (
                <span style={S.monitorBadge}>
                  <Eye size={10} /> {tabSwitchCount} switch{tabSwitchCount > 1 ? 'es' : ''}
                </span>
              )}
          {warningCount > 0 && (
            <span style={{
              ...S.monitorBadge,
              color: warningCount >= 2 ? '#f97316' : '#fbbf24',
              borderColor: warningCount >= 2 ? 'rgba(249,115,22,0.3)' : 'rgba(251,191,36,0.3)',
              background: warningCount >= 2 ? 'rgba(249,115,22,0.08)' : 'rgba(251,191,36,0.08)',
              flexDirection: 'column', alignItems: 'flex-start', gap: 2, padding: '4px 8px',
            }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                <AlertTriangle size={10} />
                <span>{warningCount} warning{warningCount > 1 ? 's' : ''}</span>
              </span>
              {warningType && (
                <span style={{ fontSize: 9, opacity: 0.75, letterSpacing: '0.04em' }}>
                  {warningType.toUpperCase().slice(0, 22)}
                </span>
              )}
            </span>
          )}
            </div>
          )}
          {phase !== PHASE.LOADING && phase !== PHASE.SUMMARY && phase !== PHASE.ERROR && (
            <button onClick={handleFinishEarly} style={S.exitBtn}>
              <X size={13} /> End
            </button>
          )}
        </div>
      </header>

      {/* ── Main ───────────────────────────────────────────────────────────── */}
      <main style={S.main}>

        {/* LOADING */}
        {phase === PHASE.LOADING && (
          <div style={S.center}>
            <div style={S.spinner} />
            <p style={S.loadTxt}>Preparing your AI interview...</p>
            <p style={S.loadSub}>Generating {maxQuestions}-question adaptive pool via Ollama</p>
          </div>
        )}

        {/* ERROR */}
        {phase === PHASE.ERROR && (
          <div style={S.errorBox}>
            <AlertCircle size={32} color="#f87171" />
            <h2 style={{ color: '#f87171', fontSize: 20, fontWeight: 700, margin: 0 }}>Something went wrong</h2>
            <p style={{ color: '#94a3b8', fontSize: 14, margin: 0, lineHeight: 1.6 }}>{errorMsg}</p>
            <button onClick={() => navigate('/applicant/interviews')} style={S.primaryBtn}>
              Return to Interviews
            </button>
          </div>
        )}

        {/* INTERVIEW PHASES */}
        {isActive && (
          <div style={S.layout}>

            {/* ── LEFT: Avatar panel ─────────────────────────────────────── */}
            <div style={S.leftPanel}>
              <div style={S.glassCard}>

                {/* Avatar */}
                <AvatarAssistant state={avatarState} size={180} />

                {/* Progress */}
                <div style={S.progressWrap}>
                  <div style={S.progressLabel}>
                    <span style={{ color: '#94a3b8', fontSize: 12 }}>Question {questionNumber} of {maxQuestions}</span>
                    <span style={{ color: '#818cf8', fontSize: 12, fontWeight: 700 }}>
                      {Math.round((questionNumber / maxQuestions) * 100)}%
                    </span>
                  </div>
                  <div style={S.progressTrack}>
                    <div style={{ ...S.progressFill, width: `${(questionNumber / maxQuestions) * 100}%` }} />
                  </div>
                </div>

                {/* Phase status */}
                <div style={S.phaseLabel}>
                  {phase === PHASE.QUESTION   && <span style={{ color: '#818cf8' }}>🎤 Speaking question…</span>}
                  {phase === PHASE.RECORDING  && <span style={{ color: '#34d399' }}>🎙️ Recording your answer</span>}
                  {phase === PHASE.PROCESSING && <span style={{ color: '#fbbf24' }}>⚙️ Analyzing…</span>}
                  {phase === PHASE.RESULT     && <span style={{ color: '#34d399' }}>✓ Evaluated</span>}
                </div>

                {/* Camera */}
                <div style={{ width: '100%' }}>
                  <CameraMonitor
                    ref={cameraRef}
                    active={phase === PHASE.RECORDING}
                    onMultipleFaces={() => issueWarning('Multiple Faces Detected')}
                  />
                </div>

              </div>
            </div>

            {/* ── RIGHT: Question panel ──────────────────────────────────── */}
            <div style={S.rightPanel}>

              {/* Question card */}
              <div style={S.questionCard}>
                {/* Meta row */}
                <div style={S.questionMeta}>
                  <span style={S.qNumBadge}>Q{questionNumber}</span>
                  {questionType && (
                    <span style={S.typeBadge}>{questionType}</span>
                  )}
                  <span style={{
                    ...S.diffBadge,
                    color: diffCfg.color,
                    background: diffCfg.bg,
                  }}>
                    {diffCfg.label}
                  </span>

                  {/* Timer — top-right of question card */}
                  <div style={{ marginLeft: 'auto' }}>
                    <QuestionTimer
                      key={timerKey}
                      durationSeconds={timeAllowedS}
                      paused={phase !== PHASE.RECORDING}
                      onExpire={handleTimerExpire}
                      size={80}
                    />
                  </div>
                </div>

                <p style={S.questionText}>{currentQuestion}</p>

                {/* Time hint */}
                <p style={S.timeHint}>
                  <Clock size={12} style={{ flexShrink: 0 }} />
                  You have <strong>{timeAllowedS}s</strong> to answer — timer auto-submits when it reaches zero.
                </p>
              </div>

              {/* Recording area */}
              {(phase === PHASE.QUESTION || phase === PHASE.RECORDING) && (
                <div style={S.recorderCard}>
                  <p style={S.recHint}>
                    {phase === PHASE.QUESTION
                      ? 'Listen to the question. Recording will be enabled automatically.'
                      : 'Speak clearly. Click Stop when done, or let the timer auto-submit.'}
                  </p>
                  <AudioRecorder
                    ref={audioRecorderRef}
                    onRecordingComplete={handleRecordingComplete}
                    onError={msg => setErrorMsg(msg)}
                    onStateChange={s => {
                      if (s === 'recording') {
                        recordingStartTimeRef.current = Date.now();
                        setAvatarState('listening');
                      }
                    }}
                    disabled={phase === PHASE.QUESTION}
                    maxDurationMs={Math.max(timeAllowedS * 1000 + 5000, 60000)}
                  />

                  {/* Monitoring status row */}
                  <div style={S.monitorStatus}>
                    <span style={S.monitorDot} />
                    <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.35)' }}>
                      Monitoring active — camera, audio & browser behavior
                    </span>
                  </div>
                </div>
              )}

              {/* Processing */}
              {phase === PHASE.PROCESSING && (
                <div style={S.processingCard}>
                  <div style={S.spinner} />
                  <div>
                    <p style={{ fontSize: 16, fontWeight: 600, color: '#e2e8f0', margin: '0 0 4px' }}>
                      Analyzing your answer
                    </p>
                    <p style={{ fontSize: 12, color: '#64748b', margin: 0 }}>
                      Transcribing with Whisper · Evaluating with Ollama AI
                    </p>
                  </div>
                </div>
              )}

              {/* Result flash */}
              {phase === PHASE.RESULT && lastEvaluation && (
                <div style={S.resultCard}>
                  {lastTranscript && (
                    <div style={S.transcriptBox}>
                      <p style={{ fontSize: 10, color: '#64748b', margin: '0 0 4px', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                        Your answer (transcribed)
                      </p>
                      <p style={{ fontSize: 13, color: '#cbd5e1', margin: 0, lineHeight: 1.5, fontStyle: 'italic' }}>
                        "{lastTranscript.slice(0, 300)}{lastTranscript.length > 300 ? '…' : ''}"
                      </p>
                    </div>
                  )}

                  <div style={S.scoresRow}>
                    {[
                      { label: 'Overall',   val: lastEvaluation.score },
                      { label: 'Clarity',   val: lastEvaluation.clarity_score },
                      { label: 'Skill',     val: lastEvaluation.skill_match_score },
                      { label: 'Reasoning', val: lastEvaluation.reasoning_score },
                    ].map(({ label, val }) => (
                      <div key={label} style={S.scoreChip}>
                        <span style={{ fontSize: 22, fontWeight: 900, color: scoreColor(val) }}>
                          {Math.round(val || 0)}
                        </span>
                        <span style={{ fontSize: 10, color: '#64748b', textTransform: 'uppercase' }}>{label}</span>
                      </div>
                    ))}
                  </div>

                  {lastEvaluation.feedback && (
                    <p style={S.feedbackTxt}>💬 {lastEvaluation.feedback}</p>
                  )}
                  <p style={{ fontSize: 11, color: '#475569', margin: 0, textAlign: 'center' }}>
                    Loading next question…
                  </p>
                </div>
              )}

            </div>
          </div>
        )}

        {/* ── SUMMARY SCREEN ───────────────────────────────────────────────── */}
        {phase === PHASE.SUMMARY && summary && <SummaryScreen
          summary={summary}
          candidateName={candidateName}
          jobTitle={jobTitle}
          sessionTerminated={sessionTerminated}
          onDone={() => navigate('/applicant/interviews')}
        />}

      </main>

      <style>{`
        @keyframes spin      { to { transform: rotate(360deg); } }
        @keyframes fadeIn    { from { opacity:0; transform:translateY(12px); } to { opacity:1; transform:translateY(0); } }
        @keyframes modalIn   { from { opacity:0; transform:scale(0.92); } to { opacity:1; transform:scale(1); } }
        @keyframes iconPulse { 0%,100%{transform:scale(1)} 50%{transform:scale(1.08)} }
        @keyframes recBlink  { 0%,100%{opacity:1} 50%{opacity:0} }
      `}</style>
    </div>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// SUMMARY SCREEN COMPONENT
// ─────────────────────────────────────────────────────────────────────────────

function SummaryScreen({ summary, candidateName, jobTitle, sessionTerminated, onDone }) {
  const perf      = summary.performance_score ?? summary.overall_score ?? 0;
  const trust     = summary.trust_score ?? 0;
  const suspicious = summary.suspicious_percentage ?? 0;
  const risk      = summary.risk_level || 'MEDIUM';
  const signal    = summary.hiring_signal || 'Further Review Needed';
  const riskCfg   = RISK_CFG[risk] || RISK_CFG.MEDIUM;
  const sigCfg    = SIGNAL_CFG[signal] || { color: '#94a3b8', icon: '⬜' };

  const ScoreRing = ({ value, size = 100, label }) => {
    const r = size / 2 - 9; const circ = 2 * Math.PI * r;
    const offset = circ - (Math.max(0, Math.min(100, value)) / 100) * circ;
    const color = scoreColor(value);
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
          <circle cx={size/2} cy={size/2} r={r} fill="none" stroke="rgba(255,255,255,0.07)" strokeWidth={8} />
          <circle cx={size/2} cy={size/2} r={r} fill="none" stroke={color} strokeWidth={8}
            strokeLinecap="round" strokeDasharray={circ} strokeDashoffset={offset}
            transform={`rotate(-90 ${size/2} ${size/2})`}
            style={{ transition: 'stroke-dashoffset 0.8s ease, stroke 0.4s ease' }} />
          <text x={size/2} y={size/2+1} textAnchor="middle" dominantBaseline="middle"
            fill={color} fontSize={size < 90 ? 16 : 22} fontWeight="900" fontFamily="monospace">
            {Math.round(value)}
          </text>
        </svg>
        <span style={{ fontSize: 11, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.06em' }}>{label}</span>
      </div>
    );
  };

  return (
    <div style={S.summaryWrap}>
      {/* Header */}
      <div style={{ textAlign: 'center', padding: '32px 24px 0' }}>
        {sessionTerminated
          ? <ShieldAlert size={44} color="#f87171" />
          : <Trophy size={44} color="#fbbf24" />}
        <h1 style={{ fontSize: 28, fontWeight: 800, color: '#f1f5f9', margin: '12px 0 4px' }}>
          {sessionTerminated ? 'Interview Terminated' : 'Interview Complete'}
        </h1>
        <p style={{ fontSize: 14, color: '#64748b', margin: 0 }}>
          {sessionTerminated
            ? 'Session ended due to behavioral policy violations.'
            : `${candidateName ? `Great effort, ${candidateName.split(' ')[0]}!` : 'Great effort!'} Here's your AI assessment for`
          }{' '}
          {!sessionTerminated && <strong style={{ color: '#a5b4fc' }}>{jobTitle}</strong>}
        </p>
      </div>

      {/* Scores row */}
      <div style={S.scoresSection}>
        <ScoreRing value={perf}     size={110} label="Performance" />
        <ScoreRing value={trust}    size={110} label="Trust Score" />
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
          {/* Suspicion bar */}
          <div style={{ width: 200 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#64748b', marginBottom: 5 }}>
              <span style={{ textTransform: 'uppercase', letterSpacing: '0.06em' }}>Suspicion</span>
              <span style={{ fontWeight: 800, color: suspicious >= 60 ? '#f87171' : suspicious >= 35 ? '#fbbf24' : '#34d399' }}>
                {Math.round(suspicious)}%
              </span>
            </div>
            <div style={{ height: 8, background: 'rgba(255,255,255,0.06)', borderRadius: 4, overflow: 'hidden' }}>
              <div style={{
                height: '100%',
                width: `${suspicious}%`,
                background: suspicious >= 60 ? '#f87171' : suspicious >= 35 ? '#fbbf24' : '#34d399',
                borderRadius: 4, transition: 'width 0.8s ease',
              }} />
            </div>
          </div>
          {/* Risk badge */}
          <span style={{
            display: 'flex', alignItems: 'center', gap: 6,
            fontSize: 12, fontWeight: 800, padding: '5px 14px', borderRadius: 20,
            color: riskCfg.color, background: `${riskCfg.color}18`,
            border: `1px solid ${riskCfg.color}44`, textTransform: 'uppercase', letterSpacing: '0.06em',
          }}>
            <riskCfg.Icon size={13} /> {riskCfg.label}
          </span>
          {/* Hiring signal */}
          <span style={{
            display: 'flex', alignItems: 'center', gap: 6,
            fontSize: 13, fontWeight: 700, color: sigCfg.color,
          }}>
            {sigCfg.icon} {signal}
          </span>
        </div>
      </div>

      {/* AI Summary */}
      {summary.summary && (
        <div style={S.summaryBox}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
            <BrainCircuit size={14} color="#818cf8" />
            <span style={{ fontSize: 11, fontWeight: 700, color: '#818cf8', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
              AI Assessment Summary
            </span>
          </div>
          <p style={{ fontSize: 13, color: '#cbd5e1', lineHeight: 1.7, margin: 0 }}>{summary.summary}</p>
        </div>
      )}

      {/* Skill bars */}
      {summary.skill_assessment && Object.keys(summary.skill_assessment).length > 0 && (
        <div style={S.skillSection}>
          <p style={S.sectionTitle}><BarChart2 size={14} /> Skill Assessment</p>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            {Object.entries(summary.skill_assessment).map(([key, val]) => (
              <div key={key}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, marginBottom: 4 }}>
                  <span style={{ color: '#94a3b8', textTransform: 'capitalize' }}>{key.replace(/_/g, ' ')}</span>
                  <span style={{ color: scoreColor(val), fontWeight: 700 }}>{Math.round(val)}</span>
                </div>
                <div style={{ height: 5, background: 'rgba(255,255,255,0.06)', borderRadius: 3 }}>
                  <div style={{
                    height: '100%', width: `${Math.round(val)}%`,
                    background: scoreColor(val), borderRadius: 3, transition: 'width 0.6s ease',
                  }} />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Strengths / Weaknesses */}
      <div style={S.twoCol}>
        {summary.strengths?.length > 0 && (
          <div style={S.feedCard}>
            <p style={{ ...S.sectionTitle, color: '#34d399' }}><CheckCircle size={14} /> Strengths</p>
            <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 6 }}>
              {summary.strengths.map((s, i) => (
                <li key={i} style={{ fontSize: 12, color: '#94a3b8', lineHeight: 1.5 }}>• {s}</li>
              ))}
            </ul>
          </div>
        )}
        {summary.areas_for_improvement?.length > 0 && (
          <div style={S.feedCard}>
            <p style={{ ...S.sectionTitle, color: '#fbbf24' }}><TrendingUp size={14} /> Areas to Improve</p>
            <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 6 }}>
              {summary.areas_for_improvement.map((s, i) => (
                <li key={i} style={{ fontSize: 12, color: '#94a3b8', lineHeight: 1.5 }}>• {s}</li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* Detailed assessments */}
      {[
        { key: 'skill_validation',         label: 'Skill Validation',      icon: <Star size={13} color="#818cf8" /> },
        { key: 'communication_assessment', label: 'Communication',         icon: <MessageSquare size={13} color="#a5b4fc" /> },
        { key: 'technical_assessment',     label: 'Technical Depth',       icon: <Activity size={13} color="#34d399" /> },
        { key: 'reasoning_assessment',     label: 'Reasoning Ability',     icon: <BrainCircuit size={13} color="#fbbf24" /> },
        { key: 'consistency_analysis',     label: 'Answer Consistency',    icon: <Zap size={13} color="#6ee7b7" /> },
        { key: 'suspicious_behavior_summary', label: 'Behavioral Summary', icon: <Eye size={13} color="#f87171" /> },
      ].map(({ key, label, icon }) => summary[key] ? (
        <div key={key} style={S.assessCard}>
          <p style={S.sectionTitle}>{icon} {label}</p>
          <p style={{ fontSize: 12, color: '#94a3b8', lineHeight: 1.7, margin: 0 }}>{summary[key]}</p>
        </div>
      ) : null)}

      {/* Inconsistencies */}
      {summary.inconsistencies_detected?.length > 0 && (
        <div style={{ ...S.assessCard, borderColor: 'rgba(248,113,113,0.2)', background: 'rgba(248,113,113,0.04)' }}>
          <p style={{ ...S.sectionTitle, color: '#f87171' }}><AlertTriangle size={13} /> Inconsistencies Noted</p>
          <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
            {summary.inconsistencies_detected.map((item, i) => (
              <li key={i} style={{ fontSize: 12, color: '#fca5a5', lineHeight: 1.6 }}>⚠ {item}</li>
            ))}
          </ul>
        </div>
      )}

      <button onClick={onDone} style={S.doneBtn}>Back to Interview Hub</button>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// STYLES
// ─────────────────────────────────────────────────────────────────────────────

const S = {
  page: { minHeight: '100vh', background: 'linear-gradient(135deg, #0f0c29 0%, #1a1a3e 40%, #24243e 100%)', color: '#f1f5f9', fontFamily: "'Inter', 'Segoe UI', system-ui, sans-serif", position: 'relative', overflow: 'hidden' },
  orbL: { position: 'fixed', top: '-20%', left: '-10%', width: 500, height: 500, borderRadius: '50%', background: 'radial-gradient(circle, rgba(99,102,241,0.14) 0%, transparent 70%)', pointerEvents: 'none' },
  orbR: { position: 'fixed', bottom: '-10%', right: '-10%', width: 600, height: 600, borderRadius: '50%', background: 'radial-gradient(circle, rgba(139,92,246,0.1) 0%, transparent 70%)', pointerEvents: 'none' },
  header: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 24px', borderBottom: '1px solid rgba(255,255,255,0.07)', background: 'rgba(15,12,41,0.75)', backdropFilter: 'blur(20px)', position: 'sticky', top: 0, zIndex: 100 },
  backBtn: { display: 'flex', alignItems: 'center', gap: 5, background: 'transparent', border: '1px solid rgba(255,255,255,0.1)', color: '#94a3b8', padding: '7px 12px', borderRadius: 8, fontSize: 12, cursor: 'pointer', minWidth: 70 },
  headerCenter: { display: 'flex', alignItems: 'center', gap: 8 },
  headerTitle: { fontSize: 15, fontWeight: 700, color: '#e2e8f0' },
  headerSub:   { fontSize: 12, color: '#64748b' },
  headerRight: { display: 'flex', alignItems: 'center', gap: 10, minWidth: 160, justifyContent: 'flex-end' },
  monitorRow:  { display: 'flex', alignItems: 'center', gap: 6 },
  monitorBadge:{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 10, color: '#fbbf24', border: '1px solid rgba(251,191,36,0.25)', borderRadius: 20, padding: '3px 8px', fontWeight: 700 },
  exitBtn:  { display: 'flex', alignItems: 'center', gap: 5, background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.2)', color: '#f87171', padding: '7px 12px', borderRadius: 8, fontSize: 12, cursor: 'pointer' },
  main: { maxWidth: 1200, margin: '0 auto', padding: '28px 24px', minHeight: 'calc(100vh - 62px)', display: 'flex', alignItems: 'flex-start', justifyContent: 'center', position: 'relative', zIndex: 1 },
  center: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16, height: '60vh', justifyContent: 'center', textAlign: 'center' },
  spinner: { width: 36, height: 36, border: '3px solid rgba(99,102,241,0.2)', borderTop: '3px solid #818cf8', borderRadius: '50%', animation: 'spin 0.9s linear infinite' },
  loadTxt: { fontSize: 18, fontWeight: 600, color: '#e2e8f0', margin: 0 },
  loadSub: { fontSize: 13, color: '#475569', margin: 0 },
  errorBox: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16, padding: 48, background: 'rgba(239,68,68,0.04)', border: '1px solid rgba(239,68,68,0.2)', borderRadius: 16, maxWidth: 480, textAlign: 'center', animation: 'fadeIn 0.3s ease' },
  primaryBtn: { padding: '10px 24px', background: 'rgba(99,102,241,0.15)', border: '1px solid rgba(99,102,241,0.3)', color: '#a5b4fc', borderRadius: 10, cursor: 'pointer', fontSize: 13, fontWeight: 600 },

  layout: { display: 'grid', gridTemplateColumns: '320px 1fr', gap: 24, width: '100%', animation: 'fadeIn 0.4s ease', alignItems: 'start' },
  leftPanel: { display: 'flex', flexDirection: 'column', gap: 16 },
  glassCard: { background: 'rgba(255,255,255,0.04)', backdropFilter: 'blur(20px)', borderRadius: 20, border: '1px solid rgba(255,255,255,0.07)', padding: '28px 20px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 20 },
  progressWrap: { width: '100%', display: 'flex', flexDirection: 'column', gap: 6 },
  progressLabel: { display: 'flex', justifyContent: 'space-between' },
  progressTrack: { width: '100%', height: 6, background: 'rgba(255,255,255,0.07)', borderRadius: 3, overflow: 'hidden' },
  progressFill:  { height: '100%', background: 'linear-gradient(90deg, #6366f1, #8b5cf6)', borderRadius: 3, transition: 'width 0.5s ease' },
  phaseLabel: { fontSize: 12, fontWeight: 600 },

  rightPanel: { display: 'flex', flexDirection: 'column', gap: 16 },
  questionCard: { background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.07)', borderRadius: 20, padding: '24px 28px', backdropFilter: 'blur(12px)', animation: 'fadeIn 0.4s ease' },
  questionMeta: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16, flexWrap: 'wrap' },
  qNumBadge: { fontSize: 11, fontWeight: 800, color: '#818cf8', background: 'rgba(99,102,241,0.15)', border: '1px solid rgba(99,102,241,0.3)', borderRadius: 20, padding: '3px 10px', textTransform: 'uppercase', letterSpacing: '0.06em' },
  typeBadge: { fontSize: 11, fontWeight: 600, color: '#a5b4fc', background: 'rgba(165,180,252,0.1)', border: '1px solid rgba(165,180,252,0.2)', borderRadius: 20, padding: '3px 10px', textTransform: 'capitalize' },
  diffBadge: { fontSize: 11, fontWeight: 700, borderRadius: 20, padding: '3px 10px', border: '1px solid', textTransform: 'uppercase', letterSpacing: '0.04em' },
  questionText: { fontSize: 20, fontWeight: 600, color: '#f1f5f9', lineHeight: 1.6, margin: '0 0 12px' },
  timeHint: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: '#475569', margin: 0, lineHeight: 1.5 },

  recorderCard: { background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)', borderRadius: 16, padding: 24, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16 },
  recHint: { fontSize: 13, color: '#64748b', margin: 0, textAlign: 'center', lineHeight: 1.5 },
  monitorStatus: { display: 'flex', alignItems: 'center', gap: 8, marginTop: 4 },
  monitorDot: { width: 7, height: 7, borderRadius: '50%', background: '#34d399', animation: 'recBlink 2s ease-in-out infinite', flexShrink: 0 },

  processingCard: { background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)', borderRadius: 16, padding: '32px 24px', display: 'flex', alignItems: 'center', gap: 20 },
  resultCard: { background: 'rgba(99,102,241,0.06)', border: '1px solid rgba(99,102,241,0.15)', borderRadius: 16, padding: 24, display: 'flex', flexDirection: 'column', gap: 16, animation: 'fadeIn 0.4s ease' },
  transcriptBox: { background: 'rgba(255,255,255,0.03)', borderRadius: 10, padding: 14 },
  scoresRow: { display: 'flex', gap: 20, justifyContent: 'center', flexWrap: 'wrap' },
  scoreChip: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3 },
  feedbackTxt: { fontSize: 13, color: '#94a3b8', lineHeight: 1.6, margin: 0 },

  summaryWrap: { width: '100%', maxWidth: 800, display: 'flex', flexDirection: 'column', gap: 20, animation: 'fadeIn 0.4s ease', paddingBottom: 48 },
  scoresSection: { display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 40, padding: '24px', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)', borderRadius: 20, flexWrap: 'wrap' },
  summaryBox: { background: 'rgba(99,102,241,0.06)', border: '1px solid rgba(99,102,241,0.15)', borderRadius: 16, padding: 20 },
  skillSection: { background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)', borderRadius: 16, padding: 20 },
  twoCol: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 },
  feedCard: { background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)', borderRadius: 16, padding: 18 },
  assessCard: { background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)', borderRadius: 16, padding: 18 },
  sectionTitle: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.06em', margin: '0 0 10px' },
  doneBtn: { padding: '14px 32px', background: 'linear-gradient(135deg, #6366f1, #8b5cf6)', border: 'none', borderRadius: 12, color: '#fff', fontSize: 14, fontWeight: 700, cursor: 'pointer', alignSelf: 'center', boxShadow: '0 4px 20px rgba(99,102,241,0.35)' },
};

export default AIInterviewPage;
