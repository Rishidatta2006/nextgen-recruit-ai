import React, { useState, useEffect, useCallback, useContext, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import Editor from '@monaco-editor/react';
import {
  Clock, AlertTriangle, Play, Send, ChevronRight,
  CheckCircle, XCircle, Terminal, Code2, BookOpen,
  Loader2, Trophy, ArrowRight
} from 'lucide-react';
import api from '../../services/api';
import examCodingService from '../../services/examCodingService';
import { useBehavioralTracker } from '../../hooks/useBehavioralTracker';
import BehaviorAlertBanner, { MiniRiskBadge } from '../../components/BehaviorAlertBanner';
import WebcamProctor from '../../components/WebcamProctor';
import { AuthContext } from '../../context/AuthContext';

// ── Starter code templates per language ──────────────────────────────────────
const STARTER_CODE = {
  python: `# Python 3
def solution():
    # Read input
    # data = input().split()
    pass

solution()
`,
  java: `import java.util.*;

public class Solution {
    public static void main(String[] args) {
        Scanner sc = new Scanner(System.in);
        // Write your solution here
    }
}
`,
  cpp: `#include <bits/stdc++.h>
using namespace std;

int main() {
    ios_base::sync_with_stdio(false);
    cin.tie(NULL);
    // Write your solution here
    return 0;
}
`,
  javascript: `const readline = require('readline');
const rl = readline.createInterface({ input: process.stdin });
const lines = [];
rl.on('line', l => lines.push(l.trim()));
rl.on('close', () => {
    // Write your solution here using lines[]
    console.log('output');
});
`,
  c: `#include <stdio.h>
#include <stdlib.h>
#include <string.h>

int main() {
    // Write your solution here
    return 0;
}
`,
};

const LANGUAGE_LABELS = {
  python: 'Python 3',
  java: 'Java',
  cpp: 'C++',
  javascript: 'JavaScript (Node)',
  c: 'C',
};

const MONACO_LANG_MAP = {
  python: 'python',
  java: 'java',
  cpp: 'cpp',
  javascript: 'javascript',
  c: 'c',
};

// ── Phase constants ───────────────────────────────────────────────────────────
const PHASE = { START: 'start', MCQ: 'mcq', CODING: 'coding', DONE: 'done' };

// ─────────────────────────────────────────────────────────────────────────────
// IntegratedExamPage
// ─────────────────────────────────────────────────────────────────────────────
const IntegratedExamPage = () => {
  const { applicationId } = useParams();
  const navigate = useNavigate();
  const { user } = useContext(AuthContext);

  // ── Exam session state ────────────────────────────────────────────────────
  const [phase, setPhase] = useState(PHASE.START);
  const [examId, setExamId] = useState(null);
  const [timeLeft, setTimeLeft] = useState(3600);
  const timerRef = useRef(null);

  // ── MCQ state ─────────────────────────────────────────────────────────────
  const [mcqQuestions, setMcqQuestions] = useState([]);
  const [mcqIdx, setMcqIdx] = useState(0);
  const [mcqAnswers, setMcqAnswers] = useState({});
  const [mcqResult, setMcqResult] = useState(null);
  const [mcqLoading, setMcqLoading] = useState(false);

  // ── Coding state ──────────────────────────────────────────────────────────
  const [codingQuestion, setCodingQuestion] = useState(null);
  const [language, setLanguage] = useState('python');
  const [code, setCode] = useState(STARTER_CODE['python']);
  const [customInput, setCustomInput] = useState('');
  const [showCustomInput, setShowCustomInput] = useState(false);
  const [runOutput, setRunOutput] = useState(null);
  const [isRunning, setIsRunning] = useState(false);
  const [submitResult, setSubmitResult] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [codingLoading, setCodingLoading] = useState(false);

  // ── Final result ──────────────────────────────────────────────────────────
  const [finalScore, setFinalScore] = useState(null);

  // ── Behavioral tracking ───────────────────────────────────────────────────
  const isActive = phase === PHASE.MCQ || phase === PHASE.CODING;
  const { warnings, logEvent, onCodeChange, currentScore, riskLevel } =
    useBehavioralTracker(examId || 0, isActive);

  const [violationCount, setViolationCount] = useState(0);
  const [isBlocked, setIsBlocked] = useState(false);
  const [fullscreenWarning, setFullscreenWarning] = useState(false);

  const handleProctorViolation = useCallback(async (type, metadata) => {
    logEvent(type, metadata);
    if (!examId) return;
    try {
      const res = await api.post('/exam/log', {
        exam_session_id: examId,
        event_type: type,
        timestamp: new Date().toISOString(),
        metadata: metadata || {}
      });
      if (res.data.is_blocked) {
        setIsBlocked(true);
      }
      setViolationCount(res.data.warning_count || 0);
    } catch (e) {
      console.error('Failed to log violation to backend', e);
      setViolationCount(prev => {
        const newCount = prev + 1;
        if (newCount >= 5) setIsBlocked(true);
        return newCount;
      });
    }
  }, [logEvent, examId]);

  useEffect(() => {
    if (!isActive) return;
    const onVisibility = () => { if (document.hidden) handleProctorViolation('TAB_SWITCH'); };
    const onBlur = () => { handleProctorViolation('TAB_SWITCH'); };
    const onFullscreen = () => { 
      if (!document.fullscreenElement) {
        setFullscreenWarning(true);
        handleProctorViolation('FULLSCREEN_EXIT'); 
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', onBlur);
    document.addEventListener('fullscreenchange', onFullscreen);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('fullscreenchange', onFullscreen);
    };
  }, [isActive, handleProctorViolation]);

  // Flash Red Hook
  const [flashRed, setFlashRed] = useState(false);
  useEffect(() => {
    if (warnings > 0 || violationCount > 0) {
      setFlashRed(true);
      const timer = setTimeout(() => setFlashRed(false), 2500);
      return () => clearTimeout(timer);
    }
  }, [warnings, violationCount]);

  // ── Timer ─────────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!isActive) return;
    timerRef.current = setInterval(() => {
      setTimeLeft(t => {
        if (t <= 1) {
          clearInterval(timerRef.current);
          handleForceSubmit();
          return 0;
        }
        return t - 1;
      });
    }, 1000);
    return () => clearInterval(timerRef.current);
  }, [isActive]);

  const formatTime = (s) => {
    const m = Math.floor(s / 60);
    const sec = s % 60;
    return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  };

  // ── Start exam → creates MCQ session, enters fullscreen ───────────────────
  const handleStart = async () => {
    try {
      if (document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen().catch(() => {});
      }
      setMcqLoading(true);
      const res = await api.post(`/exam/start/${applicationId}`);
      setExamId(res.data.exam_id);
      setMcqQuestions(res.data.questions || []);
      setPhase(PHASE.MCQ);
    } catch (err) {
      // 409 = session already exists → resume it instead of blocking
      if (err?.response?.status === 409) {
        try {
          const resume = await api.get(`/exam/session/${applicationId}`);
          if (resume.data.status === 'submitted') {
            alert('You have already submitted this exam. Check your results on the dashboard.');
            return;
          }
          setExamId(resume.data.exam_id);
          setMcqQuestions(resume.data.questions || []);
          setPhase(PHASE.MCQ);
        } catch (resumeErr) {
          console.error('Failed to resume existing session', resumeErr);
          alert(resumeErr?.response?.data?.detail || 'Could not resume your exam session. Please contact support.');
        }
      } else {
        console.error('Failed to start exam', err);
        alert(err?.response?.data?.detail || 'Failed to start exam. Please try again.');
      }
    } finally {
      setMcqLoading(false);
    }
  };

  // ── MCQ: select an option ──────────────────────────────────────────────────
  const handleMcqSelect = (qId, optionKey) => {
    const old = mcqAnswers[qId];
    setMcqAnswers(prev => ({ ...prev, [qId]: optionKey }));
    logEvent('answer_change', { question_id: qId, old_answer: old, new_answer: optionKey });
  };

  // ── MCQ: submit all MCQ answers, then transition to coding phase ───────────
  const handleMcqSubmit = async () => {
    setMcqLoading(true);
    try {
      const answers = Object.entries(mcqAnswers).map(([question_id, answer]) => ({
        question_id: parseInt(question_id),
        answer,
      }));
      const res = await api.post(`/exam/submit/${examId}`, { answers });
      setMcqResult(res.data);
      // Now transition to coding phase
      await loadCodingQuestion();
    } catch (err) {
      console.error('MCQ submit failed', err);
      alert(err?.response?.data?.detail || 'Failed to submit answers.');
    } finally {
      setMcqLoading(false);
    }
  };

  // ── Load coding question for this exam ────────────────────────────────────
  const loadCodingQuestion = async () => {
    setCodingLoading(true);
    try {
      const q = await examCodingService.getNextQuestion(examId);
      setCodingQuestion(q);
      const defaultLang = q.allowed_languages?.[0] || 'python';
      setLanguage(defaultLang);
      setCode(STARTER_CODE[defaultLang] || '// Write your solution here\n');
      setPhase(PHASE.CODING);
    } catch (err) {
      // 404 means no coding question available — skip to done
      if (err?.response?.status === 404) {
        finishExam(mcqResult);
      } else {
        console.error('Failed to load coding question', err);
        alert('Failed to load coding question. Skipping to results.');
        finishExam(mcqResult);
      }
    } finally {
      setCodingLoading(false);
    }
  };

  // ── Language switch → load starter template ───────────────────────────────
  const handleLanguageChange = (lang) => {
    setLanguage(lang);
    setCode(STARTER_CODE[lang] || '// Write your solution here\n');
    logEvent('language_change', { new_language: lang });
  };

  // ── Editor change ─────────────────────────────────────────────────────────
  const handleEditorChange = (val) => {
    setCode(val || '');
    onCodeChange(val || '');
  };

  const handleEditorMount = (editor) => {
    editor.onDidPaste(() => {
      logEvent('paste', { source: 'monaco', char_count: code?.length || 0 });
    });
  };

  // ── Run code ──────────────────────────────────────────────────────────────
  const handleRun = async () => {
    if (!code.trim()) return;
    setIsRunning(true);
    setRunOutput(null);
    logEvent('run_code', { language, code_length: code.length });
    try {
      const res = await examCodingService.runCode({
        code,
        language,
        custom_input: customInput,
      });
      setRunOutput(res);
    } catch (err) {
      setRunOutput({
        status: 'error',
        stderr: err?.response?.data?.detail || 'Failed to reach execution engine.',
      });
    } finally {
      setIsRunning(false);
    }
  };

  // ── Submit coding solution ─────────────────────────────────────────────────
  const handleCodeSubmit = async () => {
    if (!code.trim() || !codingQuestion) return;
    setIsSubmitting(true);
    setSubmitResult(null);
    logEvent('submit_code', { language, question_id: codingQuestion.id });
    try {
      const res = await examCodingService.submitCode({
        exam_id: examId,
        question_id: codingQuestion.id,
        code,
        language,
      });
      setSubmitResult(res);
      setFinalScore({
        mcq: mcqResult,
        coding: res,
      });
    } catch (err) {
      const detail = err?.response?.data?.detail || '';
      if (err?.response?.status === 409) {
        alert('You have already submitted this question.');
      } else {
        alert(detail || 'Submission failed. Please try again.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  // ── After coded submit → finish exam ──────────────────────────────────────
  const handleFinishAfterCoding = () => {
    finishExam({ mcq: mcqResult, coding: submitResult });
  };

  const finishExam = (scores) => {
    setFinalScore(scores);
    setPhase(PHASE.DONE);
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
    clearInterval(timerRef.current);
  };

  // ── Force submit (timer expiry) ───────────────────────────────────────────
  const handleForceSubmit = () => {
    if (phase === PHASE.MCQ) handleMcqSubmit();
    else if (phase === PHASE.CODING) {
      if (code.trim()) handleCodeSubmit();
      else finishExam({ mcq: mcqResult, coding: null });
    }
  };

  const isLowTime = timeLeft < 300;

  // ─────────────────────────────────────────────────────────────────────────
  // RENDER: BLOCKED SCREEN
  // ─────────────────────────────────────────────────────────────────────────
  if (isBlocked) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center p-6">
        <div className="max-w-md p-8 bg-red-900/40 border border-red-500 rounded-2xl text-center shadow-2xl backdrop-blur-xl">
          <div className="flex items-center justify-center w-20 h-20 bg-red-500/20 rounded-2xl mb-6 mx-auto border border-red-500/30">
            <AlertTriangle size={40} className="text-red-400" />
          </div>
          <h2 className="text-3xl font-bold mb-3 text-white">Exam Terminated</h2>
          <p className="text-red-200 mb-6 font-medium leading-relaxed">
            Exam terminated due to repeated integrity violations. The system has automatically locked your session and disabled all submissions.
          </p>
          <div className="bg-black/20 rounded-xl p-4 border border-white/5">
            <p className="text-red-300 text-sm">
              Please contact <strong className="text-white select-all">rd2910@srmist.edu.in</strong> to request an unblock or review.
            </p>
          </div>
        </div>
      </div>
    );
  }

  // ─────────────────────────────────────────────────────────────────────────
  // RENDER: START SCREEN
  // ─────────────────────────────────────────────────────────────────────────
  if (phase === PHASE.START) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-indigo-950 flex items-center justify-center p-6">
        <div className="bg-white/5 backdrop-blur-xl border border-white/10 rounded-3xl p-10 max-w-2xl w-full shadow-2xl">
          <div className="flex items-center justify-center w-20 h-20 bg-indigo-500/20 rounded-2xl mb-8 mx-auto border border-indigo-400/30">
            <Code2 size={40} className="text-indigo-400" />
          </div>
          <h1 className="text-3xl font-bold text-white text-center mb-2">Technical Assessment</h1>
          <p className="text-slate-400 text-center mb-8 text-sm">Application ID: {applicationId}</p>

          <div className="grid grid-cols-3 gap-4 mb-8">
            {[
              { icon: Clock, label: '60 Minutes', sub: 'Timed exam' },
              { icon: BookOpen, label: 'MCQ + Coding', sub: '2 phases' },
              { icon: Terminal, label: '5 Languages', sub: 'Your choice' },
            ].map(({ icon: Icon, label, sub }) => (
              <div key={label} className="bg-white/5 border border-white/10 rounded-2xl p-4 text-center">
                <Icon size={22} className="text-indigo-400 mx-auto mb-2" />
                <p className="text-white font-semibold text-sm">{label}</p>
                <p className="text-slate-500 text-xs mt-0.5">{sub}</p>
              </div>
            ))}
          </div>

          <div className="bg-amber-500/10 border border-amber-400/20 rounded-2xl p-5 mb-8">
            <div className="flex items-start gap-3">
              <AlertTriangle size={18} className="text-amber-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-amber-300 font-semibold text-sm mb-2">Important Rules</p>
                <ul className="text-amber-200/70 text-xs space-y-1.5">
                  <li>• Exam runs in fullscreen — exiting will be flagged</li>
                  <li>• Tab switching and window blur events are tracked</li>
                  <li>• Paste activity is logged and may affect your score</li>
                  <li>• You cannot retake the exam after submission</li>
                </ul>
              </div>
            </div>
          </div>

          <button
            id="start-exam-btn"
            onClick={handleStart}
            disabled={mcqLoading}
            className="w-full py-4 bg-indigo-600 hover:bg-indigo-500 text-white rounded-2xl font-bold text-lg transition-all shadow-lg shadow-indigo-900/40 flex items-center justify-center gap-3 disabled:opacity-60"
          >
            {mcqLoading
              ? <><Loader2 size={22} className="animate-spin" /> Starting…</>
              : <><Play size={22} fill="currentColor" /> Start Assessment</>
            }
          </button>
        </div>
      </div>
    );
  }

  // ─────────────────────────────────────────────────────────────────────────
  // RENDER: DONE SCREEN
  // ─────────────────────────────────────────────────────────────────────────
  if (phase === PHASE.DONE) {
    const mcqPct = finalScore?.mcq?.percentage ?? finalScore?.mcq?.coding?.percentage ?? null;
    const codPct = finalScore?.coding?.score ?? null;
    const overall = mcqPct !== null && codPct !== null
      ? ((mcqPct + codPct) / 2).toFixed(1)
      : mcqPct?.toFixed(1) ?? codPct?.toFixed(1) ?? '—';

    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-indigo-950 flex items-center justify-center p-6">
        <div className="bg-white/5 backdrop-blur-xl border border-white/10 rounded-3xl p-10 max-w-xl w-full shadow-2xl text-center">
          <div className="flex items-center justify-center w-20 h-20 bg-emerald-500/20 rounded-2xl mb-6 mx-auto border border-emerald-400/30">
            <Trophy size={40} className="text-emerald-400" />
          </div>
          <h2 className="text-3xl font-bold text-white mb-2">Exam Submitted!</h2>
          <p className="text-slate-400 mb-8">Your assessment has been recorded and will be reviewed.</p>

          <div className="grid grid-cols-3 gap-4 mb-8">
            {[
              { label: 'MCQ Score', value: mcqPct !== null ? `${mcqPct.toFixed(1)}%` : '—', color: 'text-blue-400' },
              { label: 'Coding Score', value: codPct !== null ? `${codPct.toFixed(1)}%` : '—', color: 'text-purple-400' },
              { label: 'Overall', value: `${overall}%`, color: 'text-emerald-400' },
            ].map(({ label, value, color }) => (
              <div key={label} className="bg-white/5 border border-white/10 rounded-2xl p-4">
                <p className="text-slate-500 text-xs mb-1">{label}</p>
                <p className={`text-2xl font-bold ${color}`}>{value}</p>
              </div>
            ))}
          </div>

          {submitResult && (
            <div className="bg-white/5 border border-white/10 rounded-2xl p-4 mb-6 text-left">
              <p className="text-slate-400 text-xs font-semibold uppercase tracking-wider mb-3">Test Case Results</p>
              <div className="space-y-2 max-h-40 overflow-y-auto">
                {submitResult.test_results?.length > 0
                  ? submitResult.test_results.map((t, i) => (
                    <div key={i} className="flex items-center gap-3 text-sm">
                      {t.passed
                        ? <CheckCircle size={16} className="text-emerald-400 shrink-0" />
                        : <XCircle size={16} className="text-red-400 shrink-0" />
                      }
                      <span className="text-slate-300">Test {t.id}</span>
                      <span className="text-slate-500">{t.status}</span>
                      {t.time && <span className="text-slate-600 ml-auto">{t.time}s</span>}
                    </div>
                  ))
                  : <p className="text-slate-500 text-sm">No test case details available.</p>
                }
              </div>
            </div>
          )}

          <button
            id="return-dashboard-btn"
            onClick={() => navigate('/applicant/dashboard')}
            className="w-full py-3.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl font-semibold transition-all"
          >
            Return to Dashboard
          </button>
        </div>
      </div>
    );
  }

  // ─────────────────────────────────────────────────────────────────────────
  // SHARED HEADER (MCQ + Coding phases)
  // ─────────────────────────────────────────────────────────────────────────
  const Header = () => (
    <header className="h-14 bg-slate-900 border-b border-white/10 px-5 flex items-center justify-between flex-shrink-0 z-20">
      <div className="flex items-center gap-3">
        <Code2 size={20} className="text-indigo-400" />
        <span className="text-white font-bold text-sm">NextGenRecruit Assessment</span>
        <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold border"
          style={phase === PHASE.MCQ
            ? { background: 'rgba(99,102,241,0.15)', color: '#a5b4fc', borderColor: 'rgba(99,102,241,0.3)' }
            : { background: 'rgba(168,85,247,0.15)', color: '#d8b4fe', borderColor: 'rgba(168,85,247,0.3)' }}>
          {phase === PHASE.MCQ ? 'MCQ Phase' : 'Coding Phase'}
        </span>
      </div>

      <div className="flex items-center gap-3">
        <MiniRiskBadge riskLevel={riskLevel} score={currentScore} warnings={warnings} />

        {warnings > 0 && (
          <span className="flex items-center gap-1.5 text-red-400 bg-red-500/10 border border-red-500/20 px-3 py-1 rounded-full text-xs font-semibold animate-pulse">
            <AlertTriangle size={13} /> {warnings} Warning{warnings > 1 ? 's' : ''}
          </span>
        )}

        <div className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-mono font-bold text-sm ${isLowTime ? 'bg-red-500/20 text-red-400 animate-pulse border border-red-500/30' : 'bg-white/5 text-slate-200 border border-white/10'}`}>
          <Clock size={14} />
          {formatTime(timeLeft)}
        </div>
      </div>
    </header>
  );

  // ─────────────────────────────────────────────────────────────────────────
  // RENDER: FULLSCREEN BANNER
  // ─────────────────────────────────────────────────────────────────────────
  const FullscreenBanner = () => {
    if (!fullscreenWarning) return null;
    return (
      <div style={{
        position: 'fixed', top: 0, left: 0, right: 0, background: '#ef4444', color: 'white',
        padding: '12px', textAlign: 'center', zIndex: 9999, fontWeight: 'bold', display: 'flex',
        justifyContent: 'center', alignItems: 'center', gap: '16px'
      }}>
        <AlertTriangle size={20} />
        <span>You must be in fullscreen mode to take this exam.</span>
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
    );
  };

  // ─────────────────────────────────────────────────────────────────────────
  // RENDER: MCQ PHASE
  // ─────────────────────────────────────────────────────────────────────────
  if (phase === PHASE.MCQ) {
    const q = mcqQuestions[mcqIdx];
    const isLast = mcqIdx === mcqQuestions.length - 1;
    const answered = Object.keys(mcqAnswers).length;
    const options = q ? ['A', 'B', 'C', 'D'].map(k => ({ key: k, text: q[`option_${k.toLowerCase()}`] })).filter(o => o.text) : [];

    return (
      <div className="fixed inset-0 bg-slate-950 flex flex-col font-sans">
        <FullscreenBanner />
        {flashRed && <div className="fixed inset-0 pointer-events-none bg-red-600/20 z-[100] animate-pulse transition-opacity duration-300" />}
        <WebcamProctor isExamActive={isActive && !isBlocked} onViolation={handleProctorViolation} />
        <BehaviorAlertBanner riskLevel={riskLevel} warnings={warnings} score={currentScore} />
        <Header />

        {/* Progress bar */}
        <div className="h-0.5 bg-white/5 w-full flex-shrink-0">
          <div className="h-full bg-indigo-500 transition-all duration-300"
            style={{ width: `${((mcqIdx + 1) / mcqQuestions.length) * 100}%` }} />
        </div>

        <main className="flex-1 overflow-y-auto flex flex-col items-center justify-start p-8">
          {!q ? (
            <div className="flex items-center gap-3 text-slate-400 mt-20">
              <Loader2 size={22} className="animate-spin" /> Loading questions…
            </div>
          ) : (
            <div className="max-w-3xl w-full">
              {/* Question header */}
              <div className="flex items-center justify-between mb-6">
                <span className="text-xs font-bold text-slate-500 uppercase tracking-widest">
                  Question {mcqIdx + 1} / {mcqQuestions.length}
                </span>
                <span className="text-xs text-slate-600">{answered} answered</span>
              </div>

              <div className="bg-white/5 border border-white/10 rounded-2xl p-8 mb-6">
                <p className="text-white text-xl font-medium leading-relaxed mb-8">
                  {q.question_text}
                </p>

                <div className="space-y-3">
                  {options.map(({ key, text }) => {
                    const selected = mcqAnswers[q.question_id] === key;
                    return (
                      <button
                        key={key}
                        id={`option-${q.question_id}-${key}`}
                        onClick={() => handleMcqSelect(q.question_id, key)}
                        className={`w-full text-left flex items-center gap-4 p-4 rounded-xl border-2 transition-all ${
                          selected
                            ? 'border-indigo-500 bg-indigo-500/10 text-white'
                            : 'border-white/10 bg-white/3 text-slate-300 hover:border-white/20 hover:bg-white/5'
                        }`}
                      >
                        <span className={`w-8 h-8 rounded-lg border-2 flex items-center justify-center text-sm font-bold shrink-0 transition-all ${
                          selected ? 'border-indigo-400 bg-indigo-500 text-white' : 'border-white/20 text-slate-500'
                        }`}>{key}</span>
                        <span className="text-base">{text}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Navigation */}
              <div className="flex items-center justify-between">
                <button
                  onClick={() => setMcqIdx(i => Math.max(0, i - 1))}
                  disabled={mcqIdx === 0}
                  className="px-6 py-2.5 rounded-xl border border-white/10 text-slate-400 hover:text-white hover:bg-white/5 disabled:opacity-30 transition-all text-sm font-medium"
                >
                  Previous
                </button>

                {isLast ? (
                  <button
                    id="submit-mcq-btn"
                    onClick={handleMcqSubmit}
                    disabled={mcqLoading}
                    className="flex items-center gap-2 px-7 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl font-bold text-sm transition-all disabled:opacity-60"
                  >
                    {mcqLoading
                      ? <><Loader2 size={16} className="animate-spin" /> Submitting MCQ…</>
                      : <><Send size={16} /> Submit & Continue to Coding</>
                    }
                  </button>
                ) : (
                  <button
                    onClick={() => setMcqIdx(i => Math.min(mcqQuestions.length - 1, i + 1))}
                    className="flex items-center gap-2 px-7 py-2.5 bg-white text-slate-900 rounded-xl font-bold text-sm hover:bg-slate-100 transition-all"
                  >
                    Next <ChevronRight size={16} />
                  </button>
                )}
              </div>
            </div>
          )}
        </main>
      </div>
    );
  }

  // ─────────────────────────────────────────────────────────────────────────
  // RENDER: CODING PHASE
  // ─────────────────────────────────────────────────────────────────────────
  if (phase === PHASE.CODING) {
    const allowedLangs = codingQuestion?.allowed_languages || ['python', 'java', 'cpp', 'javascript', 'c'];

    const outputBg = runOutput?.status === 'success' ? 'border-emerald-500/30 bg-emerald-500/5'
      : runOutput?.status === 'compile_error' ? 'border-amber-500/30 bg-amber-500/5'
      : 'border-red-500/30 bg-red-500/5';

    return (
      <div className="fixed inset-0 bg-slate-950 flex flex-col font-sans">
        <FullscreenBanner />
        {flashRed && <div className="fixed inset-0 pointer-events-none bg-red-600/20 z-[100] animate-pulse transition-opacity duration-300" />}
        <WebcamProctor isExamActive={isActive && !isBlocked} onViolation={handleProctorViolation} />
        <BehaviorAlertBanner riskLevel={riskLevel} warnings={warnings} score={currentScore} />
        <Header />

        {codingLoading ? (
          <div className="flex-1 flex items-center justify-center gap-3 text-slate-400">
            <Loader2 size={22} className="animate-spin" /> Loading coding question…
          </div>
        ) : !codingQuestion ? (
          <div className="flex-1 flex items-center justify-center text-slate-500">
            No coding question available.
          </div>
        ) : (
          <div className="flex-1 flex overflow-hidden">

            {/* ── LEFT: Problem Statement ─────────────────────────────── */}
            <div className="w-[42%] min-w-[340px] max-w-[520px] flex flex-col border-r border-white/10 bg-slate-900/50 overflow-hidden flex-shrink-0">
              <div className="flex items-center gap-3 px-5 py-3 border-b border-white/10 flex-shrink-0">
                <BookOpen size={15} className="text-purple-400" />
                <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Problem Statement</span>
              </div>

              <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
                <div>
                  <div className="flex items-center gap-2 mb-2">
                    <h2 className="text-white font-bold text-lg">{codingQuestion.title}</h2>
                    <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                      codingQuestion.difficulty === 'easy' ? 'bg-emerald-500/20 text-emerald-400'
                      : codingQuestion.difficulty === 'hard' ? 'bg-red-500/20 text-red-400'
                      : 'bg-amber-500/20 text-amber-400'
                    }`}>{codingQuestion.difficulty}</span>
                  </div>
                  <p className="text-slate-300 text-sm leading-relaxed whitespace-pre-wrap">
                    {codingQuestion.description}
                  </p>
                </div>

                {codingQuestion.constraints && (
                  <div>
                    <p className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Constraints</p>
                    <pre className="text-slate-400 text-xs font-mono bg-white/5 border border-white/10 p-3 rounded-xl whitespace-pre-wrap">{codingQuestion.constraints}</pre>
                  </div>
                )}

                {codingQuestion.input_format && (
                  <div>
                    <p className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Input Format</p>
                    <p className="text-slate-400 text-sm">{codingQuestion.input_format}</p>
                  </div>
                )}

                {codingQuestion.output_format && (
                  <div>
                    <p className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Output Format</p>
                    <p className="text-slate-400 text-sm">{codingQuestion.output_format}</p>
                  </div>
                )}

                {codingQuestion.sample_input && (
                  <div className="rounded-xl border border-white/10 overflow-hidden">
                    <div className="bg-white/5 px-4 py-2 border-b border-white/10">
                      <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">Sample Input</p>
                    </div>
                    <pre className="p-4 text-sm text-slate-300 font-mono m-0 overflow-x-auto">{codingQuestion.sample_input}</pre>
                  </div>
                )}

                {codingQuestion.sample_output && (
                  <div className="rounded-xl border border-white/10 overflow-hidden">
                    <div className="bg-white/5 px-4 py-2 border-b border-white/10">
                      <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">Sample Output</p>
                    </div>
                    <pre className="p-4 text-sm text-slate-300 font-mono m-0 overflow-x-auto">{codingQuestion.sample_output}</pre>
                  </div>
                )}
              </div>
            </div>

            {/* ── RIGHT: Editor + Console ─────────────────────────────── */}
            <div className="flex-1 flex flex-col overflow-hidden bg-[#1e1e1e]">

              {/* Toolbar */}
              <div className="flex items-center justify-between gap-3 px-4 py-2.5 bg-slate-900 border-b border-white/10 flex-shrink-0">
                <div className="flex items-center gap-2">
                  <Code2 size={14} className="text-slate-500" />
                  <select
                    id="language-selector"
                    value={language}
                    onChange={e => handleLanguageChange(e.target.value)}
                    className="bg-slate-800 text-slate-200 border border-white/10 rounded-lg px-3 py-1.5 text-xs font-medium focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  >
                    {allowedLangs.map(lang => (
                      <option key={lang} value={lang}>{LANGUAGE_LABELS[lang] || lang}</option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    id="run-code-btn"
                    onClick={handleRun}
                    disabled={isRunning || isSubmitting}
                    className="flex items-center gap-1.5 px-4 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold transition-all disabled:opacity-50"
                  >
                    {isRunning ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} fill="currentColor" />}
                    {isRunning ? 'Running…' : 'Run'}
                  </button>

                  <button
                    id="submit-code-btn"
                    onClick={handleCodeSubmit}
                    disabled={isSubmitting || isRunning || !!submitResult}
                    className="flex items-center gap-1.5 px-4 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-bold transition-all disabled:opacity-50"
                  >
                    {isSubmitting ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
                    {isSubmitting ? 'Evaluating…' : submitResult ? 'Submitted ✓' : 'Submit'}
                  </button>
                </div>
              </div>

              {/* Monaco Editor */}
              <div className="flex-1 overflow-hidden" style={{ minHeight: 0 }}>
                <Editor
                  height="100%"
                  language={MONACO_LANG_MAP[language] || 'javascript'}
                  theme="vs-dark"
                  value={code}
                  onChange={handleEditorChange}
                  onMount={handleEditorMount}
                  options={{
                    minimap: { enabled: false },
                    fontSize: 14,
                    lineHeight: 22,
                    padding: { top: 14, bottom: 14 },
                    scrollBeyondLastLine: false,
                    smoothScrolling: true,
                    cursorBlinking: 'smooth',
                    fontFamily: "'Fira Code', 'Menlo', 'Monaco', monospace",
                    fontLigatures: true,
                    tabSize: 4,
                    automaticLayout: true,
                  }}
                />
              </div>

              {/* Console / Output panel */}
              <div className="h-[220px] flex-shrink-0 border-t border-white/10 bg-slate-900 flex flex-col">
                {/* Console toolbar */}
                <div className="flex items-center justify-between gap-2 px-4 py-2 border-b border-white/10 flex-shrink-0">
                  <div className="flex items-center gap-2">
                    <Terminal size={13} className="text-slate-500" />
                    <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Console</span>
                  </div>
                  <button
                    onClick={() => setShowCustomInput(v => !v)}
                    className="text-xs text-slate-500 hover:text-slate-300 transition-colors"
                  >
                    {showCustomInput ? '▼ Hide Input' : '▲ Custom Input'}
                  </button>
                </div>

                {/* Custom input area */}
                {showCustomInput && (
                  <div className="flex-shrink-0 px-3 pb-2 border-b border-white/10">
                    <textarea
                      id="custom-input"
                      rows={2}
                      value={customInput}
                      onChange={e => setCustomInput(e.target.value)}
                      placeholder="Custom stdin input…"
                      className="w-full bg-slate-800 text-slate-300 text-xs font-mono border border-white/10 rounded-lg px-3 py-2 resize-none focus:outline-none focus:ring-1 focus:ring-indigo-500 placeholder-slate-600"
                    />
                  </div>
                )}

                {/* Output content */}
                <div className="flex-1 overflow-y-auto p-3">
                  {/* Submit result */}
                  {submitResult && !runOutput && (
                    <div className={`rounded-xl border p-3 mb-3 ${
                      submitResult.status === 'passed' ? 'border-emerald-500/30 bg-emerald-500/5'
                      : 'border-red-500/30 bg-red-500/5'
                    }`}>
                      <div className="flex items-center gap-2 mb-2">
                        {submitResult.status === 'passed'
                          ? <CheckCircle size={15} className="text-emerald-400" />
                          : <XCircle size={15} className="text-red-400" />
                        }
                        <span className={`text-xs font-bold ${submitResult.status === 'passed' ? 'text-emerald-400' : 'text-red-400'}`}>
                          {submitResult.message}
                        </span>
                      </div>
                      <div className="flex gap-4 text-xs text-slate-500">
                        <span>Passed: <span className="text-slate-300">{submitResult.passed_tests}/{submitResult.total_tests}</span></span>
                        <span>Score: <span className="text-slate-300">{submitResult.score}%</span></span>
                        {submitResult.execution_time && <span>Time: <span className="text-slate-300">{submitResult.execution_time?.toFixed(3)}s</span></span>}
                      </div>

                      <button
                        id="finish-exam-btn"
                        onClick={handleFinishAfterCoding}
                        className="mt-3 flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-bold transition-all"
                      >
                        Finish Exam <ArrowRight size={13} />
                      </button>
                    </div>
                  )}

                  {/* Run output */}
                  {runOutput && (
                    <div className={`rounded-xl border p-3 ${outputBg}`}>
                      <div className="flex items-center gap-2 mb-2">
                        <span className={`text-xs font-bold ${
                          runOutput.status === 'success' ? 'text-emerald-400'
                          : runOutput.status === 'compile_error' ? 'text-amber-400'
                          : 'text-red-400'
                        }`}>{runOutput.status_description || runOutput.status}</span>
                        {runOutput.execution_time != null && (
                          <span className="text-slate-600 text-xs ml-auto">{runOutput.execution_time?.toFixed(3)}s</span>
                        )}
                      </div>

                      {runOutput.stdout && (
                        <div className="mb-2">
                          <p className="text-xs text-slate-600 mb-1">stdout</p>
                          <pre className="text-emerald-300 text-xs font-mono whitespace-pre-wrap">{runOutput.stdout}</pre>
                        </div>
                      )}
                      {runOutput.stderr && (
                        <div className="mb-2">
                          <p className="text-xs text-slate-600 mb-1">stderr</p>
                          <pre className="text-red-400 text-xs font-mono whitespace-pre-wrap">{runOutput.stderr}</pre>
                        </div>
                      )}
                      {runOutput.compile_output && (
                        <div>
                          <p className="text-xs text-slate-600 mb-1">Compiler Output</p>
                          <pre className="text-amber-400 text-xs font-mono whitespace-pre-wrap">{runOutput.compile_output}</pre>
                        </div>
                      )}
                      {!runOutput.stdout && !runOutput.stderr && !runOutput.compile_output && (
                        <p className="text-slate-600 text-xs">(No output)</p>
                      )}
                    </div>
                  )}

                  {!runOutput && !submitResult && (
                    <p className="text-slate-700 text-xs font-mono">
                      Press <kbd className="text-slate-500 bg-slate-800 px-1.5 py-0.5 rounded text-xs">Run ▶</kbd> to execute your code…
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return null;
};

export default IntegratedExamPage;
