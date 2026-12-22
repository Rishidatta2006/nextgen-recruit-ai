import React, { useEffect, useState } from 'react';
import { useLocation, useParams, useNavigate } from 'react-router-dom';
import { codingService } from '../../services/codingService';

const CodingResult = () => {
  const { id } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const [result, setResult] = useState(location.state?.result || null);
  const [loading, setLoading] = useState(!result);

  useEffect(() => {
    if (!result) {
      codingService.getSubmission(id)
        .then(res => {
          setResult(res);
          setLoading(false);
        })
        .catch(err => {
          console.error(err);
          setLoading(false);
          alert('Failed to load result');
        });
    }
  }, [id, result]);

  if (loading) return <div className="p-8 text-center text-lg">Evaluating results...</div>;
  if (!result) return <div className="p-8 text-center text-red-500 text-lg">Result not found.</div>;

  const isPassed = result.status === 'passed';

  return (
    <div className="max-w-4xl mx-auto p-8 font-sans">
      <div className={`rounded-xl shadow-lg border p-8 bg-card text-card-foreground ${isPassed ? 'border-green-500/50 shadow-green-500/10' : 'border-red-500/50 shadow-red-500/10'}`}>
        <div className="text-center mb-8">
          <h1 className="text-3xl font-extrabold mb-2">
            {isPassed ? '🎉 All Test Cases Passed!' : '⚠️ Some Test Cases Failed'}
          </h1>
          <p className="text-muted-foreground">
            Coding Assessment Completed
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8 text-center">
          <div className="bg-muted p-6 rounded-lg">
            <h3 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground mb-1">Final Score</h3>
            <p className={`text-4xl font-bold ${isPassed ? 'text-green-500' : 'text-primary'}`}>
              {result.score.toFixed(1)}%
            </p>
          </div>
          <div className="bg-muted p-6 rounded-lg">
            <h3 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground mb-1">Execution Time</h3>
            <p className="text-2xl font-semibold mt-2">{result.execution_time ? `${result.execution_time}s` : 'N/A'}</p>
          </div>
          <div className="bg-muted p-6 rounded-lg">
            <h3 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground mb-1">Language</h3>
            <p className="text-2xl font-semibold mt-2 capitalize">{result.language}</p>
          </div>
        </div>
        
        <div className="mb-6">
          <h2 className="text-xl font-bold mb-4 border-b pb-2">Behavioral Context</h2>
          <p className="text-sm text-foreground/80 bg-orange-500/10 p-4 rounded-lg font-medium border border-orange-500/20">
            Note: Your final score includes automated deductions based on typing behavior, window focus, and pasting anomalies according to the platform's anti-cheat engine.
          </p>
        </div>

        <div>
          <h2 className="text-xl font-bold mb-4 border-b pb-2">Test Case Details</h2>
          {result.test_results && result.test_results.length > 0 ? (
            <div className="space-y-3">
              {result.test_results.map((tc, idx) => (
                <div key={idx} className={`flex items-center justify-between p-4 rounded-lg border font-mono text-sm ${tc.passed ? 'bg-green-500/10 border-green-500/20' : 'bg-red-500/10 border-red-500/20'}`}>
                  <div className="flex items-center gap-3">
                    <span className={`w-3 h-3 rounded-full ${tc.passed ? 'bg-green-500' : 'bg-red-500'}`}></span>
                    <span>Test Case {idx + 1}</span>
                  </div>
                  <div className="flex gap-4 items-center">
                    <span className="text-xs text-muted-foreground">{tc.time}s</span>
                    <span className={`font-semibold ${tc.passed ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
                      {tc.passed ? 'Accepted' : (tc.status || 'Failed')}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">No hidden test case data available.</p>
          )}
        </div>

        <div className="mt-10 text-center">
          <button 
            onClick={() => navigate('/applicant/dashboard')}
            className="bg-primary hover:bg-primary/90 text-primary-foreground focus:ring-4 focus:ring-primary/20 font-semibold rounded-lg text-sm px-8 py-3 w-full sm:w-auto shadow"
          >
            Return to Dashboard
          </button>
        </div>
      </div>
    </div>
  );
};

export default CodingResult;
