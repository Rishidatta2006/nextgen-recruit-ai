import React, { useEffect, useState } from 'react';
import api from '../../services/api';
import { Check, Plus, X } from 'lucide-react';
import Modal from '../../components/Modal';

const QuestionBank = () => {
  const [questions, setQuestions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [addModal, setAddModal] = useState(false);
  const [toast, setToast] = useState(null);
  const [form, setForm] = useState({
    question_text: '', skill_tag: '', topic: '',
    difficulty_level: 'easy', question_type: 'MCQ',
    option_a: '', option_b: '', option_c: '', option_d: '', correct_answer: 'A'
  });

  const showToast = (msg, type = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3000);
  };

  useEffect(() => {
    api.get('/admin/questions')
      .then(res => setQuestions(Array.isArray(res.data) ? res.data : []))
      .catch(console.error)
      .finally(() => setLoading(false));
  }, []);

  const handleAdd = async (e) => {
    e.preventDefault();
    try {
      const res = await api.post('/admin/questions', form);
      setQuestions(prev => [...prev, res.data]);
      setAddModal(false);
      setForm({ question_text: '', skill_tag: '', topic: '', difficulty_level: 'easy', question_type: 'MCQ', option_a: '', option_b: '', option_c: '', option_d: '', correct_answer: 'A' });
      showToast('Question added');
    } catch (err) { showToast('Failed', 'error'); }
  };

  const handleApprove = async (id) => {
    try {
      const res = await api.put(`/admin/questions/${id}/approve`);
      setQuestions(prev => prev.map(q => q.question_id === id ? res.data : q));
      showToast('Question approved');
    } catch (err) { showToast('Failed', 'error'); }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Delete this question?')) return;
    try {
      await api.delete(`/admin/questions/${id}`);
      setQuestions(prev => prev.filter(q => q.question_id !== id));
      showToast('Question deleted');
    } catch (err) { showToast('Failed', 'error'); }
  };

  const diffColor = { easy: 'badge-success', medium: 'badge-warning', hard: 'badge-danger' };

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="page-title">Question Bank</h1>
          <p className="page-subtitle">Manage exam questions used in applicant assessments.</p>
        </div>
        <button onClick={() => setAddModal(true)} className="btn-primary">
          <Plus size={18} /> Add Question
        </button>
      </div>

      {toast && (
        <div className={`p-4 rounded-xl border font-medium text-sm ${
          toast.type === 'success' ? 'bg-[#4ade8015] text-[#4ade80] border-[#4ade8030]' : 'bg-[#f8717115] text-[#f87171] border-[#f8717130]'
        }`}>{toast.msg}</div>
      )}

      {loading ? (
        <div className="flex items-center justify-center h-40">
          <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin" />
        </div>
      ) : (
        <div className="card-dark hover-3d overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-black/20 border-b border-default text-muted text-xs uppercase tracking-wide">
                <th className="text-left px-6 py-3 font-semibold">Question</th>
                <th className="text-left px-6 py-3 font-semibold">Skill</th>
                <th className="text-left px-6 py-3 font-semibold">Difficulty</th>
                <th className="text-left px-6 py-3 font-semibold">Status</th>
                <th className="text-right px-6 py-3 font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {questions.length === 0 && (
                <tr><td colSpan="5" className="text-center py-12 text-muted">No questions yet. Add some!</td></tr>
              )}
              {questions.map(q => (
                <tr key={q.question_id} className="hover:bg-white/5 transition-[background-color]">
                  <td className="px-6 py-4 max-w-[320px]">
                    <p className="font-semibold text-text leading-snug line-clamp-2">{q.question_text}</p>
                  </td>
                  <td className="px-6 py-4 text-muted">{q.skill_tag}</td>
                  <td className="px-6 py-4">
                    <span className={diffColor[q.difficulty_level] || 'badge-neutral'}>
                      {q.difficulty_level}
                    </span>
                  </td>
                  <td className="px-6 py-4">
                    <span className={q.validation_status === 'approved' ? 'badge-success' : 'badge-warning'}>
                      {q.validation_status}
                    </span>
                  </td>
                  <td className="px-6 py-4">
                    <div className="flex items-center justify-end gap-2">
                      {q.validation_status !== 'approved' && (
                        <button onClick={() => handleApprove(q.question_id)}
                          className="p-1.5 text-[#4ade80] hover:bg-[#4ade8020] rounded-lg transition-colors" title="Approve">
                          <Check size={18} />
                        </button>
                      )}
                      <button onClick={() => handleDelete(q.question_id)}
                        className="p-1.5 text-[#f87171] hover:bg-[#f8717120] rounded-lg transition-colors" title="Delete">
                        <X size={18} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal isOpen={addModal} onClose={() => setAddModal(false)} title="Add New Question"
        footer={<>
          <button type="button" onClick={() => setAddModal(false)} className="btn-secondary">Cancel</button>
          <button type="button" onClick={handleAdd} className="btn-primary">Add Question</button>
        </>}>
        <div className="space-y-4 max-h-96 overflow-y-auto pr-1">
          <textarea rows={3} required placeholder="Question text..." className="input-dark w-full resize-none"
            value={form.question_text} onChange={e => setForm({ ...form, question_text: e.target.value })} />
          <div className="grid grid-cols-2 gap-4">
            <input placeholder="Skill tag (e.g., Python)" className="input-dark w-full"
              value={form.skill_tag} onChange={e => setForm({ ...form, skill_tag: e.target.value })} />
            <input placeholder="Topic (optional)" className="input-dark w-full"
              value={form.topic} onChange={e => setForm({ ...form, topic: e.target.value })} />
            <select className="select-dark w-full"
              value={form.difficulty_level} onChange={e => setForm({ ...form, difficulty_level: e.target.value })}>
              <option value="easy">Easy</option>
              <option value="medium">Medium</option>
              <option value="hard">Hard</option>
            </select>
            <select className="select-dark w-full"
              value={form.correct_answer} onChange={e => setForm({ ...form, correct_answer: e.target.value })}>
              <option value="A">Correct: A</option>
              <option value="B">Correct: B</option>
              <option value="C">Correct: C</option>
              <option value="D">Correct: D</option>
            </select>
          </div>
          {['option_a', 'option_b', 'option_c', 'option_d'].map((op, i) => (
            <input key={op} placeholder={`Option ${String.fromCharCode(65 + i)}`}
              className="input-dark w-full"
              value={form[op]} onChange={e => setForm({ ...form, [op]: e.target.value })} />
          ))}
        </div>
      </Modal>
    </div>
  );
};

export default QuestionBank;
