import React, { useState, useEffect, useContext, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import Editor from '@monaco-editor/react';
import { AuthContext } from '../../context/AuthContext';
import { codingService } from '../../services/codingService';
import { useBehavioralTracker } from '../../hooks/useBehavioralTracker';
import BehaviorAlertBanner, { MiniRiskBadge } from '../../components/BehaviorAlertBanner';

const CodingExamInterface = () => {
  const { user } = useContext(AuthContext);
  const navigate  = useNavigate();

  const [question, setQuestion]       = useState(null);
  const [language, setLanguage]       = useState('javascript');
  const [code, setCode]               = useState('// Write your solution here\n');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [timeLeft, setTimeLeft]       = useState(3600);
  const [isExamActive, setIsExamActive] = useState(true);

  // ── Behavioral tracking ─────────────────────────────────────────────────────
  const examId = question?.exam_session_id || user?.id || 0;
  const {
    warnings,
    logEvent,
    onCodeChange,
    currentScore,
    riskLevel,
  } = useBehavioralTracker(examId, isExamActive);

  // ── Question fetch ───────────────────────────────────────────────────────────
  useEffect(() => {
    const fetchQuestion = async () => {
      try {
        const q = await codingService.fetchAssignedQuestion();
        setQuestion(q);
        if (q.language && !q.language.includes('all')) {
          const langs = q.language.split(',').map(l => l.trim().toLowerCase());
          if (langs.length > 0) setLanguage(langs[0]);
        }
        if (q.time_limit) setTimeLeft(q.time_limit * 60);
      } catch (err) {
        console.error('Failed to load coding question', err);
      }
    };
    fetchQuestion();
  }, []);

  // ── Timer ────────────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!isExamActive) return;
    if (timeLeft <= 0) { handleSubmit(); return; }
    const timer = setInterval(() => setTimeLeft(t => t - 1), 1000);
    return () => clearInterval(timer);
  }, [timeLeft, isExamActive]);

  // ── Handlers ─────────────────────────────────────────────────────────────────
  const handleEditorChange = (val) => {
    setCode(val);
    onCodeChange(val); // detect large inserts via Monaco delta
  };

  const handleEditorMount = (editor) => {
    // Supplement DOM paste detection for Monaco's sandboxed environment
    editor.onDidPaste(() => {
      logEvent('paste', { source: 'monaco', char_count: code?.length || 0 });
    });
  };

  const handleSubmit = async () => {
    if (!question) return;
    setIsExamActive(false);
    setIsSubmitting(true);
    try {
      const res = await codingService.submitCode({
        question_id: question.id,
        code,
        language,
      });
      navigate(`/applicant/coding-exam/result/${res.id}`, { state: { result: res } });
    } catch (err) {
      console.error(err);
      alert('Error submitting code.');
      setIsSubmitting(false);
      setIsExamActive(true);
    }
  };

  const formatTime = (seconds) => {
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  if (!question) {
    return (
      <div className="flex items-center justify-center h-screen bg-[#0d1117] text-white gap-3">
        <div className="w-6 h-6 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin" />
        <span className="text-slate-400 text-sm">Loading your assessment…</span>
      </div>
    );
  }

  const isLowTime = timeLeft < 300;

  return (
    <div className="flex flex-col h-screen bg-background text-foreground">
      {/* Floating behavioral alert banner */}
      <BehaviorAlertBanner riskLevel={riskLevel} warnings={warnings} score={currentScore} />

      {/* ── Header ──────────────────────────────────────────────────────────── */}
      <header className="flex justify-between items-center px-5 py-3 border-b border-border bg-card shadow-sm z-10 flex-shrink-0">
        <div>
          <h1 className="text-lg font-bold leading-tight">{question.title}</h1>
          <span className="text-xs bg-primary/10 text-primary px-2 py-0.5 rounded font-semibold mt-0.5 inline-block uppercase tracking-wide">
            {question.difficulty}
          </span>
        </div>

        <div className="flex items-center gap-4">
          {/* Live risk badge */}
          <MiniRiskBadge riskLevel={riskLevel} score={currentScore} warnings={warnings} />

          {/* Timer */}
          <div className={`text-lg font-mono font-bold px-4 py-2 rounded-lg shadow-inner tabular-nums ${isLowTime ? 'bg-red-500/10 text-red-400 animate-pulse' : 'bg-muted text-foreground'}`}>
            {formatTime(timeLeft)}
          </div>

          {/* Submit button */}
          <button
            onClick={handleSubmit}
            disabled={isSubmitting}
            className="bg-primary hover:bg-primary/90 text-primary-foreground px-6 py-2 rounded-lg shadow font-semibold text-sm transition-all disabled:opacity-60"
          >
            {isSubmitting ? 'Evaluating…' : 'Submit Code'}
          </button>
        </div>
      </header>

      {/* ── Split layout ─────────────────────────────────────────────────────── */}
      <div className="flex flex-1 overflow-hidden">
        {/* Left: Problem statement */}
        <div className="w-[38%] min-w-[320px] max-w-[480px] p-6 overflow-y-auto border-r border-border bg-card/50 flex-shrink-0">
          <h2 className="text-base font-bold mb-4 border-b pb-3 border-border">Problem Description</h2>
          <div className="text-sm text-muted-foreground leading-relaxed whitespace-pre-wrap">
            {question.description}
          </div>

          {question.input_format && (
            <div className="mt-6">
              <h3 className="text-xs font-bold uppercase tracking-widest text-foreground mb-2">Input Format</h3>
              <div className="bg-muted/50 p-3 rounded-lg text-sm">{question.input_format}</div>
            </div>
          )}

          {question.output_format && (
            <div className="mt-4">
              <h3 className="text-xs font-bold uppercase tracking-widest text-foreground mb-2">Output Format</h3>
              <div className="bg-muted/50 p-3 rounded-lg text-sm">{question.output_format}</div>
            </div>
          )}

          {question.constraints && (
            <div className="mt-4">
              <h3 className="text-xs font-bold uppercase tracking-widest text-foreground mb-2">Constraints</h3>
              <div className="bg-muted/50 p-3 rounded-lg text-sm font-mono whitespace-pre-wrap">{question.constraints}</div>
            </div>
          )}

          {question.sample_input && (
            <div className="mt-6 border border-border rounded-lg overflow-hidden">
              <div className="bg-muted px-4 py-2 text-xs font-bold uppercase tracking-wider border-b border-border">Sample Input</div>
              <pre className="p-4 text-sm m-0 overflow-x-auto bg-background">{question.sample_input}</pre>
            </div>
          )}

          {question.sample_output && (
            <div className="mt-3 border border-border rounded-lg overflow-hidden">
              <div className="bg-muted px-4 py-2 text-xs font-bold uppercase tracking-wider border-b border-border">Sample Output</div>
              <pre className="p-4 text-sm m-0 overflow-x-auto bg-background">{question.sample_output}</pre>
            </div>
          )}
        </div>

        {/* Right: Monaco editor */}
        <div className="flex-1 flex flex-col bg-[#1e1e1e]">
          <div className="flex items-center gap-3 px-4 py-2.5 bg-card border-b border-border text-sm flex-shrink-0">
            <span className="text-xs font-medium text-muted-foreground">Language:</span>
            <select
              value={language}
              onChange={e => setLanguage(e.target.value)}
              className="bg-background text-foreground border border-input rounded px-3 py-1 text-sm focus:ring-1 focus:ring-primary outline-none"
            >
              <option value="python">Python 3</option>
              <option value="java">Java</option>
              <option value="cpp">C++</option>
              <option value="javascript">JavaScript (Node)</option>
              <option value="c">C</option>
            </select>
          </div>

          <div className="flex-1">
            <Editor
              height="100%"
              language={
                language.includes('python') ? 'python'
                : language.includes('java') ? 'java'
                : language.includes('cpp')  ? 'cpp'
                : 'javascript'
              }
              theme="vs-dark"
              value={code}
              onChange={handleEditorChange}
              onMount={handleEditorMount}
              options={{
                minimap: { enabled: false },
                fontSize: 14,
                lineHeight: 22,
                padding: { top: 16 },
                scrollBeyondLastLine: false,
                smoothScrolling: true,
                cursorBlinking: 'smooth',
                fontFamily: "'Fira Code', 'Menlo', 'Monaco', monospace",
                fontLigatures: true,
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
};

export default CodingExamInterface;
