import React, { useState, useEffect } from 'react';
import { codingService } from '../../services/codingService';

const CodingQuestionManager = () => {
  const [questions, setQuestions] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [formData, setFormData] = useState({
    title: '',
    description: '',
    difficulty: 'medium',
    language: 'python,java,cpp,javascript',
    input_format: '',
    output_format: '',
    constraints: '',
    sample_input: '',
    sample_output: '',
    time_limit: 1.0,
    hidden_test_cases: []
  });

  const loadQuestions = async () => {
    try {
      setIsLoading(true);
      const res = await codingService.getQuestions();
      setQuestions(res);
    } catch (err) {
      console.error(err);
      alert('Failed to load coding questions');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadQuestions();
  }, []);

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const handleAddTestCase = () => {
    setFormData(prev => ({
      ...prev,
      hidden_test_cases: [...prev.hidden_test_cases, { input: '', expected_output: '' }]
    }));
  };

  const handleTestCaseChange = (index, field, value) => {
    const updatedTestCases = [...formData.hidden_test_cases];
    updatedTestCases[index][field] = value;
    setFormData(prev => ({ ...prev, hidden_test_cases: updatedTestCases }));
  };

  const removeTestCase = (index) => {
    setFormData(prev => ({
      ...prev,
      hidden_test_cases: prev.hidden_test_cases.filter((_, i) => i !== index)
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      await codingService.createQuestion(formData);
      setShowModal(false);
      setFormData({
        title: '', description: '', difficulty: 'medium',
        language: 'python,java,cpp,javascript', input_format: '', output_format: '',
        constraints: '', sample_input: '', sample_output: '', time_limit: 1.0, hidden_test_cases: []
      });
      loadQuestions();
    } catch (err) {
      console.error(err);
      alert('Failed to save question');
    }
  };

  const handleDelete = async (id) => {
    if (window.confirm("Delete this coding question?")) {
      try {
        await codingService.deleteQuestion(id);
        loadQuestions();
      } catch (err) {
        console.error(err);
        alert('Failed to delete question');
      }
    }
  };

  return (
    <div className="p-6">
      <div className="flex justify-between items-center mb-6">
        <h1 className="text-2xl font-bold">Coding Question Management</h1>
        <button
          onClick={() => setShowModal(true)}
          className="bg-primary hover:bg-primary/90 text-white px-4 py-2 rounded shadow transition-colors font-medium"
        >
          + Add Question
        </button>
      </div>

      {isLoading ? (
        <p>Loading questions...</p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {questions.map(q => (
            <div key={q.id} className="bg-card p-4 rounded-lg shadow border border-border">
              <h3 className="text-lg font-semibold">{q.title}</h3>
              <p className="text-sm text-foreground/70 line-clamp-2 mt-1">{q.description}</p>
              <div className="flex items-center gap-2 mt-4 text-xs">
                <span className="bg-primary/10 text-primary px-2 py-1 rounded">
                  {q.difficulty}
                </span>
                <span className="bg-secondary text-secondary-foreground px-2 py-1 rounded">
                  {q.time_limit}s
                </span>
              </div>
              <div className="mt-4 flex gap-2">
                <button
                  onClick={() => handleDelete(q.id)}
                  className="text-red-500 hover:text-red-700 font-medium text-sm transition-colors"
                >
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {showModal && (
        <div className="fixed inset-0 bg-background/80 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="bg-card w-full max-w-3xl max-h-[90vh] overflow-y-auto p-6 rounded-xl shadow-lg border border-border">
            <h2 className="text-xl font-bold mb-4 border-b border-border pb-2">Create New Coding Question</h2>
            
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium mb-1">Title</label>
                  <input type="text" name="title" value={formData.title} onChange={handleInputChange} required className="w-full bg-background border border-input rounded p-2 focus:ring-1 focus:ring-primary" />
                </div>
                <div>
                  <label className="block text-sm font-medium mb-1">Difficulty</label>
                  <select name="difficulty" value={formData.difficulty} onChange={handleInputChange} className="w-full bg-background border border-input rounded p-2 focus:ring-1 focus:ring-primary">
                    <option value="easy">Easy</option>
                    <option value="medium">Medium</option>
                    <option value="hard">Hard</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium mb-1">Description</label>
                <textarea name="description" value={formData.description} onChange={handleInputChange} required rows="4" className="w-full bg-background border border-input rounded p-2 focus:ring-1 focus:ring-primary"></textarea>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium mb-1">Input Format (Optional)</label>
                  <textarea name="input_format" value={formData.input_format} onChange={handleInputChange} rows="2" className="w-full bg-background border border-input rounded p-2 focus:ring-1 focus:ring-primary"></textarea>
                </div>
                <div>
                  <label className="block text-sm font-medium mb-1">Output Format (Optional)</label>
                  <textarea name="output_format" value={formData.output_format} onChange={handleInputChange} rows="2" className="w-full bg-background border border-input rounded p-2 focus:ring-1 focus:ring-primary"></textarea>
                </div>
              </div>
              
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium mb-1">Constraints</label>
                  <textarea name="constraints" value={formData.constraints} onChange={handleInputChange} rows="2" className="w-full bg-background border border-input rounded p-2 focus:ring-1 focus:ring-primary"></textarea>
                </div>
                <div>
                  <label className="block text-sm font-medium mb-1">Time Limit (Secs)</label>
                  <input type="number" step="0.1" name="time_limit" value={formData.time_limit} onChange={handleInputChange} className="w-full bg-background border border-input rounded p-2 focus:ring-1 focus:ring-primary" />
                </div>
              </div>
              
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium mb-1">Sample Input</label>
                  <textarea name="sample_input" value={formData.sample_input} onChange={handleInputChange} rows="3" className="w-full font-mono text-sm bg-background border border-input rounded p-2 focus:ring-1 focus:ring-primary"></textarea>
                </div>
                <div>
                  <label className="block text-sm font-medium mb-1">Sample Output</label>
                  <textarea name="sample_output" value={formData.sample_output} onChange={handleInputChange} rows="3" className="w-full font-mono text-sm bg-background border border-input rounded p-2 focus:ring-1 focus:ring-primary"></textarea>
                </div>
              </div>

              <div className="border border-border p-4 rounded-lg bg-surface mt-4">
                <div className="flex justify-between items-center mb-2">
                  <h3 className="font-semibold text-sm">Hidden Test Cases (Will be evaluated sequentially via Judge0)</h3>
                  <button type="button" onClick={handleAddTestCase} className="text-primary text-sm hover:underline font-medium">+ Add Case</button>
                </div>
                
                {formData.hidden_test_cases.length === 0 ? (
                  <p className="text-xs text-muted-foreground italic">No test cases added yet.</p>
                ) : (
                  formData.hidden_test_cases.map((tc, idx) => (
                    <div key={idx} className="flex gap-2 mb-2 items-start">
                      <div className="flex-1">
                        <textarea placeholder={`Input ${idx+1}`} value={tc.input} onChange={e => handleTestCaseChange(idx, 'input', e.target.value)} className="w-full font-mono text-xs bg-background border border-input rounded p-2 focus:ring-1 focus:ring-primary" rows="2" />
                      </div>
                      <div className="flex-1">
                        <textarea placeholder={`Expected Output ${idx+1}`} value={tc.expected_output} onChange={e => handleTestCaseChange(idx, 'expected_output', e.target.value)} className="w-full font-mono text-xs bg-background border border-input rounded p-2 focus:ring-1 focus:ring-primary" rows="2" />
                      </div>
                      <button type="button" onClick={() => removeTestCase(idx)} className="text-red-500 hover:text-red-700 bg-red-500/10 p-2 rounded shrink-0">
                        X
                      </button>
                    </div>
                  ))
                )}
              </div>

              <div className="flex justify-end gap-2 mt-6 border-t border-border pt-4">
                <button type="button" onClick={() => setShowModal(false)} className="px-4 py-2 border border-input rounded hover:bg-muted font-medium transition-colors">Cancel</button>
                <button type="submit" className="bg-primary hover:bg-primary/90 text-primary-foreground px-6 py-2 rounded shadow transition-colors font-medium">Create Question</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default CodingQuestionManager;
