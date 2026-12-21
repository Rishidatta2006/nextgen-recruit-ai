import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, Clock, PlaySquare, CheckCircle } from 'lucide-react';

const ExamPage = () => {
  const [examStarted, setExamStarted] = useState(false);
  const [timeLeft, setTimeLeft] = useState(3600); // 1 hour
  const [currentQuestion, setCurrentQuestion] = useState(1);
  const [examFinished, setExamFinished] = useState(false);
  const [score, setScore] = useState(0);
  const [warnings, setWarnings] = useState(0);

  const navigate = useNavigate();

  // Proctoring simulation
  useEffect(() => {
    if (!examStarted || examFinished) return;

    const handleVisibilityChange = () => {
      if (document.hidden) {
        setWarnings(w => w + 1);
        alert('Warning: Tab switching detected. Your exam will be terminated if this continues.');
      }
    };

    const handleContextMenu = (e) => e.preventDefault();
    const handleKeyDown = (e) => {
      if (e.key === 'F12' || (e.ctrlKey && e.shiftKey && e.key === 'I')) {
        e.preventDefault();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    document.addEventListener('contextmenu', handleContextMenu);
    document.addEventListener('keydown', handleKeyDown);

    const timer = setInterval(() => {
      setTimeLeft(t => {
        if (t <= 1) {
          clearInterval(timer);
          finishExam();
          return 0;
        }
        return t - 1;
      });
    }, 1000);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      document.removeEventListener('contextmenu', handleContextMenu);
      document.removeEventListener('keydown', handleKeyDown);
      clearInterval(timer);
    };
  }, [examStarted, examFinished]);

  const requestFullScreen = () => {
    const elem = document.documentElement;
    if (elem.requestFullscreen) {
      elem.requestFullscreen().catch(err => console.log(err));
    }
  };

  const startExam = () => {
    requestFullScreen();
    setExamStarted(true);
  };

  const finishExam = () => {
    setExamFinished(true);
    setScore(Math.floor(Math.random() * 30) + 70); // random mock score 70-100
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(err => console.log(err));
    }
  };

  const formatTime = (seconds) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  if (examFinished) {
    return (
      <div className="min-h-[80vh] flex items-center justify-center">
        <div className="bg-white p-8 rounded-2xl shadow-sm border border-gray-200 text-center max-w-md w-full">
          <div className="mx-auto w-16 h-16 bg-green-100 text-green-600 rounded-full flex items-center justify-center mb-6">
            <CheckCircle size={32} />
          </div>
          <h2 className="text-2xl font-bold text-text mb-2">Exam Submitted</h2>
          <p className="text-muted mb-6">Your responses have been recorded successfully.</p>
          
          <div className="bg-gray-50 border border-gray-200 p-6 rounded-xl mb-8">
            <p className="text-sm text-muted font-medium uppercase tracking-wider mb-1">Your Score</p>
            <p className="text-4xl font-bold text-primary">{score}%</p>
          </div>
          
          <button 
            onClick={() => navigate('/applicant/dashboard')}
            className="w-full py-3 bg-primary hover:bg-blue-700 text-white font-medium rounded-xl transition-colors shadow-sm"
          >
            Return to Dashboard
          </button>
        </div>
      </div>
    );
  }

  if (!examStarted) {
    return (
      <div className="max-w-2xl mx-auto space-y-6">
        <div className="bg-white p-8 rounded-2xl shadow-sm border border-gray-200 text-center">
          <div className="mx-auto w-16 h-16 bg-blue-50 text-blue-600 rounded-2xl flex items-center justify-center mb-6 shadow-sm border border-blue-100">
            <PlaySquare size={32} />
          </div>
          <h2 className="text-2xl font-bold text-text mb-3">Backend Engineering Assessment</h2>
          <p className="text-muted mb-8 max-w-lg mx-auto">This exam contains 40 multiple-choice questions. You have 60 minutes to complete it. The exam is proctored; ensure your webcam is enabled and do not switch tabs.</p>
          
          <div className="bg-yellow-50 border border-yellow-200 p-4 rounded-xl text-left mb-8 flex items-start gap-4 mx-auto max-w-lg">
            <AlertTriangle className="text-yellow-600 shrink-0 mt-0.5" />
            <div className="text-sm text-yellow-800 space-y-1">
              <p className="font-semibold">Important Rules:</p>
              <ul className="list-disc pl-4 space-y-1">
                <li>Exam will start in Fullscreen mode.</li>
                <li>Tab switching will result in automatic termination.</li>
                <li>Right-click and keyboard shortcuts are disabled.</li>
              </ul>
            </div>
          </div>

          <button 
            onClick={startExam}
            className="w-full max-w-xs py-3 bg-primary hover:bg-blue-700 text-white font-medium rounded-xl transition-colors shadow-sm text-lg block mx-auto"
          >
            Start Exam
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 bg-gray-50 z-50 flex flex-col">
      <header className="bg-white border-b border-gray-200 h-16 flex items-center justify-between px-6 shadow-sm shrink-0">
        <div className="flex items-center gap-4">
          <span className="font-bold text-lg text-text">Backend Assessment</span>
          {warnings > 0 && (
            <span className="bg-red-100 text-red-700 px-3 py-1 rounded-full text-xs font-bold border border-red-200 flex items-center gap-1">
              <AlertTriangle size={14} /> {warnings} Warnings
            </span>
          )}
        </div>
        
        <div className="flex items-center gap-3 bg-gray-100 px-4 py-1.5 rounded-lg border border-gray-200">
          <Clock size={18} className="text-primary" />
          <span className="font-mono font-bold text-lg tracking-wider text-text">{formatTime(timeLeft)}</span>
        </div>
      </header>

      <div className="flex-1 flex overflow-hidden">
        {/* Left Section - Question */}
        <div className="flex-1 p-8 overflow-y-auto w-full md:w-auto">
          <div className="max-w-3xl mx-auto">
            <div className="flex items-center justify-between mb-8">
              <span className="text-sm font-bold text-muted uppercase tracking-wider">Question {currentQuestion} of 40</span>
              <span className="bg-blue-50 text-blue-700 text-xs font-bold px-3 py-1 rounded-lg border border-blue-100">Multiple Choice</span>
            </div>
            
            <h2 className="text-2xl font-semibold text-text mb-8 leading-snug">
              Which of the following data structures is typically used to implement a cache with LRU (Least Recently Used) eviction policy?
            </h2>
            
            <div className="space-y-4">
              {['Queue and Array', 'Hash Map and Doubly Linked List', 'Binary Search Tree', 'Stack and Hash Table'].map((opt, i) => (
                <label key={i} className="flex items-center p-5 border-2 border-gray-200 rounded-xl cursor-pointer hover:border-primary/50 hover:bg-blue-50/30 transition-all group">
                  <input type="radio" name="q1" className="w-5 h-5 text-primary border-gray-300 focus:ring-primary" />
                  <span className="ml-4 text-text font-medium text-lg leading-tight">{opt}</span>
                </label>
              ))}
            </div>

            <div className="mt-12 flex justify-between items-center border-t border-gray-200 pt-8">
              <button 
                onClick={() => setCurrentQuestion(Math.max(1, currentQuestion - 1))}
                className="px-6 py-2.5 bg-white border border-gray-300 text-text font-medium rounded-lg hover:bg-gray-50 transition-colors shadow-sm disabled:opacity-50"
                disabled={currentQuestion === 1}
              >
                Previous
              </button>
              <button 
                onClick={() => setCurrentQuestion(Math.min(40, currentQuestion + 1))}
                className="px-6 py-2.5 bg-primary hover:bg-blue-700 text-white font-medium rounded-lg transition-colors shadow-sm"
              >
                Next
              </button>
            </div>
          </div>
        </div>

        {/* Right Section - Sidebar navigation & Proctoring view */}
        <div className="w-80 bg-white border-l border-gray-200 flex flex-col hidden md:flex shrink-0">
          <div className="p-4 border-b border-gray-100 bg-gray-50">
            <div className="aspect-video bg-gray-900 rounded-xl overflow-hidden relative shadow-inner border border-gray-800">
              {/* Mock webcam view */}
              <div className="absolute inset-0 flex items-center justify-center text-gray-600">
                Webcam active
              </div>
              <div className="absolute top-2 left-2 flex items-center gap-1.5">
                <span className="w-2 h-2 bg-red-500 rounded-full animate-pulse"></span>
                <span className="text-white/80 text-xs font-medium bg-black/50 px-1.5 rounded">REC</span>
              </div>
            </div>
          </div>

          <div className="p-4 flex-1 overflow-y-auto">
            <h3 className="text-sm font-semibold text-text mb-4">Question Navigator</h3>
            <div className="grid grid-cols-5 gap-2">
              {Array.from({ length: 40 }).map((_, i) => (
                <button
                  key={i}
                  onClick={() => setCurrentQuestion(i + 1)}
                  className={`aspect-square w-full rounded-lg text-sm font-medium flex items-center justify-center border transition-all ${
                    currentQuestion === i + 1 
                      ? 'bg-primary text-white border-primary shadow-sm' 
                      : i < 5 
                        ? 'bg-blue-50 text-blue-700 border-blue-200' 
                        : 'bg-white text-gray-500 border-gray-200 hover:border-gray-300 hover:bg-gray-50'
                  }`}
                >
                  {i + 1}
                </button>
              ))}
            </div>
          </div>

          <div className="p-4 border-t border-gray-200 bg-gray-50">
            <div className="flex items-center justify-between mb-2 text-sm">
              <span className="font-medium text-text">Progress</span>
              <span className="text-muted">5/40 Answered</span>
            </div>
            <div className="w-full bg-gray-200 rounded-full h-2 mb-6">
              <div className="bg-primary h-2 rounded-full" style={{ width: '12.5%' }}></div>
            </div>
            
            <button 
              onClick={finishExam}
              className="w-full py-2.5 bg-red-50 text-red-600 border border-red-200 hover:bg-red-100 font-bold rounded-lg transition-colors"
            >
              Submit Exam
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ExamPage;
